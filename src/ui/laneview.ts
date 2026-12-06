import {
  coldPressureAt,
  hotSupplyAt,
  pipeTemperature,
  STYLES,
  tapFor,
  timeOf,
  type Lane,
  type LaneSpec,
  type Style,
} from '../sim';
import { degrees, fixed1, fixed2, int, percent, secs } from './format';
import { STYLE_INFO } from './state';
import { css, fitCanvas, waterScale, withAlpha, type Palette, type Rgb } from './theme';

/** A lane counts as settled once it has stayed inside the comfort band this long. */
export const SETTLE_HOLD = 10;

export interface Settled {
  /** When the current stay in the band began, or -1. */
  since: number;
  /** True once that stay has lasted SETTLE_HOLD seconds. */
  held: boolean;
}

export function settledState(lane: Lane): Settled {
  const since = lane.metrics.bandSince;
  return { since, held: since >= 0 && timeOf(lane) - since >= SETTLE_HOLD };
}

const SCENE = 92;
const TAP_STRIP = 40;
const AXIS = 18;

function niceStep(span: number, target: number): number {
  for (const step of [5, 10, 15, 30, 60, 120]) if (span / step <= target) return step;
  return 300;
}

export class LaneView {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly select: HTMLSelectElement;
  private readonly gainField: HTMLLabelElement;
  private readonly gainInput: HTMLInputElement;
  private readonly gainOutput: HTMLOutputElement;
  private readonly gainText: HTMLSpanElement;
  private readonly status: HTMLElement;
  private readonly stats: HTMLElement;
  private width = 0;

  constructor(
    private readonly index: number,
    onChange: (spec: LaneSpec) => void,
  ) {
    this.root = document.createElement('article');
    this.root.className = 'lane';
    this.root.innerHTML = `
      <div class="lane-head">
        <span class="lane-number" aria-hidden="true">${index + 1}</span>
        <label class="lane-pick">
          <span class="visually-hidden">Habit of shower ${index + 1}</span>
          <select></select>
        </label>
        <label class="lane-gain">
          <input type="range" />
          <output></output>
          <span></span>
        </label>
      </div>
      <p class="lane-result"><strong></strong><span></span></p>
      <canvas class="lane-canvas" role="img"></canvas>`;
    this.select = this.root.querySelector('select')!;
    this.gainField = this.root.querySelector('.lane-gain')!;
    this.gainInput = this.root.querySelector('input')!;
    this.gainOutput = this.root.querySelector('output')!;
    this.gainText = this.root.querySelector('.lane-gain span')!;
    this.status = this.root.querySelector('.lane-result strong')!;
    this.stats = this.root.querySelector('.lane-result span')!;
    this.canvas = this.root.querySelector('canvas')!;

    for (const style of STYLES) {
      this.select.add(new Option(STYLE_INFO[style].label, style));
    }
    this.select.addEventListener('change', () => {
      const style = this.select.value as Style;
      onChange({ style, gain: STYLE_INFO[style].gain });
    });
    this.gainInput.addEventListener('input', () => {
      onChange({ style: this.select.value as Style, gain: Number(this.gainInput.value) });
    });
  }

  setSpec(spec: LaneSpec): void {
    const info = STYLE_INFO[spec.style];
    this.select.value = spec.style;
    this.gainField.hidden = info.gainLabel === null;
    this.gainInput.min = String(info.min);
    this.gainInput.max = String(info.max);
    this.gainInput.step = String(info.step);
    this.gainInput.value = String(spec.gain);
    this.gainOutput.textContent = fixed2(spec.gain);
    this.gainText.textContent = info.gainLabel ?? '';
  }

  /** Returns true if the width changed, so the caller knows a redraw is due. */
  measure(): boolean {
    const width = Math.floor(this.canvas.clientWidth);
    if (width === this.width || width === 0) return false;
    this.width = width;
    return true;
  }

  private chartHeight(): number {
    return this.width < 520 ? 150 : 176;
  }

