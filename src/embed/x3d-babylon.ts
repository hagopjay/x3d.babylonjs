import { X3DBabylonStudioRuntime, type LoadResult } from '../bridge/runtime';
import { DEFAULT_ACCOUTREMENTS, DEFAULT_PREFS, type BabylonAccoutrements, type EngineMode } from '../bridge/types';

/**
 * <x3d-babylon src="scene.x3d"></x3d-babylon>
 *
 * Attributes: src, backend (auto|webgpu|webgl2, read once at start), tone (neutral|aces|standard|none), exposure, bloom, shadows, ao, glow,
 *             env (studio|observatory|warm-hall|neutral-grey|none), keep-running (draw while off screen),
 *             autorotate, trusted (let Script nodes run), loading (lazy|eager), viewpoint (index or label), controls (show the viewpoint bar)
 * Inline scene: <x3d-babylon><script type="application/x3d+xml"> ...X3D... </script></x3d-babylon>
 * Methods:    load(url) · loadXml(xml, name?) · viewpoints · bindViewpoint(i) · screenshot(scale?) → Blob · fit() · runtime
 * Events:     load (detail: {title, viewpoints, warnings}) · error (detail: {message}) · viewpointchange
 */
const STYLE = `
:host { display: block; position: relative; width: 100%; height: 360px; background: #0b0f17; border-radius: 10px; overflow: hidden; contain: content; }
.host { position: absolute; inset: 0; }
.host > canvas { width: 100%; height: 100%; display: block; outline: none; touch-action: none; }
.msg { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px; text-align: center; color: #9db0cc; font: 13px/1.4 system-ui, sans-serif; pointer-events: none; }
.msg.err { color: #ffb4b4; }
.bar { position: absolute; left: 8px; right: 8px; bottom: 8px; display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
.bar button { flex: none; background: rgba(12,16,26,.78); color: #e8eefb; border: 1px solid rgba(255,255,255,.18); border-radius: 999px; padding: 4px 10px; font: 11px system-ui, sans-serif; cursor: pointer; backdrop-filter: blur(6px); }
.bar button:hover, .bar button.on { border-color: #7ed6ff; }
`;

const BOOL = (v: string | null) => v !== null && v !== 'false' && v !== '0';

