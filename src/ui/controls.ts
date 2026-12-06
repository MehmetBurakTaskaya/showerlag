import { degreesShort, fixed1, fixed2, percent, secs } from './format';
import { LIMITS, type AppState } from './state';

/** What a change invalidates: the run, or the run and the stability map. */
export type ChangeKind = 'run' | 'map';

interface Slider {
  kind: 'slider';
  id: string;
  label: string;
  hint?: string;
  limits: readonly [number, number, number];
  get(state: AppState): number;
  set(state: AppState, value: number): void;
  format(value: number): string;
  change: ChangeKind;
}

interface Toggle {
  kind: 'toggle';
  id: string;
  label: string;
  get(state: AppState): boolean;
  set(state: AppState, value: boolean): void;
}

interface Group {
  legend: string;
  note?: string;
  fields: (Slider | Toggle)[];
}

const slider = (
  id: string,
  label: string,
  limits: readonly [number, number, number],
  get: (s: AppState) => number,
  set: (s: AppState, v: number) => void,
  format: (v: number) => string,
  change: ChangeKind,
  hint?: string,
): Slider => ({ kind: 'slider', id, label, limits, get, set, format, change, hint });

const GROUPS: Group[] = [
  {
    legend: 'Plumbing',
    note: 'The same for all three showers.',
    fields: [
      slider(
        'delay',
        'Pipe delay',
        LIMITS.delay,
        (s) => s.delay,
        (s, v) => (s.delay = v),
        secs,
        'run',
        'Time the water takes from the mixer to the shower head.',
      ),
      slider(
        'tau',
        'Thermal lag',
        LIMITS.tau,
        (s) => s.tau,
        (s, v) => (s.tau = v),
        secs,
        'map',
        'Time constant of pipe wall, shower head and skin.',
      ),
      slider(
        'hot',
        'Hot supply',
        LIMITS.hot,
        (s) => s.hot,
        (s, v) => (s.hot = v),
        degreesShort,
        'map',
      ),
      slider(
        'cold',
        'Cold supply',
        LIMITS.cold,
        (s) => s.cold,
        (s, v) => (s.cold = v),
        degreesShort,
        'map',
      ),
      slider(
        'valve',
        'Tap sensitivity',
        LIMITS.valve,
        (s) => s.valve,
        (s, v) => (s.valve = v),
        (v) => (v === 1 ? 'linear' : `× ${fixed1(v)} mid-turn`),
        'map',
        'Above 1 most of the mixing happens in a small part of the turn.',
      ),
      slider(
        'startTap',
        'Tap at the start',
        LIMITS.startTap,
        (s) => s.startTap,
        (s, v) => (s.startTap = v),
        (v) => `${percent(v)} hot`,
        'map',
      ),
    ],
  },
  {
    legend: 'Comfort',
    note: 'Rough conventions for the counters, not physiology.',
    fields: [
      slider(
        'target',
        'Target',
        LIMITS.target,
        (s) => s.target,
        (s, v) => (s.target = v),
        degreesShort,
        'map',
      ),
      slider(
        'band',
        'Comfort band',
        LIMITS.band,
        (s) => s.band,
        (s, v) => (s.band = v),
        (v) => `± ${fixed1(v)} °C`,
        'map',
      ),
      slider(
        'hotLimit',
        'Counted as scalding above',
        LIMITS.hotLimit,
        (s) => s.hotLimit,
        (s, v) => (s.hotLimit = v),
        degreesShort,
        'run',
      ),
      slider(
        'coldLimit',
        'Counted as freezing below',
        LIMITS.coldLimit,
        (s) => s.coldLimit,
        (s, v) => (s.coldLimit = v),
        degreesShort,
        'run',
      ),
    ],
  },
  {
    legend: 'People',
    fields: [
      slider(
        'reaction',
        'Reaction interval',
        LIMITS.reaction,
        (s) => s.reaction,
        (s, v) => (s.reaction = v),
        secs,
        'run',
        'How often a person reconsiders the tap. The controllers act fifty times a second.',
      ),
      slider(
        'noise',
        'Noise in what the skin feels',
        LIMITS.noise,
        (s) => s.noise,
        (s, v) => (s.noise = v),
        (v) => (v === 0 ? 'none' : `± ${fixed2(v)} °C`),
        'run',
        'Standard deviation; every lane gets the same sequence.',
      ),
    ],
  },
  {
    legend: 'Disturbances',
    fields: [
      {
        kind: 'toggle',
        id: 'flushOn',
        label: 'Someone flushes a toilet',
        get: (s) => s.flush.on,
        set: (s, v) => (s.flush.on = v),
      },
      slider(
        'flushAt',
        'Flush at',
        LIMITS.flushAt,
        (s) => s.flush.at,
        (s, v) => (s.flush.at = v),
        secs,
        'run',
      ),
      slider(
        'flushDrop',
        'Cold pressure lost',
        LIMITS.flushDrop,
        (s) => s.flush.drop,
        (s, v) => (s.flush.drop = v),
        percent,
        'run',
        'Also used by the Flush button.',
      ),
      slider(
        'flushDuration',
        'For',
        LIMITS.flushDuration,
        (s) => s.flush.duration,
        (s, v) => (s.flush.duration = v),
        secs,
        'run',
        'A long one is another tap left open.',
      ),
      {
        kind: 'toggle',
        id: 'boilerOn',
        label: 'The boiler runs low',
        get: (s) => s.boiler.on,
        set: (s, v) => (s.boiler.on = v),
      },
      slider(
        'boilerAt',
        'From',
        LIMITS.boilerAt,
        (s) => s.boiler.at,
        (s, v) => (s.boiler.at = v),
        secs,
        'run',
      ),
      slider(
        'boilerDrop',
        'Hot supply sinks by',
        LIMITS.boilerDrop,
        (s) => s.boiler.drop,
        (s, v) => (s.boiler.drop = v),
        degreesShort,
        'run',
      ),
      slider(
        'boilerRamp',
        'Over',
        LIMITS.boilerRamp,
        (s) => s.boiler.ramp,
        (s, v) => (s.boiler.ramp = v),
        secs,
        'run',
      ),
    ],
  },
  {
    legend: 'Run',
    fields: [
      slider(
        'duration',
        'Length of the run',
        LIMITS.duration,
        (s) => s.duration,
        (s, v) => (s.duration = v),
        secs,
        'run',
      ),
    ],
  },
];

