/** The plumbing every lane shares. Temperatures in °C, times in seconds. */
export interface Plant {
  /** Transport delay between the mixer and the shower head. */
  delay: number;
  /** Time constant of the first-order lag (pipe wall, shower head, skin). */
  tau: number;
  hot: number;
  cold: number;
  /** Valve exponent: 1 is a linear tap, larger values squeeze the mixing into the middle. */
  valve: number;
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * Share of the valve opening given to the hot side at tap position u in [0, 1]. The curve
 * is symmetric about the middle and its slope there equals the exponent.
 */
export function hotShare(u: number, valve: number): number {
  if (valve === 1) return u;
  const a = Math.pow(u, valve);
  const b = Math.pow(1 - u, valve);
  return a / (a + b);
}

/**
 * Mixing equation. Each side delivers a flow proportional to its opening times its supply
 * pressure, and the mixed temperature is the flow-weighted mean.
 */
export function mixTemperature(
  u: number,
  plant: Plant,
  hot = plant.hot,
  coldPressure = 1,
  hotPressure = 1,
): number {
  const f = hotShare(clamp(u, 0, 1), plant.valve);
  const qHot = f * hotPressure;
  const qCold = (1 - f) * coldPressure;
  const total = qHot + qCold;
  // No flow at all: whatever dribbles out is at the temperature of the side that is open.
  if (total <= 0) return f > 0 ? hot : plant.cold;
  return (qHot * hot + qCold * plant.cold) / total;
}

/** Tap position that gives the wanted temperature in steady state, clamped to the stops. */
export function tapFor(
  temperature: number,
  plant: Plant,
  hot = plant.hot,
  coldPressure = 1,
): number {
  if (hot <= plant.cold) return 0.5;
  if (temperature <= plant.cold) return 0;
  if (temperature >= hot) return 1;
  const up = coldPressure * (temperature - plant.cold);
  const f = up / (hot - temperature + up);
  if (plant.valve === 1) return f;
  const ratio = Math.pow(f / (1 - f), 1 / plant.valve);
  return ratio / (1 + ratio);
}

/** Local process gain dT/du at tap position u, in °C per full turn of the tap. */
export function processGain(u: number, plant: Plant, hot = plant.hot, coldPressure = 1): number {
  const h = 1e-4;
  const lo = clamp(u - h, 0, 1);
  const hi = clamp(u + h, 0, 1);
  return (
    (mixTemperature(hi, plant, hot, coldPressure) - mixTemperature(lo, plant, hot, coldPressure)) /
    (hi - lo)
  );
}
