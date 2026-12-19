import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, UploadCloud } from 'lucide-react';
import { SAMPLE_SCENES } from './bridge/samples';
import { X3DBabylonStudioRuntime, type LoadResult, type SourceDescriptor } from './bridge/runtime';
import { filesFromDataTransfer } from './bridge/assets';
import { InputError, x3dXmlToJson } from './bridge/formats';
import { getEngineGlobals } from './bridge/engineLoader';
import { loadZooIndex, loadZooScene } from './bridge/zoo';
import {
  DEFAULT_ACCOUTREMENTS,
  DEFAULT_PREFS,
  type BabylonAccoutrements,
  type EngineMode,
  type FidelityReport,
  type NavMode,
  type SceneTelemetry,
  type StudioPreferences,
  type ViewpointInfo,
  type X3DNodeRecord,
  type X3DWorld,
} from './bridge/types';
import { MenuBar, type StudioAction } from './components/MenuBar';
import { SceneExplorer } from './components/SceneExplorer';
import { InspectorPanel } from './components/InspectorPanel';
import { ViewpointDock } from './components/ViewpointDock';
import { StatusPill } from './components/StatusPill';
import { SourceEditorModal } from './components/SourceEditorModal';
import { PreferencesModal } from './components/PreferencesModal';
import { DemoController } from './demos/controller';
import { DEMOS, demoById } from './demos/registry';
import { DemoPanel } from './components/DemoPanel';
import { ErrorBoundary, NotesModal, ScriptBanner, ShortcutsModal, UrlDialog, ZooModal, type ZooEntry } from './components/Dialogs';

const PREFS_KEY = 'x3d_babylon_studio_prefs_v2';
const ACC_KEY = 'x3d_babylon_studio_look_v2';

function loadSaved<T extends object>(key: string, defaults: T, nested: Array<keyof T> = []): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return defaults;
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object') return defaults;
    const out: any = { ...defaults };
    // only known keys of the right type survive, so a stale or hand-edited entry cannot break the studio
    for (const k of Object.keys(defaults) as Array<keyof T>) {
      if (!(k in p)) continue;
      const d: any = (defaults as any)[k];
      if (nested.includes(k) && d && typeof d === 'object') out[k] = { ...d, ...(typeof p[k] === 'object' ? p[k] : {}) };
      else if (typeof p[k] === typeof d) out[k] = p[k];
    }
    return out;
  } catch {
    return defaults;
  }
}

function saveLocal(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const safeName = (s: string) => (s || 'scene').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 80) || 'scene';

const EMPTY_TELEMETRY: SceneTelemetry = {
  backend: 'WebGL2', gpuDescription: 'Initializing…', fps: 0, meshes: 0, triangles: 0, splats: 0,
  nodeCount: 0, routeCount: 0, camPos: [0, 0, 10], camCenter: [0, 0, 0], camFov: 0.7854, isOrtho: false, catalogueNodes: 267, bridgedSpecs: 0,
  warnings: [], frameErrors: 0, recording: false, touring: false, dirty: false,
};

