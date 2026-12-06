import { describe, expect, it } from 'vitest';
import {
  createLane,
  gainAtUltimate,
  mapCell,
  run,
  ultimate,
  type Lane,
  type Style,
} from '../src/sim';
import { PLANT, makeSetup } from './helpers';

const settled = (lane: Lane) => {
  const since = lane.metrics.bandSince;
  return since >= 0 && lane.setup.duration - since >= 10 ? since : null;
};

const go = (style: Style, gain: number, overrides = {}) =>
  run(createLane(makeSetup(overrides), { style, gain }));

describe('the default three', () => {
  it('the impatient one never settles and swings between the supplies, for every seed', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const lane = go('impatient', 1, { noise: 0.3, seed });
      expect(settled(lane)).toBeNull();
      expect(lane.metrics.peak).toBeGreaterThan(50);
      expect(lane.metrics.trough).toBeLessThan(20);
      expect(lane.metrics.swings).toBeGreaterThanOrEqual(8);
    }
  });

  it('the patient one and the PI controller settle without scalding anyone', () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (const [style, gain] of [
        ['patient', 0.6],
        ['pi', 1],
      ] as const) {
        const lane = go(style, gain, { noise: 0.3, seed });
        expect(settled(lane)).not.toBeNull();
        expect(lane.metrics.hotSeconds).toBe(0);
        expect(lane.metrics.coldSeconds).toBe(0);
      }
    }
  });
});

describe('gain, not temperament', () => {
  it('the impatient habit settles once its turns are small enough', () => {
    expect(settled(go('impatient', 0.1, { duration: 300 }))).not.toBeNull();
    expect(settled(go('impatient', 0.15, { duration: 300 }))).not.toBeNull();
    expect(settled(go('impatient', 0.3, { duration: 300 }))).toBeNull();
    expect(settled(go('impatient', 1, { duration: 300 }))).toBeNull();
  });

  it('looking twice as often is the same as turning twice as far', () => {
    // 0.3 per look every two seconds is the rate of 0.15 per look every second.
    expect(settled(go('impatient', 0.3, { duration: 300, reaction: 2 }))).not.toBeNull();
    expect(settled(go('impatient', 0.15, { duration: 300, reaction: 0.5 }))).toBeNull();
  });

  it('proportional control settles below the critical gain and not above it', () => {
    const ku = ultimate(PLANT.delay, PLANT.tau).gain;
    expect(settled(go('p', 0.8 * ku, { duration: 600 }))).not.toBeNull();
    const above = go('p', 1.1 * ku, { duration: 600 });
    expect(settled(above)).toBeNull();
    // Above the limit the swings grow until the tap hits both stops.
    expect(above.metrics.peak).toBeGreaterThan(50);
    expect(above.metrics.trough).toBeLessThan(20);
  });

  it('with a delay more gain is slower; without one it is faster', () => {
    const time = (delay: number, gain: number) =>
      settled(go('p', gain, { plant: { ...PLANT, delay }, duration: 600 }))!;
    expect(time(6, 0.4)).toBeLessThan(time(6, 0.8));
    expect(time(6, 0.8)).toBeLessThan(time(6, 1.1));
    expect(time(0, 0.4)).toBeGreaterThan(time(0, 2));
    expect(time(0, 2)).toBeGreaterThan(time(0, 10));
  });

  it('bang-bang never settles with a delay, whatever the seed', () => {
    for (const delay of [1, 6]) {
      const lane = go('bang', 1, { plant: { ...PLANT, delay }, duration: 300, noise: 0.3 });
      expect(settled(lane)).toBeNull();
    }
  });
});

describe('knowing about the delay', () => {
  it('lets the Smith predictor and the anticipating person settle soon after the delay', () => {
    for (const delay of [2, 6, 12]) {
      const overrides = { plant: { ...PLANT, delay }, duration: 300 };
      expect(settled(go('smith', 1, overrides))!).toBeLessThan(delay + 3 * PLANT.tau);
      expect(settled(go('anticipating', 0.9, overrides))!).toBeLessThan(delay + 4 * PLANT.tau);
      // Nobody gets there before the first warm water has come down the pipe.
      expect(settled(go('smith', 1, overrides))!).toBeGreaterThan(delay);
    }
  });

  it('but a wrong picture of the tap undoes the anticipating person', () => {
    const twitchy = { plant: { ...PLANT, valve: 3 }, noise: 0.3 };
    expect(settled(go('anticipating', 0.9, twitchy))).toBeNull();
    expect(settled(go('pi', 1, twitchy))).not.toBeNull();
  });
});

describe('disturbances', () => {
  it('a flush reaches everyone before any feedback can answer it', () => {
    const flush = { flushes: [{ at: 60, duration: 15, drop: 0.5 }] };
    for (const [style, gain] of [
      ['patient', 0.6],
      ['pi', 1],
      ['smith', 1],
    ] as const) {
      const lane = go(style, gain, flush);
      // Tap held for the target, cold pressure halved: about 44.3 °C arrives regardless.
      expect(lane.metrics.peak).toBeGreaterThan(43.5);
      expect(lane.metrics.peak).toBeLessThan(45);
      expect(settled(lane)).not.toBeNull();
      expect(settled(lane)!).toBeGreaterThan(75);
    }
  });
});

describe('map helpers', () => {
  it('classifies cells on both sides of the analytical line', () => {
    const setup = makeSetup();
    for (const delay of [2, 6, 12]) {
      const ku = ultimate(delay, PLANT.tau).gain;
      expect(mapCell(setup, delay, 0.5 * ku, 240).state).toBe('settled');
      expect(mapCell(setup, delay, 1.2 * ku, 240).state).toBe('unstable');
    }
    expect(mapCell(setup, 0, 20, 240).state).toBe('settled');
  });

  it('places a proportional lane at its own gain and bang-bang at infinity', () => {
    const setup = makeSetup();
    expect(gainAtUltimate(setup, { style: 'p', gain: 0.7 })).toBe(0.7);
    expect(gainAtUltimate(setup, { style: 'bang', gain: 1 })).toBe(Infinity);
    // An integrating habit: g / (h * omega) on a linear tap.
    const omega = ultimate(6, 1.5).omega;
    expect(gainAtUltimate(setup, { style: 'impatient', gain: 1 })).toBeCloseTo(1 / omega, 6);
  });
});
