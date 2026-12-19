import React, { useCallback, useEffect, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { SAMPLE_SCENES } from './bridge/samples';
import { X3DStudioRuntime } from './bridge/runtime';
import {
  DEFAULT_ACCOUTREMENTS,
  DEFAULT_PREFS,
  type BabylonAccoutrements,
  type EngineMode,
  type NavMode,
  type SceneTelemetry,
  type StudioPreferences,
  type ViewpointInfo,
  type X3DNodeRecord,
  type X3DWorld,
} from './bridge/types';
import { MenuBar } from './components/MenuBar';
import { SceneExplorer } from './components/SceneExplorer';
import { InspectorPanel } from './components/InspectorPanel';
import { ViewpointDock } from './components/ViewpointDock';
import { StatusPill } from './components/StatusPill';
import { SourceEditorModal } from './components/SourceEditorModal';
import { PreferencesModal } from './components/PreferencesModal';

const PREFS_KEY = 'x3d_babylon_studio_prefs_v1';

function loadSavedPrefs(): StudioPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw);
    return {
      ...DEFAULT_PREFS,
      ...p,
      camera: { ...DEFAULT_PREFS.camera, ...(p.camera || {}) },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

const EMPTY_TELEMETRY: SceneTelemetry = {
  backend: 'WebGL2',
  gpuDescription: 'Initializing…',
  fps: 0,
  meshes: 0,
  triangles: 0,
  splats: 0,
  nodeCount: 0,
  routeCount: 0,
  camPos: [0, 0, 10],
  camCenter: [0, 0, 0],
  camFov: 0.7854,
  isOrtho: false,
  catalogueNodes: 267,
  bridgedSpecs: 0,
  warnings: [],
};

export const App: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const runtimeRef = useRef<X3DStudioRuntime | null>(null);

  const [prefs, setPrefs] = useState<StudioPreferences>(loadSavedPrefs);
  const [acc, setAcc] = useState<BabylonAccoutrements>(DEFAULT_ACCOUTREMENTS);
  const [activeSampleId, setActiveSampleId] = useState<string>(SAMPLE_SCENES[0].id);
  const [sceneTitle, setSceneTitle] = useState<string>(SAMPLE_SCENES[0].title);
  const [world, setWorld] = useState<X3DWorld | null>(null);
  const [sourceXml, setSourceXml] = useState<string>('');
  const [viewpoints, setViewpoints] = useState<ViewpointInfo[]>([]);
  const [selectedNode, setSelectedNode] = useState<X3DNodeRecord | null>(null);
  const [nodeTick, setNodeTick] = useState(0);

  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [showDock, setShowDock] = useState(true);
  const [showStatus, setShowStatus] = useState(true);
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [prefsModalOpen, setPrefsModalOpen] = useState(false);

  const [navMode, setNavModeState] = useState<NavMode>('examine');
  const [autoOrbit, setAutoOrbitState] = useState(false);
  const [timeRunning, setTimeRunning] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const [telemetry, setTelemetry] = useState<SceneTelemetry>(EMPTY_TELEMETRY);

  const notify = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(id);
  }, [toast]);

  const refreshViewpoints = useCallback(() => {
    const rt = runtimeRef.current;
    if (rt) setViewpoints(rt.getViewpoints());
  }, []);

  const loadXmlIntoStudio = useCallback((xml: string, title: string, sampleId = '') => {
    const rt = runtimeRef.current;
    if (!rt) return;
    try {
      const res = rt.loadXml(xml, title);
      setActiveSampleId(sampleId);
      setSceneTitle(res.title);
      setWorld(res.world);
      setSourceXml(res.sourceXml);
      setViewpoints(res.viewpoints);
      setSelectedNode(null);
      setTimeRunning(true);
      setTelemetry(rt.getTelemetry());
    } catch (err: any) {
      notify(`Failed to load X3D scene: ${err?.message || String(err)}`, true);
    }
  }, [notify]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rt = new X3DStudioRuntime();
    let alive = true;

    (async () => {
      try {
        await rt.init(canvas, prefs, acc, {
          onViewpointChange: () => {
            if (alive) setViewpoints(rt.getViewpoints());
          },
          onNodePicked: (node) => {
            if (!alive) return;
            setSelectedNode(node);
            rt.selectNode(node, () => setNodeTick((t) => t + 1));
          },
        });
        if (!alive) {
          rt.disposeBody();
          return;
        }
        runtimeRef.current = rt;
        const first = SAMPLE_SCENES[0];
        loadXmlIntoStudio(first.getXml(), first.title, first.id);
      } catch (err: any) {
        if (alive) notify(`Engine startup error: ${err?.message || String(err)}`, true);
      }
    })();

    const poll = setInterval(() => {
      if (alive && runtimeRef.current?.body) {
        setTelemetry(runtimeRef.current.getTelemetry());
      }
    }, 250);

    return () => {
      alive = false;
      clearInterval(poll);
      if (runtimeRef.current === rt) runtimeRef.current = null;
      rt.disposeBody();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updatePrefs = useCallback((patch: Partial<StudioPreferences>) => {
    setPrefs((prev) => {
      const next: StudioPreferences = {
        ...prev,
        ...patch,
        camera: { ...prev.camera, ...(patch.camera || {}) },
      };
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      runtimeRef.current?.applyPreferences(next);
      return next;
    });
  }, []);

  const updateAcc = useCallback((patch: Partial<BabylonAccoutrements>) => {
    setAcc((prev) => {
      const next = { ...prev, ...patch };
      runtimeRef.current?.applyAccoutrements(next);
      return next;
    });
  }, []);

  const handleSwitchEngineMode = useCallback(async (mode: EngineMode) => {
    const nextPrefs = { ...prefs, engineMode: mode };
    updatePrefs({ engineMode: mode });
    const rt = runtimeRef.current;
    if (!rt) return;
    try {
      await rt.reinitEngine(nextPrefs, acc);
      setViewpoints(rt.getViewpoints());
      setTelemetry(rt.getTelemetry());
      notify(`Switched rendering backend to ${rt.getTelemetry().backend}`);
    } catch (err: any) {
      notify(err?.message || 'Backend switch failed', true);
    }
  }, [prefs, acc, updatePrefs, notify]);

  const handleSelectSample = useCallback((id: string) => {
    const s = SAMPLE_SCENES.find((x) => x.id === id);
    if (s) loadXmlIntoStudio(s.getXml(), s.title, s.id);
  }, [loadXmlIntoStudio]);

  const handleOpenFileObj = useCallback(async (file: File) => {
    const rt = runtimeRef.current;
    if (!rt) return;
    try {
      const res = await rt.openFile(file);
      setActiveSampleId('');
      setSceneTitle(res.title);
      setWorld(res.world);
      setSourceXml(res.sourceXml);
      setViewpoints(res.viewpoints);
      setSelectedNode(null);
      setTimeRunning(true);
      notify(`Loaded ${file.name}`);
    } catch (err: any) {
      notify(`Could not open ${file.name}: ${err?.message || String(err)}`, true);
    }
  }, [notify]);

  const downloadXml = useCallback((xmlText: string, fileBase?: string) => {
    const name = (fileBase || sceneTitle || 'scene').replace(/[^\w.-]+/g, '_') + '.x3d';
    const blob = new Blob([xmlText], { type: 'model/x3d+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`Exported ${name}`);
  }, [sceneTitle, notify]);

  const handleSaveX3D = useCallback(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const out = rt.exportX3D();
    downloadXml(out.xml);
  }, [downloadXml]);

  const handleCaptureViewpoint = useCallback(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const vp = rt.captureCurrentViewpoint();
    if (vp) {
      refreshViewpoints();
      setWorld({ ...(rt.world as X3DWorld) });
      notify(`Captured "${vp.label}"`);
    }
  }, [refreshViewpoints, notify]);

  const handleSelectNode = useCallback((node: X3DNodeRecord) => {
    setSelectedNode(node);
    runtimeRef.current?.selectNode(node, () => setNodeTick((t) => t + 1));
  }, []);

  const handleUpdateNodeField = useCallback((node: X3DNodeRecord, field: string, value: any) => {
    runtimeRef.current?.updateNodeField(node, field, value);
    setNodeTick((t) => t + 1);
  }, []);

  // Keyboard shortcuts & Fly mode keys
  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const rt = runtimeRef.current;
      if (!rt) return;
      if (navMode === 'fly') rt.handleKeyDown(e);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        fileInputRef.current?.click();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveX3D();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') {
        e.preventDefault();
        setSourceModalOpen(true);
      } else if (e.key === 'Escape') {
        setSourceModalOpen(false);
        setPrefsModalOpen(false);
        setSelectedNode(null);
        rt.selectNode(null);
      } else if (e.key === 'f' || e.key === 'F') {
        rt.fitScene();
      } else if (e.key === 'r' || e.key === 'R') {
        const vps = rt.getViewpoints();
        if (vps.length) rt.bindViewpoint(vps[0].node);
        else rt.fitScene([0.4, -0.35, -0.85]);
      } else if (e.key === 'c' || e.key === 'C') {
        handleCaptureViewpoint();
      } else if (e.key === 'g' || e.key === 'G') {
        updateAcc({ showGrid: !acc.showGrid });
      } else if (e.key === 'w' || e.key === 'W') {
        if (navMode !== 'fly') updateAcc({ wireframe: !acc.wireframe });
      } else if (e.key === '5') {
        rt.setOrthoMode(!telemetry.isOrtho);
      } else if (e.key === '[') {
        rt.cycleViewpoint(-1);
        refreshViewpoints();
      } else if (e.key === ']') {
        rt.cycleViewpoint(1);
        refreshViewpoints();
      } else if (e.key >= '1' && e.key <= '9') {
        const idx = parseInt(e.key, 10) - 1;
        const vps = rt.getViewpoints();
        if (vps[idx]) {
          rt.bindViewpoint(vps[idx].node);
          refreshViewpoints();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      runtimeRef.current?.handleKeyUp(e);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [navMode, acc.showGrid, acc.wireframe, telemetry.isOrtho, handleSaveX3D, handleCaptureViewpoint, updateAcc, refreshViewpoints]);

  return (
    <div className="studio-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept=".x3d,.x3dz,.xml"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleOpenFileObj(file);
          e.target.value = '';
        }}
      />

      <MenuBar
        samples={SAMPLE_SCENES}
        activeSampleId={activeSampleId}
        showLeft={showLeft}
        showRight={showRight}
        showDock={showDock}
        showStatus={showStatus}
        navMode={navMode}
        autoOrbit={autoOrbit}
        isOrtho={telemetry.isOrtho}
        acc={acc}
        backend={telemetry.backend}
        fps={telemetry.fps}
        onSelectSample={handleSelectSample}
        onOpenFile={() => fileInputRef.current?.click()}
        onSaveX3D={handleSaveX3D}
        onOpenSource={() => setSourceModalOpen(true)}
        onOpenPrefs={() => setPrefsModalOpen(true)}
        onToggleLeft={() => setShowLeft((v) => !v)}
        onToggleRight={() => setShowRight((v) => !v)}
        onToggleDock={() => setShowDock((v) => !v)}
        onToggleStatus={() => setShowStatus((v) => !v)}
        onFitScene={(dir) => runtimeRef.current?.fitScene(dir)}
        onResetView={() => {
          const rt = runtimeRef.current;
          if (!rt) return;
          const vps = rt.getViewpoints();
          if (vps.length) rt.bindViewpoint(vps[0].node);
          else rt.fitScene([0.4, -0.35, -0.85]);
        }}
        onCaptureViewpoint={handleCaptureViewpoint}
        onSetNavMode={(m) => {
          setNavModeState(m);
          runtimeRef.current?.setNavMode(m);
        }}
        onToggleAutoOrbit={() => {
          const next = !autoOrbit;
          setAutoOrbitState(next);
          runtimeRef.current?.setAutoOrbit(next);
        }}
        onToggleOrtho={() => runtimeRef.current?.setOrthoMode(!telemetry.isOrtho)}
        onUpdateAcc={updateAcc}
      />

      <div className="workspace-body">
        {showLeft && (
          <SceneExplorer
            world={world}
            selectedNode={selectedNode}
            timeRunning={timeRunning}
            telemetry={telemetry}
            onSelectNode={handleSelectNode}
            onToggleVisibility={(n) => {
              runtimeRef.current?.toggleNodeVisibility(n);
              setNodeTick((t) => t + 1);
            }}
            onToggleTime={(running) => {
              setTimeRunning(running);
              runtimeRef.current?.toggleTimeSensors(running);
            }}
          />
        )}

        <main
          className="viewport-stage"
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) handleOpenFileObj(file);
          }}
        >
          <canvas ref={canvasRef} className="render-canvas" />

          {/* Scene Header Pill */}
          <div className="scene-title-pill">
            <span style={{ fontWeight: 600, color: '#f8fafc', fontSize: 11.5 }}>{sceneTitle}</span>
            <select
              aria-label="Sample Scene Switcher"
              className="ctrl-select"
              style={{ fontSize: 10.5, padding: '2px 6px' }}
              value={activeSampleId}
              onChange={(e) => {
                if (e.target.value) handleSelectSample(e.target.value);
              }}
            >
              {!activeSampleId && <option value="">Custom File</option>}
              {SAMPLE_SCENES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.x3dVersion})
                </option>
              ))}
            </select>
          </div>

          {showDock && (
            <ViewpointDock
              viewpoints={viewpoints}
              navMode={navMode}
              autoOrbit={autoOrbit}
              onBindViewpoint={(vp) => {
                runtimeRef.current?.bindViewpoint(vp.node);
                refreshViewpoints();
              }}
              onCycleViewpoint={(delta) => {
                runtimeRef.current?.cycleViewpoint(delta);
                refreshViewpoints();
              }}
              onCaptureViewpoint={handleCaptureViewpoint}
              onFitScene={(dir) => runtimeRef.current?.fitScene(dir)}
              onSetNavMode={(m) => {
                setNavModeState(m);
                runtimeRef.current?.setNavMode(m);
              }}
              onToggleAutoOrbit={() => {
                const next = !autoOrbit;
                setAutoOrbitState(next);
                runtimeRef.current?.setAutoOrbit(next);
              }}
            />
          )}

          {showStatus && <StatusPill t={telemetry} />}

          {dragOver && (
            <div className="drop-overlay">
              <UploadCloud size={34} className="text-sky-400" />
              <div style={{ fontSize: 14, fontWeight: 600 }}>Drop .x3d or .x3dz scene to open</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Supports X3D 4.0 / 4.1 &amp; gzip-compressed X3DZ</div>
            </div>
          )}

          {toast && (
            <div
              style={{
                position: 'absolute',
                top: 12,
                right: 14,
                background: toast.err ? 'rgba(127, 29, 29, 0.92)' : 'rgba(12, 20, 32, 0.92)',
                border: `1px solid ${toast.err ? 'rgba(248, 113, 113, 0.5)' : 'rgba(56, 189, 248, 0.45)'}`,
                color: '#f8fafc',
                padding: '6px 11px',
                borderRadius: 7,
                fontSize: 11.5,
                zIndex: 50,
              }}
            >
              {toast.msg}
            </div>
          )}
        </main>

        {showRight && (
          <InspectorPanel
            selectedNode={selectedNode}
            isOrtho={telemetry.isOrtho}
            camFov={telemetry.camFov}
            acc={acc}
            prefs={prefs}
            nodeTick={nodeTick}
            onUpdateNodeField={handleUpdateNodeField}
            onBindViewpointNode={(vpNode) => {
              runtimeRef.current?.bindViewpoint(vpNode);
              refreshViewpoints();
            }}
            onToggleOrtho={() => runtimeRef.current?.setOrthoMode(!telemetry.isOrtho)}
            onSetCamFov={(fovRad) => {
              const b = runtimeRef.current?.body;
              if (b?.pose) {
                b.pose.fov = fovRad;
                b.applyCamera();
              }
            }}
            onUpdateAcc={updateAcc}
            onUpdatePrefs={updatePrefs}
          />
        )}
      </div>

      <SourceEditorModal
        open={sourceModalOpen}
        sourceXml={sourceXml}
        onExportCanonical={() => runtimeRef.current?.exportX3D() || { xml: sourceXml, version: '4.1', nodeTypes: [], losses: [] }}
        onApplyXml={(xml) => loadXmlIntoStudio(xml, sceneTitle + ' (Edited)')}
        onDownloadXml={(xml) => downloadXml(xml)}
        onClose={() => setSourceModalOpen(false)}
      />

      <PreferencesModal
        open={prefsModalOpen}
        prefs={prefs}
        telemetry={telemetry}
        onUpdatePrefs={updatePrefs}
        onSwitchEngineMode={handleSwitchEngineMode}
        onResetDefaults={() => {
          updatePrefs(DEFAULT_PREFS);
          setAcc(DEFAULT_ACCOUTREMENTS);
          runtimeRef.current?.applyAccoutrements(DEFAULT_ACCOUTREMENTS);
          notify('Restored default Preferences & Studio settings');
        }}
        onClose={() => setPrefsModalOpen(false)}
      />
    </div>
  );
};

export default App;
