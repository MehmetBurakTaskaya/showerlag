import { ultimate, type Boiler, type Flush, type LaneSpec, type Setup, type Style } from '../sim';

export interface AppState {
  lanes: [LaneSpec, LaneSpec, LaneSpec];
  delay: number;
  tau: number;
  hot: number;
  cold: number;
  target: number;
  valve: number;
  startTap: number;
  band: number;
  hotLimit: number;
  coldLimit: number;
  reaction: number;
  noise: number;
  flush: Flush & { on: boolean };
  boiler: Boiler & { on: boolean };
  duration: number;
  /** Simulated seconds per second of wall time. */
  speed: number;
  seed: number;
}

/** Fifty steps per simulated second; every delay on the slider is a whole number of them. */
export const DT = 0.02;

export const SPEEDS = [1, 2, 4, 8, 16] as const;

export interface StyleInfo {
  label: string;
  /** How the verdict refers to a lane of this style. */
  name: string;
  /** What the lane's gain slider means, or null if the style has none. */
  gainLabel: string | null;
  min: number;
  max: number;
  step: number;
  gain: number;
}

export const STYLE_INFO: Record<Style, StyleInfo> = {
  impatient: {
    label: 'Impatient',
    name: 'the impatient one',
    gainLabel: 'share of the error turned per look',
    min: 0.05,
    max: 2,
    step: 0.05,
    gain: 1,
  },
  patient: {
    label: 'Patient',
    name: 'the patient one',
    gainLabel: 'share of the error turned per move',
    min: 0.05,
    max: 2,
    step: 0.05,
    gain: 0.6,
  },
  anticipating: {
    label: 'Anticipating',
    name: 'the one who anticipates',
    gainLabel: 'share of the expected error turned per look',
    min: 0.05,
    max: 2,
    step: 0.05,
    gain: 0.9,
  },
  bang: {
    label: 'Bang-bang',
    name: 'the bang-bang lane',
    gainLabel: null,
    min: 1,
    max: 1,
    step: 1,
    gain: 1,
  },
  p: {
    label: 'Proportional',
    name: 'the proportional controller',
    gainLabel: 'loop gain K',
    min: 0.05,
    max: 5,
    step: 0.01,
    gain: 0.6,
  },
  pi: {
    label: 'PI, tuned for the delay',
    name: 'the PI controller',
    gainLabel: 'times the tuned gain',
    min: 0.25,
    max: 6,
    step: 0.05,
    gain: 1,
  },
  smith: {
    label: 'Smith predictor',
    name: 'the Smith predictor',
    gainLabel: 'times the tuned gain',
    min: 0.25,
    max: 6,
    step: 0.05,
    gain: 1,
  },
};

export const LIMITS = {
  delay: [0, 15, 0.1],
  tau: [0.5, 8, 0.1],
  hot: [40, 70, 1],
  cold: [2, 25, 1],
  target: [30, 44, 0.5],
  valve: [1, 5, 0.1],
  startTap: [0, 1, 0.05],
  band: [0.5, 3, 0.1],
  hotLimit: [40, 55, 0.5],
  coldLimit: [15, 35, 0.5],
  reaction: [0.2, 5, 0.1],
  noise: [0, 2, 0.05],
  flushAt: [5, 590, 5],
  flushDrop: [0.1, 0.9, 0.05],
  flushDuration: [2, 120, 1],
  boilerAt: [5, 590, 5],
  boilerDrop: [2, 25, 1],
  boilerRamp: [10, 300, 10],
  duration: [60, 600, 30],
  seed: [0, 999999, 1],
} as const;

export const DEFAULT_STATE: AppState = {
  lanes: [
    { style: 'impatient', gain: 1 },
    { style: 'patient', gain: 0.6 },
    { style: 'pi', gain: 1 },
  ],
  delay: 6,
  tau: 1.5,
  hot: 55,
  cold: 12,
  target: 38,
  valve: 1,
  startTap: 0,
  band: 1,
  hotLimit: 45,
  coldLimit: 30,
  reaction: 1,
  noise: 0.3,
  flush: { on: false, at: 60, drop: 0.5, duration: 15 },
  boiler: { on: false, at: 40, drop: 12, ramp: 60 },
  duration: 120,
  speed: 4,
  // The year O. J. M. Smith published his predictor for loops with dead time.
  seed: 1957,
};

