import './styles.css';
import {
  createLane,
  finished,
  gainAtUltimate,
  step,
  timeOf,
  ultimate,
  type Lane,
  type LaneSpec,
  type Setup,
} from './sim';
import { buildControls, type ChangeKind } from './ui/controls';
import { capitalise, fixed1, fixed2, gain as formatGain, int, list, secs } from './ui/format';
import { LaneView, settledState } from './ui/laneview';
import { MAP, MapView } from './ui/mapview';
import {
  DEFAULT_STATE,
  PRESETS,
  SPEEDS,
  STYLE_INFO,
  cloneState,
  decodeState,
  encodeState,
  normalise,
  setupOf,
  type AppState,
} from './ui/state';
import { initTheme, readPalette } from './ui/theme';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let state: AppState = decodeState(window.location.search);
let palette = readPalette();
let setup: Setup = setupOf(state);
let lanes: Lane[] = [];
/** Simulated seconds; the lanes are stepped up to it. */
let clock = 0;
let playing = false;
let dirty = true;
let lastFrame = 0;
let lastText = 0;
let verdictKey = '';

const playButton = $<HTMLButtonElement>('play');
const finishButton = $<HTMLButtonElement>('finish');
const flushButton = $<HTMLButtonElement>('flush-now');
const seedInput = $<HTMLInputElement>('seed');
const rateOutput = $('rate');
const clockLine = $('clock');

const laneViews = [0, 1, 2].map(
  (i) =>
    new LaneView(i, (spec: LaneSpec) => {
      state.lanes[i] = spec;
      changed('run');
    }),
);
$('lanes').append(...laneViews.map((view) => view.root));

const mapView = new MapView($<HTMLCanvasElement>('map-canvas'), $('map-readout'), describeMap);
let mapSeen = false;
let mapKey = '';
let mapTimer = 0;

const controls = buildControls($<HTMLFormElement>('settings'), () => state, changed);

function reset(): void {
  state = normalise(state);
  setup = setupOf(state);
  lanes = state.lanes.map((spec) => createLane(setup, spec));
  laneViews.forEach((view, i) => view.setSpec(state.lanes[i]));
  clock = 0;
  verdictKey = '';
  if (reducedMotion.matches) {
    // Nothing starts moving unasked: the page shows the finished run instead.
    playing = false;
    advanceTo(state.duration, Infinity);
    clock = state.duration;
  } else {
    playing = true;
  }
  dirty = true;
}

const now = () => timeOf(lanes[0]);
const done = () => finished(lanes[0]);

/** Steps all three lanes together until the time is reached or the frame budget is spent. */
function advanceTo(time: number, budgetMs: number): void {
  const target = Math.min(lanes[0].steps, Math.round(time / setup.dt));
  const started = performance.now();
  while (lanes[0].n < target) {
    for (const lane of lanes) step(lane);
    dirty = true;
    if ((lanes[0].n & 63) === 0 && performance.now() - started > budgetMs) break;
  }
}

/** Start of the latest disturbance that has begun, or -1. */
function disturbedAt(lane: Lane): number {
  const t = timeOf(lane);
  let at = -1;
  for (const f of lane.flushes) if (f.at <= t) at = Math.max(at, f.at);
  if (setup.boiler && setup.boiler.at <= t) at = Math.max(at, setup.boiler.at);
  return at;
}

function laneNames(): string[] {
  return state.lanes.map((spec, i) => {
    const twins = state.lanes.filter((other) => other.style === spec.style).length > 1;
    const info = STYLE_INFO[spec.style];
    if (!twins) return info.name;
    return info.gainLabel ? `${info.name} at ${fixed2(spec.gain)}` : `shower ${i + 1}`;
  });
}

