import { describe, expect, it } from 'vitest';
import { createLane, pipeTemperature, run, step, STYLES, type Lane } from '../src/sim';
import { PLANT, makeSetup } from './helpers';

/** A tap that sits at 0.2 and is thrown to 0.9 by bang-bang at its first look. */
function stepAtTap(delay: number, tau: number, dt: number): { lane: Lane; arrival: number[] } {
  const lane = createLane(
    makeSetup({
      plant: { ...PLANT, delay, tau },
      dt,
      duration: delay + 10,
      startTap: 0.2,
      target: 54,
    }),
    { style: 'bang', gain: 1 },
  );
  const arrival: number[] = [];
  while (lane.n < lane.steps) {
    step(lane);
    arrival.push(lane.arriving);
  }
  return { lane, arrival };
}

describe('transport delay', () => {
  it('delivers a step at the tap after exactly the delay, not a step sooner or later', () => {
    for (const dt of [0.02, 0.05]) {
      for (const delay of [0, 0.5, 3, 6, 12.5]) {
        const { arrival } = stepAtTap(delay, 1.5, dt);
        const before = 12 + 0.2 * 43;
        const d = Math.round(delay / dt);
        // arrival[n] is the water entering the head during the step that starts at n * dt.
        for (let n = 0; n < d; n++) expect(arrival[n]).toBe(before);
        expect(arrival[d]).toBe(55);
        expect(arrival[d + 1]).toBe(55);
      }
    }
  });

  it('leaves the skin temperature untouched until the delay has passed', () => {
    const dt = 0.02;
    const { lane } = stepAtTap(6, 1.5, dt);
    const d = Math.round(6 / dt);
    const before = Math.fround(12 + 0.2 * 43);
    expect(lane.histT![d]).toBe(before);
    expect(lane.histT![d + 1]).toBeGreaterThan(before);
    // One time constant after arrival the lag has covered 1 - 1/e of the step.
    const at = Math.round((6 + 1.5) / dt);
    expect(lane.histT![at]).toBeCloseTo(12 + 0.2 * 43 + (55 - 20.6) * (1 - Math.exp(-1)), 3);
  });

  it('keeps the water in the pipe in order, newest at the tap', () => {
    const lane = createLane(makeSetup({ startTap: 0.2, target: 54 }), { style: 'bang', gain: 1 });
    for (let i = 0; i < 150; i++) step(lane);
    // Three seconds in, the hot front is halfway along a six-second pipe.
    expect(pipeTemperature(lane, 0.05)).toBe(55);
    expect(pipeTemperature(lane, 0.45)).toBe(55);
    expect(pipeTemperature(lane, 0.55)).toBeCloseTo(20.6, 9);
    expect(pipeTemperature(lane, 0.99)).toBeCloseTo(20.6, 9);
  });
});

describe('determinism', () => {
  it('repeats exactly for the same seed, for every style', () => {
    for (const style of STYLES) {
      const setup = makeSetup({ noise: 0.4, flushes: [{ at: 50, duration: 15, drop: 0.5 }] });
      const a = run(createLane(setup, { style, gain: 0.8 }));
      const b = run(createLane(setup, { style, gain: 0.8 }));
      expect(Array.from(a.histT!)).toEqual(Array.from(b.histT!));
      expect(Array.from(a.histU!)).toEqual(Array.from(b.histU!));
    }
  });

  it('changes with the seed, and gives every lane the same noise', () => {
    const a = run(createLane(makeSetup({ noise: 0.4 }), { style: 'pi', gain: 1 }));
    const b = run(createLane(makeSetup({ noise: 0.4, seed: 7 }), { style: 'pi', gain: 1 }));
    expect(Array.from(a.histT!)).not.toEqual(Array.from(b.histT!));

    // Two lanes whose tap never moves expose the noise stream directly.
    const still = makeSetup({ noise: 0.4, startTap: 0.5 });
    const x = createLane(still, { style: 'impatient', gain: 0 });
    const y = createLane(still, { style: 'patient', gain: 0 });
    for (let i = 0; i < 500; i++) {
      step(x);
      step(y);
      expect(x.noiseNow).toBe(y.noiseNow);
    }
    expect(x.noiseNow).not.toBe(0);
  });

  it('holds the noise for a fixed time, so it does not depend on the timestep', () => {
    const coarse = createLane(makeSetup({ noise: 1, dt: 0.05 }), { style: 'impatient', gain: 0 });
    const fine = createLane(makeSetup({ noise: 1, dt: 0.01 }), { style: 'impatient', gain: 0 });
    for (let k = 0; k < 40; k++) {
      for (let i = 0; i < 2; i++) step(coarse);
      for (let i = 0; i < 10; i++) step(fine);
      expect(coarse.noiseNow).toBe(fine.noiseNow);
    }
  });
});

describe('timestep', () => {
  it('converges: halving dt roughly halves the distance to a fine reference', () => {
    const at = [8, 10, 12, 15, 20, 30, 45, 60];
    const sample = (dt: number, style: 'pi' | 'p') => {
      const lane = run(createLane(makeSetup({ dt, duration: 60 }), { style, gain: 0.8 }));
      return at.map((t) => lane.histT![Math.round(t / dt)]);
    };
    for (const style of ['pi', 'p'] as const) {
      const reference = sample(0.0025, style);
      const distance = (dt: number) =>
        Math.max(...sample(dt, style).map((T, i) => Math.abs(T - reference[i])));
      const errors = [0.08, 0.04, 0.02, 0.01].map(distance);
      for (let i = 1; i < errors.length; i++) {
        expect(errors[i]).toBeLessThan(0.7 * errors[i - 1]);
      }
      // At the timestep the page uses, the answer is within a tenth of a degree.
      expect(errors[2]).toBeLessThan(0.1);
    }
  });
});
