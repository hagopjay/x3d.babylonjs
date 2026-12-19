import React, { useState, useSyncExternalStore } from 'react';
import type { DemoController } from '../demos/controller';
import type { DemoHost } from '../demos/types';

export const DemoPanel: React.FC<{ ctl: DemoController; onClose: () => void; getHost: () => DemoHost | null }> = ({ ctl, onClose, getHost }) => {
  const st = useSyncExternalStore(ctl.subscribe, ctl.getState);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [out, setOut] = useState<{ id: string; html: string; busy?: boolean } | null>(null);
  const def = st.def;
  if (!def) return null;
  const groups: Array<[string, typeof def.controls]> = [];
  for (const c of def.controls) {
    if (c.when && !c.when(st.params)) continue;
    const g = c.group || 'Controls';
    let e = groups.find((x) => x[0] === g);
    if (!e) groups.push((e = [g, []]));
    e[1].push(c);
  }
  const runAction = async (id: string) => {
    const a = def.actions?.find((x) => x.id === id);
    const host = getHost();
    if (!a || !host) return;
    setOut({ id, html: '', busy: true });
    try { setOut({ id, html: await a.run(st.params, host) }); }
    catch (e: any) { setOut({ id, html: `<div class="chk bad"><b>Failed</b><i>${String(e?.message || e)}</i></div>` }); }
  };
  return (
    <aside className="demo-panel" style={{ ['--accent' as any]: def.accent }} aria-label={`${def.title} controls`}>
      <header>
        <span className="demo-glyph">{def.glyph}</span>
        <div><h2>{def.title}</h2><p>{def.tagline}</p></div>
        <button className="demo-x" title="Close the demo panel" onClick={onClose}>×</button>
      </header>
      {st.busy && <div className="demo-busy"><i /> {st.note || 'Building…'}</div>}
      {st.error && <div className="demo-err">{st.error}</div>}
      <div className="demo-scroll">
        {def.presets && (
          <div className="demo-presets">
            {def.presets.map((p) => <button key={p.name} onClick={() => ctl.applyPreset(p.values)}>{p.name}</button>)}
          </div>
        )}
        {groups.map(([g, cs]) => (
          <section key={g}>
            <h3 onClick={() => setFolded((f) => ({ ...f, [g]: !f[g] }))}>{folded[g] ? '▸' : '▾'} {g}</h3>
            {!folded[g] && cs.map((c) => {
              const v = st.params[c.id];
              if (c.type === 'range') return (
                <label key={c.id} title={c.hint}>
                  <span>{c.label}</span>
                  <input type="range" min={c.min} max={c.max} step={c.step} value={v} onChange={(e) => ctl.setParam(c.id, +e.target.value)} />
                  <output>{Number(v).toFixed((c.step || 1) < 0.1 ? 2 : (c.step || 1) < 1 ? 1 : 0)}</output>
                </label>
              );
              if (c.type === 'toggle') return (
                <label key={c.id} className="tog" title={c.hint}>
                  <span>{c.label}</span>
                  <input type="checkbox" checked={!!v} onChange={(e) => ctl.setParam(c.id, e.target.checked)} />
                </label>
              );
              if (c.type === 'select') return (
                <label key={c.id} title={c.hint}>
                  <span>{c.label}</span>
                  <select value={v} onChange={(e) => ctl.setParam(c.id, e.target.value)}>
                    {c.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
              );
              if (c.type === 'color') return (
                <label key={c.id} title={c.hint}><span>{c.label}</span><input type="color" value={v} onChange={(e) => ctl.setParam(c.id, e.target.value)} /></label>
              );
              return null;
            })}
          </section>
        ))}
        <div className="demo-row">
          <button onClick={() => ctl.randomize()}>🎲 Randomize</button>
          <button onClick={() => ctl.reset()}>↺ Reset</button>
        </div>
        {def.actions?.map((a) => <button key={a.id} className="demo-action" onClick={() => void runAction(a.id)}>{a.label}</button>)}
        {out && <div className="demo-out" dangerouslySetInnerHTML={{ __html: out.busy ? '<i>Working…</i>' : out.html }} />}
        <p className="demo-about">{def.about}</p>
        {def.credit && <p className="demo-credit">{def.credit}</p>}
      </div>
    </aside>
  );
};