function verdict(): [string, string] {
  const delay = `${fixed1(state.delay)} s`;
  if (!done()) {
    return [
      `Three showers, the same ${delay} of pipe.`,
      'The verdict is written when the run ends. Press S to skip there.',
    ];
  }
  const names = laneNames();
  const results = lanes.map((lane, i) => {
    const { since, held } = settledState(lane);
    const disturbed = disturbedAt(lane);
    return { lane, name: names[i], since, held, again: disturbed >= 0 && since > disturbed };
  });
  const settled = results.filter((r) => r.held);
  const never = results.filter((r) => !r.held);

  const arrivals = (group: typeof results) =>
    list(
      group.map((r, i) => {
        const first = i === 0 || group[i - 1].again !== r.again;
        if (r.again) {
          return `${r.name}${first ? ' was back in the comfort band' : ''} at ${secs(r.since)}`;
        }
        return `${r.name}${first ? ' settled' : ''} after ${secs(r.since)}`;
      }),
    );
  const swung = (r: (typeof results)[number]) => {
    const m = r.lane.metrics;
    const low = Number.isFinite(m.trough) ? m.trough : r.lane.T;
    return (
      `${r.name} never settled: ${int(m.swings)} ${m.swings === 1 ? 'swing' : 'swings'} ` +
      `between ${fixed1(low)} and ${fixed1(m.peak)} °C, ${secs(m.hotSeconds)} of it scalding`
    );
  };

  let line: string;
  if (never.length === 0) {
    const fastest = settled.reduce((a, b) => (a.since <= b.since ? a : b));
    const spread = Math.max(...settled.map((r) => r.since)) - fastest.since;
    line =
      spread < 0.05
        ? `All three reached the comfort band after ${secs(fastest.since)}.`
        : `Nobody was left swinging: ${arrivals(settled)}.`;
  } else if (settled.length === 0) {
    const worst = never.reduce((a, b) =>
      a.lane.metrics.hotSeconds >= b.lane.metrics.hotSeconds ? a : b,
    );
    line = `Nobody settled in ${int(state.duration)} s. ${capitalise(swung(worst))}.`;
  } else {
    line = `${capitalise(list(never.map(swung)))}. ${capitalise(arrivals(settled))}.`;
  }

  let detail = `Same pipe, same tap, same ${delay} of delay. `;
  if (state.delay > 0) {
    const limit = ultimate(state.delay, state.tau);
    const pushes = results.map((r, i) => {
      const g = formatGain(gainAtUltimate(setup, r.lane.spec));
      return i === 0 ? `${r.name} pushes back with a gain of ${g}` : `${r.name} with ${g}`;
    });
    detail +=
      `A plain proportional loop on this plumbing stops settling above a gain of ` +
      `${fixed2(limit.gain)} and then swings once every ${secs(limit.period)}. ` +
      `At that frequency ${list(pushes)}.`;
  } else {
    detail += 'Without a delay there is no gain at which a proportional loop stops settling.';
  }
  return [line, detail];
}

function updateVerdict(): void {
  const key = done() ? `done:${lanes.map((lane) => lane.flushes.length).join()}` : 'running';
  if (key === verdictKey) return;
  verdictKey = key;
  const [line, detail] = verdict();
  $('verdict-line').textContent = line;
  $('verdict-detail').textContent = detail;
}

function updateTransport(): void {
  playButton.textContent = playing ? 'Pause' : done() ? 'Replay' : 'Play';
  finishButton.disabled = done();
  flushButton.disabled = done();
  rateOutput.textContent = `${state.speed}×`;
  $<HTMLButtonElement>('slower').disabled = state.speed === SPEEDS[0];
  $<HTMLButtonElement>('faster').disabled = state.speed === SPEEDS[SPEEDS.length - 1];
}

function render(time: number): void {
  for (const view of laneViews) if (view.measure()) dirty = true;
  if (!dirty) return;
  dirty = false;
  lanes.forEach((lane, i) => laneViews[i].draw(lane, palette));
  // Text at ten updates a second is plenty, and kinder to screen readers.
  if (time - lastText > 100 || !playing) {
    lastText = time;
    lanes.forEach((lane, i) => laneViews[i].updateText(lane, disturbedAt(lane)));
    clockLine.innerHTML = `<b>${fixed1(now())} s</b> of ${int(state.duration)} s`;
    updateVerdict();
    updateTransport();
  }
}

function frame(time: number): void {
  const elapsed = Math.min(0.1, (time - lastFrame) / 1000);
  lastFrame = time;
  if (playing) {
    clock = Math.min(state.duration, clock + elapsed * state.speed);
    advanceTo(clock, 10);
    if (done()) {
      playing = false;
      dirty = true;
    }
  }
  render(time);
  requestAnimationFrame(frame);
}

