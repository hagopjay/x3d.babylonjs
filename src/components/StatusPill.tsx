import React from 'react';
import type { SceneTelemetry } from '../bridge/types';

interface StatusPillProps {
  t: SceneTelemetry;
}

export const StatusPill: React.FC<StatusPillProps> = ({ t }) => {
  return (
    <div className="status-pill">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text)' }}>
        <span style={{ color: t.backend === 'WebGPU' ? 'var(--emerald)' : 'var(--accent)', fontWeight: 600 }}>
          {t.backend}
        </span>
        <span>{t.fps} FPS</span>
        <span style={{ color: 'var(--text-dim)' }}>·</span>
        <span>{t.meshes} meshes</span>
        {t.triangles > 0 && <span>{(t.triangles / 1000).toFixed(1)}k tris</span>}
        {t.splats > 0 && <span style={{ color: 'var(--gold)' }}>{t.splats.toLocaleString()} splats</span>}
      </div>
      <div style={{ color: 'var(--text-dim)', fontSize: 10 }}>
        Cam ({t.camPos[0].toFixed(2)}, {t.camPos[1].toFixed(2)}, {t.camPos[2].toFixed(2)}) ·{' '}
        {t.isOrtho ? 'ORTHO' : `FOV ${((t.camFov * 180) / Math.PI).toFixed(0)}°`}
      </div>
    </div>
  );
};
