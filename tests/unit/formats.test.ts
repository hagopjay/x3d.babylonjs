import { describe, expect, it } from 'vitest';
import { gzipSync, zipSync, strToU8 } from 'fflate';
import { decodeText, guardXml, gunzipLimited, InputError, sniffKind, x3dJsonToXml } from '../../src/bridge/formats';
import { AssetBundle } from '../../src/bridge/assets';

const u8 = (s: string) => new TextEncoder().encode(s);
// jsdom has no object URLs
let n = 0;
if (typeof URL.createObjectURL !== 'function') { (URL as any).createObjectURL = () => 'blob:test/' + n++; (URL as any).revokeObjectURL = () => {}; }

describe('sniffKind', () => {
  it('reads magic bytes before the extension', () => {
    expect(sniffKind('a.x3d', gzipSync(u8('<X3D/>')))).toBe('x3dz');
    expect(sniffKind('a.bin', u8('glTF\u0002\u0000'))).toBe('glb');
    expect(sniffKind('scene.zip', zipSync({ 'a.x3d': u8('<X3D/>') }))).toBe('zip');
    expect(sniffKind('model.3mf', zipSync({ 'a': u8('x') }))).toBe('3mf');
    expect(sniffKind('x.json', u8('{"X3D":{}}'))).toBe('x3dj');
    expect(sniffKind('x.gltf', u8('{"asset":{"version":"2.0"}}'))).toBe('gltf');
    expect(sniffKind('x.wrl', u8('#VRML V2.0 utf8'))).toBe('vrml');
    expect(sniffKind('x.x3dv', u8('#X3D V4.0 utf8'))).toBe('vrml');
    expect(sniffKind('noext', u8('\uFEFF  <?xml version="1.0"?><X3D/>'))).toBe('x3d');
    expect(sniffKind('m.ply', u8('ply\nformat ascii 1.0'))).toBe('ply');
    expect(sniffKind('m.txt', u8('v 0 0 0\nv 1 0 0\nf 1 2 3'))).toBe('obj');
  });
});

describe('guards', () => {
  it('refuses internal entity declarations (billion laughs)', () => {
    const bomb = '<?xml version="1.0"?><!DOCTYPE X3D [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><X3D><Scene/></X3D>';
    expect(() => guardXml(bomb)).toThrow(InputError);
    expect(guardXml('<!DOCTYPE X3D PUBLIC "ISO//Web3D//DTD X3D 4.0//EN" "https://www.web3d.org/specifications/x3d-4.0.dtd"><X3D/>')).toContain('X3D');
  });
  it('caps gunzip output', async () => {
    const big = gzipSync(new Uint8Array(2_000_000));
    await expect(gunzipLimited(big, 1_000_000)).rejects.toThrow(/larger than/);
    expect((await gunzipLimited(gzipSync(u8('hello')))).length).toBe(5);
  });
  it('decodes UTF-8 with BOM and UTF-16LE', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x3c, 0x58]))).toBe('<X');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x58, 0x00]))).toBe('<X');
  });
});

