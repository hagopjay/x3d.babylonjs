export type EngineMode = 'auto' | 'webgpu' | 'webgl2';
export type TransitionCurve = 'auto' | 'smoothstep' | 'cubic' | 'quintic' | 'exponential' | 'linear' | 'teleport';
export type PathMode = 'spherical' | 'cartesian';
export type NavMode = 'examine' | 'fly' | 'turntable';
export type GizmoMode = 'none' | 'position' | 'rotation' | 'scale';
export type ToneMode = 'neutral' | 'aces' | 'standard' | 'none';
export type EnvPreset = 'studio' | 'observatory' | 'warm-hall' | 'neutral-grey' | 'authored' | 'none';

export interface CameraPrefs {
  curve: TransitionCurve;
  pathMode: PathMode;
  duration: number;
  orbitSensitivity: number;
  invertY: boolean;
  flySpeed: number;
  autoOrbitSpeed: number;
}

export interface StudioPreferences {
  engineMode: EngineMode;
  hardwareScale: number;
  camera: CameraPrefs;
}

export interface BabylonAccoutrements {
  tone: ToneMode;
  exposure: number;
  contrast: number;
  msaaSamples: number;
  fxaa: boolean;
  bloom: boolean;
  bloomThreshold: number;
  bloomWeight: number;
  bloomKernel: number;
  vignette: boolean;
  vignetteWeight: number;
  grain: boolean;
  grainIntensity: number;
  sharpen: boolean;
  chromaticAberration: boolean;
  envPreset: EnvPreset;
  envIntensity: number;
  headlight: 'auto' | 'on' | 'off';
  headlightIntensity: number;
  shadows: boolean;
  shadowResolution: number;
  shadowFilter: 'pcf' | 'poisson';
  showGrid: boolean;
  wireframe: boolean;
  clayMode: boolean;
  boundingBoxes: boolean;
  gizmoMode: GizmoMode;
}

export interface X3DNodeRecord {
  id: number;
  type: string;
  def: string | null;
  f: Record<string, any>;
  version?: number;
  out?: Record<string, any[]>;
}

export interface X3DRouteRecord {
  from: X3DNodeRecord;
  fromField: string;
  to: X3DNodeRecord;
  toField: string;
  label?: string;
  discrete?: boolean;
}

export interface X3DWorld {
  children: X3DNodeRecord[];
  nodes: X3DNodeRecord[];
  defs: Record<string, X3DNodeRecord>;
  routes: X3DRouteRecord[];
  warnings: string[];
}

export interface ViewpointInfo {
  node: X3DNodeRecord;
  label: string;
  kind: 'Viewpoint' | 'OrthoViewpoint' | 'GeoViewpoint';
  groupName?: string;
  isBound: boolean;
}

export interface SceneTelemetry {
  backend: 'WebGPU' | 'WebGL2';
  gpuDescription: string;
  fps: number;
  meshes: number;
  triangles: number;
  splats: number;
  nodeCount: number;
  routeCount: number;
  camPos: [number, number, number];
  camCenter: [number, number, number];
  camFov: number;
  isOrtho: boolean;
  catalogueNodes: number;
  bridgedSpecs: number;
  warnings: string[];
}

export interface SampleScene {
  id: string;
  title: string;
  subtitle: string;
  x3dVersion: '4.0' | '4.1';
  tags: string[];
  getXml: () => string;
}

export const DEFAULT_PREFS: StudioPreferences = {
  engineMode: 'auto',
  hardwareScale: 1,
  camera: {
    curve: 'auto',
    pathMode: 'spherical',
    duration: 0.85,
    orbitSensitivity: 1,
    invertY: false,
    flySpeed: 1,
    autoOrbitSpeed: 0.32,
  },
};

export const DEFAULT_ACCOUTREMENTS: BabylonAccoutrements = {
  tone: 'neutral',
  exposure: 1.0,
  contrast: 1.0,
  msaaSamples: 1,
  fxaa: true,
  bloom: false,
  bloomThreshold: 1.1,
  bloomWeight: 0.18,
  bloomKernel: 48,
  vignette: false,
  vignetteWeight: 1.3,
  grain: false,
  grainIntensity: 5,
  sharpen: false,
  chromaticAberration: false,
  envPreset: 'studio',
  envIntensity: 0.45,
  headlight: 'auto',
  headlightIntensity: 1.0,
  shadows: true,
  shadowResolution: 1024,
  shadowFilter: 'pcf',
  showGrid: false,
  wireframe: false,
  clayMode: false,
  boundingBoxes: false,
  gizmoMode: 'none',
};