export function cloneState(state: AppState): AppState {
  return {
    ...state,
    lanes: state.lanes.map((lane) => ({ ...lane })) as AppState['lanes'],
    flush: { ...state.flush },
    boiler: { ...state.boiler },
  };
}

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));

function snap(value: number, [lo, hi, step]: readonly [number, number, number]): number {
  if (!Number.isFinite(value)) return lo;
  const snapped = lo + Math.round((clamp(value, lo, hi) - lo) / step) * step;
  return Number(clamp(snapped, lo, hi).toFixed(6));
}

/** Pulls every value onto its slider and keeps the target strictly between the supplies. */
export function normalise(state: AppState): AppState {
  const s = cloneState(state);
  s.delay = snap(s.delay, LIMITS.delay);
  s.tau = snap(s.tau, LIMITS.tau);
  s.hot = snap(s.hot, LIMITS.hot);
  s.cold = snap(s.cold, LIMITS.cold);
  s.target = clamp(snap(s.target, LIMITS.target), s.cold + 3, s.hot - 3);
  s.valve = snap(s.valve, LIMITS.valve);
  s.startTap = snap(s.startTap, LIMITS.startTap);
  s.band = snap(s.band, LIMITS.band);
  s.hotLimit = Math.max(snap(s.hotLimit, LIMITS.hotLimit), s.target + s.band);
  s.coldLimit = Math.min(snap(s.coldLimit, LIMITS.coldLimit), s.target - s.band);
  s.reaction = snap(s.reaction, LIMITS.reaction);
  s.noise = snap(s.noise, LIMITS.noise);
  s.flush.at = snap(s.flush.at, LIMITS.flushAt);
  s.flush.drop = snap(s.flush.drop, LIMITS.flushDrop);
  s.flush.duration = snap(s.flush.duration, LIMITS.flushDuration);
  s.boiler.at = snap(s.boiler.at, LIMITS.boilerAt);
  s.boiler.drop = snap(s.boiler.drop, LIMITS.boilerDrop);
  s.boiler.ramp = snap(s.boiler.ramp, LIMITS.boilerRamp);
  s.duration = snap(s.duration, LIMITS.duration);
  s.seed = snap(s.seed, LIMITS.seed);
  if (!SPEEDS.includes(s.speed as (typeof SPEEDS)[number])) s.speed = DEFAULT_STATE.speed;
  for (const lane of s.lanes) {
    const info = STYLE_INFO[lane.style];
    lane.gain = Number(clamp(lane.gain, info.min, info.max).toFixed(4));
  }
  return s;
}

const trim = (value: number) => String(Number(value.toPrecision(6)));

export function encodeState(state: AppState): string {
  const { flush: f, boiler: b } = state;
  return new URLSearchParams({
    lanes: state.lanes.map((lane) => `${lane.style}:${trim(lane.gain)}`).join(','),
    delay: trim(state.delay),
    lag: trim(state.tau),
    hot: trim(state.hot),
    cold: trim(state.cold),
    target: trim(state.target),
    valve: trim(state.valve),
    tap: trim(state.startTap),
    band: trim(state.band),
    scald: trim(state.hotLimit),
    freeze: trim(state.coldLimit),
    react: trim(state.reaction),
    noise: trim(state.noise),
    flush: [f.on ? 1 : 0, f.at, f.drop, f.duration].map(Number).map(trim).join(','),
    boiler: [b.on ? 1 : 0, b.at, b.drop, b.ramp].map(Number).map(trim).join(','),
    run: trim(state.duration),
    speed: String(state.speed),
    seed: String(state.seed),
  }).toString();
}

