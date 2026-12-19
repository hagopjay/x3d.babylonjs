// Spec behaviours an outside review (docs/rfc-review.md) asked about, pinned without WebGL:
// the event cascade, interpolators, the NavigationInfo bind stack, ClassicVRML and EXTERNPROTO.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

let R: any, CAT: any;
let classicVrmlToXml: (t: string, c: any) => string;
let expandExternProtos: typeof import('../../src/bridge/externproto').expandExternProtos;
const fx = (f: string) => fs.readFileSync(path.resolve(__dirname, '../fixtures', f), 'utf8');

beforeAll(async () => {
  (globalThis as any).ResizeObserver ||= class { observe() {} disconnect() {} };
  await import('../../src/bridge/engineLoader');
  R = (globalThis as any).__R; CAT = (globalThis as any).X3DCAT;
  ({ classicVrmlToXml } = await import('../../src/bridge/vrml'));
  ({ expandExternProtos } = await import('../../src/bridge/externproto'));
});

const scene = (body: string) => `<X3D profile="Full" version="4.0"><Scene>${body}</Scene></X3D>`;
const def = (w: any, name: string) => w.defs.get(name);
const fire = (node: any, field: string, v: any, ts = 1e9 + Math.random()) => { R.events.begin(ts); R.receive(node, field, v); R.events.drain(); };

describe('event model (19775-1 4.4.8.3)', () => {
  it('a ROUTE loop stops: each ROUTE carries one event per timestamp', () => {
    const w = R.parseX3D(scene(`
      <ScalarInterpolator DEF="A" key="0 1" keyValue="0 1"/><ScalarInterpolator DEF="B" key="0 1" keyValue="0 1"/>
      <ROUTE fromNode="A" fromField="value_changed" toNode="B" toField="set_fraction"/>
      <ROUTE fromNode="B" fromField="value_changed" toNode="A" toField="set_fraction"/>`));
    fire(def(w, 'A'), 'set_fraction', 0.3);
    expect(R.events.count).toBeLessThanOrEqual(2);
    expect(def(w, 'B').f.value_changed).toBeCloseTo(0.3);
  });
  it('fan-out: one output reaches every ROUTE from it', () => {
    const w = R.parseX3D(scene(`
      <ScalarInterpolator DEF="A" key="0 1" keyValue="0 10"/>
      <ScalarInterpolator DEF="B" key="0 10" keyValue="0 1"/><ScalarInterpolator DEF="C" key="0 10" keyValue="0 2"/>
      <ROUTE fromNode="A" fromField="value_changed" toNode="B" toField="set_fraction"/>
      <ROUTE fromNode="A" fromField="value_changed" toNode="C" toField="set_fraction"/>`));
    fire(def(w, 'A'), 'set_fraction', 0.5);
    expect(def(w, 'B').f.value_changed).toBeCloseTo(0.5);
    expect(def(w, 'C').f.value_changed).toBeCloseTo(1);
  });
});

describe('interpolators', () => {
  it('ColorInterpolator runs in HSV on the short way round the hue circle', () => {
    const w = R.parseX3D(scene(`<ColorInterpolator DEF="C" key="0 1" keyValue="1 0 0 0 0 1"/>`));
    fire(def(w, 'C'), 'set_fraction', 0.5);
    const c = def(w, 'C').f.value_changed;
    expect(c[0]).toBeCloseTo(1, 3); expect(c[1]).toBeCloseTo(0, 3); expect(c[2]).toBeCloseTo(1, 3);   // magenta, not RGB's dark (0.5 0 0.5)
  });
  it('OrientationInterpolator slerps', () => {
    const w = R.parseX3D(scene(`<OrientationInterpolator DEF="O" key="0 1" keyValue="0 1 0 0 0 1 0 3"/>`));
    fire(def(w, 'O'), 'set_fraction', 0.5);
    const r = def(w, 'O').f.value_changed;
    expect(Math.abs(r[1])).toBeCloseTo(1, 4);
    expect(Math.abs(r[3])).toBeCloseTo(1.5, 4);
  });
});