function syncUrl(): void {
  const query = encodeState(state);
  const same = query === encodeState(DEFAULT_STATE);
  history.replaceState(null, '', same ? window.location.pathname : `?${query}`);
}

/** The settings the stability map depends on. The lanes and the delay only move the marks. */
function mapSignature(): string {
  const s = setupOf(state);
  return JSON.stringify([
    s.plant.tau,
    s.plant.hot,
    s.plant.cold,
    s.plant.valve,
    s.target,
    s.band,
    s.startTap,
  ]);
}

function updateMarkers(): void {
  mapView.setMarkers(
    setup,
    state.lanes.map((spec, i) => ({
      label: String(i + 1),
      gain: gainAtUltimate(setup, spec),
      exact: spec.style === 'p',
    })),
  );
  describeMap();
}

function refreshMap(immediately = false): void {
  if (!mapSeen) return;
  const signature = mapSignature();
  if (signature === mapKey) return;
  window.clearTimeout(mapTimer);
  mapTimer = window.setTimeout(
    () => {
      mapKey = signature;
      mapView.compute(setupOf(state));
    },
    immediately ? 0 : 350,
  );
}

function describeMap(): void {
  const summary = $('map-summary');
  const note = $('map-note');
  const lag = `${fixed1(state.tau)} s`;
  if (state.delay <= 0) {
    summary.textContent =
      `With no pipe delay and a lag of ${lag} the formula has no critical gain: ` +
      'the loop settles for every gain on the map.';
  } else {
    const theory = ultimate(state.delay, state.tau);
    const sim = mapView.critical;
    const simulated = !sim
      ? 'being measured'
      : Number.isFinite(sim.gain)
        ? `${sim.gain.toFixed(3)} with a period of ${sim.period === null ? 'n/a' : `${sim.period.toFixed(2)} s`}`
        : 'above 100, beyond what the search covers';
    summary.textContent =
      `At the lanes’ delay of ${fixed1(state.delay)} s and a lag of ${lag}: critical gain ` +
      `${theory.gain.toFixed(3)} with a period of ${theory.period.toFixed(2)} s from the formula; ` +
      `${simulated} in the simulator, found by bisection on a small disturbance.` +
      (mapView.busy ? ' Filling in the map…' : '');
  }
  const names = laneNames();
  const limit = ultimate(state.delay, state.tau).gain;
  const parts = state.lanes.map((spec, i) => {
    const g = gainAtUltimate(setup, spec);
    const side = !Number.isFinite(limit) ? '' : g > limit ? ', above the line' : ', below the line';
    return `${i === 0 ? 'Mark' : 'mark'} ${i + 1} is ${names[i]} at ${formatGain(g)}${side}`;
  });
  note.textContent =
    `${parts.join('; ')}. Each cell is a run of ${MAP.horizon} s without noise or ` +
    'disturbances; the line is exact for filled marks and a guide for hollow ones.';
}

function changed(kind: ChangeKind): void {
  reset();
  controls.sync();
  seedInput.value = String(state.seed);
  syncUrl();
  updateMarkers();
  if (kind === 'map') refreshMap();
}

function togglePlay(): void {
  if (done()) {
    lanes = state.lanes.map((spec) => createLane(setup, spec));
    clock = 0;
    verdictKey = '';
    playing = true;
  } else {
    playing = !playing;
  }
  dirty = true;
  lastText = 0;
}

function finish(): void {
  advanceTo(state.duration, Infinity);
  clock = state.duration;
  playing = false;
  dirty = true;
  lastText = 0;
}

function nudge(seconds: number): void {
  if (done()) return;
  playing = false;
  clock = Math.min(state.duration, now() + seconds);
  advanceTo(clock, Infinity);
  dirty = true;
  lastText = 0;
}

function changeSpeed(direction: number): void {
  const i = SPEEDS.indexOf(state.speed as (typeof SPEEDS)[number]);
  state.speed = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, i + direction))];
  syncUrl();
  updateTransport();
}

