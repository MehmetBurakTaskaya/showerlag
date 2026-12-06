/**
 * Closed-form results for a first-order-plus-dead-time process
 *
 *   G(s) = k e^(-Ls) / (tau s + 1)
 *
 * under proportional feedback with loop gain K = Kp k.
 */

export interface Ultimate {
  /** Loop gain at which the closed loop oscillates forever. Infinity without a delay. */
  gain: number;
  /** Period of that oscillation in seconds. */
  period: number;
  /** Its angular frequency in rad/s. */
  omega: number;
}

/**
 * The loop sits on the stability limit where its phase reaches -180 degrees with unit
 * magnitude: omega L + atan(omega tau) = pi and K = sqrt(1 + (omega tau)^2).
 */
export function ultimate(delay: number, tau: number): Ultimate {
  if (delay <= 0) return { gain: Infinity, period: 0, omega: Infinity };
  if (tau <= 0) return { gain: 1, period: 2 * delay, omega: Math.PI / delay };
  // The phase is monotonic, and the root lies between a quarter and a half turn of delay.
  let lo = Math.PI / (2 * delay);
  let hi = Math.PI / delay;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (mid * delay + Math.atan(mid * tau) < Math.PI) lo = mid;
    else hi = mid;
  }
  const omega = (lo + hi) / 2;
  return { gain: Math.hypot(1, omega * tau), period: (2 * Math.PI) / omega, omega };
}

/**
 * Without a delay the continuous loop is stable for every gain, but a controller that only
 * looks every dt seconds and holds its output in between is not: its single pole leaves the
 * unit circle at this loop gain. It grows without bound as dt shrinks.
 */
export function sampledLimitWithoutDelay(tau: number, dt: number): number {
  return 1 / Math.tanh(dt / (2 * tau));
}

export interface PiTuning {
  /** Proportional gain in tap travel per °C. */
  kc: number;
  /** Integral gain in tap travel per °C per second. */
  ki: number;
}

/**
 * Skogestad's SIMC rule for a PI controller with the closed-loop time constant set equal to
 * the delay: Kc = tau / (k (tauC + L)), Ti = min(tau, 4 (tauC + L)).
 */
export function simcPi(k: number, delay: number, tau: number): PiTuning {
  const tauC = Math.max(delay, 0.25 * tau, 0.1);
  const kc = tau / (k * (tauC + delay));
  const ti = Math.min(tau, 4 * (tauC + delay));
  return { kc, ki: ti > 0 ? kc / ti : 1 / (k * (tauC + delay)) };
}

/**
 * PI for the delay-free part of the process, as used inside the Smith predictor. Without
 * the delay to respect, the loop can be made about as fast as the lag itself.
 */
export function smithPi(k: number, tau: number): PiTuning {
  const tauC = Math.max(0.5 * tau, 0.5);
  const kc = tau / (k * tauC);
  return { kc, ki: tau > 0 ? kc / tau : 1 / (k * tauC) };
}

type Complex = [number, number];
const mul = (a: Complex, b: Complex): Complex => [
  a[0] * b[0] - a[1] * b[1],
  a[0] * b[1] + a[1] * b[0],
];
const div = (a: Complex, b: Complex): Complex => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};
const add = (a: Complex, b: Complex): Complex => [a[0] + b[0], a[1] + b[1]];

/** |C(j omega)| for C = kc + ki / s. */
export function piMagnitude(kc: number, ki: number, omega: number): number {
  return Math.hypot(kc, ki / omega);
}

/**
 * |C(j omega)| of a controller C0 wrapped around an internal model that cancels the part of
 * its own action still in the pipe: C = C0 / (1 + C0 Gm (1 - e^(-j omega W))), with
 * C0 = kc + ki / s and Gm = k / (tau s + 1).
 */
export function predictorMagnitude(
  kc: number,
  ki: number,
  k: number,
  tau: number,
  window: number,
  omega: number,
): number {
  const c0: Complex = [kc, -ki / omega];
  const gm = div([k, 0], [1, omega * tau]);
  const pending: Complex = [1 - Math.cos(omega * window), Math.sin(omega * window)];
  const c = div(c0, add([1, 0], mul(mul(c0, gm), pending)));
  return Math.hypot(c[0], c[1]);
}

/**
 * |C(j omega)| of a person who makes integrating corrections (ki / s) on the temperature
 * they expect in the end: what they feel, plus the believed effect k of the tap as it
 * stands, minus what their model says has arrived already.
 */
export function anticipatorMagnitude(
  ki: number,
  k: number,
  tau: number,
  delay: number,
  omega: number,
): number {
  const c0: Complex = [0, -ki / omega];
  const arrived = div([Math.cos(omega * delay), -Math.sin(omega * delay)], [1, omega * tau]);
  const pending: Complex = [k * (1 - arrived[0]), -k * arrived[1]];
  const c = div(c0, add([1, 0], mul(c0, pending)));
  return Math.hypot(c[0], c[1]);
}
