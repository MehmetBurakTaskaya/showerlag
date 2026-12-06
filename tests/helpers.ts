import type { Plant, Setup } from '../src/sim';

export const PLANT: Plant = { delay: 6, tau: 1.5, hot: 55, cold: 12, valve: 1 };

export function makeSetup(overrides: Partial<Setup> = {}): Setup {
  return {
    plant: PLANT,
    target: 38,
    dt: 0.02,
    duration: 120,
    band: 1,
    hotLimit: 45,
    coldLimit: 30,
    noise: 0,
    reaction: 1,
    startTap: 0,
    flushes: [],
    boiler: null,
    seed: 1957,
    ...overrides,
  };
}