export function decodeState(search: string): AppState {
  const q = new URLSearchParams(search);
  const s = cloneState(DEFAULT_STATE);
  const num = (key: string, fallback: number) => {
    const raw = q.get(key);
    const value = raw === null || raw === '' ? NaN : Number(raw);
    return Number.isFinite(value) ? value : fallback;
  };
  const list = (key: string) =>
    (q.get(key) ?? '')
      .split(',')
      .map(Number)
      .filter((x) => Number.isFinite(x));

  const lanes = (q.get('lanes') ?? '').split(',');
  if (lanes.length === 3) {
    lanes.forEach((text, i) => {
      const [style, gain] = text.split(':');
      if (style in STYLE_INFO) {
        const g = Number(gain);
        s.lanes[i] = {
          style: style as Style,
          gain: Number.isFinite(g) && gain !== undefined ? g : STYLE_INFO[style as Style].gain,
        };
      }
    });
  }
  s.delay = num('delay', s.delay);
  s.tau = num('lag', s.tau);
  s.hot = num('hot', s.hot);
  s.cold = num('cold', s.cold);
  s.target = num('target', s.target);
  s.valve = num('valve', s.valve);
  s.startTap = num('tap', s.startTap);
  s.band = num('band', s.band);
  s.hotLimit = num('scald', s.hotLimit);
  s.coldLimit = num('freeze', s.coldLimit);
  s.reaction = num('react', s.reaction);
  s.noise = num('noise', s.noise);
  const f = list('flush');
  if (f.length === 4) s.flush = { on: f[0] === 1, at: f[1], drop: f[2], duration: f[3] };
  const b = list('boiler');
  if (b.length === 4) s.boiler = { on: b[0] === 1, at: b[1], drop: b[2], ramp: b[3] };
  s.duration = num('run', s.duration);
  s.speed = num('speed', s.speed);
  s.seed = num('seed', s.seed);
  return normalise(s);
}

export function setupOf(state: AppState): Setup {
  const { on: flushOn, ...flush } = state.flush;
  const { on: boilerOn, ...boiler } = state.boiler;
  return {
    plant: {
      delay: state.delay,
      tau: state.tau,
      hot: state.hot,
      cold: state.cold,
      valve: state.valve,
    },
    target: state.target,
    dt: DT,
    duration: state.duration,
    band: state.band,
    hotLimit: state.hotLimit,
    coldLimit: state.coldLimit,
    noise: state.noise,
    reaction: state.reaction,
    startTap: state.startTap,
    flushes: flushOn ? [flush] : [],
    boiler: boilerOn ? boiler : null,
    seed: state.seed,
  };
}

export interface Preset {
  label: string;
  apply(state: AppState): void;
}

const lanes = (...specs: [Style, number][]): AppState['lanes'] =>
  specs.map(([style, gain]) => ({ style, gain })) as AppState['lanes'];

/** Every preset starts from the defaults, so pressing one never depends on the last. */
export const PRESETS: Record<string, Preset> = {
  default: { label: 'The default three', apply: () => {} },
  smaller: {
    label: 'Just as impatient, smaller turns',
    apply: (s) => {
      s.lanes = lanes(['impatient', 1], ['impatient', 0.3], ['impatient', 0.1]);
    },
  },
  limit: {
    label: 'Proportional: below, at and above the limit',
    apply: (s) => {
      const ku = ultimate(s.delay, s.tau).gain;
      s.lanes = lanes(['p', 0.5 * ku], ['p', ku], ['p', 1.25 * ku]);
      s.noise = 0;
    },
  },
  short: {
    label: 'A tap right at the shower head',
    apply: (s) => {
      s.delay = 0.4;
    },
  },
  long: {
    label: 'A long pipe',
    apply: (s) => {
      s.delay = 12;
      s.duration = 180;
    },
  },
  flush: {
    label: 'Someone flushes at 60 s',
    apply: (s) => {
      s.flush.on = true;
      s.lanes = lanes(['patient', 0.6], ['pi', 1], ['smith', 1]);
    },
  },
  boiler: {
    label: 'The boiler runs low',
    apply: (s) => {
      s.boiler.on = true;
      s.duration = 180;
      s.lanes = lanes(['patient', 0.6], ['p', 0.6], ['pi', 1]);
    },
  },
  twitchy: {
    label: 'A twitchy tap',
    apply: (s) => {
      s.valve = 3;
      s.lanes = lanes(['patient', 0.6], ['anticipating', 0.9], ['pi', 1]);
    },
  },
  knowing: {
    label: 'Three who know about the delay',
    apply: (s) => {
      s.lanes = lanes(['patient', 0.6], ['anticipating', 0.9], ['smith', 1]);
    },
  },
};
