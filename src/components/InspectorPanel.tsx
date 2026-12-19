import React, { useMemo, useState } from 'react';
import { Sliders, Sparkles } from 'lucide-react';
import { getEngineGlobals } from '../bridge/engineLoader';
import type {
  EnvPreset,
  GizmoMode,
  PathMode,
  StudioPreferences,
  BabylonAccoutrements,
  ToneMode,
  TransitionCurve,
  X3DNodeRecord,
} from '../bridge/types';

interface InspectorPanelProps {
  selectedNode: X3DNodeRecord | null;
  isOrtho: boolean;
  camFov: number;
  acc: BabylonAccoutrements;
  prefs: StudioPreferences;
  nodeTick: number;
  onUpdateNodeField: (node: X3DNodeRecord, field: string, value: any) => void;
  onRenameDef: (node: X3DNodeRecord, nextDef: string) => void;
  onBindViewpointNode: (node: X3DNodeRecord) => void;
  onToggleOrtho: () => void;
  onSetCamFov: (fovRad: number) => void;
  onUpdateAcc: (patch: Partial<BabylonAccoutrements>) => void;
  onUpdatePrefs: (patch: Partial<StudioPreferences>) => void;
}

function rgbToHex(rgb: number[]): string {
  const c = (x: number) =>
    Math.min(255, Math.max(0, Math.round((x || 0) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${c(rgb[0])}${c(rgb[1])}${c(rgb[2])}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  selectedNode,
  isOrtho,
  camFov,
  acc,
  prefs,
  nodeTick,
  onUpdateNodeField,
  onRenameDef,
  onBindViewpointNode,
  onToggleOrtho,
  onSetCamFov,
  onUpdateAcc,
  onUpdatePrefs,
}) => {
  const [tab, setTab] = useState<'node' | 'studio'>('studio');

  const fieldEntries = useMemo(() => {
    if (!selectedNode) return [];
    const { R, CAT } = getEngineGlobals();
    const defs = R?.DEFS?.[selectedNode.type] || {};
    const catFields = CAT?.nodes?.[selectedNode.type]?.fields || {};
    const keys = new Set([...Object.keys(defs), ...Object.keys(selectedNode.f || {})]);
    const list: Array<{ name: string; type: string; access: string; val: any }> = [];
    for (const k of keys) {
      if (k === 'metadata' || k === 'IS') continue;
      const d = defs[k];
      const cf = catFields[k];
      const type = (d && d[0]) || (cf && (cf.type || cf[0])) || 'SFString';
      const access = (d && d[1]) || (cf && (cf.accessType || cf[1])) || 'io';
      if (type === 'SFNode' || type === 'MFNode') continue;
      if (access === 'out' || access === 'outputOnly') continue;
      list.push({ name: k, type, access, val: selectedNode.f?.[k] });
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [selectedNode, nodeTick]);

  const renderFieldControl = (node: X3DNodeRecord, f: { name: string; type: string; val: any }) => {
    const v = f.val;
    if (f.type === 'SFBool') {
      return (
        <input
          type="checkbox"
          checked={!!v}
          onChange={(e) => onUpdateNodeField(node, f.name, e.target.checked)}
        />
      );
    }
    if (f.type === 'SFColor' && Array.isArray(v)) {
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="color"
            value={rgbToHex(v)}
            onChange={(e) => onUpdateNodeField(node, f.name, hexToRgb(e.target.value))}
            style={{ width: 26, height: 20, padding: 0, border: '1px solid var(--border)', background: 'none' }}
          />
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-dim)' }}>
            {v.map((x: number) => Number(x).toFixed(2)).join(' ')}
          </span>
        </div>
      );
    }
    if (f.type === 'SFFloat' || f.type === 'SFDouble' || f.type === 'SFTime' || f.type === 'SFInt32') {
      const step = f.type === 'SFInt32' ? 1 : 0.05;
      return (
        <input
          type="number"
          step={step}
          className="ctrl-input"
          style={{ width: 92 }}
          value={Number.isFinite(Number(v)) ? Number(v) : 0}
          onChange={(e) =>
            onUpdateNodeField(
              node,
              f.name,
              f.type === 'SFInt32' ? parseInt(e.target.value, 10) || 0 : parseFloat(e.target.value) || 0,
            )
          }
        />
      );
    }
    if ((f.type === 'SFVec2f' || f.type === 'SFVec3f' || f.type === 'SFRotation') && Array.isArray(v)) {
      return (
        <div className="vec-grid" style={{ gridTemplateColumns: `repeat(${v.length}, minmax(0, 1fr))`, width: 158 }}>
          {v.map((num: number, idx: number) => (
            <input
              key={idx}
              type="number"
              step={0.05}
              className="ctrl-input"
              style={{ width: '100%', padding: '2px 4px', fontSize: 10 }}
              value={Number.isFinite(num) ? Number(num.toFixed(3)) : 0}
              onChange={(e) => {
                const copy = v.slice();
                copy[idx] = parseFloat(e.target.value) || 0;
                onUpdateNodeField(node, f.name, copy);
              }}
            />
          ))}
        </div>
      );
    }
    if (f.type === 'SFString') {
      return (
        <input
          type="text"
          className="ctrl-input"
          style={{ width: 135 }}
          value={v == null ? '' : String(v)}
          onChange={(e) => onUpdateNodeField(node, f.name, e.target.value)}
        />
      );
    }
    if (f.type === 'MFString' && Array.isArray(v) && v.length <= 6) {
      return (
        <input
          type="text"
          className="ctrl-input"
          style={{ width: 145 }}
          title="Pipe-separated (|) strings for MFString"
          value={v.join(' | ')}
          onChange={(e) =>
            onUpdateNodeField(
              node,
              f.name,
              e.target.value.split('|').map((s) => s.trim()).filter((_, i, a) => a.length === 1 || a[i].length > 0),
            )
          }
        />
      );
    }
    if (ArrayBuffer.isView(v) || Array.isArray(v)) {
      const len = (v as any).length || 0;
      const preview = len <= 6 ? Array.from(v as any).map((x) => (typeof x === 'number' ? Number(x).toFixed(2) : String(x))).join(', ') : `[${len} items]`;
      return (
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-dim)', maxWidth: 145, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {preview}
        </span>
      );
    }
    return <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-dim)' }}>{String(v ?? 'null')}</span>;
  };

  return (
    <aside className="side-panel right">
      <div className="panel-tabs">
        <button className={`panel-tab ${tab === 'studio' ? 'active' : ''}`} onClick={() => setTab('studio')}>
          <Sparkles size={12} /> Babylon Studio
        </button>
        <button className={`panel-tab ${tab === 'node' ? 'active' : ''}`} onClick={() => setTab('node')}>
          <Sliders size={12} /> X3D Node {selectedNode ? `(${selectedNode.type})` : ''}
        </button>
      </div>

      <div className="panel-scroll">
        {tab === 'node' && (
          <>
            {!selectedNode ? (
              <div className="section-card" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 16 }}>
                Click any node in the Scene Explorer or pick a 3D mesh in the viewport to inspect and live-edit its X3D fields &amp; metadata.
              </div>
            ) : (
              <>
                <div className="section-card">
                  <div className="section-hdr">
                    <span>&lt;{selectedNode.type}&gt;</span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-dim)' }}>#{selectedNode.id}</span>
                  </div>
                  <div className="ctrl-row" style={{ marginTop: 4 }}>
                    <span className="ctrl-label">DEF Name</span>
                    <input
                      type="text"
                      className="ctrl-input"
                      style={{ width: 145 }}
                      placeholder="(anonymous)"
                      value={selectedNode.def || ''}
                      onChange={(e) => onRenameDef(selectedNode, e.target.value)}
                    />
                  </div>
                  {(selectedNode.type === 'Viewpoint' || selectedNode.type === 'OrthoViewpoint' || selectedNode.type === 'GeoViewpoint') && (
                    <button
                      className="btn-primary"
                      style={{ width: '100%', marginTop: 6 }}
                      onClick={() => onBindViewpointNode(selectedNode)}
                    >
                      Fly Camera to Viewpoint
                    </button>
                  )}
                  {selectedNode.type === 'HAnimPose' && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <button className="btn-primary" style={{ flex: 1 }} onClick={() => onUpdateNodeField(selectedNode, 'commencePose', true)}>
                        Commence Pose
                      </button>
                      <button className="btn-secondary" style={{ flex: 1 }} onClick={() => onUpdateNodeField(selectedNode, 'resetAllJoints', true)}>
                        Reset Joints
                      </button>
                    </div>
                  )}
                </div>

                <div className="section-card">
                  <div className="section-hdr"><span>Live Fields ({fieldEntries.length})</span></div>
                  {fieldEntries.map((f) => (
                    <div key={f.name} className="ctrl-row" style={{ minHeight: 24 }}>
                      <span className="ctrl-label" title={`${f.name}: ${f.type}`}>{f.name}</span>
                      {renderFieldControl(selectedNode, f)}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {tab === 'studio' && (
          <>
            {/* Camera & Projection */}
            <div className="section-card">
              <div className="section-hdr"><span>Camera &amp; Transition</span></div>
              <div className="ctrl-row">
                <span className="ctrl-label">Projection</span>
                <button className={`tool-chip ${isOrtho ? 'gold active' : ''}`} onClick={onToggleOrtho}>
                  {isOrtho ? 'Orthographic' : 'Perspective'}
                </button>
              </div>
              {!isOrtho && (
                <div className="ctrl-row">
                  <span className="ctrl-label">FOV ({((camFov * 180) / Math.PI).toFixed(0)}°)</span>
                  <input
                    type="range"
                    min={0.35}
                    max={1.9}
                    step={0.01}
                    value={camFov}
                    className="ctrl-slider"
                    onChange={(e) => onSetCamFov(parseFloat(e.target.value))}
                  />
                </div>
              )}
              <div className="ctrl-row">
                <span className="ctrl-label">Curve</span>
                <select
                  className="ctrl-select"
                  value={prefs.camera.curve}
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, curve: e.target.value as TransitionCurve } })
                  }
                >
                  <option value="auto">Auto (X3D NavigationInfo)</option>
                  <option value="smoothstep">Smoothstep</option>
                  <option value="cubic">Ease-In-Out Cubic</option>
                  <option value="quintic">Ease-In-Out Quintic</option>
                  <option value="exponential">Exponential Out</option>
                  <option value="linear">Linear</option>
                  <option value="teleport">Teleport (Cut)</option>
                </select>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Path Mode</span>
                <select
                  className="ctrl-select"
                  value={prefs.camera.pathMode}
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, pathMode: e.target.value as PathMode } })
                  }
                >
                  <option value="spherical">Spherical Arc</option>
                  <option value="cartesian">Cartesian Linear</option>
                </select>
              </div>
            </div>

            {/* Post-FX & Tone Mapping */}
            <div className="section-card">
              <div className="section-hdr"><span>Tone Mapping &amp; Post-FX</span></div>
              <div className="ctrl-row">
                <span className="ctrl-label">Tone Mapper</span>
                <select
                  className="ctrl-select"
                  value={acc.tone}
                  onChange={(e) => onUpdateAcc({ tone: e.target.value as ToneMode })}
                >
                  <option value="neutral">KHR PBR Neutral</option>
                  <option value="aces">ACES Filmic</option>
                  <option value="standard">Standard</option>
                  <option value="none">None (Raw Linear)</option>
                </select>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Exposure ({acc.exposure.toFixed(2)})</span>
                <input
                  type="range"
                  min={0.25}
                  max={2.6}
                  step={0.05}
                  value={acc.exposure}
                  className="ctrl-slider"
                  onChange={(e) => onUpdateAcc({ exposure: parseFloat(e.target.value) })}
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Contrast ({acc.contrast.toFixed(2)})</span>
                <input
                  type="range"
                  min={0.6}
                  max={1.8}
                  step={0.05}
                  value={acc.contrast}
                  className="ctrl-slider"
                  onChange={(e) => onUpdateAcc({ contrast: parseFloat(e.target.value) })}
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">MSAA / FXAA</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <select
                    className="ctrl-select"
                    value={acc.msaaSamples}
                    onChange={(e) => onUpdateAcc({ msaaSamples: parseInt(e.target.value, 10) })}
                  >
                    <option value={1}>1x</option>
                    <option value={2}>2x</option>
                    <option value={4}>4x</option>
                  </select>
                  <button className={`tool-chip ${acc.fxaa ? 'active' : ''}`} onClick={() => onUpdateAcc({ fxaa: !acc.fxaa })}>
                    FXAA
                  </button>
                </div>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Bloom</span>
                <input type="checkbox" checked={acc.bloom} onChange={(e) => onUpdateAcc({ bloom: e.target.checked })} />
              </div>
              {acc.bloom && (
                <>
                  <div className="ctrl-row">
                    <span className="ctrl-label">Bloom Thresh ({acc.bloomThreshold.toFixed(2)})</span>
                    <input
                      type="range"
                      min={0.2}
                      max={1.5}
                      step={0.02}
                      value={acc.bloomThreshold}
                      className="ctrl-slider"
                      onChange={(e) => onUpdateAcc({ bloomThreshold: parseFloat(e.target.value) })}
                    />
                  </div>
                  <div className="ctrl-row">
                    <span className="ctrl-label">Bloom Weight ({acc.bloomWeight.toFixed(2)})</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={acc.bloomWeight}
                      className="ctrl-slider"
                      onChange={(e) => onUpdateAcc({ bloomWeight: parseFloat(e.target.value) })}
                    />
                  </div>
                </>
              )}
              <div className="ctrl-row">
                <span className="ctrl-label">Vignette / Grain / Sharpen</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button className={`tool-chip ${acc.vignette ? 'active' : ''}`} style={{ padding: '0 6px' }} onClick={() => onUpdateAcc({ vignette: !acc.vignette })}>Vig</button>
                  <button className={`tool-chip ${acc.grain ? 'active' : ''}`} style={{ padding: '0 6px' }} onClick={() => onUpdateAcc({ grain: !acc.grain })}>Grn</button>
                  <button className={`tool-chip ${acc.sharpen ? 'active' : ''}`} style={{ padding: '0 6px' }} onClick={() => onUpdateAcc({ sharpen: !acc.sharpen })}>Shp</button>
                </div>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">AO / Outline / Glow</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button className={`tool-chip ${acc.ao ? 'active' : ''}`} style={{ padding: '0 6px' }} title="Screen-space ambient occlusion (SSAO2)" onClick={() => onUpdateAcc({ ao: !acc.ao })}>AO</button>
                  <button className={`tool-chip ${acc.outline ? 'active' : ''}`} style={{ padding: '0 6px' }} title="Outline the selected node" onClick={() => onUpdateAcc({ outline: !acc.outline })}>Out</button>
                  <button className={`tool-chip ${acc.glow ? 'active' : ''}`} style={{ padding: '0 6px' }} title="Emissive glow (Babylon GlowLayer)" onClick={() => onUpdateAcc({ glow: !acc.glow })}>Glow</button>
                </div>
              </div>
              {acc.ao && (
                <div className="ctrl-row">
                  <span className="ctrl-label">AO Strength ({acc.aoIntensity.toFixed(2)})</span>
                  <input type="range" min={0} max={2} step={0.05} value={acc.aoIntensity} className="ctrl-slider" onChange={(e) => onUpdateAcc({ aoIntensity: parseFloat(e.target.value) })} />
                </div>
              )}
              <div className="ctrl-row">
                <span className="ctrl-label">Depth of Field</span>
                <input type="checkbox" checked={acc.dof} onChange={(e) => onUpdateAcc({ dof: e.target.checked })} />
              </div>
              {acc.dof && (
                <>
                  <div className="ctrl-row">
                    <span className="ctrl-label">Aperture ({acc.dofAperture.toFixed(1)})</span>
                    <input type="range" min={0.2} max={10} step={0.1} value={acc.dofAperture} className="ctrl-slider" onChange={(e) => onUpdateAcc({ dofAperture: parseFloat(e.target.value) })} />
                  </div>
                  <div className="ctrl-row">
                    <span className="ctrl-label">Focus ({acc.dofFocus > 0 ? acc.dofFocus.toFixed(1) + ' m' : 'orbit centre'})</span>
                    <input type="range" min={0} max={60} step={0.25} value={acc.dofFocus} className="ctrl-slider" onChange={(e) => onUpdateAcc({ dofFocus: parseFloat(e.target.value) })} />
                  </div>
                </>
              )}
            </div>

            {/* Environment IBL & Lighting */}
            <div className="section-card">
              <div className="section-hdr"><span>Environment IBL &amp; Lighting</span></div>
              <div className="ctrl-row">
                <span className="ctrl-label">IBL Studio</span>
                <select
                  className="ctrl-select"
                  value={acc.envPreset}
                  onChange={(e) => onUpdateAcc({ envPreset: e.target.value as EnvPreset })}
                >
                  <option value="studio">Softbox Studio</option>
                  <option value="observatory">Observatory Cool</option>
                  <option value="warm-hall">Warm Hall</option>
                  <option value="neutral-grey">Neutral Engineering</option>
                  <option value="authored">Scene Authored Only</option>
                  <option value="none">Off</option>
                </select>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Env Power ({acc.envIntensity.toFixed(2)})</span>
                <input
                  type="range"
                  min={0}
                  max={2.4}
                  step={0.05}
                  value={acc.envIntensity}
                  className="ctrl-slider"
                  onChange={(e) => onUpdateAcc({ envIntensity: parseFloat(e.target.value) })}
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Headlight</span>
                <select
                  className="ctrl-select"
                  value={acc.headlight}
                  onChange={(e) => onUpdateAcc({ headlight: e.target.value as any })}
                >
                  <option value="auto">Auto (NavigationInfo)</option>
                  <option value="on">Force On</option>
                  <option value="off">Force Off</option>
                </select>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Shadows</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input type="checkbox" checked={acc.shadows} onChange={(e) => onUpdateAcc({ shadows: e.target.checked })} />
                  {acc.shadows && (
                    <select
                      className="ctrl-select"
                      value={acc.shadowResolution}
                      onChange={(e) => onUpdateAcc({ shadowResolution: parseInt(e.target.value, 10) })}
                    >
                      <option value={512}>512px</option>
                      <option value={1024}>1024px</option>
                      <option value={2048}>2048px</option>
                    </select>
                  )}
                </div>
              </div>
            </div>

            {/* Viewport Aids & Transform Gizmos */}
            <div className="section-card">
              <div className="section-hdr"><span>Viewport Aids &amp; Gizmo</span></div>
              <div className="ctrl-row">
                <span className="ctrl-label">Transform Gizmo</span>
                <select
                  className="ctrl-select"
                  value={acc.gizmoMode}
                  onChange={(e) => onUpdateAcc({ gizmoMode: e.target.value as GizmoMode })}
                >
                  <option value="none">Off</option>
                  <option value="position">Move (Translate)</option>
                  <option value="rotation">Rotate</option>
                  <option value="scale">Scale</option>
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, marginTop: 6 }}>
                <button className={`tool-chip ${acc.showGrid ? 'active' : ''}`} onClick={() => onUpdateAcc({ showGrid: !acc.showGrid })}>
                  Ground Grid
                </button>
                <button className={`tool-chip ${acc.wireframe ? 'active' : ''}`} onClick={() => onUpdateAcc({ wireframe: !acc.wireframe })}>
                  Wireframe
                </button>
                <button className={`tool-chip ${acc.clayMode ? 'active' : ''}`} onClick={() => onUpdateAcc({ clayMode: !acc.clayMode })}>
                  Clay Matte
                </button>
                <button className={`tool-chip ${acc.boundingBoxes ? 'active' : ''}`} onClick={() => onUpdateAcc({ boundingBoxes: !acc.boundingBoxes })}>
                  Bounding Boxes
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
