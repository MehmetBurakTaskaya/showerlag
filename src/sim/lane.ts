import { clamp, mixTemperature, processGain, tapFor, type Plant } from './plant';
import { createRng, type Rng } from './rng';
import { simcPi, smithPi } from './theory';

export type Style = 'impatient' | 'patient' | 'anticipating' | 'bang' | 'p' | 'pi' | 'smith';

export const STYLES: readonly Style[] = [
  'impatient',
  'patient',
  'anticipating',
  'bang',
  'p',
  'pi',
  'smith',
];

/** Someone else draws cold water: its pressure at the mixer falls by `drop` for a while. */
export interface Flush {
  at: number;
  duration: number;
  /** Fraction of the cold pressure lost, 0 to 1. */
  drop: number;
}

/** The boiler running low: the hot supply sinks by `drop` °C over `ramp` seconds. */
export interface Boiler {
  at: number;
  drop: number;
  ramp: number;
}

export interface Setup {
  plant: Plant;
  target: number;
  dt: number;
  duration: number;
  /** Half-width of the comfort band around the target. */
  band: number;
  /** Above this the water counts as scalding, below coldLimit as freezing. */
  hotLimit: number;
  coldLimit: number;
  /** Standard deviation of the error in what the skin (or sensor) reports. */
  noise: number;
  /** How often a person looks at the situation again. */
  reaction: number;
  startTap: number;
  /** Fill the pipe with water at this temperature instead of whatever startTap mixes. */
  startTemperature?: number;
  flushes: Flush[];
  boiler: Boiler | null;
  seed: number;
  /** Keep the full history for drawing. Off for the bulk runs of the stability map. */
  record?: boolean;
}

export interface LaneSpec {
  style: Style;
  /**
   * Meaning depends on the style. People: the share of the felt error corrected per move.
   * Proportional: the loop gain K. PI and Smith: a multiplier on the tuned gains.
   */
  gain: number;
}

export interface Metrics {
  peak: number;
  /** Lowest temperature after the water first got warm. */
  trough: number;
  /** Time at which the water first reached the lower edge of the comfort band, or -1. */
  firstWarm: number;
  hotSeconds: number;
  coldSeconds: number;
  /** Start of the current unbroken stay inside the comfort band, or -1 when outside. */
  bandSince: number;
  /** Swings from one side of the comfort band to the other. */
  swings: number;
  /** Total distance the tap was turned, in full turns. */
  travel: number;
}

type Controller = (felt: number, n: number, u: number) => number;

export interface Lane {
  readonly setup: Setup;
  readonly spec: LaneSpec;
  readonly steps: number;
  readonly delaySteps: number;
  /** Steps taken so far; the time is n * dt. */
  n: number;
  /** Tap position, 0 all cold to 1 all hot. */
  u: number;
  /** Temperature at the skin. */
  T: number;
  /** Temperature of the water arriving at the shower head, before the lag. */
  arriving: number;
  /** Water in the pipe, one cell per step, as a ring: `head` is the cell about to leave. */
  readonly pipe: Float64Array;
  head: number;
  readonly histT: Float32Array | null;
  readonly histU: Float32Array | null;
  /** Mutable, so a flush can be added while the run is under way. */
  readonly flushes: Flush[];
  readonly metrics: Metrics;
  readonly controller: Controller;
  readonly rng: Rng;
  readonly decay: number;
  noiseNow: number;
  side: number;
}

/** How long sensor noise is held, so that it does not depend on the timestep. */
const NOISE_HOLD = 0.1;

export function hotSupplyAt(setup: Setup, t: number): number {
  const b = setup.boiler;
  if (!b || t <= b.at) return setup.plant.hot;
  const share = b.ramp > 0 ? Math.min(1, (t - b.at) / b.ramp) : 1;
  return setup.plant.hot - b.drop * share;
}

export function coldPressureAt(flushes: readonly Flush[], t: number): number {
  let pressure = 1;
  for (const f of flushes) {
    if (t >= f.at && t < f.at + f.duration) pressure *= 1 - f.drop;
  }
  return pressure;
}

/** What the people believe about their tap: a full turn spans the whole supply range. */
function believedGain(plant: Plant): number {
  return Math.max(plant.hot - plant.cold, 1e-6);
}

export interface Operating {
  /** Tap position that holds the target with nominal supplies. */
  tap: number;
  /** Process gain there, °C per full turn. */
  gain: number;
}

