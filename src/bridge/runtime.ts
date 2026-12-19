import { ensureEngineLoaded, getEngineGlobals } from './engineLoader';
import type {
  BabylonAccoutrements,
  NavMode,
  SceneTelemetry,
  StudioPreferences,
  ViewpointInfo,
  X3DNodeRecord,
  X3DWorld,
} from './types';

export interface LoadResult {
  world: X3DWorld;
  sourceXml: string;
  title: string;
  viewpoints: ViewpointInfo[];
  warnings: string[];
}

export class X3DStudioRuntime {
  public body: any = null;
  public world: X3DWorld | null = null;
  public sourceXml = '';
  public sourceName = 'First Light';
  private canvas: HTMLCanvasElement | null = null;
  private prefs: StudioPreferences | null = null;
  private acc: BabylonAccoutrements | null = null;
  private callbacks: {
    onViewpointChange?: () => void;
    onNodePicked?: (node: X3DNodeRecord) => void;
    onNote?: (msg: string) => void;
  } = {};
  private timeSensorEnabledCache = new Map<number, boolean>();
  private notesList: string[] = [];

  public async init(
    canvas: HTMLCanvasElement,
    prefs: StudioPreferences,
    acc: BabylonAccoutrements,
    callbacks?: {
      onViewpointChange?: () => void;
      onNodePicked?: (node: X3DNodeRecord) => void;
      onNote?: (msg: string) => void;
    },
  ): Promise<void> {
    this.canvas = canvas;
    this.prefs = prefs;
    this.acc = acc;
    if (callbacks) this.callbacks = callbacks;

    await ensureEngineLoaded();
    const { Body, X3DSAI } = getEngineGlobals();

    if (this.body) {
      this.disposeBody();
    }

    const body = new Body(canvas, {
      engineMode: prefs.engineMode,
      tone: acc.tone,
      exposure: acc.exposure,
      contrast: acc.contrast,
      onViewpointBind: () => this.callbacks.onViewpointChange?.(),
      onCanvasPickNode: (node: X3DNodeRecord) => this.callbacks.onNodePicked?.(node),
      onNote: (msg: string) => {
        if (!this.notesList.includes(msg)) this.notesList.push(msg);
        this.callbacks.onNote?.(msg);
      },
    });
    await body.init();
    body.camPrefs = Object.assign({}, prefs.camera);
    body._flyKeys = new Set<string>();
    X3DSAI.setBody(body);
    this.body = body;
  }

  public disposeBody(): void {
    if (!this.body) return;
    try { this.body.clearWorld(); } catch { /* ignore */ }
    try { if (this.body._ro) this.body._ro.disconnect(); } catch { /* ignore */ }
    try { if (this.body.scene) this.body.scene.dispose(); } catch { /* ignore */ }
    try { if (this.body.engine) this.body.engine.dispose(); } catch { /* ignore */ }
    this.body = null;
  }

  public async reinitEngine(prefs: StudioPreferences, acc: BabylonAccoutrements): Promise<void> {
    if (!this.canvas) return;
    const savedXml = this.sourceXml;
    const savedName = this.sourceName;
    await this.init(this.canvas, prefs, acc, this.callbacks);
    if (savedXml) {
      this.loadXml(savedXml, savedName);
    }
  }

  public applyPreferences(prefs: StudioPreferences): void {
    this.prefs = prefs;
    if (!this.body) return;
    this.body.camPrefs = Object.assign({}, prefs.camera);
    if (this.body.engine && prefs.hardwareScale) {
      this.body.engine.setHardwareScalingLevel(1 / Math.max(0.5, Math.min(2, prefs.hardwareScale)));
    }
  }

  public applyAccoutrements(acc: BabylonAccoutrements): void {
    this.acc = acc;
    if (!this.body || !this.body.applyAccoutrements) return;
    this.body.applyAccoutrements(Object.assign({}, acc, { hardwareScale: this.prefs?.hardwareScale ?? 1 }));
  }

