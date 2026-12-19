import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, LayoutGrid, Link2, Search, ShieldAlert, X } from 'lucide-react';
import type { FidelityReport } from '../bridge/types';

// ---------------------------------------------------------------------------------------------
// Error boundary: a render error in one panel shows a recoverable card instead of a blank page
// ---------------------------------------------------------------------------------------------
export class ErrorBoundary extends React.Component<{ children: React.ReactNode; label?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: React.ErrorInfo) { console.error('[x3d.threejs] UI error', error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="error-card" role="alert">
        <AlertTriangle size={16} />
        <div>
          <strong>{this.props.label || 'This panel'} hit an error.</strong>
          <div className="error-detail">{String(this.state.error.message || this.state.error)}</div>
          <button className="btn-secondary" onClick={() => this.setState({ error: null })}>Try again</button>
        </div>
      </div>
    );
  }
}

const Modal: React.FC<{ title: React.ReactNode; onClose: () => void; wide?: boolean; children: React.ReactNode; footer?: React.ReactNode }> = ({ title, onClose, wide, children, footer }) => (
  <div className="modal-backdrop" onMouseDown={onClose}>
    <div className={`modal-card ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
      <div className="modal-hdr">
        <strong style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>{title}</strong>
        <button className="tool-chip" aria-label="Close" onClick={onClose}><X size={13} /></button>
      </div>
      <div className="modal-scroll">{children}</div>
      {footer && <div className="modal-ftr">{footer}</div>}
    </div>
  </div>
);

// ---------------------------------------------------------------------------------------------
// Open URL
// ---------------------------------------------------------------------------------------------
export const UrlDialog: React.FC<{ open: boolean; onOpen: (url: string) => void; onClose: () => void }> = ({ open, onOpen, onClose }) => {
  const [url, setUrl] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) setTimeout(() => ref.current?.focus(), 0); }, [open]);
  if (!open) return null;
  const go = () => { const u = url.trim(); if (u) onOpen(u); };
  return (
    <Modal title={<><Link2 size={14} /> Open a scene from a URL</>} onClose={onClose}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={go} disabled={!url.trim()}>Open</button></>}>
      <p className="dialog-text">Any .x3d, .x3dz, X3D JSON, glTF/GLB, OBJ, STL, PLY, FBX, 3MF, USDZ or .zip that the server lets other sites read (CORS). Relative textures and Inlines load from beside it. Scripts in a scene from another site stay off until you allow them.</p>
      <input ref={ref} className="ctrl-input url-input" placeholder="https://example.org/scene.x3d" value={url}
        onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} />
    </Modal>
  );
};

// ---------------------------------------------------------------------------------------------
// Node Zoo: one scene per X3D node, from the x3d.loom bridge fixtures
// ---------------------------------------------------------------------------------------------
export interface ZooEntry {
  file: string; title: string; node: string; component: string; level: number | null;
  status: string; scripts: boolean; mode: string; description: string; source: string; bytes: number;
}

const STATUS_LABEL: Record<string, string> = { drawn: 'drawn', 'reader-checked': 'events', reader: 'reader', upstream: 'partial' };

export const ZooModal: React.FC<{ open: boolean; load: () => Promise<ZooEntry[]>; onPick: (e: ZooEntry) => void; onClose: () => void }> = ({ open, load, onPick, onClose }) => {
  const [entries, setEntries] = useState<ZooEntry[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [comp, setComp] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setTimeout(() => ref.current?.focus(), 0);
    if (entries) return;
    load().then(setEntries).catch((e) => setErr('The Node Zoo index did not load: ' + (e?.message || e)));
  }, [open, load, entries]);
  const comps = useMemo(() => [...new Set((entries || []).map((e) => e.component))].sort(), [entries]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (entries || []).filter((e) => (!comp || e.component === comp) && (!t || e.title.toLowerCase().includes(t) || e.node.toLowerCase().includes(t) || e.description.toLowerCase().includes(t)));
  }, [entries, q, comp]);
  if (!open) return null;
  return (
    <Modal wide title={<><LayoutGrid size={14} /> Node Zoo <span className="dim">{entries ? `${shown.length} of ${entries.length} scenes` : ''}</span></>} onClose={onClose}>
      <p className="dialog-text">Every scene here is a fixture the x3d.loom three.js bridge was checked against X_ITE with: one small world per X3D node. <b>drawn</b> = picture matched X_ITE, <b>events</b> = event behaviour matched, <b>reader</b> = parsed and evaluated, <b>partial</b> = known gaps.</p>
      <div className="zoo-filters">
        <div className="zoo-search"><Search size={13} /><input ref={ref} className="ctrl-input" placeholder="Filter by node, e.g. Nurbs, Sound, Volume…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select className="ctrl-select" value={comp} onChange={(e) => setComp(e.target.value)} aria-label="Component">
          <option value="">All components</option>
          {comps.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      {err && <div className="error-detail">{err}</div>}
      {!entries && !err && <div className="dim">Loading…</div>}
      <div className="zoo-grid">
        {shown.map((e) => (
          <button key={e.file} className="zoo-card" onClick={() => onPick(e)} title={e.description}>
            <div className="zoo-card-top">
              <span className="zoo-node">{e.title}</span>
              <span className={`zoo-status s-${e.status}`}>{STATUS_LABEL[e.status] || e.status}</span>
            </div>
            <div className="zoo-comp">{e.component}{e.level ? ` · level ${e.level}` : ''}{e.mode === 'events' ? ' · events' : ''}{e.scripts ? ' · Script' : ''}</div>
            <div className="zoo-desc">{e.description || '—'}</div>
          </button>
        ))}
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------------------------
// Notes & fidelity report
// ---------------------------------------------------------------------------------------------
export const NotesModal: React.FC<{ open: boolean; warnings: string[]; fidelity: FidelityReport | null | undefined; frameErrors: number; onClose: () => void }> = ({ open, warnings, fidelity, frameErrors, onClose }) => {
  if (!open) return null;
  const diags = fidelity?.diagnostics || [];
  return (
    <Modal wide title={<><ShieldAlert size={14} /> Scene notes &amp; fidelity report</>} onClose={onClose}>
      <p className="dialog-text">What the reader and the three.js body reported for this scene: nodes skipped, fields read but not drawn, and the bridge's known limits for the node types in the file. Nothing here means the file is invalid.</p>
      {frameErrors > 0 && <div className="error-detail">The scene raised {frameErrors} error(s) while running; the view kept going.</div>}
      <h4 className="dialog-h">Runtime notes ({warnings.length})</h4>
      {warnings.length ? <ul className="notes-list">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul> : <div className="dim">None.</div>}
      <h4 className="dialog-h">Fidelity preflight: {fidelity?.summary || 'not run'} ({diags.length})</h4>
      {diags.length ? (
        <ul className="notes-list">{diags.map((d, i) => <li key={i}><code>{d.type}</code> <span className="dim">{d.code}</span> — {d.message}</li>)}</ul>
      ) : <div className="dim">No known limitation applies to the node types in this file.</div>}
    </Modal>
  );
};

// ---------------------------------------------------------------------------------------------
// Keyboard shortcuts
// ---------------------------------------------------------------------------------------------
const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl+O', 'Open file(s)'], ['Ctrl+L', 'Open URL'], ['Ctrl+S', 'Save X3D'], ['Ctrl+U', 'XML source & writer'],
  ['Z', 'Node Zoo'], ['P', 'Screenshot'], ['T', 'Viewpoint tour'], ['F', 'Fit scene'], ['R', 'Reset to first viewpoint'],
  ['1-9', 'Bind viewpoint N'], ['[ / ]', 'Previous / next viewpoint'], ['C', 'Capture viewpoint'], ['5', 'Ortho / perspective'],
  ['G', 'Grid'], ['W', 'Wireframe (not in fly mode)'], ['WASD QE', 'Fly (in fly mode)'], ['Double-click', 'Orbit around the point'],
  ['Esc', 'Close dialog / deselect'], ['?', 'This list'],
];

export const ShortcutsModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <table className="shortcut-table"><tbody>
        {SHORTCUTS.map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}
      </tbody></table>
    </Modal>
  );
};

// ---------------------------------------------------------------------------------------------
// Banner for scripts left off
// ---------------------------------------------------------------------------------------------
export const ScriptBanner: React.FC<{ count: number; onRun: () => void; onDismiss: () => void }> = ({ count, onRun, onDismiss }) => (
  <div className="script-banner" role="status">
    <ShieldAlert size={14} />
    <span>This scene has {count} Script node{count === 1 ? '' : 's'}. They are off: a scene script runs with this page's rights.</span>
    <button className="btn-primary" onClick={onRun}>Run scripts</button>
    <button className="btn-secondary" onClick={onDismiss}>Keep off</button>
  </div>
);
