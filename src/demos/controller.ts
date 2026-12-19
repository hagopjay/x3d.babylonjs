import type { X3DBabylonStudioRuntime } from '../bridge/runtime';
import type { BabylonAccoutrements } from '../bridge/types';
import { defaultParams, type DemoBuild, type DemoDef, type DemoHost, type DemoLive, type Params } from './types';

export interface DemoState {
  def: DemoDef | null;
  params: Params;
  busy: boolean;
  note: string;
  error: string;
  seq: number;
}

type Listener = () => void;

/** Owns the running demo: builds its X3D, loads it into the viewer, drives the live extras and keeps the camera across rebuilds. */
export class DemoController {
  private state: DemoState = { def: null, params: {}, busy: false, note: '', error: '', seq: 0 };
  private listeners = new Set<Listener>();
  private live: DemoLive | void = undefined;
  private extras: any[] = [];
  private unhook: (() => void) | null = null;
  private timer: any = 0;
  private token = 0;
  private lookBase: Partial<BabylonAccoutrements> = {};
  /** the look the running demo opened with */
  get look() { return this.lookBase; }

  constructor(
    private rt: () => X3DBabylonStudioRuntime | null,
    private applyLook: (patch: Partial<BabylonAccoutrements>) => void,
    private notify: (m: string) => void,
    private onLoaded: (res: any, name: string) => void,
  ) {}

  subscribe = (l: Listener) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getState = () => this.state;
  private set(patch: Partial<DemoState>) { this.state = { ...this.state, ...patch, seq: this.state.seq + 1 }; this.listeners.forEach((l) => l()); }

  getHost(): DemoHost | null {
    const rt = this.rt(); const body: any = rt?.body;
    if (!rt || !body) return null;
    const BA = (window as any).BABYLON;
    return {
      B: BA, body, scene: body.scene,
      add: <T,>(o: T): T => {
        const tag = (n: any) => { n.metadata = { ...(n.metadata || {}), aid: true, demo: true }; if ('isPickable' in n) n.isPickable = false; };
        tag(o); (o as any).getChildMeshes?.(false).forEach(tag);
        this.extras.push(o);
        return o;
      },
      objects: (re: RegExp) => {
        const out: any[] = [];
        const defs: Map<string, any> | undefined = (rt as any).world?.defs;
        if (!defs) return out;
        for (const [name, node] of defs) if (re.test(name)) out.push(...body.objectsOfNode(node));
        return out;
      },
      camera: () => body.scene?.activeCamera,
      setField: (def: string, field: string, value: unknown) => {
        const node = (rt as any).world?.defs?.get(def);
        if (node) rt.updateNodeField(node, field, value);
      },
      applyLook: (p) => this.applyLook(p),
      notify: this.notify,
    };
  }

  private teardownLive() {
    try { (this.live as any)?.dispose?.(); } catch (e) { console.warn('[demo] dispose', e); }
    this.live = undefined;
    this.unhook?.(); this.unhook = null;
    for (const o of this.extras) {
      try { (o as any).dispose?.(false, true); } catch (e) { console.warn('[demo] dispose extra', e); }
    }
    this.extras = [];
  }

  /** open a demo (fresh parameters, its look, its first viewpoint) */
  async open(def: DemoDef, over: Params = {}): Promise<void> {
    const params = { ...defaultParams(def), ...over };
    this.lookBase = def.look;
    this.set({ def, params, error: '' });
    this.applyLook(def.look);
    await this.rebuild(true);
  }

  /** leave the demo (called when anything else is opened) */
  close() {
    clearTimeout(this.timer);
    this.token++;
    this.teardownLive();
    if (this.state.def) this.set({ def: null, busy: false, note: '', error: '' });
  }

  async rebuild(first = false): Promise<void> {
    const def = this.state.def, rt = this.rt();
    if (!def || !rt?.body) return;
    const my = ++this.token;
    this.set({ busy: true, error: '' });
    // let the "busy" state paint before the (synchronous) physics and geometry work starts
    await new Promise((r) => setTimeout(r, 16));
    try {
      const params = this.state.params;
      const b: DemoBuild = await def.build(params);
      if (my !== this.token) return;
      const body: any = rt.body;
      const pose = !first && body.pose ? JSON.parse(JSON.stringify(body.pose)) : null;
      this.teardownLive();
      const res = rt.loadXml(b.xml, b.name, { trusted: false });
      if (pose) { try { body.pose = pose; body.applyCamera?.(); } catch { /* keep the viewpoint */ } }
      const host = this.getHost();
      if (host && b.live) {
        this.live = b.live(host, params);
        const L = this.live as DemoLive | undefined;
        // a scene opened past the studio's own paths (runtime.open from a script) leaves the demo rather than feeding its
        // layers into a world they do not belong to
        const world = (rt as any).world;
        if (L?.update) this.unhook = body.addFrameHook((t: number, dt: number) => {
          if ((rt as any).world !== world) { queueMicrotask(() => this.close()); return; }
          L.update!(t, dt);
        });
      }
      this.set({ busy: false, note: b.note || '' });
      if (first) this.onLoaded(res, b.name);
    } catch (e: any) {
      console.error('[demo]', e);
      if (my === this.token) this.set({ busy: false, error: String(e?.message || e) });
    }
  }

  setParam(id: string, value: any) {
    const def = this.state.def; if (!def) return;
    const ctl = def.controls.find((c) => c.id === id); if (!ctl) return;
    const params = { ...this.state.params, [id]: value };
    this.set({ params });
    if (ctl.rebuild) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.rebuild(), 260); }
    else (this.live as DemoLive | undefined)?.set?.(id, value, params);
  }

  applyPreset(values: Params) {
    const def = this.state.def; if (!def) return;
    const params = { ...this.state.params, ...values };
    this.set({ params });
    const needs = Object.keys(values).some((k) => def.controls.find((c) => c.id === k)?.rebuild);
    if (needs) void this.rebuild();
    else for (const k of Object.keys(values)) (this.live as DemoLive | undefined)?.set?.(k, values[k], params);
  }

  reset() { const d = this.state.def; if (!d) return; this.applyLook(d.look); this.set({ params: defaultParams(d) }); void this.rebuild(); }

  randomize() {
    const d = this.state.def; if (!d) return;
    const p: Params = { ...this.state.params };
    for (const c of d.controls) {
      if (c.type === 'range' && c.min != null && c.max != null) { const st = c.step || 0.01; p[c.id] = Math.round((c.min + Math.random() * (c.max - c.min)) / st) * st; }
      else if (c.type === 'select' && c.options && c.id !== 'machine') p[c.id] = c.options[Math.floor(Math.random() * c.options.length)].value;
    }
    this.set({ params: p });
    void this.rebuild();
  }
}