export interface Controls {
  /** Writes the state back into every input, after a preset or a link. */
  sync(): void;
}

export function buildControls(
  form: HTMLFormElement,
  getState: () => AppState,
  onChange: (kind: ChangeKind) => void,
): Controls {
  const syncers: (() => void)[] = [];

  for (const group of GROUPS) {
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = group.legend;
    fieldset.append(legend);
    if (group.note) {
      const note = document.createElement('p');
      note.className = 'group-note';
      note.textContent = group.note;
      fieldset.append(note);
    }

    for (const field of group.fields) {
      const row = document.createElement('div');
      const id = `set-${field.id}`;
      const label = document.createElement('label');
      label.htmlFor = id;
      label.textContent = field.label;
      const input = document.createElement('input');
      input.id = id;

      if (field.kind === 'toggle') {
        row.className = 'field field-toggle';
        input.type = 'checkbox';
        row.append(input, label);
        input.addEventListener('change', () => {
          field.set(getState(), input.checked);
          onChange('run');
        });
        syncers.push(() => (input.checked = field.get(getState())));
      } else {
        row.className = 'field';
        const output = document.createElement('output');
        output.htmlFor.add(id);
        input.type = 'range';
        [input.min, input.max, input.step] = field.limits.map(String);
        row.append(label, output, input);
        if (field.hint) {
          const hint = document.createElement('p');
          hint.className = 'hint';
          hint.textContent = field.hint;
          row.append(hint);
        }
        input.addEventListener('input', () => {
          field.set(getState(), Number(input.value));
          onChange(field.change);
        });
        syncers.push(() => {
          const value = field.get(getState());
          input.value = String(value);
          output.textContent = field.format(value);
        });
      }
      fieldset.append(row);
    }
    form.append(fieldset);
  }

  const sync = () => syncers.forEach((fn) => fn());
  sync();
  return { sync };
}
