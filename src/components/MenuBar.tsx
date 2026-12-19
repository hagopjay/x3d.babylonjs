import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Camera,
  Code2,
  Download,
  Eye,
  FolderOpen,
  Grid3X3,
  Layers,
  Move,
  Orbit,
  RotateCcw,
  RotateCw,
  Scale,
  Settings,
  Sparkles,
  Sun,
  Link2,
  LayoutGrid,
  Image as ImageIcon,
  Video,
  Glasses,
  Route,
  Package,
  FileCode2,
  Keyboard,
  Cpu,
  Bug,
  Gauge,
} from 'lucide-react';
import type {
  BabylonAccoutrements,
  EngineMode,
  GizmoMode,
  NavMode,
  SampleScene,
} from '../bridge/types';

interface MenuBarProps {
  samples: SampleScene[];
  activeSampleId: string;
  demos?: Array<{ id: string; title: string; glyph: string; tagline: string }>;
  activeDemoId?: string;
  onOpenDemo?: (id: string) => void;
  showLeft: boolean;
  showRight: boolean;
  showDock: boolean;
  showStatus: boolean;
  navMode: NavMode;
  autoOrbit: boolean;
  isOrtho: boolean;
  acc: BabylonAccoutrements;
  backend: 'WebGPU' | 'WebGL2';
  fps: number;
  onSelectSample: (id: string) => void;
  onOpenFile: () => void;
  onSaveX3D: () => void;
  onOpenSource: () => void;
  onOpenPrefs: () => void;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleDock: () => void;
  onToggleStatus: () => void;
  onFitScene: (dir?: [number, number, number]) => void;
  onResetView: () => void;
  onCaptureViewpoint: () => void;
  onSetNavMode: (m: NavMode) => void;
  onToggleAutoOrbit: () => void;
  onToggleOrtho: () => void;
  onSwitchEngineMode: (mode: EngineMode) => void;
  engineMode: EngineMode;
  inspectorOpen: boolean;
  profiling: boolean;
  onUpdateAcc: (patch: Partial<BabylonAccoutrements>) => void;
  onAction: (action: StudioAction) => void;
  xr: { vr: boolean; ar: boolean };
  recording: boolean;
  touring: boolean;
  dirty: boolean;
}

export type StudioAction =
  | 'open-url' | 'open-zoo' | 'open-folder' | 'shortcuts' | 'notes'
  | 'export-x3d-source' | 'export-x3d-edited' | 'export-x3d-walk' | 'export-x3dj'
  | 'export-glb' | 'export-gltf' | 'export-obj' | 'export-stl' | 'export-usdz' | 'export-3mf'
  | 'shot-1' | 'shot-2' | 'shot-4' | 'record-turntable' | 'record-toggle'
  | 'tour-toggle' | 'xr-vr' | 'xr-ar' | 'copy-link' | 'inspector' | 'profiler';

type MenuKey = 'file' | 'view' | 'nav' | 'babylon' | 'capture' | 'demos' | null;

