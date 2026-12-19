// EXTERNPROTO: the engine's reader drops an ExternProtoDeclare (it parses synchronously and loads no files).
// Before the parse, each ExternProtoDeclare is looked up here: its urls are tried in order, the named ProtoDeclare
// (url#Name, or the declaration's own name, or the file's first ProtoDeclare) is read from that file and put in the
// declaration's place, renamed to the declaration's name. ProtoDeclares that the imported one instantiates come along.
// The external file may itself use EXTERNPROTO (followed up to 4 levels deep) and may be ClassicVRML.
// Known limit: relative urls inside the imported PROTO body (textures, Inlines) are read against the main file.

import { classicVrmlToXml, isClassicVrml } from './vrml';

export type ProtoFetch = (url: string) => Promise<string>;
export type ProtoResolve = (url: string, base?: string) => string;

const MAX_DEPTH = 4;

function mfStrings(attr: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attr))) out.push(m[1].replace(/\\(.)/g, '$1'));
  if (!out.length && attr.trim()) out.push(...attr.trim().split(/\s+/));
  return out;
}

const topProtos = (doc: Document) => [...doc.getElementsByTagName('ProtoDeclare')];

/** Replace every ExternProtoDeclare in `xml` that can be loaded. Returns the new XML and a note per declaration. */
export async function expandExternProtos(
  xml: string, base: string, resolve: ProtoResolve, fetchText: ProtoFetch, cat: unknown, depth = 0,
): Promise<{ xml: string; notes: string[] }> {
  const notes: string[] = [];
  if (!xml.includes('ExternProtoDeclare') || depth > MAX_DEPTH) return { xml, notes };
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return { xml, notes };
  const files = new Map<string, Promise<Document | null>>();
  const load = (url: string): Promise<Document | null> => {
    if (!files.has(url)) {
      files.set(url, (async () => {
        let text = await fetchText(url);
        if (isClassicVrml(text)) text = classicVrmlToXml(text, cat as any);
        const sub = await expandExternProtos(text, url, resolve, fetchText, cat, depth + 1);
        notes.push(...sub.notes);
        const d = new DOMParser().parseFromString(sub.xml, 'application/xml');
        return d.getElementsByTagName('parsererror').length ? null : d;
      })().catch(() => null));
    }
    return files.get(url)!;
  };
  const declared = new Set(topProtos(doc).map((p) => p.getAttribute('name')));
  for (const ext of [...doc.getElementsByTagName('ExternProtoDeclare')]) {
    const name = ext.getAttribute('name') || '';
    let done = false;
    for (const u of mfStrings(ext.getAttribute('url') || '')) {
      const [file, frag] = u.split('#');
      if (!file) continue;
      const url = resolve(file, base);
      const src = await load(url);
      if (!src) continue;
      const all = topProtos(src);
      const pick = all.find((p) => p.getAttribute('name') === (frag || name)) || (!frag ? all[0] : undefined);
      if (!pick) continue;
      // the ProtoDeclares the picked one instantiates, in file order, ahead of it
      const need = new Set<string>(), byName = new Map(all.map((p) => [p.getAttribute('name') || '', p]));
      const walk = (p: Element) => { for (const pi of p.getElementsByTagName('ProtoInstance')) { const n = pi.getAttribute('name') || ''; if (!need.has(n) && byName.has(n) && byName.get(n) !== pick) { need.add(n); walk(byName.get(n)!); } } };
      walk(pick);
      for (const p of all) if (need.has(p.getAttribute('name') || '') && !declared.has(p.getAttribute('name'))) { ext.parentNode!.insertBefore(doc.importNode(p, true), ext); declared.add(p.getAttribute('name')); }
      const el = doc.importNode(pick, true) as Element;
      el.setAttribute('name', name);
      ext.parentNode!.replaceChild(el, ext);
      notes.push(`EXTERNPROTO ${name}: loaded from ${u}`);
      done = true;
      break;
    }
    if (!done) notes.push(`EXTERNPROTO ${name}: none of its urls could be loaded`);
  }
  return { xml: new XMLSerializer().serializeToString(doc), notes };
}
