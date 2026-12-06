import { describe, expect, it } from 'vitest';
import {
  probeProportional,
  sampledLimitWithoutDelay,
  simulatedCritical,
  ultimate,
  type Plant,
} from '../src/sim';
import { PLANT } from './helpers';

const CASES: [number, number][] = [
  [6, 1.5],
  [2, 1.5],
  [12, 1.5],
  [6, 0.5],
  [6, 6],
  [1, 4],
];

describe('ultimate gain and period, analytically', () => {
  it('satisfies the phase and magnitude conditions', () => {
    for (const [delay, tau] of CASES) {
      const { gain, omega, period } = ultimate(delay, tau);
      expect(omega * delay + Math.atan(omega * tau)).toBeCloseTo(Math.PI, 10);
      expect(gain).toBeCloseTo(Math.hypot(1, omega * tau), 10);
      expect(period).toBeCloseTo((2 * Math.PI) / omega, 10);
    }
  });

  it('has the known limits', () => {
    // Pure delay: gain 1, period twice the delay.
    expect(ultimate(5, 0)).toEqual({ gain: 1, period: 10, omega: Math.PI / 5 });
    expect(ultimate(5, 1e-9).gain).toBeCloseTo(1, 6);
    // Lag much longer than the delay: K -> pi tau / (2 L), period -> 4 L.
    const slow = ultimate(1, 1000);
    expect(slow.gain / ((Math.PI * 1000) / 2)).toBeCloseTo(1, 2);
    expect(slow.period).toBeCloseTo(4, 2);
    expect(ultimate(0, 1.5).gain).toBe(Infinity);
  });

  it('falls as the delay grows', () => {
    let previous = Infinity;
    for (const delay of [0.5, 1, 2, 4, 8, 16]) {
      const { gain } = ultimate(delay, 1.5);
      expect(gain).toBeLessThan(previous);
      expect(gain).toBeGreaterThan(1);
      previous = gain;
    }
  });
});

describe('proportional control in the simulator', () => {
  it('dies out just below the analytical critical gain and grows just above it', () => {
    for (const [delay, tau] of CASES) {
      const plant: Plant = { ...PLANT, delay, tau };
      const ku = ultimate(delay, tau).gain;
      expect(probeProportional(plant, 0.97 * ku, 0.02).growth).toBeLessThan(0.9);
      expect(probeProportional(plant, 1.03 * ku, 0.02).growth).toBeGreaterThan(1.1);
      expect(probeProportional(plant, 0.5 * ku, 0.02).growth).toBeLessThan(0.05);
    }
  });

  it('finds the same critical gain by bisection', () => {
    const dt = 0.02;
    for (const [delay, tau] of CASES) {
      const sim = simulatedCritical({ ...PLANT, delay, tau }, dt);
      // Holding the tap for one step acts like half a step of extra delay. With that
      // counted the agreement is a tenth of a percent; without it, dt / 2L.
      expect(sim.gain / ultimate(delay + dt / 2, tau).gain).toBeCloseTo(1, 3);
      expect(Math.abs(sim.gain / ultimate(delay, tau).gain - 1)).toBeLessThan(0.002 + dt / delay);
    }
  });

  it('oscillates at the stability limit with the analytical period, within one percent', () => {
    for (const [delay, tau] of CASES) {
      const theory = ultimate(delay, tau);
      const sim = simulatedCritical({ ...PLANT, delay, tau }, 0.02);
      expect(sim.period).not.toBeNull();
      expect(sim.period! / theory.period).toBeGreaterThan(0.99);
      expect(sim.period! / theory.period).toBeLessThan(1.01);
    }
  });

  it('does not care about the valve curve once the gain is the local loop gain', () => {
    const curved = simulatedCritical({ ...PLANT, valve: 3 }, 0.02);
    expect(curved.gain / ultimate(6, 1.5).gain).toBeCloseTo(1, 2);
  });
});

describe('without a delay', () => {
  const plant: Plant = { ...PLANT, delay: 0 };

  it('no gain up to the sampling limit destabilises the first-order loop', () => {
    for (const gain of [1, 3, 10, 30, 100, 140]) {
      const probe = probeProportional(plant, gain, 0.02, 60);
      expect(probe.growth).toBeLessThan(1e-6);
      // It does not even ring: the error never crosses back upwards.
      if (gain < 50) expect(probe.period).toBeNull();
    }
    expect(simulatedCritical(plant, 0.02).gain).toBe(Infinity);
  });

  it('the only limit is the one sampling creates, and it recedes as dt shrinks', () => {
    // A controller that looks every dt and holds in between is unstable above coth(dt / 2 tau).
    for (const dt of [0.04, 0.02, 0.01]) {
      const limit = sampledLimitWithoutDelay(plant.tau, dt);
      expect(probeProportional(plant, 0.98 * limit, dt, 60).growth).toBeLessThan(1);
      expect(probeProportional(plant, 1.02 * limit, dt, 60).growth).toBeGreaterThan(1);
    }
    expect(sampledLimitWithoutDelay(1.5, 0.02)).toBeCloseTo(150, 0);
    expect(sampledLimitWithoutDelay(1.5, 0.01)).toBeCloseTo(300, 0);
    // The same gain that breaks the loop at dt = 0.04 is harmless at dt = 0.01.
    expect(probeProportional(plant, 100, 0.04, 60).growth).toBeGreaterThan(1);
    expect(probeProportional(plant, 100, 0.01, 60).growth).toBeLessThan(1e-6);
  });
});