export const MenuBar: React.FC<MenuBarProps> = ({
  samples,
  activeSampleId,
  demos = [],
  activeDemoId = '',
  onOpenDemo,
  showLeft,
  showRight,
  showDock,
  showStatus,
  navMode,
  autoOrbit,
  isOrtho,
  acc,
  backend,
  fps,
  onSelectSample,
  onOpenFile,
  onSaveX3D,
  onOpenSource,
  onOpenPrefs,
  onToggleLeft,
  onToggleRight,
  onToggleDock,
  onToggleStatus,
  onFitScene,
  onResetView,
  onCaptureViewpoint,
  onSetNavMode,
  onToggleAutoOrbit,
  onToggleOrtho,
  onUpdateAcc,
  onAction,
  xr,
  recording,
  touring,
  dirty,
  onSwitchEngineMode,
  engineMode,
  inspectorOpen,
  profiling,
}) => {
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  const cycleGizmo = () => {
    const order: GizmoMode[] = ['none', 'position', 'rotation', 'scale'];
    const next = order[(order.indexOf(acc.gizmoMode) + 1) % order.length];
    onUpdateAcc({ gizmoMode: next });
  };

  return (
    <header className="menubar" ref={barRef}>
      <div className="menubar-left">
        <div className="brand-pill">
          <Box size={13} className="text-sky-400" />
          <span>x3d.babylonjs</span>
        </div>

        {/* FILE MENU */}
        <div className="menu-trigger">
          <button
            className={`menu-btn ${openMenu === 'file' ? 'active' : ''}`}
            onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
            onMouseEnter={() => openMenu && setOpenMenu('file')}
          >
            File
          </button>
          {openMenu === 'file' && (
            <div className="menu-dropdown">
              <button className="menu-item" onClick={() => { setOpenMenu(null); onOpenFile(); }}>
                <span className="left"><FolderOpen size={13} /> Open file(s)…</span>
                <span className="shortcut">Ctrl+O</span>
              </button>
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('open-folder'); }}>
                <span className="left"><FolderOpen size={13} /> Open folder…</span>
                <span className="shortcut"></span>
              </button>
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('open-url'); }}>
                <span className="left"><Link2 size={13} /> Open URL…</span>
                <span className="shortcut">Ctrl+L</span>
              </button>
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('open-zoo'); }}>
                <span className="left"><LayoutGrid size={13} /> Node Zoo (203 scenes)…</span>
                <span className="shortcut">Z</span>
              </button>
              <div className="menu-sep" />
              <button className="menu-item" onClick={() => { setOpenMenu(null); onSaveX3D(); }}>
                <span className="left"><Download size={13} /> Save X3D{dirty ? ' (edited)' : ''}</span>
                <span className="shortcut">Ctrl+S</span>
              </button>
              <div className="menu-section-title">Export as</div>
              {([
                ['export-x3d-walk', 'X3D from the Babylon scene (walkBabylon)'],
                ['export-x3dj', 'X3D JSON encoding (.x3dj)'],
                ['export-glb', 'glTF binary (.glb)'],
                ['export-gltf', 'glTF (.gltf)'],
                ['export-usdz', 'USDZ (AR Quick Look)'],
                ['export-obj', 'Wavefront OBJ'],
                ['export-stl', 'STL (3D printing)'],
                ['export-3mf', '3MF (3D printing, Babylon serializer)'],
              ] as Array<[StudioAction, string]>).map(([a, label]) => (
                <button key={a} className="menu-item" onClick={() => { setOpenMenu(null); onAction(a); }}>
                  <span className="left"><Package size={13} /> {label}</span>
                </button>
              ))}
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('copy-link'); }}>
                <span className="left"><Link2 size={13} /> Copy link to this scene</span>
              </button>
              <button className="menu-item" onClick={() => { setOpenMenu(null); onOpenSource(); }}>
                <span className="left"><Code2 size={13} /> X3D Source &amp; Writer 4.1…</span>
                <span className="shortcut">Ctrl+U</span>
              </button>
              <div className="menu-sep" />
              <div className="menu-section-title">Sample Library</div>
              {samples.map((s) => (
                <button
                  key={s.id}
                  className="menu-item"
                  onClick={() => { setOpenMenu(null); onSelectSample(s.id); }}
                >
                  <span className="left">
                    <span style={{ color: activeSampleId === s.id ? 'var(--accent)' : 'var(--text-dim)' }}>●</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</span>
                  </span>
                  <span className={s.x3dVersion === '4.1' ? 'badge-41' : 'shortcut'}>{s.x3dVersion}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* VIEW MENU */}
        <div className="menu-trigger">
          <button
            className={`menu-btn ${openMenu === 'view' ? 'active' : ''}`}
            onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
            onMouseEnter={() => openMenu && setOpenMenu('view')}
          >
            View
          </button>
          {openMenu === 'view' && (
            <div className="menu-dropdown">
              <button className="menu-item" onClick={() => { onToggleLeft(); setOpenMenu(null); }}>
                <span className="left"><Layers size={13} /> Scene Explorer</span>
                <span className="shortcut">{showLeft ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onToggleRight(); setOpenMenu(null); }}>
                <span className="left"><Sparkles size={13} /> Inspector &amp; Studio</span>
                <span className="shortcut">{showRight ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onToggleDock(); setOpenMenu(null); }}>
                <span className="left"><Camera size={13} /> Viewpoint Dock</span>
                <span className="shortcut">{showDock ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onToggleStatus(); setOpenMenu(null); }}>
                <span className="left"><Eye size={13} /> Telemetry Pill</span>
                <span className="shortcut">{showStatus ? 'On' : 'Off'}</span>
              </button>
              <div className="menu-sep" />
              <button className="menu-item" onClick={() => { onFitScene(); setOpenMenu(null); }}>
                <span className="left">Fit Scene to Viewport</span>
                <span className="shortcut">F</span>
              </button>
              <button className="menu-item" onClick={() => { onResetView(); setOpenMenu(null); }}>
                <span className="left"><RotateCcw size={13} /> Reset Initial Viewpoint</span>
                <span className="shortcut">R</span>
              </button>
              <button className="menu-item" onClick={() => { onToggleOrtho(); setOpenMenu(null); }}>
                <span className="left">Toggle Orthographic</span>
                <span className="shortcut">5</span>
              </button>
              <div className="menu-sep" />
              <div className="menu-section-title">Axis Snap</div>
              <button className="menu-item" onClick={() => { onFitScene([0.55, -0.45, -0.7]); setOpenMenu(null); }}>
                <span className="left">Isometric 3/4</span>
                <span className="shortcut">0</span>
              </button>
              <button className="menu-item" onClick={() => { onFitScene([-1, 0, 0]); setOpenMenu(null); }}>
                <span className="left">+X Right Profile</span>
              </button>
              <button className="menu-item" onClick={() => { onFitScene([0, -1, 0]); setOpenMenu(null); }}>
                <span className="left">+Y Top Plan</span>
              </button>
              <button className="menu-item" onClick={() => { onFitScene([0, 0, -1]); setOpenMenu(null); }}>
                <span className="left">+Z Front Elevation</span>
              </button>
            </div>
          )}
        </div>

        {/* NAVIGATION MENU */}
        <div className="menu-trigger">
          <button
            className={`menu-btn ${openMenu === 'nav' ? 'active' : ''}`}
            onClick={() => setOpenMenu(openMenu === 'nav' ? null : 'nav')}
            onMouseEnter={() => openMenu && setOpenMenu('nav')}
          >
            Navigation
          </button>
          {openMenu === 'nav' && (
            <div className="menu-dropdown">
              <button className="menu-item" onClick={() => { onSetNavMode('examine'); setOpenMenu(null); }}>
                <span className="left">Examine (Orbit / Pan / Zoom)</span>
                <span className="shortcut">{navMode === 'examine' ? '●' : ''}</span>
              </button>
              <button className="menu-item" onClick={() => { onSetNavMode('fly'); setOpenMenu(null); }}>
                <span className="left">Fly (WASD / QE + Drag Look)</span>
                <span className="shortcut">{navMode === 'fly' ? '●' : ''}</span>
              </button>
              <button className="menu-item" onClick={() => { onSetNavMode('turntable'); setOpenMenu(null); }}>
                <span className="left">Turntable (Level Y Orbit)</span>
                <span className="shortcut">{navMode === 'turntable' ? '●' : ''}</span>
              </button>
              <div className="menu-sep" />
              <button className="menu-item" onClick={() => { onToggleAutoOrbit(); setOpenMenu(null); }}>
                <span className="left"><Orbit size={13} /> Auto-Orbit Turntable</span>
                <span className="shortcut">{autoOrbit ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onCaptureViewpoint(); setOpenMenu(null); }}>
                <span className="left"><Camera size={13} /> Capture Current Viewpoint</span>
                <span className="shortcut">C</span>
              </button>
            </div>
          )}
        </div>

        {/* BABYLON MENU */}
        <div className="menu-trigger">
          <button
            className={`menu-btn ${openMenu === 'babylon' ? 'active' : ''}`}
            onClick={() => setOpenMenu(openMenu === 'babylon' ? null : 'babylon')}
            onMouseEnter={() => openMenu && setOpenMenu('babylon')}
          >
            Babylon
          </button>
          {openMenu === 'babylon' && (
            <div className="menu-dropdown" style={{ minWidth: 290 }}>
              <div className="menu-section-title">Rendering backend</div>
              {([['auto', 'Auto (WebGPU, else WebGL2)'], ['webgpu', 'WebGPU'], ['webgl2', 'WebGL2']] as Array<[EngineMode, string]>).map(([m, l]) => (
                <button key={m} className="menu-item" onClick={() => { setOpenMenu(null); onSwitchEngineMode(m); }}>
                  <span className="left"><Cpu size={13} /> {l}</span>
                  <span className="shortcut">{engineMode === m ? '●' : ''}{engineMode === m && backend ? ' ' + backend : ''}</span>
                </button>
              ))}
              <div className="menu-sep" />
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('inspector'); }}>
                <span className="left"><Bug size={13} /> Babylon Inspector</span>
                <span className="shortcut">{inspectorOpen ? 'On' : 'F12'}</span>
              </button>
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('profiler'); }}>
                <span className="left"><Gauge size={13} /> Profiler (GPU time, draw calls)</span>
                <span className="shortcut">{profiling ? 'On' : 'Off'}</span>
              </button>
              <div className="menu-sep" />
              <button className="menu-item" onClick={() => { onUpdateAcc({ showGrid: !acc.showGrid }); setOpenMenu(null); }}>
                <span className="left"><Grid3X3 size={13} /> Reference Ground Grid</span>
                <span className="shortcut">{acc.showGrid ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onUpdateAcc({ wireframe: !acc.wireframe }); setOpenMenu(null); }}>
                <span className="left">Wireframe Overlay</span>
                <span className="shortcut">{acc.wireframe ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onUpdateAcc({ clayMode: !acc.clayMode }); setOpenMenu(null); }}>
                <span className="left">Clay Matte Inspection</span>
                <span className="shortcut">{acc.clayMode ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onUpdateAcc({ boundingBoxes: !acc.boundingBoxes }); setOpenMenu(null); }}>
                <span className="left">Bounding Boxes</span>
                <span className="shortcut">{acc.boundingBoxes ? 'On' : 'Off'}</span>
              </button>
              <div className="menu-sep" />
              <button className="menu-item" onClick={() => { onUpdateAcc({ shadows: !acc.shadows }); setOpenMenu(null); }}>
                <span className="left"><Sun size={13} /> Real-time Shadows</span>
                <span className="shortcut">{acc.shadows ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onUpdateAcc({ bloom: !acc.bloom }); setOpenMenu(null); }}>
                <span className="left"><Sparkles size={13} /> Bloom Post-FX</span>
                <span className="shortcut">{acc.bloom ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onUpdateAcc({ ao: !acc.ao }); setOpenMenu(null); }}>
                <span className="left"><Layers size={13} /> Ambient Occlusion (SSAO2)</span>
                <span className="shortcut">{acc.ao ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onUpdateAcc({ dof: !acc.dof }); setOpenMenu(null); }}>
                <span className="left"><Eye size={13} /> Depth of Field</span>
                <span className="shortcut">{acc.dof ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onUpdateAcc({ outline: !acc.outline }); setOpenMenu(null); }}>
                <span className="left">Selection Outline</span>
                <span className="shortcut">{acc.outline ? 'On' : 'Off'}</span>
              </button>
              <button className="menu-item" onClick={() => { onUpdateAcc({ glow: !acc.glow }); setOpenMenu(null); }}>
                <span className="left"><Sparkles size={13} /> Emissive Glow (GlowLayer)</span>
                <span className="shortcut">{acc.glow ? 'On' : 'Off'}</span>
              </button>
              <div className="menu-sep" />
              <div className="menu-section-title">Transform Gizmo</div>
              {(['none', 'position', 'rotation', 'scale'] as GizmoMode[]).map((gm) => (
                <button key={gm} className="menu-item" onClick={() => { onUpdateAcc({ gizmoMode: gm }); setOpenMenu(null); }}>
                  <span className="left" style={{ textTransform: 'capitalize' }}>{gm === 'none' ? 'Off' : gm + ' Gizmo'}</span>
                  <span className="shortcut">{acc.gizmoMode === gm ? '●' : ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* DEMOS MENU */}
        <div className="menu-trigger">
          <button
            className={`menu-btn ${openMenu === 'demos' ? 'active' : ''}`}
            onClick={() => setOpenMenu(openMenu === 'demos' ? null : 'demos')}
            onMouseEnter={() => openMenu && setOpenMenu('demos')}
          >
            Demos
          </button>
          {openMenu === 'demos' && (
            <div className="menu-dropdown" style={{ minWidth: 320 }}>
              <div className="menu-section-title">Interactive demos</div>
              {demos.map((d) => (
                <button key={d.id} className="menu-item" onClick={() => { setOpenMenu(null); onOpenDemo?.(d.id); }}>
                  <span className="left"><b style={{ width: 18, display: 'inline-block' }}>{d.glyph}</b> {d.title} <small style={{ opacity: 0.55, marginLeft: 6 }}>{d.tagline}</small></span>
                  <span className="shortcut">{activeDemoId === d.id ? '●' : ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* CAPTURE & EXPLORE MENU */}
        <div className="menu-trigger">
          <button
            className={`menu-btn ${openMenu === 'capture' ? 'active' : ''}`}
            onClick={() => setOpenMenu(openMenu === 'capture' ? null : 'capture')}
            onMouseEnter={() => openMenu && setOpenMenu('capture')}
          >
            Capture
          </button>
          {openMenu === 'capture' && (
            <div className="menu-dropdown">
              <div className="menu-section-title">Screenshot (PNG)</div>
              {([['shot-1', '1x'], ['shot-2', '2x'], ['shot-4', '4x poster']] as Array<[StudioAction, string]>).map(([a, l]) => (
                <button key={a} className="menu-item" onClick={() => { setOpenMenu(null); onAction(a); }}>
                  <span className="left"><ImageIcon size={13} /> Screenshot {l}</span>
                  <span className="shortcut">{a === 'shot-1' ? 'P' : ''}</span>
                </button>
              ))}
              <div className="menu-section-title">Video (WebM)</div>
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('record-turntable'); }}>
                <span className="left"><Video size={13} /> Record 8 s turntable</span>
              </button>
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('record-toggle'); }}>
                <span className="left"><Video size={13} /> {recording ? 'Stop recording' : 'Start recording'}</span>
                <span className="shortcut">{recording ? '● REC' : ''}</span>
              </button>
              <div className="menu-sep" />
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('tour-toggle'); }}>
                <span className="left"><Route size={13} /> Viewpoint tour</span>
                <span className="shortcut">{touring ? 'On' : 'T'}</span>
              </button>
              <button className="menu-item" disabled={!xr.vr} onClick={() => { setOpenMenu(null); onAction('xr-vr'); }}>
                <span className="left"><Glasses size={13} /> Enter VR {xr.vr ? '' : '(no headset)'}</span>
              </button>
              <button className="menu-item" disabled={!xr.ar} onClick={() => { setOpenMenu(null); onAction('xr-ar'); }}>
                <span className="left"><Glasses size={13} /> Enter AR {xr.ar ? '' : '(not available)'}</span>
              </button>
              <div className="menu-sep" />
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('notes'); }}>
                <span className="left"><FileCode2 size={13} /> Scene notes &amp; fidelity report</span>
              </button>
              <button className="menu-item" onClick={() => { setOpenMenu(null); onAction('shortcuts'); }}>
                <span className="left"><Keyboard size={13} /> Keyboard shortcuts</span>
                <span className="shortcut">?</span>
              </button>
            </div>
          )}
        </div>

        <button className="menu-btn" onClick={onOpenPrefs}>
          <Settings size={12} /> Preferences
        </button>
      </div>

      <div className="menubar-right">
        <button
          className={`tool-chip ${acc.gizmoMode !== 'none' ? 'active' : ''}`}
          title="Cycle Transform Gizmo (Off / Move / Rotate / Scale)"
          onClick={cycleGizmo}
        >
          {acc.gizmoMode === 'rotation' ? <RotateCw size={12} /> : acc.gizmoMode === 'scale' ? <Scale size={12} /> : <Move size={12} />}
          <span>{acc.gizmoMode === 'none' ? 'Gizmo' : acc.gizmoMode}</span>
        </button>

        <button
          className={`tool-chip ${acc.showGrid ? 'active' : ''}`}
          title="Toggle Reference Grid (G)"
          onClick={() => onUpdateAcc({ showGrid: !acc.showGrid })}
        >
          <Grid3X3 size={12} /> Grid
        </button>

        <button
          className={`tool-chip ${acc.wireframe ? 'active' : ''}`}
          title="Toggle Wireframe (W)"
          onClick={() => onUpdateAcc({ wireframe: !acc.wireframe })}
        >
          Wire
        </button>

        <button
          className={`tool-chip ${isOrtho ? 'gold active' : ''}`}
          title="Toggle Orthographic / Perspective (5)"
          onClick={onToggleOrtho}
        >
          {isOrtho ? 'Ortho' : 'Persp'}
        </button>

        <button className="tool-chip" title="Open X3D Source & Writer" onClick={onOpenSource}>
          <Code2 size={12} /> XML
        </button>

        <button className="tool-chip" title="Node Zoo: one scene for every X3D node (Z)" onClick={() => onAction('open-zoo')}>
          <LayoutGrid size={12} /> Zoo
        </button>

        <button className="tool-chip" title="Screenshot (P)" onClick={() => onAction('shot-1')}>
          <ImageIcon size={12} />
        </button>

        <button className={`tool-chip ${recording ? 'gold active' : ''}`} title={recording ? 'Stop recording' : 'Record video'} onClick={() => onAction('record-toggle')}>
          <Video size={12} /> {recording ? 'REC' : ''}
        </button>

        <button className="tool-chip" title="Save X3D (Ctrl+S)" onClick={onSaveX3D}>
          <Download size={12} /> Save{dirty ? '*' : ''}
        </button>

        <div className="backend-badge" title="Active Rendering Backend & Frame Rate">
          <span
            className="backend-dot"
            style={{ background: backend === 'WebGPU' ? 'var(--emerald)' : 'var(--accent)' }}
          />
          <span>{backend}</span>
          <span style={{ color: 'var(--text-dim)' }}>|</span>
          <span>{fps} fps</span>
        </div>
      </div>
    </header>
  );
};
