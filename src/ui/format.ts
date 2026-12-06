const one = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const two = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });

export const fixed1 = (x: number) => one.format(x);
export const fixed2 = (x: number) => two.format(x);
export const int = (x: number) => whole.format(x);

/** Seconds: one decimal below a hundred, none above. */
export const secs = (x: number) => `${x < 99.95 ? one.format(x) : whole.format(x)} s`;

export const degrees = (x: number) => `${one.format(x)} °C`;

/** Whole degrees where the slider only moves in whole degrees. */
export const degreesShort = (x: number) =>
  `${Number.isInteger(x) ? whole.format(x) : one.format(x)} °C`;

export const percent = (x: number) => `${whole.format(100 * x)}%`;

/** A loop gain: two decimals, or the infinity sign. */
export const gain = (x: number) =>
  !Number.isFinite(x) ? '∞' : x >= 100 ? whole.format(x) : two.format(x);

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "a", "a and b", "a, b and c". */
export function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
