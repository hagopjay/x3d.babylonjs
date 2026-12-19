import React from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Maximize2,
  Orbit,
  Plus,
} from 'lucide-react';
import type { NavMode, ViewpointInfo } from '../bridge/types';

interface ViewpointDockProps {
  viewpoints: ViewpointInfo[];
  navMode: NavMode;
  autoOrbit: boolean;
  onBindViewpoint: (vp: ViewpointInfo) => void;
  onCycleViewpoint: (delta: number) => void;
  onCaptureViewpoint: () => void;
  onFitScene: (dir?: [number, number, number]) => void;
  onSetNavMode: (mode: NavMode) => void;
  onToggleAutoOrbit: () => void;
}

export const ViewpointDock: React.FC<ViewpointDockProps> = ({
  viewpoints,
  navMode,
  autoOrbit,
  onBindViewpoint,
  onCycleViewpoint,
  onCaptureViewpoint,
  onFitScene,
  onSetNavMode,
  onToggleAutoOrbit,
}) => {
  return (
    <div className="vp-dock">
      <button
        className="tool-chip"
        title="Previous Viewpoint ([)"
        onClick={() => onCycleViewpoint(-1)}
        style={{ padding: '0 6px' }}
      >
        <ChevronLeft size={13} />
      </button>

      <div className="vp-scroll">
        {viewpoints.map((vp, idx) => (
          <button
            key={vp.node.id}
            className={`vp-chip ${vp.isBound ? 'active' : ''}`}
            onClick={() => onBindViewpoint(vp)}
            title={`${vp.kind}${vp.groupName ? ` · ${vp.groupName}` : ''} (Key ${idx + 1})`}
          >
            <Camera size={11} />
            <span>{vp.label}</span>
            {vp.kind === 'OrthoViewpoint' && (
              <span className="badge-41" style={{ fontSize: 8 }}>O</span>
            )}
          </button>
        ))}
        {viewpoints.length === 0 && (
          <span style={{ fontSize: 11, color: 'var(--text-dim)', padding: '0 6px' }}>
            Default Camera
          </span>
        )}
      </div>

      <button
        className="tool-chip"
        title="Next Viewpoint (])"
        onClick={() => onCycleViewpoint(1)}
        style={{ padding: '0 6px' }}
      >
        <ChevronRight size={13} />
      </button>

      <div style={{ width: 1, height: 18, background: 'var(--border)' }} />

      <button
        className="tool-chip"
        title="Capture Current Camera as X3D Viewpoint (C)"
        onClick={onCaptureViewpoint}
      >
        <Plus size={12} /> Capture
      </button>

      <button
        className="tool-chip"
        title="Fit Scene to Viewport (F)"
        onClick={() => onFitScene()}
      >
        <Maximize2 size={11} /> Fit
      </button>

      <button
        className="tool-chip"
        title="Cycle Navigation Mode: Examine / Fly / Turntable"
        onClick={() => {
          const order: NavMode[] = ['examine', 'fly', 'turntable'];
          onSetNavMode(order[(order.indexOf(navMode) + 1) % order.length]);
        }}
      >
        <Compass size={11} />
        <span style={{ textTransform: 'capitalize' }}>{navMode}</span>
      </button>

      <button
        className={`tool-chip ${autoOrbit ? 'active' : ''}`}
        title="Toggle Auto-Orbit Turntable"
        onClick={onToggleAutoOrbit}
      >
        <Orbit size={12} />
      </button>
    </div>
  );
};
