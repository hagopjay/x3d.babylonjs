import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Cpu,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Pause,
  Play,
  Search,
} from 'lucide-react';
import type { SceneTelemetry, X3DNodeRecord, X3DWorld } from '../bridge/types';

const NEW41_NODES = new Set([
  'EnvironmentLight',
  'FontLibrary',
  'GaussianSplats',
  'HAnimPose',
  'InlineGeometry',
  'RenderedTexture',
  'Tangent',
]);

const CHILD_FIELDS = [
  'children',
  'geometry',
  'appearance',
  'material',
  'backMaterial',
  'texture',
  'normalTexture',
  'metallicRoughnessTexture',
  'occlusionTexture',
  'emissiveTexture',
  'baseTexture',
  'textureTransform',
  'lineProperties',
  'pointProperties',
  'fillProperties',
  'coord',
  'controlPoint',
  'color',
  'normal',
  'tangent',
  'texCoord',
  'emitter',
  'physics',
  'joints',
  'segments',
  'skeleton',
  'fontStyle',
  'shaders',
  'parts',
  'voxels',
  'renderStyle',
];

function childNodesOf(n: X3DNodeRecord): X3DNodeRecord[] {
  const out: X3DNodeRecord[] = [];
  if (!n || !n.f) return out;
  for (const k of CHILD_FIELDS) {
    const v = n.f[k];
    if (!v) continue;
    if (Array.isArray(v)) {
      for (const c of v) {
        if (c && typeof c === 'object' && 'type' in c) out.push(c as X3DNodeRecord);
      }
    } else if (typeof v === 'object' && 'type' in v) {
      out.push(v as X3DNodeRecord);
    }
  }
  return out;
}

interface SceneExplorerProps {
  world: X3DWorld | null;
  selectedNode: X3DNodeRecord | null;
  timeRunning: boolean;
  telemetry: SceneTelemetry;
  onSelectNode: (node: X3DNodeRecord) => void;
  onToggleVisibility: (node: X3DNodeRecord) => void;
  onToggleTime: (running: boolean) => void;
}