/** ?url=…  ?sample=id  ?zoo=Box.x3d  (also after #) */
function readLaunchParams(): { url?: string; sample?: string; zoo?: string; demo?: string; all: URLSearchParams } {
  const p = new URLSearchParams(window.location.search || window.location.hash.replace(/^#/, ''));
  return { url: p.get('url') || undefined, sample: p.get('sample') || undefined, zoo: p.get('zoo') || undefined, demo: p.get('demo') || undefined, all: p };
}

export const App: React.FC = () => {
  const hostRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const runtimeRef = useRef<X3DBabylonStudioRuntime | null>(null);
  const demoRef = useRef<DemoController | null>(null);
  const savedAccRef = useRef<BabylonAccoutrements | null>(null);
  const [demoId, setDemoId] = useState('');
  const [demoPanel, setDemoPanel] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [profiling, setProfiling] = useState(false);

  const [prefs, setPrefs] = useState<StudioPreferences>(() => loadSaved(PREFS_KEY, DEFAULT_PREFS, ['camera']));
  const [acc, setAcc] = useState<BabylonAccoutrements>(() => ({ ...loadSaved(ACC_KEY, DEFAULT_ACCOUTREMENTS), gizmoMode: 'none' }));
  const [activeSampleId, setActiveSampleId] = useState<string>(SAMPLE_SCENES[0].id);
  const [sceneTitle, setSceneTitle] = useState<string>(SAMPLE_SCENES[0].title);
  const [world, setWorld] = useState<X3DWorld | null>(null);
  const [sourceXml, setSourceXml] = useState<string>('');
  const [viewpoints, setViewpoints] = useState<ViewpointInfo[]>([]);
  const [selectedNode, setSelectedNode] = useState<X3DNodeRecord | null>(null);
  const [nodeTick, setNodeTick] = useState(0);
  const [fidelity, setFidelity] = useState<FidelityReport | null>(null);
  const [scriptsBlocked, setScriptsBlocked] = useState(0);
  const [launchSource, setLaunchSource] = useState<string>('');

  const [showLeft, setShowLeft] = useState(() => window.innerWidth > 900);
  const [showRight, setShowRight] = useState(() => window.innerWidth > 1100);
  const [showDock, setShowDock] = useState(true);
  const [showStatus, setShowStatus] = useState(true);
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [prefsModalOpen, setPrefsModalOpen] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [zooOpen, setZooOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);

  const [navMode, setNavModeState] = useState<NavMode>('examine');
  const [autoOrbit, setAutoOrbitState] = useState(false);
  const [timeRunning, setTimeRunning] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState<string>('');
  const [fatal, setFatal] = useState<{ msg: string; hint?: string } | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [toast, setToast] = useState<{ msg: string; err?: boolean; hint?: string } | null>(null);
  const [telemetry, setTelemetry] = useState<SceneTelemetry>(EMPTY_TELEMETRY);
  const [xr, setXr] = useState({ vr: false, ar: false });

  const notify = useCallback((msg: string, err = false, hint?: string) => setToast({ msg, err, hint }), []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.err ? 7000 : 2800);
    return () => clearTimeout(id);
  }, [toast]);

  const anyModal = sourceModalOpen || prefsModalOpen || urlOpen || zooOpen || notesOpen || keysOpen;

  const refreshViewpoints = useCallback(() => {
    const rt = runtimeRef.current;
    if (rt) setViewpoints(rt.getViewpoints());
  }, []);

  const applyLoad = useCallback((res: LoadResult, sampleId = '') => {
    const rt = runtimeRef.current!;
    setActiveSampleId(sampleId);
    setSceneTitle(res.title);
    setWorld(res.world);
    setSourceXml(res.sourceXml);
    setViewpoints(res.viewpoints);
    setSelectedNode(null);
    setTimeRunning(true);
    setFidelity(res.fidelity || null);
    setScriptsBlocked(res.scriptsBlocked);
    setTelemetry(rt.getTelemetry());
    document.title = `${res.title} · x3d.babylonjs`;
  }, []);

  const reportError = useCallback((what: string, err: unknown) => {
    const e = err as any;
    if (e instanceof InputError && e.message === 'superseded by a newer load') return;
    console.error('[x3d.babylonjs]', what, err);
    notify(`${what}: ${e?.message || String(e)}`, true, e?.hint);
  }, [notify]);

  /** a demo borrows the render look; leaving it gives the user's own look back */
  const leaveDemo = useCallback(() => {
    if (!demoRef.current?.getState().def) return;
    demoRef.current.close();
    setDemoId('');
    const saved = savedAccRef.current;
    savedAccRef.current = null;
    if (saved) { setAcc(saved); runtimeRef.current?.applyAccoutrements(saved); }
    runtimeRef.current?.setAutoOrbit(false);
    setAutoOrbitState(false);
  }, []);

  const openSource = useCallback(async (src: SourceDescriptor, label?: string) => {
    leaveDemo();
    const rt = runtimeRef.current;
    if (!rt) return;
    setBusy(label || `Opening ${src.name}…`);
    try {
      const res = await rt.open(src);
      applyLoad(res, src.sampleId || '');
      if (res.importedFrom && res.importedFrom !== 'x3d') notify(`Converted ${src.name} (${res.importedFrom.toUpperCase()}) to X3D`);
      else if (!src.sampleId) notify(`Loaded ${src.name}`);
    } catch (err) {
      reportError(`Could not open ${src.name}`, err);
    } finally {
      setBusy('');
    }
  }, [applyLoad, notify, reportError, leaveDemo]);

  // Desktop app (Electron): files opened from the OS (double-click, File > Open, drop on the dock) arrive through the preload bridge.
  useEffect(() => {
    const d = (window as any).x3dDesktop;
    if (!d?.onOpenFile) return;
    return d.onOpenFile((name: string, bytes: Uint8Array) => { void openSource({ name, bytes, trusted: false }); });
  }, [openSource]);

  const openSample = useCallback((id: string) => {
    const s = SAMPLE_SCENES.find((x) => x.id === id);
    if (!s) return;
    setLaunchSource(`sample=${s.id}`);
    void openSource({ name: s.title, xml: s.getXml(), trusted: true, sampleId: s.id });
  }, [openSource]);

  const openZoo = useCallback(async (e: ZooEntry) => {
    setZooOpen(false);
    const rt = runtimeRef.current;
    if (!rt) return;
    try {
      const z = await loadZooScene(e.file);
      setLaunchSource(`zoo=${e.file}`);
      await openSource({ name: e.title, xml: z.xml, baseUrl: z.baseUrl, trusted: true });
    } catch (err) { reportError(`Could not open ${e.file}`, err); }
  }, [openSource, reportError]);

  const openUrl = useCallback(async (url: string) => {
    setUrlOpen(false);
    const rt = runtimeRef.current;
    if (!rt) return;
    setBusy('Fetching ' + url + '…');
    try {
      const src = await rt.fetchSource(url);
      setLaunchSource(`url=${encodeURIComponent(url)}`);
      await openSource(src);
    } catch (err) { reportError('Could not open the URL', err); setBusy(''); }
  }, [openSource, reportError]);

  const openFiles = useCallback(async (files: Array<{ file: File; path?: string }>) => {
    const rt = runtimeRef.current;
    if (!rt || !files.length) return;
    leaveDemo();
    setBusy(files.length === 1 ? `Opening ${files[0].file.name}…` : `Opening ${files.length} files…`);
    try {
      const res = await rt.openFiles(files);
      setLaunchSource('');
      applyLoad(res);
      notify(res.importedFrom && res.importedFrom !== 'x3d' ? `Converted ${rt.sourceName} (${res.importedFrom.toUpperCase()}) to X3D` : `Loaded ${rt.sourceName}`);
    } catch (err) {
      reportError('Could not open the file', err);
    } finally {
      setBusy('');
    }
  }, [applyLoad, notify, reportError, leaveDemo]);

  // A demo is an X3D scene the demo builds, plus live Babylon layers (sprites, skies, splats) driven every frame. The demo
  // look replaces the user's look while it runs (not saved); leaving the demo restores the user's look.
  const openDemo = useCallback(async (id: string, over: Record<string, any> = {}) => {
    const def = demoById(id);
    const rt = runtimeRef.current;
    if (!def || !rt) return;
    if (!demoRef.current) {
      demoRef.current = new DemoController(
        () => runtimeRef.current,
        (patch) => setAcc((prev) => { const next = { ...prev, ...patch }; runtimeRef.current?.applyAccoutrements(next); return next; }),
        (m) => notify(m),
        (res) => applyLoad(res, ''),
      );
    }
    if (!savedAccRef.current) savedAccRef.current = acc;
    if (window.innerWidth < 1400) { setShowLeft(false); setShowRight(false); }
    setBusy(`Building ${def.title}…`);
    try {
      setLaunchSource(`demo=${id}`);
      await demoRef.current.open(def, over);
      const st = demoRef.current.getState();
      if (st.error) throw new Error(st.error);
      setActiveSampleId('');
      setSceneTitle(def.title);
      document.title = `${def.title} · x3d.babylonjs`;
      setDemoId(id); setDemoPanel(true);
      setViewpoints(rt.getViewpoints()); setTelemetry(rt.getTelemetry());
    } catch (err) { reportError(`Could not build ${def.title}`, err); }
    finally { setBusy(''); }
  }, [acc, applyLoad, notify, reportError]);

  // ------------------------------------------------------------------ engine start
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const rt = new X3DBabylonStudioRuntime();
    let alive = true;
    (async () => {
      try {
        await rt.init(host, prefs, acc, {
          onViewpointChange: () => { if (alive) setViewpoints(rt.getViewpoints()); },
          onNodePicked: (node) => {
            if (!alive) return;
            setSelectedNode(node);
            rt.selectNode(node, () => setNodeTick((t) => t + 1));
          },
          onContextLost: () => alive && setContextLost(true),
          onContextRestored: () => { if (alive) { setContextLost(false); refreshViewpoints(); } },
        });
        if (!alive) { rt.dispose(); return; }
        runtimeRef.current = rt;
        rt.xrSupport().then((s) => alive && setXr(s)).catch(() => {});
        const lp = readLaunchParams();
        if (lp.demo && demoById(lp.demo)) {
          // ?demo=giza&sunEl=-4&torch=1: any control can be preset from the URL
          const d = demoById(lp.demo)!, over: Record<string, any> = {};
          for (const c of d.controls) {
            const raw = lp.all.get(c.id); if (raw == null) continue;
            if (c.type === 'range') { const v = +raw; if (Number.isFinite(v)) over[c.id] = Math.min(c.max ?? v, Math.max(c.min ?? v, v)); }
            else if (c.type === 'toggle') over[c.id] = raw !== '0' && raw !== 'false';
            else if (c.type === 'select') { if (c.options?.some((o) => o.value === raw)) over[c.id] = raw; }
            else over[c.id] = raw;
          }
          await openDemo(lp.demo, over);
        }
        else if (lp.url) await openUrl(lp.url);
        else if (lp.zoo) await openZoo({ file: lp.zoo.replace(/[^\w.-]/g, ''), title: lp.zoo.replace(/\.x3d$/, '') } as ZooEntry);
        else {
          const first = await (window as any).x3dDesktop?.ready?.();   // desktop app: the file it was started with
          if (first) await openSource({ name: first.name, bytes: first.bytes, trusted: false });
          else openSample(SAMPLE_SCENES.some((s) => s.id === lp.sample) ? lp.sample! : SAMPLE_SCENES[0].id);
        }
      } catch (err: any) {
        if (alive) setFatal({ msg: err?.message || String(err), hint: err?.hint });
      }
    })();
    const poll = setInterval(() => {
      if (alive && runtimeRef.current?.body && document.visibilityState === 'visible') setTelemetry(runtimeRef.current.getTelemetry());
    }, 400);
    return () => {
      alive = false;
      clearInterval(poll);
      if (runtimeRef.current === rt) runtimeRef.current = null;
      rt.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updatePrefs = useCallback((patch: Partial<StudioPreferences>) => {
    setPrefs((prev) => {
      const next: StudioPreferences = { ...prev, ...patch, camera: { ...prev.camera, ...(patch.camera || {}) } };
      saveLocal(PREFS_KEY, next);
      runtimeRef.current?.applyPreferences(next);
      return next;
    });
  }, []);

  const updateAcc = useCallback((patch: Partial<BabylonAccoutrements>) => {
    setAcc((prev) => {
      const next = { ...prev, ...patch };
      saveLocal(ACC_KEY, next);
      runtimeRef.current?.applyAccoutrements(next);
      return next;
    });
  }, []);

  const handleSwitchEngineMode = useCallback(async (mode: EngineMode) => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const nextPrefs = { ...prefs, engineMode: mode };
    updatePrefs({ engineMode: mode });
    setBusy('Restarting the renderer…');
    try {
      await rt.reinitEngine(nextPrefs, acc);
      // a running demo rebuilds its live layers on the new engine
      if (demoRef.current?.getState().def) await demoRef.current.rebuild();
      setViewpoints(rt.getViewpoints());
      setTelemetry(rt.getTelemetry());
      rt.xrSupport().then(setXr).catch(() => {});
      setProfiling(false);
      notify(`Rendering with ${rt.getTelemetry().backend}`);
    } catch (err) {
      reportError('Backend switch failed', err);
    } finally {
      setBusy('');
    }
  }, [prefs, acc, updatePrefs, notify, reportError]);

  const handleSaveX3D = useCallback(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const out = rt.saveX3D();
    downloadBlob(new Blob([out.xml], { type: 'model/x3d+xml;charset=utf-8' }), safeName(sceneTitle) + '.x3d');
    notify(out.mode === 'source' ? 'Saved the original X3D (unchanged)' : `Saved the edited scene${out.losses.length ? ` (${out.losses.length} writer notes in <head>)` : ''}`);
  }, [sceneTitle, notify]);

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

  const handleRenameDef = useCallback((node: X3DNodeRecord, nextDef: string) => {
    const rt = runtimeRef.current;
    if (!rt || !rt.world) return;
    const trimmed = nextDef.trim().replace(/\s+/g, '_');
    if (trimmed && rt.world.defs.get(trimmed) && rt.world.defs.get(trimmed) !== node) {
      notify(`DEF "${trimmed}" is already used by another node`, true);
      return;
    }
    if (node.def && rt.world.defs.get(node.def) === node) rt.world.defs.delete(node.def);
    node.def = trimmed || null;
    if (node.def) rt.world.defs.set(node.def, node);
    rt.dirty = true;
    setNodeTick((t) => t + 1);
    setWorld({ ...rt.world });
  }, [notify]);

  const runAction = useCallback(async (a: StudioAction) => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const base = safeName(sceneTitle);
    try {
      switch (a) {
        case 'open-url': setUrlOpen(true); return;
        case 'open-zoo': setZooOpen(true); return;
        case 'open-folder': folderInputRef.current?.click(); return;
        case 'inspector': {
          setBusy('Loading the Babylon Inspector…');
          const on = await rt.toggleInspector();
          setInspectorOpen(on);
          return;
        }
        case 'profiler': {
          const on = rt.setProfiling(!profiling);
          setProfiling(on);
          notify(on ? 'Profiler on: GPU frame time, draw calls and frame phases in the status bar' : 'Profiler off');
          return;
        }
        case 'notes': setNotesOpen(true); return;
        case 'shortcuts': setKeysOpen(true); return;
        case 'export-x3d-source': downloadBlob(new Blob([rt.sourceXml], { type: 'model/x3d+xml' }), base + '.x3d'); return;
        case 'export-x3d-edited': { const o = rt.exportX3D('ir'); downloadBlob(new Blob([o.xml], { type: 'model/x3d+xml' }), base + '.x3d'); return; }
        case 'export-x3d-walk': {
          const o = rt.exportX3D('walk');
          downloadBlob(new Blob([o.xml], { type: 'model/x3d+xml' }), base + '-babylon.x3d');
          notify(`Wrote X3D ${o.version} from the Babylon scene · ${o.losses.length} loss notes`);
          return;
        }
        case 'export-x3dj': {
          const json = x3dXmlToJson(rt.saveX3D().xml, getEngineGlobals().CAT);
          downloadBlob(new Blob([json], { type: 'application/json' }), base + '.x3dj');
          return;
        }
        case 'export-glb': case 'export-gltf': case 'export-obj': case 'export-stl': case 'export-usdz': case 'export-3mf': {
          const fmt = a.slice(7) as 'glb' | 'gltf' | 'obj' | 'stl' | 'usdz' | '3mf';
          setBusy(`Exporting ${fmt.toUpperCase()}…`);
          const blob = await rt.exportModel(fmt);
          downloadBlob(blob, `${base}.${fmt}`);
          notify(`Exported ${base}.${fmt} (${(blob.size / 1024).toFixed(0)} KB)`);
          return;
        }
        case 'shot-1': case 'shot-2': case 'shot-4': {
          const scale = Number(a.slice(5));
          const blob = await rt.screenshot(scale);
          downloadBlob(blob, `${base}${scale > 1 ? '@' + scale + 'x' : ''}.png`);
          notify(`Screenshot saved (${scale}x)`);
          return;
        }
        case 'record-turntable': {
          if (rt.isRecording()) return;
          notify('Recording an 8 s turntable…');
          const blob = await rt.startRecording({ seconds: 8, turntable: true });
          downloadBlob(blob, `${base}-turntable.webm`);
          notify('Turntable video saved');
          return;
        }
        case 'record-toggle': {
          if (rt.isRecording()) { await rt.stopRecording(); return; }
          notify('Recording… choose Stop recording to finish');
          const blob = await rt.startRecording({});
          downloadBlob(blob, `${base}.webm`);
          notify('Video saved');
          return;
        }
        case 'tour-toggle': {
          if (rt.touring()) { rt.stopTour(); notify('Tour stopped'); }
          else if (rt.startTour(prefs.camera.duration + 3)) notify('Touring every viewpoint (T to stop)');
          else notify('This scene has fewer than two viewpoints', true);
          return;
        }
        case 'xr-vr': await rt.enterXR('immersive-vr'); return;
        case 'xr-ar': await rt.enterXR('immersive-ar'); return;
        case 'copy-link': {
          const u = new URL(window.location.href);
          u.search = launchSource ? '?' + launchSource : '';
          u.hash = '';
          if (!launchSource) { notify('A file opened from disk has no link; open it from a URL to share it', true); return; }
          await navigator.clipboard.writeText(u.href);
          notify('Link copied');
          return;
        }
      }
    } catch (err) {
      reportError('That did not work', err);
    } finally {
      setBusy('');
      setTelemetry(rt.getTelemetry());
    }
  }, [sceneTitle, notify, reportError, prefs.camera.duration, launchSource]);

  // A small automation hook (tests, kiosk pages, the browser console): window.__x3dStudio.action('export-glb') etc.
  useEffect(() => {
    (window as any).__x3dStudio = {
      action: (a: StudioAction) => runAction(a),
      open: (url: string) => openUrl(url),
      switchBackend: (m: EngineMode) => handleSwitchEngineMode(m),
      openDemo: (id: string, over?: Record<string, any>) => openDemo(id, over),
      leaveDemo: () => leaveDemo(),
      get demo() { return demoRef.current; },
      get runtime() { return runtimeRef.current; },
    };
  }, [runAction, openUrl, handleSwitchEngineMode, openDemo, leaveDemo]);

  // ------------------------------------------------------------------ keyboard
  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const rt = runtimeRef.current;
      if (!rt) return;
      if (e.key === 'Escape') {
        setSourceModalOpen(false); setPrefsModalOpen(false); setUrlOpen(false); setZooOpen(false); setNotesOpen(false); setKeysOpen(false);
        setSelectedNode(null);
        rt.selectNode(null);
        return;
      }
      if (isTyping(e) || anyModal) return;
      if (navMode === 'fly') rt.handleKeyDown(e);
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'o') { e.preventDefault(); fileInputRef.current?.click(); return; }
      if (mod && k === 's') { e.preventDefault(); handleSaveX3D(); return; }
      if (mod && k === 'u') { e.preventDefault(); setSourceModalOpen(true); return; }
      if (mod && k === 'l') { e.preventDefault(); setUrlOpen(true); return; }
      if (mod || e.altKey) return;
      if (k === 'f') rt.fitScene();
      else if (k === 'r') { const vps = rt.getViewpoints(); if (vps.length) rt.bindViewpoint(vps[0].node); else rt.fitScene([0.4, -0.35, -0.85]); }
      else if (k === 'c') handleCaptureViewpoint();
      else if (k === 'g') updateAcc({ showGrid: !acc.showGrid });
      else if (k === 'w') { if (navMode !== 'fly') updateAcc({ wireframe: !acc.wireframe }); }
      else if (k === 'z') setZooOpen(true);
      else if (k === 'p') void runAction('shot-1');
      else if (k === 't' && navMode !== 'fly') void runAction('tour-toggle');
      else if (e.key === '?') setKeysOpen(true);
      else if (e.key === '5') rt.setOrthoMode(!telemetry.isOrtho);
      else if (e.key === '[') { rt.cycleViewpoint(-1); refreshViewpoints(); }
      else if (e.key === ']') { rt.cycleViewpoint(1); refreshViewpoints(); }
      else if (e.key >= '1' && e.key <= '9') {
        const vps = rt.getViewpoints();
        const vp = vps[parseInt(e.key, 10) - 1];
        if (vp) { rt.bindViewpoint(vp.node); refreshViewpoints(); }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => runtimeRef.current?.handleKeyUp(e);
    const onBlur = () => runtimeRef.current?.clearKeys();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [navMode, acc.showGrid, acc.wireframe, telemetry.isOrtho, anyModal, handleSaveX3D, handleCaptureViewpoint, updateAcc, refreshViewpoints, runAction]);

  // a file pasted with Ctrl+V (e.g. copied in a file manager)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); void openFiles(files.map((f) => ({ file: f }))); return; }
      const text = e.clipboardData?.getData('text/plain')?.trim() || '';
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
      if (/^https?:\/\/\S+$/.test(text)) { e.preventDefault(); void openUrl(text); }
      else if (text.startsWith('<') && /<X3D[\s>]/.test(text)) { e.preventDefault(); void openSource({ name: 'Pasted scene', xml: text }); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [openFiles, openUrl, openSource]);

  const setNav = (m: NavMode) => { setNavModeState(m); runtimeRef.current?.setNavMode(m); };
  const toggleOrbit = () => { const next = !autoOrbit; setAutoOrbitState(next); runtimeRef.current?.setAutoOrbit(next); };

  if (fatal) {
    return (
      <div className="fatal-screen">
        <AlertTriangle size={28} />
        <h2>x3d.babylonjs could not start</h2>
        <p>{fatal.msg}</p>
        {fatal.hint && <p className="dim">{fatal.hint}</p>}
        <button className="btn-primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }

  return (
    <div className="studio-shell">
      <input ref={fileInputRef} type="file" multiple
        accept=".x3d,.x3dz,.x3dj,.json,.xml,.gz,.gltf,.glb,.bin,.obj,.mtl,.stl,.ply,.fbx,.3mf,.usdz,.zip,.png,.jpg,.jpeg,.webp,.ktx2"
        style={{ display: 'none' }}
        onChange={(e) => { const fl = [...(e.target.files || [])]; if (fl.length) void openFiles(fl.map((f) => ({ file: f }))); e.target.value = ''; }} />
      <input ref={folderInputRef} type="file" multiple style={{ display: 'none' }}
        {...({ webkitdirectory: '', directory: '' } as any)}
        onChange={(e) => { const fl = [...(e.target.files || [])]; if (fl.length) void openFiles(fl.map((f) => ({ file: f, path: (f as any).webkitRelativePath || f.name }))); e.target.value = ''; }} />

      <ErrorBoundary label="The menu bar">
        <MenuBar
          samples={SAMPLE_SCENES}
          activeSampleId={activeSampleId}
          demos={DEMOS.map((d) => ({ id: d.id, title: d.title, glyph: d.glyph, tagline: d.tagline }))}
          activeDemoId={demoId}
          onOpenDemo={(id) => void openDemo(id)}
          showLeft={showLeft} showRight={showRight} showDock={showDock} showStatus={showStatus}
          navMode={navMode} autoOrbit={autoOrbit} isOrtho={telemetry.isOrtho} acc={acc}
          backend={telemetry.backend} fps={telemetry.fps}
          engineMode={prefs.engineMode} inspectorOpen={inspectorOpen} profiling={profiling}
          xr={xr} recording={telemetry.recording} touring={telemetry.touring} dirty={telemetry.dirty}
          onSelectSample={openSample}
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
            if (vps.length) rt.bindViewpoint(vps[0].node); else rt.fitScene([0.4, -0.35, -0.85]);
          }}
          onCaptureViewpoint={handleCaptureViewpoint}
          onSetNavMode={setNav}
          onToggleAutoOrbit={toggleOrbit}
          onToggleOrtho={() => runtimeRef.current?.setOrthoMode(!telemetry.isOrtho)}
          onSwitchEngineMode={(m) => void handleSwitchEngineMode(m)}
          onUpdateAcc={updateAcc}
          onAction={(a) => void runAction(a)}
        />
      </ErrorBoundary>

      <div className="workspace-body">
        {showLeft && (
          <ErrorBoundary label="The scene explorer">
            <SceneExplorer
              world={world}
              selectedNode={selectedNode}
              timeRunning={timeRunning}
              telemetry={telemetry}
              onSelectNode={handleSelectNode}
              onToggleVisibility={(n) => { runtimeRef.current?.toggleNodeVisibility(n); setNodeTick((t) => t + 1); }}
              onToggleTime={(running) => { setTimeRunning(running); runtimeRef.current?.toggleTimeSensors(running); }}
            />
          </ErrorBoundary>
        )}

        <main
          className="viewport-stage"
          onDragOver={(e) => { e.preventDefault(); if (!dragOver) setDragOver(true); }}
          onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }}
          onDrop={async (e) => {
            e.preventDefault();
            setDragOver(false);
            try {
              const files = await filesFromDataTransfer(e.dataTransfer);
              if (files.length) { void openFiles(files); return; }
              const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
              if (url && /^https?:/.test(url.trim())) void openUrl(url.trim());
            } catch (err) { reportError('Could not read the dropped files', err); }
          }}
        >
          <div ref={hostRef} className="canvas-host" />

          {/* Scene Header Pill */}
          <div className="scene-title-pill">
            <span style={{ fontWeight: 600, color: '#f8fafc', fontSize: 11.5 }}>{sceneTitle}</span>
            <select
              aria-label="Sample Scene Switcher"
              className="ctrl-select"
              style={{ fontSize: 10.5, padding: '2px 6px' }}
              value={activeSampleId}
              onChange={(e) => { if (e.target.value) openSample(e.target.value); }}
            >
              {!activeSampleId && <option value="">Custom scene</option>}
              {SAMPLE_SCENES.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.x3dVersion})</option>)}
            </select>
            {telemetry.warnings.length + (fidelity?.diagnostics?.length || 0) > 0 && (
              <button className="tool-chip notes-chip" title="Scene notes & fidelity report" onClick={() => setNotesOpen(true)}>
                {telemetry.warnings.length + (fidelity?.diagnostics?.length || 0)} notes
              </button>
            )}
          </div>

          {scriptsBlocked > 0 && (
            <ScriptBanner
              count={scriptsBlocked}
              onDismiss={() => setScriptsBlocked(0)}
              onRun={() => {
                const rt = runtimeRef.current;
                if (!rt?.current) return;
                setScriptsBlocked(0);
                void openSource({ ...rt.current, trusted: true }, 'Running scripts…');
              }}
            />
          )}

          {showDock && (
            <ViewpointDock
              viewpoints={viewpoints}
              navMode={navMode}
              autoOrbit={autoOrbit}
              onBindViewpoint={(vp) => { runtimeRef.current?.bindViewpoint(vp.node); refreshViewpoints(); }}
              onCycleViewpoint={(delta) => { runtimeRef.current?.cycleViewpoint(delta); refreshViewpoints(); }}
              onCaptureViewpoint={handleCaptureViewpoint}
              onFitScene={(dir) => runtimeRef.current?.fitScene(dir)}
              onSetNavMode={setNav}
              onToggleAutoOrbit={toggleOrbit}
            />
          )}

          {showStatus && <StatusPill t={telemetry} />}

          {demoId && demoRef.current && demoPanel && (
            <ErrorBoundary label="The demo panel">
              <DemoPanel ctl={demoRef.current} getHost={() => demoRef.current!.getHost()} onClose={() => setDemoPanel(false)} />
            </ErrorBoundary>
          )}
          {demoId && !demoPanel && (
            <button className="demo-reopen" onClick={() => setDemoPanel(true)}>⚙ Demo controls</button>
          )}

          {dragOver && (
            <div className="drop-overlay">
              <UploadCloud size={34} className="text-sky-400" />
              <div style={{ fontSize: 14, fontWeight: 600 }}>Drop a scene, a model, a folder or a .zip</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>X3D (.x3d .x3dz .x3dj) · glTF/GLB · OBJ+MTL · STL · PLY · FBX · 3MF · USDZ · textures alongside</div>
            </div>
          )}

          {busy && <div className="busy-pill"><span className="spinner" /> {busy}</div>}

          {contextLost && (
            <div className="drop-overlay" role="alert">
              <AlertTriangle size={30} />
              <div style={{ fontSize: 14, fontWeight: 600 }}>The graphics context was lost</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>The GPU was reset or the tab used too much memory. The scene reloads when the browser restores it.</div>
            </div>
          )}

          {toast && (
            <div className={`toast ${toast.err ? 'toast-err' : ''}`} role={toast.err ? 'alert' : 'status'} onClick={() => setToast(null)}>
              <div>{toast.msg}</div>
              {toast.hint && <div className="toast-hint">{toast.hint}</div>}
            </div>
          )}
        </main>

        {showRight && (
          <ErrorBoundary label="The inspector">
            <InspectorPanel
              selectedNode={selectedNode}
              isOrtho={telemetry.isOrtho}
              camFov={telemetry.camFov}
              acc={acc}
              prefs={prefs}
              nodeTick={nodeTick}
              onUpdateNodeField={handleUpdateNodeField}
              onRenameDef={handleRenameDef}
              onBindViewpointNode={(vpNode) => { runtimeRef.current?.bindViewpoint(vpNode); refreshViewpoints(); }}
              onToggleOrtho={() => runtimeRef.current?.setOrthoMode(!telemetry.isOrtho)}
              onSetCamFov={(fovRad) => {
                const b = runtimeRef.current?.body;
                if (b?.pose && isFinite(fovRad) && fovRad > 0.01 && fovRad < 3.1) { b.pose.fov = fovRad; b.applyCamera(); }
              }}
              onUpdateAcc={updateAcc}
              onUpdatePrefs={updatePrefs}
            />
          </ErrorBoundary>
        )}
      </div>

      <SourceEditorModal
        open={sourceModalOpen}
        sourceXml={sourceXml}
        onExportCanonical={(mode) => runtimeRef.current?.exportX3D(mode) || { xml: sourceXml, version: '4.1', nodeTypes: [], losses: [] }}
        onApplyXml={(xml) => { setSourceModalOpen(false); void openSource({ name: sceneTitle.replace(/ \(Edited\)$/, '') + ' (Edited)', xml, trusted: !!runtimeRef.current?.current?.trusted }); }}
        onDownloadXml={(xml) => downloadBlob(new Blob([xml], { type: 'model/x3d+xml' }), safeName(sceneTitle) + '.x3d')}
        onClose={() => setSourceModalOpen(false)}
      />

      <PreferencesModal
        open={prefsModalOpen}
        prefs={prefs}
        telemetry={telemetry}
        onUpdatePrefs={updatePrefs}
        onSwitchEngineMode={(m) => void handleSwitchEngineMode(m)}
        onResetDefaults={() => {
          updatePrefs(DEFAULT_PREFS);
          setAcc(DEFAULT_ACCOUTREMENTS);
          saveLocal(ACC_KEY, DEFAULT_ACCOUTREMENTS);
          runtimeRef.current?.applyAccoutrements(DEFAULT_ACCOUTREMENTS);
          notify('Restored default preferences and look');
        }}
        onClose={() => setPrefsModalOpen(false)}
      />

      <UrlDialog open={urlOpen} onOpen={(u) => void openUrl(u)} onClose={() => setUrlOpen(false)} />
      <ZooModal open={zooOpen} load={loadZooIndex} onPick={(e) => void openZoo(e)} onClose={() => setZooOpen(false)} />
      <NotesModal open={notesOpen} warnings={telemetry.warnings} fidelity={fidelity} frameErrors={telemetry.frameErrors} onClose={() => setNotesOpen(false)} />
      <ShortcutsModal open={keysOpen} onClose={() => setKeysOpen(false)} />
    </div>
  );
};

export default App;
