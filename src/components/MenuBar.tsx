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
} from 'lucide-react';
import type {
  BabylonAccoutrements,
  GizmoMode,
  NavMode,
  SampleScene,
} from '../bridge/types';

interface MenuBarProps {
  samples: SampleScene[];
  activeSampleId: string;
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
  onUpdateAcc: (patch: Partial<BabylonAccoutrements>) => void;
}

type MenuKey = 'file' | 'view' | 'nav' | 'babylon' | null;

export const MenuBar: React.FC<MenuBarProps> = ({
  samples,
  activeSampleId,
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
          <span>X3D 4.1 · BABYLON</span>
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
                <span className="left"><FolderOpen size={13} /> Open .x3d / .x3dz…</span>
                <span className="shortcut">Ctrl+O</span>
              </button>
              <button className="menu-item" onClick={() => { setOpenMenu(null); onSaveX3D(); }}>
                <span className="left"><Download size={13} /> Export Canonical X3D…</span>
                <span className="shortcut">Ctrl+S</span>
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
            <div className="menu-dropdown">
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

        <button className="tool-chip" title="Export X3D 4.0 / 4.1 File" onClick={onSaveX3D}>
          <Download size={12} /> Save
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
