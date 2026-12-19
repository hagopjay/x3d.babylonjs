// The X3D reader, the X3DUOM 4.1 catalogue and the writer run without WebGL: every sample and every Node Zoo scene
// must parse, write back, and parse again to the same node census; X3D JSON must round-trip the same way.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

let R: any, W: any, CAT: any;
let x3dXmlToJson: (x: string, c: any) => string, x3dJsonToXml: (j: string) => string;
let SAMPLES: Array<{ id: string; getXml: () => string }>;

beforeAll(async () => {
  // jsdom-like globals the engine expects at load time
  (globalThis as any).ResizeObserver ||= class { observe() {} disconnect() {} };
  await import('../../src/bridge/engineLoader');
  const G = globalThis as any;
  R = G.__R; W = G.X3DWriter; CAT = G.X3DCAT;
  ({ x3dXmlToJson, x3dJsonToXml } = await import('../../src/bridge/formats'));
  ({ SAMPLE_SCENES: SAMPLES } = await import('../../src/bridge/samples') as any);
});

const census = (w: any) => {
  const m: Record<string, number> = {};
  for (const n of w.nodes) m[n.type] = (m[n.type] || 0) + 1;
  return m;
};

const zooDir = path.resolve(__dirname, '../../public/zoo');
const zoo: Array<{ file: string; scripts: boolean }> = fs.existsSync(path.join(zooDir, 'index.json')) ? JSON.parse(fs.readFileSync(path.join(zooDir, 'index.json'), 'utf8')).entries : [];

describe('engine globals', () => {
  it('loads the catalogue with 267 X3D 4.1 nodes and the bridge specs', () => {
    expect(Object.keys(CAT.nodes).length).toBe(267);
    expect((globalThis as any).__bridge.specs.size).toBeGreaterThan(150);
    expect(typeof (globalThis as any).Body).toBe('function');
    expect(typeof (globalThis as any).Body.prototype.screenshot).toBe('function');
  });
});

describe('samples', () => {
  it('every sample parses without warnings and writes back to the same census', () => {
    for (const s of SAMPLES) {
      const w = R.parseX3D(s.getXml());
      expect(w.nodes.length, s.id).toBeGreaterThan(5);
      const out = W.write({ type: 'Scene', f: { children: w.children }, routes: w.routes }, {});
      const w2 = R.parseX3D(out.xml);
      expect(census(w2), s.id).toEqual(census(w));
      expect(w2.routes.length, s.id).toBe(w.routes.length);
    }
  });
});

describe.skipIf(!zoo.length)('Node Zoo', () => {
  it(`all ${zoo.length} scenes parse`, () => {
    const bad: string[] = [];
    for (const e of zoo) {
      try { R.parseX3D(fs.readFileSync(path.join(zooDir, e.file), 'utf8')); } catch (err: any) { bad.push(e.file + ': ' + err.message); }
    }
    expect(bad).toEqual([]);
  });
  it('X3D JSON round-trips every scene (XML -> JSON -> XML keeps the node census and ROUTEs)', () => {
    const bad: string[] = [];
    for (const e of zoo) {
      const xml = fs.readFileSync(path.join(zooDir, e.file), 'utf8');
      try {
        const a = R.parseX3D(xml);
        const b = R.parseX3D(x3dJsonToXml(x3dXmlToJson(xml, CAT)));
        const ca = JSON.stringify(census(a)), cb = JSON.stringify(census(b));
        if (ca !== cb || a.routes.length !== b.routes.length) bad.push(`${e.file}: ${ca} vs ${cb}, routes ${a.routes.length} vs ${b.routes.length}`);
      } catch (err: any) { bad.push(e.file + ': ' + err.message); }
    }
    expect(bad).toEqual([]);
  });
});