export function operatingPoint(plant: Plant, target: number): Operating {
  const tap = tapFor(target, plant);
  // At the stops a curved valve has no slope at all; a floor keeps the tunings finite.
  const gain = Math.max(processGain(tap, plant), 0.02 * believedGain(plant));
  return { tap, gain };
}

export function patientWait(setup: Setup): number {
  return Math.max(setup.reaction, setup.plant.delay + 3 * setup.plant.tau);
}

function makeController(setup: Setup, spec: LaneSpec, delaySteps: number): Controller {
  const { plant, target, dt } = setup;
  const op = operatingPoint(plant, target);
  const kBelief = believedGain(plant);
  const every = Math.max(1, Math.round(setup.reaction / dt));
  const deadband = setup.band / 2;
  const g = spec.gain;

  switch (spec.style) {
    case 'impatient':
      // Turns as far as the error seems to ask for, at every look, with no memory of the
      // turns that have not come out of the pipe yet.
      return (felt, n, u) => {
        if (n % every !== 0) return u;
        const error = target - felt;
        return Math.abs(error) > deadband ? u + (g * error) / kBelief : u;
      };

    case 'patient': {
      const wait = Math.max(every, Math.round(patientWait(setup) / dt));
      let last = -wait;
      return (felt, n, u) => {
        if (n % every !== 0 || n - last < wait) return u;
        const error = target - felt;
        if (Math.abs(error) <= deadband) return u;
        last = n;
        return u + (g * error) / kBelief;
      };
    }

    case 'anticipating': {
      // Carries a picture of the shower in the head: where the present tap position will
      // end up, against what the earlier turns should have delivered by now.
      const alpha = plant.tau > 0 ? 1 - Math.exp(-dt / plant.tau) : 1;
      let expected = kBelief * setup.startTap;
      const past = new Float64Array(Math.max(1, delaySteps)).fill(expected);
      let at = 0;
      return (felt, n, u) => {
        const delayed = delaySteps > 0 ? past[at] : expected;
        let next = u;
        if (n % every === 0) {
          const error = target - (felt + kBelief * u - delayed);
          if (Math.abs(error) > deadband) next = clamp(u + (g * error) / kBelief, 0, 1);
        }
        if (delaySteps > 0) {
          past[at] = expected;
          at = (at + 1) % delaySteps;
        }
        expected += (kBelief * next - expected) * alpha;
        return next;
      };
    }

    case 'bang':
      return (felt, n, u) => {
        if (n % every !== 0) return u;
        const error = target - felt;
        if (error > deadband) return 1;
        if (error < -deadband) return 0;
        return u;
      };

    case 'p': {
      const kp = g / op.gain;
      return (felt) => op.tap + kp * (target - felt);
    }

    case 'pi': {
      const tuning = simcPi(op.gain, plant.delay, plant.tau);
      const kc = g * tuning.kc;
      const ki = g * tuning.ki;
      let integral = setup.startTap;
      return (felt) => {
        const error = target - felt;
        const raw = kc * error + integral;
        // No winding up against a stop: the integral only moves if that helps.
        if ((raw < 1 || error < 0) && (raw > 0 || error > 0)) integral += ki * error * dt;
        return kc * error + integral;
      };
    }

    case 'smith': {
      const tuning = smithPi(op.gain, plant.tau);
      const kc = g * tuning.kc;
      const ki = g * tuning.ki;
      const alpha = plant.tau > 0 ? 1 - Math.exp(-dt / plant.tau) : 1;
      let integral = setup.startTap;
      let model = op.gain * setup.startTap;
      const past = new Float64Array(Math.max(1, delaySteps)).fill(model);
      let at = 0;
      return (felt) => {
        const delayed = delaySteps > 0 ? past[at] : model;
        // The measurement plus what the model says is still on its way.
        const error = target - (felt + model - delayed);
        const raw = kc * error + integral;
        if ((raw < 1 || error < 0) && (raw > 0 || error > 0)) integral += ki * error * dt;
        const u = clamp(kc * error + integral, 0, 1);
        if (delaySteps > 0) {
          past[at] = model;
          at = (at + 1) % delaySteps;
        }
        model += (op.gain * u - model) * alpha;
        return u;
      };
    }
  }
}