  public loadXml(xml: string, name: string): LoadResult {
    const { R, BR } = getEngineGlobals();
    if (!this.body) throw new Error('Runtime not initialized');
    this.notesList = [];
    const world: X3DWorld = R.parseX3D(xml);
    this.world = world;
    this.sourceXml = xml;
    this.sourceName = name;

    this.timeSensorEnabledCache.clear();
    this.body.timeSensors = world.nodes.filter((n) => n.type === 'TimeSensor');
    for (const ts of this.body.timeSensors) {
      this.timeSensorEnabledCache.set(ts.id, ts.f.enabled !== false);
    }

    BR.body = this.body;
    this.body.started = false;
    this.body.setWorld(world, window.location.href, (u: string) => u);

    if (!this.body.bound) {
      const firstVp = world.nodes.find((n) => n.type === 'Viewpoint' || n.type === 'OrthoViewpoint' || n.type === 'GeoViewpoint');
      if (firstVp) {
        this.body.bindViewpoint(firstVp, true);
      } else {
        // Auto-frame when scene declares no Viewpoint
        this.body.pose = { pos: [0, 2, 10], q: [0, 0, 0, 1], center: [0, 0, 0], fov: 0.7854 };
        this.body.started = true;
        this.body.fitScene([0.35, -0.35, -0.86]);
      }
    }

    if (this.acc) this.applyAccoutrements(this.acc);

    const wi = world.nodes.find((n) => n.type === 'WorldInfo');
    const title = (wi && wi.f.title) || name;
    const viewpoints = this.getViewpoints();
    return {
      world,
      sourceXml: xml,
      title,
      viewpoints,
      warnings: [...(world.warnings || []), ...this.notesList],
    };
  }

