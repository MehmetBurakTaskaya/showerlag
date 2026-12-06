import { createLane, operatingPoint, patientWait, step, type LaneSpec, type Setup } from './lane';
import type { Plant } from './plant';
import {
  anticipatorMagnitude,
  piMagnitude,
  predictorMagnitude,
  simcPi,
  smithPi,
  ultimate,
} from './theory';

const DISTURBANCE = 1e-3;

export interface Probe {
  /** Size of the late oscillation divided by the earlier one: below 1 it is dying out. */
  growth: number;
  /** Mean spacing of upward crossings of the target in the second half, or null. */
  period: number | null;
}

/**
 * Proportional control from a tiny disturbance around the operating point, with no noise
 * and nowhere near the tap's stops, so that the simulator is asked the same question the
 * linear theory answers. Once the stops are reached the swings stop growing, which would
 * read as "neutral", so a run that leaves the small-signal range is cut off as growing.
 */
export function probeProportional(plant: Plant, gain: number, dt: number, horizon?: number): Probe {
  const target = (plant.hot + plant.cold) / 2;
  const duration = horizon ?? Math.max(60 * (plant.delay + plant.tau), 20);
  const op = operatingPoint(plant, target);
  const lane = createLane(
    {
      plant,
      target,
      dt,
      duration,
      band: 1,
      hotLimit: Infinity,
      coldLimit: -Infinity,
      noise: 0,
      reaction: 1,
      startTap: op.tap,
      startTemperature: target + DISTURBANCE,
      flushes: [],
      boiler: null,
      seed: 0,
      record: false,
    },
    { style: 'p', gain },
  );
  const third = Math.floor(lane.steps / 3);
  let middle = 0;
  let late = 0;
  let previous = lane.T - target;
  let firstCrossing = -1;
  let lastCrossing = -1;
  let crossings = 0;
  while (lane.n < lane.steps) {
    step(lane);
    const error = lane.T - target;
    const size = Math.abs(error);
    if (size > 1000 * DISTURBANCE || lane.u <= 0 || lane.u >= 1) {
      return { growth: Infinity, period: null };
    }
    if (lane.n > 2 * third) late = Math.max(late, size);
    else if (lane.n > third) middle = Math.max(middle, size);
    if (lane.n > third && previous < 0 && error >= 0) {
      // Linear interpolation puts the crossing inside the step.
      const at = (lane.n - 1 + previous / (previous - error)) * dt;
      if (firstCrossing < 0) firstCrossing = at;
      else crossings += 1;
      lastCrossing = at;
    }
    previous = error;
  }
  return {
    // Below this the remaining error is rounding noise around the target.
    growth: middle < 1e-6 * DISTURBANCE ? 0 : late / middle,
    period: crossings > 0 ? (lastCrossing - firstCrossing) / crossings : null,
  };
}

export interface Critical {
  /** Loop gain at which the simulated loop neither grows nor dies. Infinity if none found. */
  gain: number;
  period: number | null;
}

/** Finds the simulated stability limit by bisection on the gain. */
export function simulatedCritical(plant: Plant, dt: number, ceiling = 100): Critical {
  const growing = (gain: number) => probeProportional(plant, gain, dt).growth >= 1;
  let lo = 0.05;
  let hi = 1;
  while (!growing(hi)) {
    lo = hi;
    hi *= 2;
    if (hi > ceiling) return { gain: Infinity, period: null };
  }
  for (let i = 0; i < 40 && hi - lo > 1e-6 * hi; i++) {
    const mid = (lo + hi) / 2;
    if (growing(mid)) hi = mid;
    else lo = mid;
  }
  const gain = (lo + hi) / 2;
  return { gain, period: probeProportional(plant, gain, dt).period };
}

export const CELL_STATES = ['settled', 'ringing', 'unstable'] as const;
export type CellState = (typeof CELL_STATES)[number];

export interface Cell {
  state: CellState;
  /** Seconds until the temperature entered the comfort band for good; NaN unless settled. */
  settle: number;
}

/**
 * One cell of the stability map: proportional control from the scenario's own cold start,
 * tap stops included. A run that is not in the band at the end is called ringing if its
 * swings are still shrinking and unstable if they are not.
 */
export function mapCell(base: Setup, delay: number, gain: number, horizon: number): Cell {
  const setup: Setup = {
    ...base,
    plant: { ...base.plant, delay },
    duration: horizon,
    noise: 0,
    flushes: [],
    boiler: null,
    record: false,
  };
  const lane = createLane(setup, { style: 'p', gain });
  const quarter = Math.floor(lane.steps / 4);
  let third = 0;
  let last = 0;
  while (lane.n < lane.steps) {
    step(lane);
    const size = Math.abs(lane.T - setup.target);
    if (lane.n > 3 * quarter) last = Math.max(last, size);
    else if (lane.n > 2 * quarter) third = Math.max(third, size);
  }
  const since = lane.metrics.bandSince;
  // In the band at the end and for at least the last quarter of the run.
  if (since >= 0 && since <= 0.75 * horizon) return { state: 'settled', settle: since };
  return { state: last < 0.97 * third ? 'ringing' : 'unstable', settle: NaN };
}

/**
 * How hard a lane pushes back at the frequency where this plumbing wants to oscillate,
 * as a loop gain comparable with the proportional gain on the map. Exact for proportional
 * control; for the other styles it ignores the phase they add, so it is only a guide.
 * Infinity for bang-bang, which has no finite gain.
 */
export function gainAtUltimate(setup: Setup, spec: LaneSpec): number {
  const { plant } = setup;
  const op = operatingPoint(plant, setup.target);
  const omega = ultimate(Math.max(plant.delay, 0.1), plant.tau).omega;
  const believed = Math.max(plant.hot - plant.cold, 1e-6);
  const g = spec.gain;
  switch (spec.style) {
    case 'p':
      return g;
    case 'impatient':
      // A correction of g * error / believed every `reaction` seconds acts as an integrator.
      return (g * op.gain) / (believed * setup.reaction * omega);
    case 'patient':
      return (g * op.gain) / (believed * patientWait(setup) * omega);
    case 'anticipating':
      return (
        op.gain *
        anticipatorMagnitude(
          g / (believed * setup.reaction),
          believed,
          plant.tau,
          plant.delay,
          omega,
        )
      );
    case 'pi': {
      const t = simcPi(op.gain, plant.delay, plant.tau);
      return op.gain * piMagnitude(g * t.kc, g * t.ki, omega);
    }
    case 'smith': {
      const t = smithPi(op.gain, plant.tau);
      return (
        op.gain * predictorMagnitude(g * t.kc, g * t.ki, op.gain, plant.tau, plant.delay, omega)
      );
    }
    case 'bang':
      return Infinity;
  }
}