  updateText(lane: Lane, disturbedAt: number): void {
    const m = lane.metrics;
    const { setup } = lane;
    const now = timeOf(lane);
    const done = lane.n >= lane.steps;
    const { since, held } = settledState(lane);

    let state: string;
    let text: string;
    if (held) {
      state = 'settled';
      text =
        disturbedAt >= 0 && since > disturbedAt
          ? `Settled again ${secs(since - disturbedAt)} after the disturbance`
          : `Settled after ${secs(since)}`;
    } else if (since >= 0) {
      state = 'pending';
      text = `In the comfort band since ${secs(since)}`;
    } else if (done) {
      state = 'never';
      text = 'Never settled';
    } else {
      state = 'pending';
      text = now < setup.plant.delay ? 'Waiting for the first water' : 'Outside the comfort band';
    }
    this.status.textContent = text;
    this.status.dataset.state = state;

    const over = m.peak - setup.target;
    const parts = [
      over > 0.05 ? `overshoot ${fixed1(over)} °C` : 'no overshoot',
      `scalding ${secs(m.hotSeconds)}`,
      `freezing ${secs(m.coldSeconds)}`,
      `${int(m.swings)} ${m.swings === 1 ? 'swing' : 'swings'}`,
    ];
    this.stats.textContent = parts.join(' · ');
    this.canvas.setAttribute(
      'aria-label',
      `Shower ${this.index + 1}, ${STYLE_INFO[lane.spec.style].label}: ${degrees(lane.T)} at ` +
        `${secs(now)}, tap at ${percent(lane.u)}. ${text}; ${parts.join(', ')}.`,
    );
  }

