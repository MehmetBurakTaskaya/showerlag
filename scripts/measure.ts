/**
 * Prints the figures quoted in the README.
 *
 *   npm run measure
 */
import {
  createLane,
  gainAtUltimate,
  run,
  simulatedCritical,
  ultimate,
  type Lane,
  type LaneSpec,
  type Plant,
  type Setup,
  type Style,
} from '../src/sim';
import { DEFAULT_STATE, DT, STYLE_INFO, setupOf } from '../src/ui/state';

const HOLD = 10;
const base = setupOf(DEFAULT_STATE);
const withSetup = (overrides: Partial<Setup>): Setup => ({ ...base, ...overrides });
const withPlant = (overrides: Partial<Plant>, more: Partial<Setup> = {}): Setup => ({
  ...base,
  ...more,
  plant: { ...base.plant, ...overrides },
});

const f1 = (x: number) => x.toFixed(1);
const f3 = (x: number) => x.toFixed(3);

/** Settling time as the page defines it, or null. */
function settled(lane: Lane): number | null {
  const since = lane.metrics.bandSince;
  return since >= 0 && lane.setup.duration - since >= HOLD ? since : null;
}

function row(label: string, lane: Lane, setup: Setup): string {
  const m = lane.metrics;
  const s = settled(lane);
  return [
    label.padEnd(28),
    (s === null ? 'never' : `${f1(s)} s`).padStart(8),
    `peak ${f1(m.peak)}`.padStart(10),
    `low ${f1(m.trough)}`.padStart(9),
    `scald ${f1(m.hotSeconds)} s`.padStart(13),
    `freeze ${f1(m.coldSeconds)} s`.padStart(14),
    `swings ${m.swings}`.padStart(10),
    `turned ${m.travel.toFixed(2)}`.padStart(13),
    `gain@wu ${gainAtUltimate(setup, lane.spec).toFixed(2)}`.padStart(14),
  ].join(' ');
}

const spec = (style: Style, gain = STYLE_INFO[style].gain): LaneSpec => ({ style, gain });
const title = (text: string) => console.log(`\n== ${text}`);

title(
  `1. Every habit on the default plumbing (seed ${base.seed}, noise ${base.noise} °C, ${base.duration} s)`,
);
for (const style of Object.keys(STYLE_INFO) as Style[]) {
  console.log(row(STYLE_INFO[style].label, run(createLane(base, spec(style))), base));
}

title('   The same over 200 seeds: settling time, mean and range (never = share of seeds)');
for (const style of Object.keys(STYLE_INFO) as Style[]) {
  const times: number[] = [];
  let never = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const s = settled(run(createLane(withSetup({ seed, record: false }), spec(style))));
    if (s === null) never += 1;
    else times.push(s);
  }
  const mean = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
  console.log(
    STYLE_INFO[style].label.padEnd(28),
    times.length ? `${f1(mean)} s (${f1(Math.min(...times))} to ${f1(Math.max(...times))})` : '-',
    `never ${((100 * never) / 200).toFixed(0)}%`,
  );
}

title('2. Critical gain and period of proportional control, formula against simulator (lag 1.5 s)');
for (const delay of [0.5, 1, 2, 4, 6, 10, 15]) {
  const theory = ultimate(delay, base.plant.tau);
  const sim = simulatedCritical({ ...base.plant, delay }, DT);
  console.log(
    `L ${String(delay).padStart(4)} s   Ku ${f3(theory.gain).padStart(7)} theory ${f3(sim.gain).padStart(7)} simulated` +
      `   Pu ${theory.period.toFixed(2).padStart(6)} s theory ${sim.period!.toFixed(2).padStart(6)} s simulated`,
  );
}
console.log('   other lags at L = 6 s:');
for (const tau of [0.5, 3, 6]) {
  const theory = ultimate(6, tau);
  const sim = simulatedCritical({ ...base.plant, tau }, DT);
  console.log(
    `tau ${String(tau).padStart(4)} s  Ku ${f3(theory.gain)} theory ${f3(sim.gain)} simulated   Pu ${theory.period.toFixed(2)} / ${sim.period!.toFixed(2)} s`,
  );
}

