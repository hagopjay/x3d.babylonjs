import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

// Every Node Zoo scene (the x3d.loom Babylon bridge fixtures) opens, draws frames and throws nothing: a regression net
// for the hardening layer over 200 scenes. Scenes with Script nodes are opened untrusted, as a visitor would.
const zoo = JSON.parse(fs.readFileSync(path.resolve('public/zoo/index.json'), 'utf8')).entries as Array<{ file: string; title: string }>;

// In parts, so that a slow machine gets a full time limit for each.
const PART = 30;
for (let at = 0; at < zoo.length; at += PART) test(`Node Zoo scenes ${at + 1} to ${Math.min(at + PART, zoo.length)} open without page errors, failed loads or frame errors`, async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  // failed loads (a shader Babylon tried to fetch as "<name>.fx", a missing texture) and Babylon's own logged errors,
  // attributed to the scene that was open when they happened
  let current = '(boot)';
  const failed: string[] = [];
  page.on('requestfailed', (r) => failed.push(`${current}: failed ${r.url().slice(-80)}`));
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${current}: HTTP ${r.status()} ${r.url().slice(-80)}`); });
  page.on('console', (m) => { if (m.type() === 'error' && /BJS|shader|Shader/.test(m.text())) failed.push(`${current}: ${m.text().slice(0, 160)}`); });
  await page.goto('./');
  await page.waitForFunction(() => !!(window as any).__x3dStudio?.runtime?.body);
  const bad: string[] = [];
  for (const e of zoo.slice(at, at + PART)) {
    current = e.file;
    const r = await page.evaluate(async (file) => {
      const rt = (window as any).__x3dStudio.runtime;
      try {
        const fe0 = rt.body._frameErrors || 0, seen0 = new Set(rt.body._frameErrSeen || []);
        const res = await fetch('./zoo/' + file);
        await rt.open({ name: file, xml: await res.text(), baseUrl: new URL('./zoo/' + file, location.href).href });
        const f0 = rt.body.stats.frames;
        await new Promise((r) => setTimeout(r, 250));
        const msgs = [...(rt.body._frameErrSeen || [])].filter((m) => !seen0.has(m));
        return { ok: true, frames: rt.body.stats.frames - f0, frameErrors: (rt.body._frameErrors || 0) - fe0, msg: msgs.join(' / ') };
      } catch (err: any) { return { ok: false, msg: String(err?.message || err) }; }
    }, e.file);
    if (!r.ok) bad.push(`${e.file}: ${r.msg}`);
    else if (r.frameErrors) bad.push(`${e.file}: ${r.frameErrors} frame errors ${r.msg}`);
    else if (r.frames < 1) bad.push(`${e.file}: no frame drawn`);
  }
  expect(bad, bad.join('\n')).toEqual([]);
  expect(failed, failed.join('\n')).toEqual([]);
  expect(pageErrors).toEqual([]);
});