  public async openFile(file: File): Promise<LoadResult> {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const isGzip = file.name.toLowerCase().endsWith('.x3dz') || (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b);
    let xmlText = '';
    if (isGzip) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Browser does not support DecompressionStream("gzip") for .x3dz decompression');
      }
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      xmlText = await new Response(stream).text();
    } else {
      xmlText = new TextDecoder().decode(bytes);
    }
    return this.loadXml(xmlText, file.name);
  }

  public exportX3D(): { xml: string; version: string; nodeTypes: string[]; losses: string[] } {
    const { X3DWriter } = getEngineGlobals();
    if (!this.world) return { xml: this.sourceXml, version: '4.1', nodeTypes: [], losses: [] };
    return X3DWriter.write(
      { type: 'Scene', f: { children: this.world.children }, routes: this.world.routes },
      { generator: 'X3D-Babylon 4.1 Studio' },
    );
  }

  public getViewpoints(): ViewpointInfo[] {
    if (!this.world) return [];
    const list: ViewpointInfo[] = [];
    const walk = (arr: X3DNodeRecord[], groupName?: string) => {
      for (const n of arr) {
        if (!n) continue;
        if (n.type === 'Viewpoint' || n.type === 'OrthoViewpoint' || n.type === 'GeoViewpoint') {
          list.push({
            node: n,
            label: n.f.description || n.def || `${n.type} #${n.id}`,
            kind: n.type,
            groupName,
            isBound: this.body?.bound === n || !!n.f.isBound,
          });
        } else if (n.type === 'ViewpointGroup' && n.f.displayed !== false) {
          walk(n.f.children || [], n.f.description || n.def || 'Group');
        } else if (n.f && Array.isArray(n.f.children)) {
          walk(n.f.children, groupName);
        }
      }
    };
    walk(this.world.children);
    // Include any viewpoints not found in root children
    for (const n of this.world.nodes) {
      if ((n.type === 'Viewpoint' || n.type === 'OrthoViewpoint' || n.type === 'GeoViewpoint') && !list.some((x) => x.node === n)) {
        list.push({
          node: n,
          label: n.f.description || n.def || `${n.type} #${n.id}`,
          kind: n.type,
          isBound: this.body?.bound === n || !!n.f.isBound,
        });
      }
    }
    return list;
  }

  public bindViewpoint(node: X3DNodeRecord): void {
    if (!this.body) return;
    this.body.bindViewpoint(node, true);
  }

  public cycleViewpoint(delta: number): ViewpointInfo | null {
    const vps = this.getViewpoints();
    if (!vps.length) return null;
    const idx = Math.max(0, vps.findIndex((v) => v.isBound));
    const next = vps[(idx + delta + vps.length) % vps.length];
    this.bindViewpoint(next.node);
    return next;
  }

  public captureCurrentViewpoint(label?: string): ViewpointInfo | null {
    const { R } = getEngineGlobals();
    if (!this.body || !this.world || !this.body.pose) return null;
    const p = this.body.pose;
    const aa = R.quat.toAxisAngle(p.q || [0, 0, 0, 1]);
    const vps = this.getViewpoints();
    const desc = label || `Captured View ${vps.length + 1}`;
    const defName = `CapturedView_${vps.length + 1}`;
    const nextId = Math.max(1000, ...this.world.nodes.map((n) => n.id || 0)) + 1;
    const vpNode: X3DNodeRecord = {
      id: nextId,
      type: p.ortho ? 'OrthoViewpoint' : 'Viewpoint',
      def: defName,
      f: {
        description: desc,
        position: [+p.pos[0].toFixed(4), +p.pos[1].toFixed(4), +p.pos[2].toFixed(4)],
        orientation: aa.map((x: number) => +x.toFixed(5)),
        centerOfRotation: [+p.center[0].toFixed(4), +p.center[1].toFixed(4), +p.center[2].toFixed(4)],
        fieldOfView: p.ortho ? p.ortho.f.slice() : +Number(p.fov || 0.7854).toFixed(4),
        jump: true,
        isBound: false,
      },
    };
    this.world.children.unshift(vpNode);
    this.world.nodes.push(vpNode);
    this.world.defs[defName] = vpNode;
    this.body.bindViewpoint(vpNode, true);
    return { node: vpNode, label: desc, kind: vpNode.type as any, isBound: true };
  }

  public setNavMode(mode: NavMode): void {
    if (!this.body) return;
    this.body.navMode = mode;
    if (mode !== 'fly' && this.body._flyKeys) this.body._flyKeys.clear();
  }

  public setAutoOrbit(on: boolean): void {
    if (this.body) this.body.autoOrbit = on;
  }

  public setOrthoMode(on: boolean): void {
    if (this.body && this.body.setOrthoMode) this.body.setOrthoMode(on);
  }

  public fitScene(dir?: [number, number, number]): void {
    if (this.body && this.body.fitScene) this.body.fitScene(dir);
  }

  public toggleNodeVisibility(node: X3DNodeRecord): void {
    if (!this.body) return;
    const cur = node.f.visible !== false;
    node.f.visible = !cur;
    const recs = this.body.recs?.get(node.id) || (this.body.rec.get(node.id) ? [this.body.rec.get(node.id)] : []);
    for (const r of recs) {
      if (r && r.tn && !r.tn.isDisposed()) r.tn.setEnabled(node.f.visible);
    }
  }

  public selectNode(node: X3DNodeRecord | null, onGizmoSync?: (n: X3DNodeRecord) => void): void {
    if (!this.body || !this.body.attachGizmoToX3DNode) return;
    this.body.attachGizmoToX3DNode(node, onGizmoSync);
  }

  public updateNodeField(node: X3DNodeRecord, fieldName: string, value: any): void {
    const { R } = getEngineGlobals();
    node.f[fieldName] = value;
    node.version = (node.version || 0) + 1;
    try {
      R.receive(node, fieldName, value);
    } catch { /* ignore */ }
    if (this.body) {
      try {
        this.body.changed(node, fieldName);
      } catch { /* ignore */ }
    }
  }

  public toggleTimeSensors(running: boolean): void {
    if (!this.body || !this.body.timeSensors) return;
    for (const ts of this.body.timeSensors) {
      if (!running) {
        if (!this.timeSensorEnabledCache.has(ts.id)) this.timeSensorEnabledCache.set(ts.id, ts.f.enabled !== false);
        ts.f.enabled = false;
      } else {
        ts.f.enabled = this.timeSensorEnabledCache.get(ts.id) ?? true;
      }
    }
  }

  public handleKeyDown(e: KeyboardEvent): void {
    if (!this.body || !this.body._flyKeys) return;
    this.body._flyKeys.add(e.code);
  }

  public handleKeyUp(e: KeyboardEvent): void {
    if (!this.body || !this.body._flyKeys) return;
    this.body._flyKeys.delete(e.code);
  }

  public getTelemetry(): SceneTelemetry {
    const { CAT, BR } = getEngineGlobals();
    const b = this.body;
    const sc = b?.scene;
    let triangles = 0;
    let meshes = 0;
    let splats = 0;
    if (sc) {
      for (const m of sc.meshes) {
        if (m.metadata && (m.metadata.sky || m.metadata.aid)) continue;
        if (m.isEnabled() && m.isVisible) {
          meshes++;
          if (m.getTotalIndices) triangles += Math.floor(m.getTotalIndices() / 3);
        }
      }
    }
    if (b?._splatRecords) {
      for (const sr of b._splatRecords) splats += sr.count || 0;
    }
    const p = b?.pose || { pos: [0, 0, 10], center: [0, 0, 0], fov: 0.7854, ortho: false };
    return {
      backend: b?.backendKind || 'WebGL2',
      gpuDescription: b?.adapterInfo?.description || 'Initializing...',
      fps: b?.fps ? Math.round(b.fps()) : 0,
      meshes,
      triangles,
      splats,
      nodeCount: this.world?.nodes.length || 0,
      routeCount: this.world?.routes.length || 0,
      camPos: [p.pos[0], p.pos[1], p.pos[2]],
      camCenter: [p.center[0], p.center[1], p.center[2]],
      camFov: p.fov || 0.7854,
      isOrtho: !!p.ortho,
      catalogueNodes: CAT ? Object.keys(CAT.nodes).length : 267,
      bridgedSpecs: BR?.specs ? BR.specs.size : 0,
      warnings: [...(this.world?.warnings || []), ...this.notesList],
    };
  }
}
