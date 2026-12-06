import { CELL_STATES, ultimate, type Critical, type Setup } from '../sim';
import type { MapReply, MapRequest } from '../worker/map.worker';
import { fixed1, fixed2, gain as formatGain, secs } from './format';
import { blend, fitCanvas, rgb, withAlpha, type Palette, type Rgb } from './theme';

export const MAP = {
  delayMax: 15,
  delayStep: 0.1,
  gainMin: 0.1,
  gainMax: 20,
  rows: 72,
  /** Long enough for a loop at half the critical gain to settle with the longest delay. */
  horizon: 240,
};

const COLUMNS = Math.round(MAP.delayMax / MAP.delayStep) + 1;
const delays = Array.from({ length: COLUMNS }, (_, c) => Number((c * MAP.delayStep).toFixed(6)));
const gains = Array.from(
  { length: MAP.rows },
  (_, r) => MAP.gainMin * Math.pow(MAP.gainMax / MAP.gainMin, r / (MAP.rows - 1)),
);

export interface Marker {
  label: string;
  gain: number;
  /** True if the boundary applies to this lane exactly (proportional control). */
  exact: boolean;
}

export class MapView {
  private worker: Worker | null = null;
  private requestId = 0;
  private settle = new Float32Array(COLUMNS * MAP.rows).fill(NaN);
  private state = new Uint8Array(COLUMNS * MAP.rows).fill(255);
  private readonly image = document.createElement('canvas');
  private setup: Setup | null = null;
  private markers: Marker[] = [];
  private delay = 0;
  private palette: Palette | null = null;
  private width = 0;
  private hover: { column: number; row: number } | null = null;
  critical: Critical | null = null;
  busy = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly readout: HTMLElement,
    private readonly onUpdate: () => void,
  ) {
    this.image.width = COLUMNS;
    this.image.height = MAP.rows;
    canvas.addEventListener('pointermove', (event) => this.point(event));
    canvas.addEventListener('pointerdown', (event) => this.point(event));
    canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.describe();
      this.draw();
    });
  }

  /** Starts a fresh computation; an unfinished one is dropped by the worker. */
  compute(setup: Setup): void {
    this.worker ??= new Worker(new URL('../worker/map.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (event: MessageEvent<MapReply>) => this.receive(event.data);
    this.settle.fill(NaN);
    this.state.fill(255);
    this.critical = null;
    this.busy = true;
    const request: MapRequest = {
      id: ++this.requestId,
      setup,
      delays,
      gains,
      horizon: MAP.horizon,
    };
    this.worker.postMessage(request);
    this.onUpdate();
  }

  private receive(reply: MapReply): void {
    if (reply.id !== this.requestId) return;
    if (reply.kind === 'critical') {
      this.critical = reply.critical;
    } else if (reply.kind === 'column') {
      for (let c = reply.column; c < Math.min(COLUMNS, reply.column + reply.span); c++) {
        for (let r = 0; r < MAP.rows; r++) {
          this.settle[c * MAP.rows + r] = reply.settle[r];
          this.state[c * MAP.rows + r] = reply.state[r];
        }
      }
      this.paint();
      this.draw();
    } else {
      this.busy = false;
    }
    this.onUpdate();
  }

  /** The setup whose lag the line is drawn for; the cells follow once recomputed. */
  setMarkers(setup: Setup, markers: Marker[]): void {
    this.setup = setup;
    this.delay = setup.plant.delay;
    this.markers = markers;
    this.draw();
  }

  setPalette(palette: Palette): void {
    this.palette = palette;
    this.paint();
    this.draw();
  }

  measure(): void {
    const width = Math.floor(this.canvas.clientWidth);
    if (width === this.width || width === 0) return;
    this.width = width;
    this.draw();
  }

  private colours(): { fast: Rgb; slow: Rgb; ringing: Rgb; unstable: Rgb; empty: Rgb } {
    const p = this.palette!;
    return {
      fast: rgb(p.accent),
      slow: blend(rgb(p.accent), rgb(p.surface), 0.82),
      ringing: blend(rgb(p.hot), rgb(p.surface), 0.62),
      unstable: rgb(p.hot),
      empty: rgb(p.surface),
    };
  }

  /** Settling time to a position on the colour ramp: logarithmic, 5 s to the cut-off. */
  private static ramp(settle: number): number {
    const t = Math.log(Math.max(settle, 5) / 5) / Math.log((0.75 * MAP.horizon) / 5);
    return Math.min(1, Math.max(0, t));
  }

  private paint(): void {
    if (!this.palette) return;
    const ctx = this.image.getContext('2d')!;
    const data = ctx.createImageData(COLUMNS, MAP.rows);
    const c = this.colours();
    for (let col = 0; col < COLUMNS; col++) {
      for (let row = 0; row < MAP.rows; row++) {
        const i = col * MAP.rows + row;
        const state = this.state[i];
        const colour =
          state === 255
            ? c.empty
            : CELL_STATES[state] === 'settled'
              ? blend(c.fast, c.slow, MapView.ramp(this.settle[i]))
              : CELL_STATES[state] === 'ringing'
                ? c.ringing
                : c.unstable;
        // Row 0 is the smallest gain and belongs at the bottom of the picture.
        const o = ((MAP.rows - 1 - row) * COLUMNS + col) * 4;
        data.data[o] = colour[0];
        data.data[o + 1] = colour[1];
        data.data[o + 2] = colour[2];
        data.data[o + 3] = 255;
      }
    }
    ctx.putImageData(data, 0, 0);
  }

  private frame(): { left: number; right: number; top: number; bottom: number; height: number } {
    const height = Math.round(Math.min(460, Math.max(280, this.width * 0.5)));
    return { left: 44, right: this.width - 12, top: 12, bottom: height - 34, height };
  }

  private x(delay: number): number {
    const f = this.frame();
    return f.left + ((f.right - f.left) * delay) / MAP.delayMax;
  }

  private y(gain: number): number {
    const f = this.frame();
    const t = Math.log(gain / MAP.gainMin) / Math.log(MAP.gainMax / MAP.gainMin);
    return f.bottom - (f.bottom - f.top) * t;
  }

  private point(event: PointerEvent): void {
    const f = this.frame();
    const box = this.canvas.getBoundingClientRect();
    const px = event.clientX - box.left;
    const py = event.clientY - box.top;
    if (px < f.left || px > f.right || py < f.top || py > f.bottom) {
      this.hover = null;
    } else {
      const column = Math.round(((px - f.left) / (f.right - f.left)) * (COLUMNS - 1));
      const row = Math.round(((f.bottom - py) / (f.bottom - f.top)) * (MAP.rows - 1));
      this.hover = { column, row };
    }
    this.describe();
    this.draw();
  }

  private describe(): void {
    if (!this.hover || !this.setup) {
      this.readout.textContent = 'Point at the map to read a cell.';
      return;
    }
    const { column, row } = this.hover;
    const i = column * MAP.rows + row;
    const delay = delays[column];
    const limit = ultimate(delay, this.setup.plant.tau).gain;
    const state = this.state[i] === 255 ? null : CELL_STATES[this.state[i]];
    const what =
      state === null
        ? 'not computed yet'
        : state === 'settled'
          ? `settles after ${secs(this.settle[i])}`
          : state === 'ringing'
            ? `still ringing after ${MAP.horizon} s, but dying out`
            : 'never settles';
    this.readout.textContent =
      `Delay ${fixed1(delay)} s, loop gain ${fixed2(gains[row])}: ${what}. ` +
      `Critical gain at this delay: ${formatGain(limit)}.`;
  }

  draw(): void {
    if (!this.palette || this.width === 0 || !this.setup) return;
    const p = this.palette;
    const f = this.frame();
    const ctx = fitCanvas(this.canvas, this.width, f.height);
    ctx.clearRect(0, 0, this.width, f.height);

    // Cells are centred on their delay and gain, so the image overhangs by half a cell.
    const cw = (f.right - f.left) / (COLUMNS - 1);
    const ch = (f.bottom - f.top) / (MAP.rows - 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(f.left, f.top, f.right - f.left, f.bottom - f.top);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      this.image,
      f.left - cw / 2,
      f.top - ch / 2,
      f.right - f.left + cw,
      f.bottom - f.top + ch,
    );

    // Analytical stability limit for this lag.
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    for (let px = 0; px <= f.right - f.left; px++) {
      const delay = (px / (f.right - f.left)) * MAP.delayMax;
      if (delay <= 0) continue;
      const k = ultimate(delay, this.setup.plant.tau).gain;
      const py = this.y(Math.min(k, MAP.gainMax * 4));
      if (!started) ctx.moveTo(f.left + px, py);
      else ctx.lineTo(f.left + px, py);
      started = true;
    }
    ctx.stroke();

    // The delay the three showers actually have.
    ctx.strokeStyle = withAlpha(p.ink, 0.55);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(this.x(this.delay), f.top);
    ctx.lineTo(this.x(this.delay), f.bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.strokeStyle = p.line;
    ctx.strokeRect(f.left + 0.5, f.top + 0.5, f.right - f.left - 1, f.bottom - f.top - 1);

    // Axes.
    ctx.font = `500 11px ${p.fontSans}`;
    ctx.fillStyle = p.muted;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const g of [0.1, 0.2, 0.5, 1, 2, 5, 10, 20]) {
      ctx.fillText(String(g), f.left - 6, this.y(g));
    }
    ctx.textAlign = 'center';
    const every = this.width < 520 ? 5 : 1;
    for (let d = 0; d <= MAP.delayMax; d += every)
      ctx.fillText(String(d), this.x(d), f.bottom + 10);
    ctx.fillText('pipe delay, seconds', (f.left + f.right) / 2, f.bottom + 25);
    ctx.save();
    ctx.translate(10, (f.top + f.bottom) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('loop gain K', 0, 0);
    ctx.restore();

    // Label above the right-hand end of the line, where the curve is flat.
    ctx.font = `650 12px ${p.fontSans}`;
    ctx.textAlign = 'left';
    const text = 'critical gain, from theory';
    const wide = ctx.measureText(text).width;
    const tx = f.right - wide - 12;
    const ky = this.y(ultimate(MAP.delayMax * 0.85, this.setup.plant.tau).gain);
    ctx.fillStyle = withAlpha(p.surface, 0.88);
    ctx.fillRect(tx - 5, ky - 31, wide + 10, 18);
    ctx.fillStyle = p.ink;
    ctx.fillText(text, tx, ky - 21.5);

    // Lanes.
    const placed: number[] = [];
    this.markers.forEach((marker) => {
      const clipped = !Number.isFinite(marker.gain) || marker.gain > MAP.gainMax;
      const g = clipped ? MAP.gainMax : Math.max(marker.gain, MAP.gainMin);
      const my = this.y(g) + (clipped ? 12 : 0);
      // Lanes at the same height would hide each other, so later ones step aside.
      const beside = placed.filter((other) => Math.abs(other - my) < 21).length;
      placed.push(my);
      const side = this.delay > MAP.delayMax * 0.8 ? -1 : 1;
      const mx = this.x(Math.min(this.delay, MAP.delayMax)) + side * beside * 23;
      ctx.beginPath();
      ctx.arc(mx, my, 10, 0, Math.PI * 2);
      ctx.fillStyle = marker.exact ? p.ink : p.surface;
      ctx.fill();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = marker.exact ? p.surface : p.ink;
      ctx.font = `700 12px ${p.fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText(clipped ? `${marker.label}↑` : marker.label, mx, my + 0.5);
    });

    if (this.hover) {
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        this.x(delays[this.hover.column]) - 4,
        this.y(gains[this.hover.row]) - 4,
        8,
        8,
      );
    }
  }
}