  draw(lane: Lane, palette: Palette): void {
    if (this.width === 0) return;
    const W = this.width;
    const chartH = this.chartHeight();
    const H = SCENE + chartH + TAP_STRIP + AXIS;
    const ctx = fitCanvas(this.canvas, W, H);
    ctx.clearRect(0, 0, W, H);
    const { setup } = lane;
    const { plant } = setup;
    const colour = waterScale(palette, plant.cold, setup.target, plant.hot);
    const now = timeOf(lane);

    this.drawScene(ctx, lane, palette, colour, W);

    // Shared time axis for the temperature chart and the tap strip below it.
    const left = 34;
    const right = W - 10;
    const top = SCENE + 6;
    const bottom = SCENE + chartH;
    const x = (t: number) => left + ((right - left) * t) / setup.duration;
    const lo = Math.min(plant.cold, setup.coldLimit) - 2;
    const hi = Math.max(plant.hot, setup.hotLimit) + 2;
    const y = (T: number) => bottom - ((bottom - top) * (T - lo)) / (hi - lo);

    ctx.font = `500 11px ${palette.fontSans}`;
    ctx.textBaseline = 'middle';

    // Too hot and too cold as tinted regions, comfort as a band.
    ctx.fillStyle = withAlpha(palette.hot, 0.08);
    ctx.fillRect(left, top, right - left, y(setup.hotLimit) - top);
    ctx.fillStyle = withAlpha(palette.cold, 0.08);
    ctx.fillRect(left, y(setup.coldLimit), right - left, bottom - y(setup.coldLimit));
    ctx.fillStyle = withAlpha(palette.accent, 0.2);
    ctx.fillRect(
      left,
      y(setup.target + setup.band),
      right - left,
      y(setup.target - setup.band) - y(setup.target + setup.band),
    );

    // Disturbances, drawn over the whole height of chart and tap strip.
    const stripTop = bottom + 8;
    const stripBottom = bottom + TAP_STRIP;
    ctx.textAlign = 'left';
    for (const f of lane.flushes) {
      const x0 = x(Math.min(f.at, setup.duration));
      const x1 = x(Math.min(f.at + f.duration, setup.duration));
      ctx.fillStyle = withAlpha(palette.ink, 0.07);
      ctx.fillRect(x0, top, x1 - x0, stripBottom - top);
      ctx.fillStyle = palette.muted;
      if (x0 + 34 < right) ctx.fillText('flush', x0 + 3, top + 8);
    }
    if (setup.boiler && setup.boiler.at < setup.duration) {
      const x0 = x(setup.boiler.at);
      ctx.strokeStyle = palette.muted;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(x0, top);
      ctx.lineTo(x0, stripBottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = palette.muted;
      if (x0 + 64 < right) ctx.fillText('boiler low', x0 + 3, top + 8);
    }

    // Grid and labels.
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1;
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'right';
    for (let T = Math.ceil(lo / 10) * 10; T <= hi; T += 10) {
      ctx.beginPath();
      ctx.moveTo(left, Math.round(y(T)) + 0.5);
      ctx.lineTo(right, Math.round(y(T)) + 0.5);
      ctx.stroke();
      if (bottom - y(T) > 7) ctx.fillText(`${T}°`, left - 5, y(T));
    }
    const tick = niceStep(setup.duration, W < 520 ? 6 : 12);
    ctx.textAlign = 'center';
    for (let t = 0; t <= setup.duration + 1e-9; t += tick) {
      ctx.fillText(t === 0 ? '0 s' : String(t), x(t), stripBottom + 10);
    }

    for (const [limit, colourName] of [
      [setup.hotLimit, palette.hot],
      [setup.coldLimit, palette.cold],
    ] as const) {
      ctx.strokeStyle = colourName;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(left, y(limit));
      ctx.lineTo(right, y(limit));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (W >= 420) {
      ctx.textAlign = 'right';
      ctx.fillStyle = palette.hot;
      ctx.fillText(`scalding above ${fixed1(setup.hotLimit)}°`, right - 4, y(setup.hotLimit) - 8);
      ctx.fillStyle = palette.cold;
      ctx.fillText(`freezing below ${fixed1(setup.coldLimit)}°`, right - 4, y(setup.coldLimit) + 9);
    }

    // History: one min and max per pixel column, so fast swings are not thinned away.
    const histT = lane.histT!;
    const histU = lane.histU!;
    const perPixel = setup.duration / setup.dt / (right - left);
    const columns = Math.max(1, Math.ceil(lane.n / perPixel));
    const hotY = y(setup.hotLimit);
    const coldY = y(setup.coldLimit);
    ctx.lineJoin = 'round';

    const range = (px: number): [number, number, number] => {
      const from = Math.floor(px * perPixel);
      const to = Math.min(lane.n, Math.max(from, Math.floor((px + 1) * perPixel) - 1));
      let min = Infinity;
      let max = -Infinity;
      for (let i = from; i <= to; i++) {
        const T = histT[i];
        if (T < min) min = T;
        if (T > max) max = T;
      }
      return [min, max, to];
    };

    if (lane.n > 0) {
      // Time spent beyond the limits, filled so its duration can be seen at a glance.
      for (let px = 0; px < columns; px++) {
        const [min, max] = range(px);
        if (max > setup.hotLimit) {
          ctx.fillStyle = withAlpha(palette.hot, 0.55);
          ctx.fillRect(left + px, y(max), 1.05, hotY - y(max));
        }
        if (min < setup.coldLimit && px * perPixel * setup.dt >= lane.metrics.firstWarm) {
          if (lane.metrics.firstWarm >= 0) {
            ctx.fillStyle = withAlpha(palette.cold, 0.55);
            ctx.fillRect(left + px, coldY, 1.05, y(min) - coldY);
          }
        }
      }
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(left, y(histT[0]));
      for (let px = 0; px < columns; px++) {
        const [min, max, to] = range(px);
        if (perPixel > 2) {
          ctx.lineTo(left + px + 0.5, y(max));
          ctx.lineTo(left + px + 0.5, y(min));
        }
        ctx.lineTo(left + (to + 0.5) / perPixel, y(histT[to]));
      }
      ctx.stroke();
    }

    // The water already in the pipe: the next few seconds are decided and cannot be undone.
    if (lane.delaySteps > 0 && lane.n < lane.steps) {
      ctx.strokeStyle = palette.muted;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      const stride = Math.max(1, Math.floor(perPixel));
      for (let j = 0; j < lane.delaySteps; j += stride) {
        const t = now + j * setup.dt;
        if (t > setup.duration) break;
        const T = lane.pipe[(lane.head + j) % lane.delaySteps];
        if (j === 0) ctx.moveTo(x(t), y(T));
        else ctx.lineTo(x(t), y(T));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Tap strip: where the tap is, and where it would have to be to hold the target.
    ctx.fillStyle = withAlpha(palette.ink, 0.04);
    ctx.fillRect(left, stripTop, right - left, stripBottom - stripTop);
    const yu = (u: number) => stripBottom - (stripBottom - stripTop) * u;
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'right';
    ctx.fillText('hot', left - 5, stripTop + 5);
    ctx.fillText('cold', left - 5, stripBottom - 5);

    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let px = 0; px <= right - left; px += 2) {
      const t = (px / (right - left)) * setup.duration;
      const need = tapFor(
        setup.target,
        plant,
        hotSupplyAt(setup, t),
        coldPressureAt(lane.flushes, t),
      );
      if (px === 0) ctx.moveTo(left, yu(need));
      else ctx.lineTo(left + px, yu(need));
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (lane.n > 0) {
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(left, yu(histU[0]));
      for (let px = 0; px < columns; px++) {
        const from = Math.floor(px * perPixel);
        const to = Math.min(lane.n, Math.max(from, Math.floor((px + 1) * perPixel) - 1));
        let min = 1;
        let max = 0;
        for (let i = from; i <= to; i++) {
          const u = histU[i];
          if (u < min) min = u;
          if (u > max) max = u;
        }
        if (max - min > 0.02) {
          ctx.lineTo(left + px + 0.5, yu(max));
          ctx.lineTo(left + px + 0.5, yu(min));
        }
        ctx.lineTo(left + (to + 0.5) / perPixel, yu(histU[to]));
      }
      ctx.stroke();
    }

    // Now.
    if (lane.n < lane.steps) {
      ctx.strokeStyle = withAlpha(palette.ink, 0.45);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x(now)) + 0.5, top);
      ctx.lineTo(Math.round(x(now)) + 0.5, stripBottom);
      ctx.stroke();
    }
    ctx.fillStyle = css(colour(lane.T));
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x(now), y(lane.T), 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  /** The tap, the pipe with its water, the shower head and whoever stands under it. */
  private drawScene(
    ctx: CanvasRenderingContext2D,
    lane: Lane,
    palette: Palette,
    colour: (T: number) => Rgb,
    W: number,
  ): void {
    const pipeY = 22;
    const tapX = 30;
    const headX = W - 44;
    const pipeFrom = tapX + 22;
    const pipeTo = headX;
    const thick = 12;

    // Pipe wall, then the water in it slice by slice.
    ctx.fillStyle = palette.line;
    ctx.fillRect(
      pipeFrom - 1,
      pipeY - thick / 2 - 1.5,
      pipeTo - pipeFrom + thick / 2 + 2.5,
      thick + 3,
    );
    ctx.fillRect(headX - thick / 2 - 1.5, pipeY - thick / 2 - 1.5, thick + 3, 22);
    const slice = 2;
    for (let px = pipeFrom; px < pipeTo; px += slice) {
      const position = (px - pipeFrom + slice / 2) / (pipeTo - pipeFrom);
      ctx.fillStyle = css(colour(pipeTemperature(lane, position)));
      ctx.fillRect(px, pipeY - thick / 2, slice + 0.5, thick);
    }
    const arriving = css(colour(lane.arriving));
    ctx.fillStyle = arriving;
    ctx.fillRect(headX - thick / 2, pipeY - thick / 2, thick, 20);

    // Shower head and spray. The spray has the temperature the skin feels.
    ctx.fillStyle = palette.ink;
    ctx.beginPath();
    ctx.moveTo(headX - 16, 42);
    ctx.lineTo(headX + 16, 42);
    ctx.lineTo(headX + 10, 35);
    ctx.lineTo(headX - 10, 35);
    ctx.closePath();
    ctx.fill();
    const spray = css(colour(lane.T));
    ctx.strokeStyle = spray;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.setLineDash([5, 5]);
    // The dashes fall with simulated time, so a paused run stands still.
    ctx.lineDashOffset = -((timeOf(lane) * 30) % 10);
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(headX + i * 5, 45);
      ctx.lineTo(headX + i * 8, SCENE - 22);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.lineCap = 'butt';

    // Head and shoulders.
    ctx.fillStyle = palette.surface;
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.moveTo(headX - 20, SCENE);
    ctx.quadraticCurveTo(headX - 20, SCENE - 14, headX, SCENE - 14);
    ctx.quadraticCurveTo(headX + 20, SCENE - 14, headX + 20, SCENE);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(headX, SCENE - 22, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Tap: a dial from cold (pointing left) to hot (pointing right).
    ctx.fillStyle = palette.surface;
    ctx.strokeStyle = palette.ink;
    ctx.beginPath();
    ctx.arc(tapX, pipeY + 6, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = palette.cold;
    ctx.beginPath();
    ctx.arc(tapX, pipeY + 6, 12, Math.PI, Math.PI * 1.5);
    ctx.stroke();
    ctx.strokeStyle = palette.hot;
    ctx.beginPath();
    ctx.arc(tapX, pipeY + 6, 12, Math.PI * 1.5, Math.PI * 2);
    ctx.stroke();
    const angle = Math.PI * (1 + lane.u);
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tapX, pipeY + 6);
    ctx.lineTo(tapX + Math.cos(angle) * 13, pipeY + 6 + Math.sin(angle) * 13);
    ctx.stroke();
    ctx.lineCap = 'butt';

    // Readouts.
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = palette.muted;
    ctx.font = `500 11px ${palette.fontSans}`;
    ctx.textAlign = 'left';
    ctx.fillText(`tap ${percent(lane.u)} hot`, tapX - 17, pipeY + 40);
    if (W >= 420) {
      const seconds = fixed1(lane.setup.plant.delay);
      ctx.textAlign = 'center';
      ctx.fillText(`${seconds} s of pipe →`, (pipeFrom + pipeTo) / 2, pipeY + 22);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.ink;
    ctx.font = `650 20px ${palette.fontSans}`;
    ctx.fillText(degrees(lane.T), headX - 30, SCENE - 8);
    const T = lane.T;
    const { setup } = lane;
    const word =
      T > setup.hotLimit
        ? 'scalding'
        : T < setup.coldLimit
          ? 'freezing'
          : Math.abs(T - setup.target) <= setup.band
            ? 'comfortable'
            : T > setup.target
              ? 'too warm'
              : 'too cool';
    ctx.font = `500 11px ${palette.fontSans}`;
    ctx.fillStyle =
      word === 'scalding' ? palette.hot : word === 'freezing' ? palette.cold : palette.muted;
    ctx.fillText(word, headX - 30, SCENE - 32);
  }
}