describe('X3D JSON -> XML', () => {
  it('converts attributes, children, containerField, statements, ROUTEs and source code', () => {
    const json = {
      X3D: {
        encoding: 'UTF-8', '@profile': 'Immersive', '@version': '4.0',
        head: { meta: [{ '@name': 'title', '@content': 'T' }] },
        Scene: {
          '-children': [
            { Viewpoint: { '@DEF': 'V', '@position': [0, 1, 5], '@description': 'Front "door"' } },
            { Shape: { '-appearance': [{ Appearance: { '-material': [{ Material: { '@diffuseColor': [1, 0, 0] } }] } }], '-geometry': [{ Text: { '@string': ['a b', 'c"d'] } }] } },
            { TimeSensor: { '@DEF': 'T', '@loop': true } },
            { Script: { '@DEF': 'S', field: [{ '@name': 'x', '@type': 'SFFloat', '@accessType': 'inputOnly' }], '#sourceCode': ['function x(v) {}'] } },
            { ROUTE: { '@fromNode': 'T', '@fromField': 'fraction_changed', '@toNode': 'S', '@toField': 'x' } },
          ],
        },
      },
    };
    const xml = x3dJsonToXml(JSON.stringify(json));
    expect(xml).toContain('<X3D profile="Immersive" version="4.0">');
    expect(xml).toContain('<meta name="title" content="T"/>');
    expect(xml).toContain('position="0 1 5"');
    expect(xml).toContain('description="Front &quot;door&quot;"');
    expect(xml).toContain('<Appearance containerField="appearance">');
    expect(xml).toContain('string="&quot;a b&quot; &quot;c\\&quot;d&quot;"');
    expect(xml).toContain('loop="true"');
    expect(xml).toContain('<![CDATA[function x(v) {}]]>');
    expect(xml).toContain('<ROUTE fromNode="T"');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.getElementsByTagName('parsererror').length).toBe(0);
  });
  it('rejects JSON with no X3D root', () => {
    expect(() => x3dJsonToXml('{"a":1}')).toThrow(InputError);
    expect(() => x3dJsonToXml('not json')).toThrow(InputError);
  });
});

describe('AssetBundle', () => {
  it('resolves relative, case-mismatched and bare-name references to blob URLs', async () => {
    const zip = zipSync({
      'pack/scenes/main.x3d': strToU8('<X3D><Scene/></X3D>'),
      'pack/textures/Wood.PNG': new Uint8Array([137, 80, 78, 71]),
      'pack/scenes/inline/part.x3d': strToU8('<X3D><Scene/></X3D>'),
      '__MACOSX/pack/scenes/._main.x3d': strToU8('junk'),
    });
    const b = await AssetBundle.fromZip(zip);
    expect(b.pickMain()?.path).toBe('pack/scenes/main.x3d');
    const resolve = b.resolver('pack/scenes/main.x3d');
    expect(resolve('../textures/wood.png')).toMatch(/^blob:/);
    expect(resolve('inline/part.x3d')).toMatch(/^blob:/);
    expect(resolve('Wood.PNG')).toMatch(/^blob:/);
    expect(resolve('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(resolve('https://example.org/x.png')).toBe('https://example.org/x.png');
    b.dispose();
  });
  it('does not let ../ climb out of the bundle', async () => {
    const b = await AssetBundle.fromZip(zipSync({ 'a/b.x3d': strToU8('<X3D/>') }));
    expect(b.find('../../../../etc/passwd', 'a')).toBeNull();
    b.dispose();
  });
});

describe('limits (outside review, docs/rfc-review.md)', () => {
  it('gunzip stops at the limit (streaming, also on the fflate fallback)', async () => {
    const { gzipSync } = await import('fflate');
    const { gunzipLimited } = await import('../../src/bridge/formats');
    const z = gzipSync(new Uint8Array(3 * 1024 * 1024));
    await expect(gunzipLimited(z, 1024 * 1024)).rejects.toThrow(/larger than/);
    expect((await gunzipLimited(z, 4 * 1024 * 1024)).length).toBe(3 * 1024 * 1024);
    const DS = (globalThis as any).DecompressionStream;   // the fflate path, as in a browser without DecompressionStream
    (globalThis as any).DecompressionStream = undefined;
    try {
      await expect(gunzipLimited(z, 1024 * 1024)).rejects.toThrow(/larger than/);
      expect((await gunzipLimited(z, 4 * 1024 * 1024)).length).toBe(3 * 1024 * 1024);
    } finally { (globalThis as any).DecompressionStream = DS; }
  });
  it('a response body is cut off at the limit even without Content-Length', async () => {
    const { readLimited } = await import('../../src/bridge/runtime');
    const big = new Response(new ReadableStream({ start(c) { for (let i = 0; i < 8; i++) c.enqueue(new Uint8Array(1 << 18)); c.close(); } }));
    await expect(readLimited(big, 1 << 20)).rejects.toThrow(/larger than/);
    const ok = new Response(new Uint8Array(1000));
    expect((await readLimited(ok, 1 << 20)).length).toBe(1000);
  });
});