/** The same pressure drop in all three showers, starting now. */
function flush(): void {
  if (done()) return;
  for (const lane of lanes) {
    lane.flushes.push({ at: timeOf(lane), duration: state.flush.duration, drop: state.flush.drop });
  }
  dirty = true;
}

function newSeed(): void {
  state.seed = Math.floor(Math.random() * 1000000);
  changed('run');
}

playButton.addEventListener('click', togglePlay);
$('restart').addEventListener('click', () => {
  reset();
  if (reducedMotion.matches) togglePlay();
});
$('slower').addEventListener('click', () => changeSpeed(-1));
$('faster').addEventListener('click', () => changeSpeed(1));
finishButton.addEventListener('click', finish);
flushButton.addEventListener('click', flush);
$('reseed').addEventListener('click', newSeed);
seedInput.addEventListener('change', () => {
  const value = Number(seedInput.value);
  if (Number.isFinite(value)) state.seed = value;
  changed('run');
});

const presetHost = $('presets');
for (const [key, preset] of Object.entries(PRESETS)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.preset = key;
  button.textContent = preset.label;
  button.addEventListener('click', () => {
    const next = cloneState(DEFAULT_STATE);
    next.seed = state.seed;
    next.speed = state.speed;
    preset.apply(next);
    state = next;
    changed('map');
  });
  presetHost.append(button);
}

$('reset').addEventListener('click', () => {
  state = cloneState(DEFAULT_STATE);
  changed('map');
});

$('copy-link').addEventListener('click', async (event) => {
  const button = event.currentTarget as HTMLButtonElement;
  const url = `${window.location.origin}${window.location.pathname}?${encodeState(state)}`;
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch {
    // No clipboard access: the address bar holds the same link.
    history.replaceState(null, '', url);
  }
  button.textContent = copied ? 'Link copied' : 'Link is in the address bar';
  window.setTimeout(() => (button.textContent = 'Copy link to this setup'), 1800);
});

const shortcuts = $<HTMLDialogElement>('shortcuts');
$('shortcuts-open').addEventListener('click', () => shortcuts.showModal());

const toggleTheme = initTheme(() => {
  palette = readPalette();
  mapView.setPalette(palette);
  $('theme-label').textContent =
    document.documentElement.dataset.theme === 'dark' ? 'Light' : 'Dark';
  dirty = true;
});
$('theme-toggle').addEventListener('click', toggleTheme);

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || shortcuts.open) return;
  const target = event.target as HTMLElement;
  const typing =
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'checkbox');
  if (typing) return;
  // Space on a focused button or slider keeps its usual meaning.
  if (
    event.key === ' ' &&
    (target instanceof HTMLButtonElement || target instanceof HTMLInputElement)
  ) {
    return;
  }
  const actions: Record<string, () => void> = {
    ' ': togglePlay,
    '[': () => changeSpeed(-1),
    ']': () => changeSpeed(1),
    '.': () => nudge(0.5),
    r: () => {
      reset();
      if (reducedMotion.matches) togglePlay();
    },
    s: finish,
    f: flush,
    n: newSeed,
    t: toggleTheme,
    '?': () => shortcuts.showModal(),
  };
  const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (!action) return;
  event.preventDefault();
  action();
});

// The settings rail is open on wide screens and folded away on a phone.
const details = $<HTMLDetailsElement>('settings-details');
const wide = window.matchMedia('(min-width: 62rem)');
const placeRail = () => (details.open = wide.matches);
placeRail();
wide.addEventListener('change', placeRail);

window.addEventListener('resize', () => {
  dirty = true;
  mapView.measure();
});

// The map costs a couple of seconds of computing, so it waits until someone looks.
new IntersectionObserver(
  (entries, observer) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    mapSeen = true;
    mapView.measure();
    refreshMap(true);
  },
  { rootMargin: '200px' },
).observe($('map'));

seedInput.value = String(state.seed);
reset();
syncUrl();
mapView.setPalette(palette);
updateMarkers();
// Canvas text is measured with the web font, so the first draw waits for it.
document.fonts.ready.then(() => {
  dirty = true;
  mapView.draw();
});
requestAnimationFrame((time) => {
  lastFrame = time;
  frame(time);
});