export const SceneExplorer: React.FC<SceneExplorerProps> = ({
  world,
  selectedNode,
  timeRunning,
  telemetry,
  onSelectNode,
  onToggleVisibility,
  onToggleTime,
}) => {
  const [tab, setTab] = useState<'tree' | 'routes' | 'schema'>('tree');
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());

  const toggleCollapse = (id: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const nodeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!world) return [];
    for (const n of world.nodes) {
      counts.set(n.type, (counts.get(n.type) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [world]);

  const timeSensors = useMemo(() => {
    return (world?.nodes || []).filter((n) => n.type === 'TimeSensor');
  }, [world]);

  const q = query.trim().toLowerCase();

  const renderTreeItem = (n: X3DNodeRecord, depth: number, pathKey: string): React.ReactNode => {
    const kids = childNodesOf(n);
    const hasKids = kids.length > 0;
    const isCollapsed = !q && (collapsed.has(n.id) || (depth >= 2 && kids.length > 8 && !collapsed.has(-n.id)));
    const matches =
      !q ||
      n.type.toLowerCase().includes(q) ||
      (n.def && n.def.toLowerCase().includes(q));
    const canHide = n.type === 'Transform' || n.type === 'Group' || n.type === 'Shape' || n.type === 'GaussianSplats';
    const isVis = n.f?.visible !== false;

    if (q && !matches && !hasKids) return null;

    return (
      <div key={pathKey}>
        {matches && (
          <div
            className={`tree-row ${selectedNode === n ? 'selected' : ''}`}
            style={{ paddingLeft: `${6 + depth * 12}px` }}
            onClick={() => onSelectNode(n)}
          >
            <span
              style={{ width: 14, display: 'inline-flex', justifyContent: 'center', color: 'var(--text-dim)' }}
              onClick={(e) => {
                if (hasKids) {
                  e.stopPropagation();
                  toggleCollapse(n.id);
                }
              }}
            >
              {hasKids ? (isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />) : null}
            </span>
            <span className="node-tag">{n.type}</span>
            {n.def && <span className="node-def">#{n.def}</span>}
            {NEW41_NODES.has(n.type) && <span className="badge-41">4.1</span>}
            <span style={{ flex: 1 }} />
            {canHide && (
              <button
                title={isVis ? 'Hide node' : 'Show node'}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVisibility(n);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 2,
                  color: isVis ? 'var(--text-dim)' : 'var(--rose)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                }}
              >
                {isVis ? <Eye size={11} /> : <EyeOff size={11} />}
              </button>
            )}
          </div>
        )}
        {hasKids && !isCollapsed && kids.map((c, idx) => renderTreeItem(c, depth + 1, `${pathKey}.${idx}.${c.id}`))}
      </div>
    );
  };

  return (
    <aside className="side-panel">
      <div className="panel-tabs">
        <button className={`panel-tab ${tab === 'tree' ? 'active' : ''}`} onClick={() => setTab('tree')}>
          <Layers size={12} /> Scene ({world?.nodes.length || 0})
        </button>
        <button className={`panel-tab ${tab === 'routes' ? 'active' : ''}`} onClick={() => setTab('routes')}>
          <GitBranch size={12} /> Routes ({world?.routes.length || 0})
        </button>
        <button className={`panel-tab ${tab === 'schema' ? 'active' : ''}`} onClick={() => setTab('schema')}>
          <Cpu size={12} /> 4.1
        </button>
      </div>

      <div className="panel-scroll">
        {tab === 'tree' && (
          <>
            <div style={{ position: 'relative', marginBottom: 8 }}>
              <Search size={12} style={{ position: 'absolute', left: 8, top: 7, color: 'var(--text-dim)' }} />
              <input
                className="tree-search"
                placeholder="Filter nodes or DEF…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {world?.children.map((n, idx) => renderTreeItem(n, 0, `root.${idx}.${n.id}`))}
            {(!world || world.children.length === 0) && (
              <div style={{ color: 'var(--text-dim)', padding: 12, textAlign: 'center' }}>No scene nodes loaded</div>
            )}
          </>
        )}

        {tab === 'routes' && (
          <>
            <div className="section-card">
              <div className="section-hdr">
                <span>Simulation Clocks ({timeSensors.length})</span>
                <button
                  className={`tool-chip ${timeRunning ? 'active' : ''}`}
                  style={{ height: 22, padding: '0 7px' }}
                  onClick={() => onToggleTime(!timeRunning)}
                >
                  {timeRunning ? <><Pause size={11} /> Pause</> : <><Play size={11} /> Run</>}
                </button>
              </div>
              {timeSensors.length === 0 && (
                <div style={{ color: 'var(--text-dim)', fontSize: 11 }}>No TimeSensors in this scene.</div>
              )}
              {timeSensors.map((ts) => (
                <div
                  key={ts.id}
                  className="tree-row"
                  onClick={() => onSelectNode(ts)}
                  style={{ justifyContent: 'space-between' }}
                >
                  <span>{ts.def || `TimeSensor #${ts.id}`}</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--accent)' }}>
                    {ts.f.cycleInterval}s {ts.f.loop ? 'loop' : 'once'}
                  </span>
                </div>
              ))}
            </div>

            <div className="section-card">
              <div className="section-hdr">
                <span>Event Routes ({world?.routes.length || 0})</span>
              </div>
              {(world?.routes || []).length === 0 && (
                <div style={{ color: 'var(--text-dim)', fontSize: 11 }}>No ROUTE connections in this scene.</div>
              )}
              {(world?.routes || []).map((r, i) => (
                <div
                  key={i}
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 10,
                    padding: '4px 5px',
                    borderBottom: '1px solid var(--border)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <span style={{ color: 'var(--accent)' }}>{r.from.def || r.from.type}</span>.{r.fromField}
                  <span style={{ color: 'var(--text-dim)' }}> → </span>
                  <span style={{ color: 'var(--gold)' }}>{r.to.def || r.to.type}</span>.{r.toField}
                </div>
              ))}
            </div>

            {telemetry.warnings.length > 0 && (
              <div className="section-card">
                <div className="section-hdr">
                  <span>Runtime Notes ({telemetry.warnings.length})</span>
                </div>
                {telemetry.warnings.slice(0, 12).map((w, i) => (
                  <div key={i} style={{ fontSize: 10.5, color: '#fca5a5', marginBottom: 4 }}>
                    • {w}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'schema' && (
          <>
            <div className="section-card">
              <div className="section-hdr">
                <span>X3DUOM 4.1 Schema Parity</span>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Catalogue Nodes</span>
                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--emerald)' }}>
                  {telemetry.catalogueNodes} / 267
                </span>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Babylon Bridge Specs</span>
                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>
                  {telemetry.bridgedSpecs} specs
                </span>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Renderer Backend</span>
                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--gold)' }}>
                  {telemetry.backend}
                </span>
              </div>
            </div>

            <div className="section-card">
              <div className="section-hdr">
                <span>Scene Node Breakdown</span>
              </div>
              {nodeCounts.map(([type, count]) => (
                <div key={type} className="ctrl-row" style={{ marginBottom: 3 }}>
                  <span className="ctrl-label" style={{ color: NEW41_NODES.has(type) ? 'var(--gold)' : 'var(--text)' }}>
                    {type} {NEW41_NODES.has(type) ? '★' : ''}
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--accent)' }}>{count}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
