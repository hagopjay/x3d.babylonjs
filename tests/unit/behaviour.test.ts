// What a scene does over time (ISO/IEC 19775-1 clauses 4.4.8 and 8), played frame by frame on a clock the test moves. No engine and no
// picture: the reader, its clocks and its routes. x3d.loom keeps the same cases in x3d.webgpu/bridge/tools/behaviour.test.js.
import { beforeAll, describe, expect, it } from 'vitest';

let READER: any;
beforeAll(async () => {
  (globalThis as any).ResizeObserver ||= class { observe() {} disconnect() {} };
  await import('../../src/bridge/engineLoader');
  READER = (globalThis as any).__R;
});

const T0 = 1000;                                                                    // '@t' in a scene, and every time below, is seconds after T0
const route = (a: string, af: string, b: string, bf: string) => `<ROUTE fromNode='${a}' fromField='${af}' toNode='${b}' toField='${bf}'/>`;
const at = (t: number) => T0 + t, near = (a: any, b: any) => typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a === b;
/* Plays a scene with a frame every .1 s. `send` holds [time, DEF, field, value]. Gives every value that DEF.field sends, with its frame: [[t, value], ...]. */
function play(R: any, body: string, send: any[], def: string, field: string, until = 3): any[] {
  const w = R.parseX3D(`<X3D profile='Full' version='4.0'><Scene>${body.replace(/@(-?[\d.]+)/g, (_: string, t: string) => String(at(Number(t))))}</Scene></X3D>`);
  const node = (d: string) => w.nodes.find((n: any) => n.def === d), out: any[] = [], emit = R.events.emit; let t = 0;
  R.events.emit = function (this: any, n: any, f: string, v: any) { if (n === node(def) && f === field) out.push([t, v]); return emit.apply(this, arguments); };
  try {
    for (let i = 0; i <= Math.round(until * 10); i++) {
      t = i / 10; R.events.begin(at(t));
      for (const n of w.nodes) if (n.type === 'TimeSensor') R.tickTimeSensor(n, at(t));
      for (const [s, d, f, v] of send) if (near(s, t)) R.receive(node(d), f, v);
      R.events.drain();
    }
  } finally { R.events.emit = emit; }
  return out;
}
const value = (list: any[], t: number) => { const before = list.filter((x) => x[0] <= t + 1e-9); return before.length ? before[before.length - 1][1] : undefined; };
const CASES: Array<[string, (R: any) => any[], any[]]> = [
  ['a ROUTE written twice carries one event (4.4.8.2)', (R) => play(R, `<BooleanFilter DEF='F'/><BooleanToggle DEF='T'/>${route('F', 'inputTrue', 'T', 'set_boolean').repeat(2)}`, [[.5, 'F', 'set_boolean', true]], 'T', 'toggle').map((x) => x[1]), [true]],
  ['a clock that a route starts begins in the same frame (4.4.8.3)', (R) => play(R, `<TimeTrigger DEF='G'/><TimeSensor DEF='C'/>${route('G', 'triggerTime', 'C', 'set_startTime')}`, [[.5, 'G', 'set_boolean', true]], 'C', 'isActive').map((x) => x[0]), [.5, 1.5]],
  ['cycleTime is the moment the cycle began, not the frame that saw it (8.4.1)', (R) => play(R, `<TimeSensor DEF='C' cycleInterval='.75' loop='true' startTime='@.25'/>`, [], 'C', 'cycleTime', 2).map((x) => x[1] - T0), [.25, 1, 1.75]],
  ['without loop the clock ends with the cycle it is in (8.2.4.3)', (R) => { const f = play(R, `<TimeSensor DEF='C' loop='true' startTime='@0'/>`, [[1.4, 'C', 'loop', false]], 'C', 'fraction_changed'); return [f[f.length - 1][0], f[f.length - 1][1]]; }, [2, 1]],
  ['a new cycleInterval keeps the place in the cycle (8.4.1)', (R) => { const f = play(R, `<TimeSensor DEF='C' cycleInterval='2' loop='true' startTime='@0'/>`, [[1, 'C', 'cycleInterval', 4]], 'C', 'fraction_changed'); return [value(f, 1), value(f, 2), value(f, 2.8)]; }, [.5, .75, .95]],
  ['pause, then go on from the same place (8.2.4)', (R) => { const f = play(R, `<TimeSensor DEF='C' cycleInterval='4' loop='true' startTime='@0'/>`, [[1, 'C', 'pauseTime', at(1)], [1.8, 'C', 'resumeTime', at(1.8)]], 'C', 'fraction_changed'); return [value(f, 1.7), value(f, 2.8)]; }, [.25, .5]],
  ['next and previous of an IntegerSequencer listen to TRUE only (30.4.6)', (R) => play(R, `<IntegerSequencer DEF='S' key='0 .5 1' keyValue='7 8 9'/>`, [[0, 'S', 'set_fraction', 0], [.5, 'S', 'next', true], [.6, 'S', 'next', false], [1, 'S', 'next', true], [1.5, 'S', 'previous', true]], 'S', 'value_changed').map((x) => x[1]), [7, 8, 9, 8]],
  ['a list of vectors changes its shape for the field it enters', (R) => { const v = play(R, `<CoordinateInterpolator DEF='A' key='0 1' keyValue='0 0 0 1 1 1'/><PositionInterpolator DEF='P' key='0 1' keyValue='0 0 0 1 0 0'/>${route('A', 'value_changed', 'P', 'set_keyValue')}`, [[.5, 'A', 'set_fraction', 1], [1, 'P', 'set_fraction', .5]], 'P', 'value_changed'); return [v.length, Array.from(v[v.length - 1][1]).every(Number.isFinite)]; }, [1, true]],
];

describe('what a scene does over time', () => {
  for (const [name, run, want] of CASES) it(name, () => {
    const got = run(READER);
    expect(got.length === want.length && got.every((v, i) => near(v, want[i])), `${JSON.stringify(got)} should be ${JSON.stringify(want)}`).toBe(true);
  });
});
