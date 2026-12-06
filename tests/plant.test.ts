import { describe, expect, it } from 'vitest';
import {
  createLane,
  hotShare,
  mixTemperature,
  processGain,
  run,
  tapFor,
  type Plant,
} from '../src/sim';
import { PLANT, makeSetup } from './helpers';

describe('mixing', () => {
  it('gives the supply temperatures at the stops and the mean in the middle', () => {
    expect(mixTemperature(0, PLANT)).toBe(12);
    expect(mixTemperature(1, PLANT)).toBe(55);
    expect(mixTemperature(0.5, PLANT)).toBeCloseTo(33.5, 12);
  });

  it('is the flow-weighted mean when the cold pressure drops', () => {
    // Half open with the cold side at half pressure: flows 0.5 and 0.25.
    expect(mixTemperature(0.5, PLANT, 55, 0.5)).toBeCloseTo((0.5 * 55 + 0.25 * 12) / 0.75, 12);
    // A lost cold supply leaves pure hot water whatever the tap says.
    expect(mixTemperature(0.3, PLANT, 55, 0)).toBe(55);
  });

  it('inverts: tapFor finds the position that mixes the wanted temperature', () => {
    for (const valve of [1, 2, 3.5]) {
      for (const pressure of [1, 0.6]) {
        const plant: Plant = { ...PLANT, valve };
        for (const T of [15, 25, 38, 50]) {
          const u = tapFor(T, plant, plant.hot, pressure);
          expect(mixTemperature(u, plant, plant.hot, pressure)).toBeCloseTo(T, 9);
        }
      }
    }
  });

  it('has a valve curve that is symmetric, monotonic and steeper in the middle', () => {
    expect(hotShare(0.5, 3)).toBeCloseTo(0.5, 12);
    expect(hotShare(0.2, 3) + hotShare(0.8, 3)).toBeCloseTo(1, 12);
    let previous = -1;
    for (let u = 0; u <= 1.0001; u += 0.05) {
      const f = hotShare(Math.min(u, 1), 3);
      expect(f).toBeGreaterThan(previous);
      previous = f;
    }
    // The slope at the centre equals the exponent, so the local gain is three times larger.
    expect(processGain(0.5, { ...PLANT, valve: 3 })).toBeCloseTo(3 * 43, 3);
    expect(processGain(0.5, PLANT)).toBeCloseTo(43, 6);
  });
});

describe('steady state', () => {
  it('follows the mixing equation for a tap that is left alone', () => {
    for (const valve of [1, 2.5]) {
      for (const tap of [0.1, 0.45, 0.8]) {
        const plant: Plant = { ...PLANT, valve };
        // A person with zero gain never turns the tap.
        const lane = run(
          createLane(makeSetup({ plant, startTap: tap, startTemperature: 20, duration: 60 }), {
            style: 'impatient',
            gain: 0,
          }),
        );
        expect(lane.u).toBe(tap);
        expect(lane.T).toBeCloseTo(mixTemperature(tap, plant), 9);
      }
    }
  });

  it('follows it through a lasting pressure drop and a cooled boiler', () => {
    const setup = makeSetup({
      startTap: 0.6,
      duration: 200,
      flushes: [{ at: 20, duration: 1000, drop: 0.4 }],
      boiler: { at: 30, drop: 10, ramp: 40 },
    });
    const lane = run(createLane(setup, { style: 'impatient', gain: 0 }));
    expect(lane.T).toBeCloseTo(mixTemperature(0.6, PLANT, 45, 0.6), 9);
  });

  it('is held at the target by integral action despite the same disturbances', () => {
    const setup = makeSetup({
      duration: 300,
      flushes: [{ at: 60, duration: 1000, drop: 0.4 }],
      boiler: { at: 100, drop: 8, ramp: 40 },
    });
    const pi = run(createLane(setup, { style: 'pi', gain: 1 }));
    expect(pi.T).toBeCloseTo(38, 3);
    expect(mixTemperature(pi.u, PLANT, 47, 0.6)).toBeCloseTo(38, 3);
    // Proportional control alone is left with an offset.
    const p = run(createLane(setup, { style: 'p', gain: 0.6 }));
    expect(Math.abs(p.T - 38)).toBeGreaterThan(0.5);
  });
});
