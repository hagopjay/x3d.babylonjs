// The Node Zoo: public/zoo/ when the app is served over http(s); the same files embedded in the bundle when it is
// opened as one file from disk (file:// cannot fetch), through the virtual:x3d-zoo module (see vite.config.ts).
import type { ZooEntry } from '../components/Dialogs';

const BASE = (import.meta as any).env?.BASE_URL || './';
let embedded: Promise<{ index: { entries: ZooEntry[] }; files: Record<string, string> }> | null = null;
const getEmbedded = () => (embedded ||= import('virtual:x3d-zoo').then((m: any) => m.default));

export async function loadZooIndex(): Promise<ZooEntry[]> {
  if (location.protocol !== 'file:') {
    try {
      const r = await fetch(BASE + 'zoo/index.json');
      if (r.ok) return (await r.json()).entries;
    } catch { /* fall through to the embedded copy */ }
  }
  return (await getEmbedded()).index.entries;
}

export async function loadZooScene(file: string): Promise<{ xml: string; baseUrl?: string }> {
  const clean = file.replace(/[^\w.-]/g, '');
  if (location.protocol !== 'file:') {
    try {
      const url = new URL(BASE + 'zoo/' + clean, location.href).href;
      const r = await fetch(url);
      if (r.ok) return { xml: await r.text(), baseUrl: url };
    } catch { /* fall through */ }
  }
  const xml = (await getEmbedded()).files[clean];
  if (!xml) throw new Error('No Node Zoo scene named ' + clean);
  return { xml };
}