export class X3DBabylonElement extends HTMLElement {
  static observedAttributes = ['src', 'tone', 'exposure', 'bloom', 'shadows', 'ao', 'glow', 'env', 'autorotate', 'controls'];
  readonly runtime = new X3DBabylonStudioRuntime();
  private hostEl!: HTMLDivElement;
  private msgEl!: HTMLDivElement;
  private barEl!: HTMLDivElement;
  private ready: Promise<void> | null = null;
  private seq = 0;
  private io: IntersectionObserver | null = null;
  private vis: IntersectionObserver | null = null;
  private offscreen = false;
  private acc: BabylonAccoutrements = { ...DEFAULT_ACCOUTREMENTS, outline: false, gizmoMode: 'none' };

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${STYLE}</style><div class="host"></div><div class="msg"></div><div class="bar" hidden></div>`;
    this.hostEl = root.querySelector('.host') as HTMLDivElement;
    this.msgEl = root.querySelector('.msg') as HTMLDivElement;
    this.barEl = root.querySelector('.bar') as HTMLDivElement;
  }

  get viewpoints() { return this.runtime.getViewpoints(); }

  connectedCallback() {
    const start = () => { void this.startup(); };
    if (this.getAttribute('loading') === 'lazy' && 'IntersectionObserver' in window) {
      this.io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { this.io?.disconnect(); start(); } });
      this.io.observe(this);
      this.say('Scrolls into view to load…');
    } else start();
  }

  disconnectedCallback() {
    this.io?.disconnect();
    this.vis?.disconnect();
    this.vis = null;
    this.seq++;
    this.runtime.dispose();
    this.ready = null;
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null) {
    if (!this.ready) return;
    if (name === 'src') { if (value) void this.load(value); return; }
    if (name === 'controls') { this.renderBar(); return; }
    this.readLook();
    this.runtime.applyAccoutrements(this.acc);
    if (name === 'autorotate') this.runtime.setAutoOrbit(BOOL(value));
  }

  private say(text: string, err = false) {
    this.msgEl.textContent = text;
    this.msgEl.className = 'msg' + (err ? ' err' : '');
    this.msgEl.hidden = !text;
  }

  private readLook() {
    const a = this.acc, g = (n: string) => this.getAttribute(n);
    const tone = g('tone'); if (tone) a.tone = tone as any;
    const ex = g('exposure'); if (ex !== null && !isNaN(+ex)) a.exposure = +ex;
    a.bloom = BOOL(g('bloom')); if (a.bloom) { a.bloomThreshold = 0.8; a.bloomWeight = 0.35; }
    a.shadows = g('shadows') === null ? true : BOOL(g('shadows'));
    a.ao = BOOL(g('ao')); a.glow = BOOL(g('glow'));
    const env = g('env'); if (env) a.envPreset = env as any;
  }

  private startup(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      this.say('Loading the viewer…');
      try {
        this.readLook();
        const be = this.getAttribute('backend');
        const prefs = { ...DEFAULT_PREFS, engineMode: (be === 'webgpu' || be === 'webgl2' ? be : 'auto') as EngineMode };
        await this.runtime.init(this.hostEl, prefs, this.acc, {
          onViewpointChange: () => { this.renderBar(); this.dispatchEvent(new CustomEvent('viewpointchange')); },
          onContextLost: () => this.say('The graphics context was lost; Babylon restores it by itself.'),
          onContextRestored: () => this.say(''),
        });
        this.runtime.setAutoOrbit(BOOL(this.getAttribute('autorotate')));
        // an element scrolled out of view stops drawing (and running its events) until it is back; keep-running opts out
        if ('IntersectionObserver' in window && !this.hasAttribute('keep-running')) {
          this.vis = new IntersectionObserver((es) => {
            this.offscreen = !es[es.length - 1].isIntersecting;
            this.runtime.body?.setPaused?.(this.offscreen);
          });
          this.vis.observe(this);
        }
        const inline = this.querySelector('script[type="application/x3d+xml"], script[type="model/x3d+xml"]');
        const src = this.getAttribute('src');
        if (src) await this.loadNow(src);
        else if (inline?.textContent?.trim()) await this.loadXmlNow(inline.textContent, 'inline scene');
        else this.say('Set the src attribute or add an inline X3D script.');
      } catch (e: any) { this.fail(e); }
    })();
    return this.ready;
  }

  private fail(e: any) {
    const message = String(e?.message || e);
    this.say(message, true);
    this.dispatchEvent(new CustomEvent('error', { detail: { message } }));
  }

  private done(res: LoadResult) {
    this.say('');
    const vp = this.getAttribute('viewpoint');
    if (vp) {
      const list = this.runtime.getViewpoints();
      const i = /^\d+$/.test(vp) ? +vp : list.findIndex((v) => v.label === vp);
      if (i >= 0 && list[i]) this.runtime.bindViewpoint(list[i].node);
    }
    this.renderBar();
    this.dispatchEvent(new CustomEvent('load', { detail: { title: res.title, viewpoints: res.viewpoints, warnings: res.warnings } }));
  }

  async load(url: string) { await this.startup(); return this.loadNow(url); }
  async loadXml(xml: string, name = 'scene') { await this.startup(); return this.loadXmlNow(xml, name); }

  private async loadNow(url: string) {
    const my = ++this.seq;
    this.say('Loading ' + url + '…');
    try {
      const src = await this.runtime.fetchSource(new URL(url, document.baseURI).href);
      if (my !== this.seq) return;
      src.trusted = BOOL(this.getAttribute('trusted'));
      const res = await this.runtime.open(src);
      if (my === this.seq) this.done(res);
    } catch (e) { if (my === this.seq) this.fail(e); }
  }

  private async loadXmlNow(xml: string, name: string) {
    const my = ++this.seq;
    try {
      const res = await this.runtime.open({ name, xml, trusted: BOOL(this.getAttribute('trusted')) });
      if (my === this.seq) this.done(res);
    } catch (e) { if (my === this.seq) this.fail(e); }
  }

  bindViewpoint(i: number) { const v = this.runtime.getViewpoints()[i]; if (v) this.runtime.bindViewpoint(v.node); }
  screenshot(scale = 1) { return this.runtime.screenshot(scale); }
  fit() { this.runtime.fitScene(); }
  /** 'WebGPU' or 'WebGL2', once started. */
  get backend() { return this.runtime.body?.backendKind || ''; }
  /** True while the element is out of view and not drawing. */
  get paused() { return !!this.runtime.body?.isPaused?.(); }

  private renderBar() {
    const on = this.hasAttribute('controls') && this.getAttribute('controls') !== 'false';
    const list = on && this.ready ? this.runtime.getViewpoints() : [];
    this.barEl.hidden = list.length < 2;
    this.barEl.textContent = '';
    list.forEach((v, i) => {
      const b = document.createElement('button');
      b.textContent = v.label || `View ${i + 1}`;
      b.onclick = () => this.runtime.bindViewpoint(v.node);
      this.barEl.appendChild(b);
    });
  }
}

if (!customElements.get('x3d-babylon')) customElements.define('x3d-babylon', X3DBabylonElement);
export default X3DBabylonElement;