describe('NavigationInfo bind stack (19775-1 7.2.2)', () => {
  it('binds the first at load, moves a bound node to the top, and rebinds the one under it on unbind', () => {
    const w = R.parseX3D(scene(`<NavigationInfo DEF="N1" type='"EXAMINE"'/><NavigationInfo DEF="N2" type='"WALK"'/><NavigationInfo DEF="N3" type='"FLY"'/>`));
    const [n1, n2, n3] = ['N1', 'N2', 'N3'].map((d) => def(w, d));
    const first = () => w.nodes.find((n: any) => n.type === 'NavigationInfo');
    expect(n1.f.isBound).toBe(true);
    fire(n2, 'set_bind', true);
    expect([n1.f.isBound, n2.f.isBound]).toEqual([false, true]);
    expect(first()).toBe(n2);
    fire(n3, 'set_bind', true);
    fire(n2, 'set_bind', false);            // buried: taken out silently
    expect(n3.f.isBound).toBe(true);
    fire(n3, 'set_bind', false);            // top: the one under it (N1) is bound again
    expect([n1.f.isBound, n3.f.isBound]).toEqual([true, false]);
    expect(first()).toBe(n1);
    expect(w.navStack).toEqual([n1]);
  });
});

describe('ClassicVRML reader', () => {
  it('reads a VRML97 file: PROTO / IS, Script fields, ROUTE in a node body, USE, LOD level, Switch choice', () => {
    const w = R.parseX3D(fx('vrml97.wrl'));
    expect(w.warnings).toEqual([]);
    expect(w.routes.length).toBe(2);
    const types = w.nodes.map((n: any) => n.type);
    for (const t of ['TimeSensor', 'PositionInterpolator', 'LOD', 'Switch', 'Text', 'Script', 'Viewpoint', 'Sphere']) expect(types).toContain(t);
    const lod = w.nodes.find((n: any) => n.type === 'LOD');
    expect(lod.f.children.length).toBe(2);
    const sw = w.nodes.find((n: any) => n.type === 'Switch');
    expect(sw.f.children.length).toBe(1);                                              // the Lamp instance
    expect(w.nodes.find((n: any) => n.type === 'Sphere').f.radius).toBeCloseTo(0.25);
    const txt = w.nodes.find((n: any) => n.type === 'Text');
    expect(txt.f.string).toEqual(['Hello "VRML"', 'second']);
    const vp = w.nodes.find((n: any) => n.type === 'Viewpoint');
    expect(vp.f.description).toBe('Front view');
  });
  it('reads the X3D classic header (PROFILE, COMPONENT, META) and EXTERNPROTO declarations', () => {
    const xml = classicVrmlToXml(fx('classic.x3dv'), CAT);
    expect(xml).toContain('profile="Interchange"');
    expect(xml).toContain('<component name="Geospatial" level="1"/>');
    expect(xml).toContain('<ExternProtoDeclare name="Widget"');
    expect(xml).toContain('<EXPORT localDEF="G" AS="Root"/>');
  });
  it('names the line of a syntax error', () => {
    expect(() => classicVrmlToXml('#VRML V2.0 utf8\nShape {\n  geometry Box { size 1 2 3 }\n  Nonsense {', CAT)).toThrow(/line 4/);
  });
});

describe('EXTERNPROTO', () => {
  it('loads the named ProtoDeclare from its url and instances use it', async () => {
    const xml = classicVrmlToXml(fx('classic.x3dv'), CAT);
    const fetched: string[] = [];
    const out = await expandExternProtos(xml, 'https://example.org/dir/classic.x3dv', (u, b) => new URL(u, b).href,
      async (u) => { fetched.push(u); if (u.endsWith('/dir/widget.x3d')) return fx('widget.x3d'); throw new Error('404'); }, CAT);
    expect(fetched[0]).toBe('https://example.org/dir/widget.x3d');
    expect(out.notes[0]).toMatch(/Widget: loaded/);
    const w = R.parseX3D(out.xml);
    const cyl = w.nodes.find((n: any) => n.type === 'Cylinder');
    expect(cyl && cyl.f.radius).toBeCloseTo(2);
  });
  it('leaves the declaration (and says so) when no url loads', async () => {
    const xml = classicVrmlToXml(fx('classic.x3dv'), CAT);
    const out = await expandExternProtos(xml, 'https://example.org/', (u, b) => new URL(u, b).href, async () => { throw new Error('offline'); }, CAT);
    expect(out.notes[0]).toMatch(/none of its urls/);
  });
});