export function createLane(setup: Setup, spec: LaneSpec): Lane {
  const { plant, dt } = setup;
  const steps = Math.round(setup.duration / dt);
  const delaySteps = Math.round(plant.delay / dt);
  const start =
    setup.startTemperature ??
    mixTemperature(setup.startTap, plant, hotSupplyAt(setup, 0), coldPressureAt(setup.flushes, 0));
  const record = setup.record !== false;
  const lane: Lane = {
    setup,
    spec,
    steps,
    delaySteps,
    n: 0,
    u: clamp(setup.startTap, 0, 1),
    T: start,
    arriving: start,
    pipe: new Float64Array(Math.max(1, delaySteps)).fill(start),
    head: 0,
    histT: record ? new Float32Array(steps + 1) : null,
    histU: record ? new Float32Array(steps + 1) : null,
    flushes: setup.flushes.map((f) => ({ ...f })),
    metrics: {
      peak: start,
      trough: Infinity,
      firstWarm: -1,
      hotSeconds: 0,
      coldSeconds: 0,
      bandSince: Math.abs(start - setup.target) <= setup.band ? 0 : -1,
      swings: 0,
      travel: 0,
    },
    controller: makeController(setup, spec, delaySteps),
    // Every lane reads the same noise: the stream depends on the seed alone.
    rng: createRng(setup.seed, 1),
    decay: plant.tau > 0 ? 1 - Math.exp(-dt / plant.tau) : 1,
    noiseNow: 0,
    side: 0,
  };
  if (lane.histT && lane.histU) {
    lane.histT[0] = start;
    lane.histU[0] = lane.u;
  }
  return lane;
}

export const timeOf = (lane: Lane) => lane.n * lane.setup.dt;
export const finished = (lane: Lane) => lane.n >= lane.steps;

/** Advances one timestep: sense, turn the tap, mix, move the water along, lag. */
export function step(lane: Lane): void {
  const { setup } = lane;
  const { dt, plant, target } = setup;
  const t = lane.n * dt;

  const hold = Math.max(1, Math.round(NOISE_HOLD / dt));
  if (lane.n % hold === 0) lane.noiseNow = setup.noise > 0 ? setup.noise * lane.rng.normal() : 0;

  const before = lane.u;
  lane.u = clamp(lane.controller(lane.T + lane.noiseNow, lane.n, before), 0, 1);
  lane.metrics.travel += Math.abs(lane.u - before);

  const mixed = mixTemperature(
    lane.u,
    plant,
    hotSupplyAt(setup, t),
    coldPressureAt(lane.flushes, t),
  );

  // Plug flow: the water mixed now leaves the pipe exactly delaySteps steps from now.
  if (lane.delaySteps > 0) {
    lane.arriving = lane.pipe[lane.head];
    lane.pipe[lane.head] = mixed;
    lane.head = (lane.head + 1) % lane.delaySteps;
  } else {
    lane.arriving = mixed;
    lane.pipe[0] = mixed;
  }

  // Exact for an input held over the step, so the lag does not depend on dt being small.
  lane.T += (lane.arriving - lane.T) * lane.decay;
  if (lane.histU) lane.histU[lane.n] = lane.u;
  lane.n += 1;
  if (lane.histT) lane.histT[lane.n] = lane.T;
  if (lane.histU) lane.histU[lane.n] = lane.u;

  const m = lane.metrics;
  const now = lane.n * dt;
  if (lane.T > m.peak) m.peak = lane.T;
  if (m.firstWarm < 0 && lane.T >= target - setup.band) m.firstWarm = now;
  if (m.firstWarm >= 0) {
    if (lane.T < m.trough) m.trough = lane.T;
    // The cold water that was in the pipe at the start is nobody's fault.
    if (lane.T < setup.coldLimit) m.coldSeconds += dt;
  }
  if (lane.T > setup.hotLimit) m.hotSeconds += dt;

  const side = lane.T > target + setup.band ? 1 : lane.T < target - setup.band ? -1 : 0;
  if (side === 0) {
    if (m.bandSince < 0) m.bandSince = now;
  } else {
    m.bandSince = -1;
    if (lane.side !== 0 && side !== lane.side) m.swings += 1;
    lane.side = side;
  }
}

export function run(lane: Lane): Lane {
  while (lane.n < lane.steps) step(lane);
  return lane;
}

/** Temperature of the water in the pipe at a position from 0 (the tap) to 1 (the head). */
export function pipeTemperature(lane: Lane, position: number): number {
  if (lane.delaySteps === 0) return lane.pipe[0];
  const fromHead = Math.min(lane.delaySteps - 1, Math.floor((1 - position) * lane.delaySteps));
  return lane.pipe[(lane.head + fromHead) % lane.delaySteps];
}
