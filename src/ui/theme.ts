export interface Palette {
  paper: string;
  surface: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  hot: string;
  cold: string;
  mild: string;
  fontSans: string;
}

export function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    paper: v('--paper'),
    surface: v('--surface'),
    ink: v('--ink'),
    muted: v('--muted'),
    line: v('--line'),
    accent: v('--accent'),
    hot: v('--hot'),
    cold: v('--cold'),
    mild: v('--mild'),
    fontSans: v('--font-sans'),
  };
}

const KEY = 'theme';

/** Applies the stored or system theme and returns a function that flips it. */
export function initTheme(onChange: () => void): () => void {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  let chosen: string | null = null;
  try {
    chosen = localStorage.getItem(KEY);
  } catch {
    // Private windows may refuse storage; the system setting decides then.
  }
  const set = (theme: string) => {
    document.documentElement.dataset.theme = theme;
    onChange();
  };
  set(chosen ?? (system.matches ? 'dark' : 'light'));
  system.addEventListener('change', (event) => {
    if (!chosen) set(event.matches ? 'dark' : 'light');
  });
  return () => {
    chosen = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, chosen);
    } catch {
      // Not remembered, but it still applies to this visit.
    }
    set(chosen);
  };
}

/** Sizes the backing store for the device pixel ratio; drawing then uses CSS pixels. */
export function fitCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): CanvasRenderingContext2D {
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    canvas.style.height = `${height}px`;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}

export type Rgb = [number, number, number];

export function rgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function blend(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export const css = (c: Rgb) => `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;

/**
 * Water colour: cold through a neutral tone at the target to hot. The square root makes a
 * few degrees off already visible, which is the range that matters under a shower.
 */
export function waterScale(
  palette: Palette,
  cold: number,
  target: number,
  hot: number,
): (temperature: number) => Rgb {
  const c = rgb(palette.cold);
  const m = rgb(palette.mild);
  const h = rgb(palette.hot);
  return (temperature) => {
    if (temperature >= target) {
      const t = Math.min(1, (temperature - target) / Math.max(hot - target, 1e-6));
      return blend(m, h, Math.sqrt(t));
    }
    const t = Math.min(1, (target - temperature) / Math.max(target - cold, 1e-6));
    return blend(m, c, Math.sqrt(t));
  };
}
