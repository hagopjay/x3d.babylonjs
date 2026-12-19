import React, { useState } from 'react';
import { Cpu, Sliders, Wrench, X } from 'lucide-react';
import type { EngineMode, PathMode, SceneTelemetry, StudioPreferences, TransitionCurve } from '../bridge/types';

interface PreferencesModalProps {
  open: boolean;
  prefs: StudioPreferences;
  telemetry: SceneTelemetry;
  onUpdatePrefs: (patch: Partial<StudioPreferences>) => void;
  onSwitchEngineMode: (mode: EngineMode) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  open,
  prefs,
  telemetry,
  onUpdatePrefs,
  onSwitchEngineMode,
  onResetDefaults,
  onClose,
}) => {
  const [tab, setTab] = useState<'engine' | 'camera' | 'diag'>('engine');
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 'min(640px, 94vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-hdr">
          <strong style={{ fontSize: 13 }}>Preferences &amp; Engine Diagnostics</strong>
          <button className="tool-chip" onClick={onClose} style={{ padding: '0 6px' }}>
            <X size={13} />
          </button>
        </div>

        <div className="panel-tabs" style={{ padding: '0 12px' }}>
          <button className={`panel-tab ${tab === 'engine' ? 'active' : ''}`} onClick={() => setTab('engine')}>
            <Cpu size={12} /> Rendering Engine
          </button>
          <button className={`panel-tab ${tab === 'camera' ? 'active' : ''}`} onClick={() => setTab('camera')}>
            <Sliders size={12} /> Camera &amp; Controls
          </button>
          <button className={`panel-tab ${tab === 'diag' ? 'active' : ''}`} onClick={() => setTab('diag')}>
            <Wrench size={12} /> Diagnostics
          </button>
        </div>

        <div className="modal-scroll">
          {tab === 'engine' && (
            <>
              <div className="section-card">
                <div className="section-hdr"><span>Graphics API Backend</span></div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Engine Mode (triggers live re-init)</span>
                  <select
                    className="ctrl-select"
                    value={prefs.engineMode}
                    onChange={(e) => onSwitchEngineMode(e.target.value as EngineMode)}
                  >
                    <option value="auto">Auto (WebGPU with WebGL2 Fallback)</option>
                    <option value="webgpu">Force WebGPU</option>
                    <option value="webgl2">Force WebGL2</option>
                  </select>
                </div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Active Backend</span>
                  <span style={{ fontFamily: 'var(--font-mono)', color: telemetry.backend === 'WebGPU' ? 'var(--emerald)' : 'var(--accent)' }}>
                    {telemetry.backend}
                  </span>
                </div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Adapter / Renderer</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--text-muted)', textAlign: 'right', maxWidth: 320 }}>
                    {telemetry.gpuDescription}
                  </span>
                </div>
              </div>

              <div className="section-card">
                <div className="section-hdr"><span>Resolution &amp; Performance</span></div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Hardware Resolution Scale ({prefs.hardwareScale.toFixed(2)}x)</span>
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.25}
                    value={prefs.hardwareScale}
                    className="ctrl-slider"
                    onChange={(e) => onUpdatePrefs({ hardwareScale: parseFloat(e.target.value) })}
                  />
                </div>
              </div>
            </>
          )}

          {tab === 'camera' && (
            <div className="section-card">
              <div className="section-hdr"><span>Viewpoint Interpolation &amp; Navigation</span></div>
              <div className="ctrl-row">
                <span className="ctrl-label">Transition Curve</span>
                <select
                  className="ctrl-select"
                  value={prefs.camera.curve}
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, curve: e.target.value as TransitionCurve } })
                  }
                >
                  <option value="auto">Auto (NavigationInfo)</option>
                  <option value="smoothstep">Smoothstep</option>
                  <option value="cubic">Cubic Ease-In-Out</option>
                  <option value="quintic">Quintic Ease-In-Out</option>
                  <option value="exponential">Exponential Out</option>
                  <option value="linear">Linear</option>
                  <option value="teleport">Teleport</option>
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
              <div className="ctrl-row">
                <span className="ctrl-label">Transition Duration ({prefs.camera.duration.toFixed(2)}s)</span>
                <input
                  type="range"
                  min={0.1}
                  max={2.5}
                  step={0.05}
                  value={prefs.camera.duration}
                  className="ctrl-slider"
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, duration: parseFloat(e.target.value) } })
                  }
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Orbit Sensitivity ({prefs.camera.orbitSensitivity.toFixed(2)}x)</span>
                <input
                  type="range"
                  min={0.3}
                  max={2.5}
                  step={0.1}
                  value={prefs.camera.orbitSensitivity}
                  className="ctrl-slider"
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, orbitSensitivity: parseFloat(e.target.value) } })
                  }
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Fly Speed ({prefs.camera.flySpeed.toFixed(2)}x)</span>
                <input
                  type="range"
                  min={0.25}
                  max={4}
                  step={0.25}
                  value={prefs.camera.flySpeed}
                  className="ctrl-slider"
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, flySpeed: parseFloat(e.target.value) } })
                  }
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Auto-Orbit Speed ({prefs.camera.autoOrbitSpeed.toFixed(2)} rad/s)</span>
                <input
                  type="range"
                  min={0.05}
                  max={1.5}
                  step={0.05}
                  value={prefs.camera.autoOrbitSpeed}
                  className="ctrl-slider"
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, autoOrbitSpeed: parseFloat(e.target.value) } })
                  }
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Invert Y Orbit</span>
                <input
                  type="checkbox"
                  checked={prefs.camera.invertY}
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, invertY: e.target.checked } })
                  }
                />
              </div>
            </div>
          )}

          {tab === 'diag' && (
            <>
              <div className="section-card">
                <div className="section-hdr"><span>Runtime Telemetry</span></div>
                <div className="ctrl-row"><span className="ctrl-label">Babylon.js Version</span><span style={{ fontFamily: 'var(--font-mono)' }}>9.32.0</span></div>
                <div className="ctrl-row"><span className="ctrl-label">X3DUOM 4.1 Schema Nodes</span><span style={{ fontFamily: 'var(--font-mono)', color: 'var(--emerald)' }}>{telemetry.catalogueNodes} / 267</span></div>
                <div className="ctrl-row"><span className="ctrl-label">Bridged Babylon Specs</span><span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>{telemetry.bridgedSpecs}</span></div>
                <div className="ctrl-row"><span className="ctrl-label">Active Scene Nodes / Routes</span><span style={{ fontFamily: 'var(--font-mono)' }}>{telemetry.nodeCount} nodes · {telemetry.routeCount} routes</span></div>
              </div>
              <div className="section-card">
                <div className="section-hdr"><span>Scene Warnings &amp; Bridge Notes ({telemetry.warnings.length})</span></div>
                {telemetry.warnings.length === 0 ? (
                  <div style={{ color: 'var(--emerald)', fontSize: 11 }}>Zero warnings or unhandled nodes in active scene.</div>
                ) : (
                  telemetry.warnings.map((w, i) => (
                    <div key={i} style={{ fontSize: 11, color: '#fca5a5', marginBottom: 4 }}>• {w}</div>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        <div className="modal-ftr">
          <button className="btn-secondary" onClick={onResetDefaults}>Reset Defaults</button>
          <button className="btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
};
