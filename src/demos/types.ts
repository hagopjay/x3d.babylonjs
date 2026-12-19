import type { BabylonAccoutrements } from '../bridge/types';

export type Params = Record<string, any>;

export interface DemoControl {
  id: string;
  label: string;
  type: 'range' | 'toggle' | 'select' | 'color' | 'button';
  group?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string; label: string }>;
  value?: any;
  /** true: a change rebuilds the X3D scene (debounced). false/omitted: applied live through `DemoLive.set`. */
  rebuild?: boolean;
  hint?: string;
  /** hide the control unless this returns true */
  when?: (p: Params) => boolean;
}

export interface DemoPreset { name: string; values: Params }

/** What a demo gets to work with once its X3D scene is live. */
export interface DemoHost {
  /** the BABYLON namespace */
  B: any;
  body: any;
  scene: any;
  /** adopt a Babylon node made next to the X3D scene: tagged as a studio helper (not exported, not picked, not in the scene bounds) and disposed on rebuild */
  add<T>(obj: T): T;
  /** Babylon meshes behind the X3D nodes whose DEF matches */
  objects(re: RegExp): any[];
  /** the bound camera (Babylon) */
  camera(): any;
  /** change a field of an X3D node by DEF (lights, materials…) */
  setField(def: string, field: string, value: unknown): void;
  applyLook(patch: Partial<BabylonAccoutrements>): void;
  notify(msg: string): void;
}

export interface DemoLive {
  update?(t: number, dt: number): void;
  set?(id: string, value: any, params: Params): void;
  dispose?(): void;
}

export interface DemoAction { id: string; label: string; run(params: Params, host: DemoHost): Promise<string> }

export interface DemoBuild {
  xml: string;
  name: string;
  /** called once the scene is live; return the live extras */
  live?: (host: DemoHost, params: Params) => DemoLive | void;
  /** short line under the title for this particular configuration */
  note?: string;
}

export interface DemoDef {
  id: string;
  title: string;
  tagline: string;
  /** one letter or emoji for the menu */
  glyph: string;
  accent: string;
  about: string;
  credit?: string;
  controls: DemoControl[];
  presets?: DemoPreset[];
  look: Partial<BabylonAccoutrements>;
  actions?: DemoAction[];
  build(params: Params): Promise<DemoBuild>;
}

export const defaultParams = (d: DemoDef): Params => {
  const p: Params = {};
  for (const c of d.controls) if (c.type !== 'button') p[c.id] = c.value;
  return p;
};