title('3. More gain: settling time of proportional control from the cold start, no noise, 600 s');
for (const delay of [0, 1, 6]) {
  const ku = ultimate(delay, base.plant.tau).gain;
  const cells = [0.1, 0.2, 0.4, 0.6, 0.8, 1, 1.1, 1.2, 1.5, 2, 5, 10].map((gain) => {
    const lane = run(
      createLane(withPlant({ delay }, { noise: 0, duration: 600, record: false }), spec('p', gain)),
    );
    const s = settled(lane);
    return `K ${gain}: ${s === null ? 'never' : f1(s)}`;
  });
  console.log(`L ${delay} s (Ku ${Number.isFinite(ku) ? f3(ku) : 'none'})  ${cells.join('  ')}`);
}

title('4. Impatience is a gain: largest share per look that still settles (no noise, 600 s)');
for (const reaction of [0.5, 1, 2]) {
  // Scanned from the top: very small shares are stable but too slow to arrive in 600 s.
  let best = 0;
  for (let g = 2; g >= 0.02 && best === 0; g -= 0.01) {
    const lane = run(
      createLane(
        withSetup({ noise: 0, duration: 600, reaction, record: false }),
        spec('impatient', g),
      ),
    );
    if (settled(lane) !== null) best = g;
  }
  console.log(
    `looks every ${reaction} s: settles up to a share of ${best.toFixed(2)} per look (${(best / reaction).toFixed(3)} per second)`,
  );
}
for (const g of [1, 0.5, 0.3, 0.2, 0.1]) {
  console.log(row(`  impatient at ${g}`, run(createLane(base, spec('impatient', g))), base));
}

title('5. A flush at 60 s (cold pressure -50% for 15 s), default noise');
{
  const setup = withSetup({ flushes: [{ at: 60, duration: 15, drop: 0.5 }] });
  for (const style of ['patient', 'anticipating', 'p', 'pi', 'smith'] as Style[]) {
    let peakAfter = -Infinity;
    let lowAfter = Infinity;
    const tracked = createLane(setup, spec(style));
    const { histT } = run(tracked);
    for (let i = Math.round(60 / DT); i < histT!.length; i++) {
      peakAfter = Math.max(peakAfter, histT![i]);
      lowAfter = Math.min(lowAfter, histT![i]);
    }
    const s = settled(tracked);
    console.log(
      STYLE_INFO[style].label.padEnd(28),
      `peak after flush ${f1(peakAfter)}  low ${f1(lowAfter)}  back in band for good at ${s === null ? 'never' : f1(s) + ' s'}  scalding ${f1(tracked.metrics.hotSeconds)} s`,
    );
  }
}

title('6. A twitchy tap (valve exponent 3), default noise');
{
  const setup = withPlant({ valve: 3 });
  for (const style of ['impatient', 'patient', 'anticipating', 'p', 'pi', 'smith'] as Style[]) {
    console.log(row(STYLE_INFO[style].label, run(createLane(setup, spec(style))), setup));
  }
  console.log(row('Patient at 0.2', run(createLane(setup, spec('patient', 0.2))), setup));
}

title('7. Delay sets the floor: fastest settling by habit and delay (no noise)');
for (const delay of [0.4, 2, 6, 12]) {
  const setup = withPlant({ delay }, { noise: 0, duration: 300 });
  const cells = (['impatient', 'patient', 'anticipating', 'pi', 'smith'] as Style[]).map(
    (style) => {
      const s = settled(run(createLane(setup, spec(style))));
      return `${style} ${s === null ? 'never' : f1(s)}`;
    },
  );
  console.log(`L ${String(delay).padStart(4)} s  ${cells.join('  ')}`);
}
