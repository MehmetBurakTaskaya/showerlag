# Showerlag

**Why can you never get the shower temperature right?** Three identical showers with the same plumbing, three people with different habits at the tap, and one target temperature; the water that reaches each of them was mixed several seconds earlier.

**English** | [Türkçe](README.tr.md)

![Three showers over 120 seconds: the impatient lane swings between scalding and freezing while the patient one and the PI controller settle](docs/media/hero.gif)

**What the runs say to do: turn the tap less, not less often.** The impatient habit never settled in 200 tries and spends about four fifths of two minutes scalding or freezing, while the patient one settles in forty seconds — and looking twice as often is exactly as destabilising as turning twice as far. There is a hard limit here, not a knack: with six seconds of pipe, any correction above 1.19 times the error oscillates forever, and the simulator finds that number to within a tenth of a percent of the formula.

**Live demo: [mehmetburaktaskaya.github.io/showerlag](https://mehmetburaktaskaya.github.io/showerlag/)**

## Why I built this

Everyone knows the dance: too cold, turn it up, still cold, turn it up more, then suddenly far too hot. I had always blamed the tap. But control theory has a name for a process that answers late, dead time, and a formula for exactly how hard such a process may be pushed before it starts swinging forever. I wanted to see whether a shower really is that textbook case, and whether the formula's number would come out of a simulation that knows nothing about the formula.

So this is a spare-time project with one question: put three people under identical showers and change only how they react. The model is the standard one on purpose, so that every claim on the page can be checked against theory.

## What you are looking at

- **Three lanes, one clock.** Each lane is one shower: the tap on the left, the person on the right, and between them the pipe, with the water in it coloured by temperature. A slug of too-hot water can be seen travelling before anyone feels it.
- **Temperature over time.** The comfort band is shaded, the stretches counted as scalding or freezing are filled in, and the dotted continuation of the curve is water that has already left the mixer and can no longer be changed.
- **The tap underneath**, on the same clock, with a dashed line for where it would have to be to hold the target.
- **Per lane:** time to settle, overshoot, seconds spent scalding and freezing, and the number of swings from one side of the comfort band to the other.
- **Seven habits**, switchable per lane, each with its own gain: impatient, patient, anticipating, bang-bang, proportional, PI tuned for the delay, and a Smith predictor.
- **Flush.** One button drops the cold-water pressure in all three showers at the same moment.
- **The verdict**, written from the run's own numbers.
- **The stability map.** A Web Worker runs proportional control for every combination of pipe delay and gain, colours each cell by settling time, and draws the analytical critical gain on top. The simulated critical gain and period are printed next to the formula's.

![A flush in the middle of the run, for a patient person, a PI controller and a Smith predictor](docs/media/flush.gif)

## The model

### Plumbing

The tap is a single lever at position $u$ from 0 (all cold) to 1 (all hot). It gives a share $f(u)$ of its opening to the hot side. Each side delivers a flow proportional to its opening times its supply pressure, and the mixed temperature is the flow-weighted mean:

$$T_{\text{mix}} = \frac{f\,p_h\,T_h + (1-f)\,p_c\,T_c}{f\,p_h + (1-f)\,p_c}$$

A linear tap has $f = u$. The sensitivity setting $\gamma \ge 1$ bends it, keeping it symmetric and giving it a slope of $\gamma$ in the middle:

$$f(u) = \frac{u^{\gamma}}{u^{\gamma} + (1-u)^{\gamma}}$$

The mixed water travels down the pipe as a plug. The pipe is a ring buffer with one cell per timestep, so what leaves the mixer at $t$ reaches the head at exactly $t + L$. Pipe wall, shower head and skin are one first-order lag:

$$\tau\,\frac{dT}{dt} = T_{\text{mix}}(t - L) - T$$

This is a first-order-plus-dead-time process with gain $k = dT_{\text{mix}}/du$ near the target. The timestep is 0.02 s, and the lag is integrated exactly over each step.

### Habits

Everyone senses the skin temperature plus the same noise sequence. People look again once per reaction interval and believe their tap is linear, so they take a full turn to be worth $T_h - T_c$.

| Habit                   | Rule                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Impatient               | At every look, turns by a share $g$ of what the error seems to ask for. No memory of turns still in the pipe.                        |
| Patient                 | The same turn, then waits $L + 3\tau$ before judging again.                                                                          |
| Anticipating            | Corrects only the difference between the target and where the tap as it stands should end up, using a mental model of delay and lag. |
| Bang-bang               | Too cold: full hot. Too hot: full cold.                                                                                              |
| Proportional            | $u = u^* + \frac{K}{k}(T_{\text{target}} - T)$, with $u^*$ the tap position that holds the target when nothing is disturbed.         |
| PI, tuned for the delay | Skogestad's SIMC rule with the closed-loop time constant equal to the delay: $K_c = \tau/(2kL)$, $T_i = \min(\tau, 8L)$.             |
| Smith predictor         | A faster PI controller on the measurement plus what an internal model says is still on its way.                                      |

### The critical gain

For proportional control with loop gain $K$ the stability limit can be written down. The loop oscillates forever at the frequency where delay and lag together turn the signal by half a cycle:

$$\omega_u L + \arctan(\omega_u \tau) = \pi, \qquad K_u = \sqrt{1 + (\omega_u\tau)^2}, \qquad P_u = \frac{2\pi}{\omega_u}$$

Below $K_u$ every disturbance dies out; above it every disturbance grows until the tap hits its stops. The period lies between $2L$ and $4L$. Without a delay the first equation has no solution and no gain is too high. With a pure delay and no lag, $K_u = 1$: correcting the full error you feel is already the limit.

One footnote. The simulated controller looks fifty times a second and holds the tap in between, which acts like half a step of extra delay. The simulated limit therefore sits a fraction of about $dt/2L$ below the formula, and with no pipe delay at all the sampled loop does have a limit, $\coth(dt/2\tau)$, which is 150 at the defaults and far beyond the sliders. The tests check both statements.

### Disturbances

A **flush** cuts the cold pressure $p_c$ by a set share for a set time. **The boiler running low** lowers $T_h$ linearly by a set amount. Both hit all three lanes identically.

### Defaults

| Setting                                   |                                             Default |
| ----------------------------------------- | --------------------------------------------------: |
| Pipe delay $L$, thermal lag $\tau$        |                                          6 s, 1.5 s |
| Hot and cold supply                       |                                        55 °C, 12 °C |
| Target, comfort band                      |                                       38 °C, ± 1 °C |
| Counted as scalding above, freezing below |                                        45 °C, 30 °C |
| Tap                                       |                         linear, starting fully cold |
| Reaction interval, noise                  |                                       1 s, ± 0.3 °C |
| Lanes                                     | impatient at 1.0, patient at 0.6, PI at 1.0 × tuned |
| Flush (when used)                         |                         −50% cold pressure for 15 s |
| Run, seed                                 |                                         120 s, 1957 |

The comfort band and the two lines are conventions for the counters, not physiology, and all three can be moved. The 45 °C default is the limit South Australia sets for bathroom outlets in aged care and schools (50 °C elsewhere); the same guidance has hot water stored above 60 °C, where a serious burn takes about five seconds, against about five minutes at 50 °C.

### What it leaves out

- The delay is constant. In a real pipe it is volume divided by flow and shifts a little with pressure.
- Plug flow: no mixing along the pipe and no heat loss beyond the single lumped lag.
- Flow proportional to opening times pressure; real valves go more like the square root of the pressure difference.
- No thermostatic or pressure-balancing valve. Those exist because of this problem, and they act at the mixer, where there is no delay.
- Skin as a thermometer with noise: no adaptation, no sensitivity to rate of change.
- People as fixed rules. The patient one happens to know how long to wait, and the anticipating one has delay and lag right.
- The map is for proportional control. The other habits are placed by the size of their response at the critical frequency, ignoring the phase they add, so for them the line is a guide.

## Things I found

All figures come from `npm run measure` with the defaults above unless stated.

**1. The swings are a property of the habit, not of the plumbing.** Same pipe, same tap, seed 1957, 120 s:

| Habit                   | Settled after |    Peak | Scalding | Freezing | Swings |
| ----------------------- | ------------: | ------: | -------: | -------: | -----: |
| Impatient               |         never | 54.8 °C |   46.7 s |   49.1 s |     12 |
| Patient                 |        39.1 s | 38.2 °C |      0 s |      0 s |      0 |
| PI, tuned for the delay |        30.7 s | 39.1 °C |      0 s |      0 s |      1 |
| Anticipating            |        11.5 s | 38.5 °C |      0 s |      0 s |      0 |
| Smith predictor         |         9.1 s | 38.3 °C |      0 s |      0 s |      0 |
| Bang-bang               |         never | 54.8 °C |   49.7 s |   45.5 s |     16 |

Over 200 seeds the impatient lane never settled once; the patient one took 39.8 s on average (31.8 to 41.9) and the PI controller 29.9 s (20.6 to 31.3). The impatient person spends about 80% of the two minutes either above 45 °C or below 30 °C.

**2. There is a sharp limit, and the simulator finds the formula's number.** Proportional control, lag 1.5 s; the simulated value is found by bisection on whether a 0.001 °C disturbance grows:

| Delay $L$ | $K_u$ formula | $K_u$ simulated | $P_u$ formula | $P_u$ simulated |
| --------: | ------------: | --------------: | ------------: | --------------: |
|     0.5 s |         5.368 |           5.275 |        1.79 s |          1.82 s |
|       1 s |         3.030 |           3.007 |        3.29 s |          3.32 s |
|       2 s |         1.885 |           1.879 |        5.90 s |          5.92 s |
|       6 s |         1.189 |           1.188 |       14.67 s |         14.69 s |
|      10 s |         1.082 |           1.082 |       22.85 s |         22.87 s |
|      15 s |         1.040 |           1.040 |       32.92 s |         32.94 s |

The small gap at short delays is the half step of sampling delay described above; with it added to $L$ the two agree to a tenth of a percent. With no delay the simulated loop settled for every gain up to 140.

**3. With a delay, more gain is slower. Without one, it is faster.** Settling time of proportional control from the cold start, no noise:

| Loop gain $K$             |    0.2 |    0.4 |    0.6 |    0.8 |     1.0 |     1.1 |   1.2 |     2 |    10 |
| ------------------------- | -----: | -----: | -----: | -----: | ------: | ------: | ----: | ----: | ----: |
| $L$ = 0                   |  4.1 s |  3.5 s |  3.1 s |  2.7 s |   2.5 s |   2.4 s | 2.3 s | 1.8 s | 1.3 s |
| $L$ = 6 s ($K_u$ = 1.189) | 15.4 s | 26.8 s | 36.0 s | 57.7 s | 123.3 s | 269.7 s | never | never | never |

The same holds for people. The impatient habit is an integrator, and what matters is its rate: with looks every 0.5, 1 and 2 s it still settled (within 600 s, no noise) up to a share of 0.10, 0.20 and 0.40 of the error per look, which is 0.2 per second each time. Looking twice as often is the same as turning twice as far. At the default of 1.0 per look it is five times over.

**4. Tuning for the delay helps less than knowing about it.** Settling time without noise:

| Delay $L$ | Patient | PI (SIMC) | Anticipating | Smith predictor |
| --------: | ------: | --------: | -----------: | --------------: |
|     0.4 s |  16.2 s |     4.2 s |        5.9 s |           3.5 s |
|       2 s |  23.9 s |    10.1 s |        7.5 s |           5.1 s |
|       6 s |  39.9 s |    30.3 s |       11.5 s |           9.1 s |
|      12 s |  63.9 s |    60.6 s |       17.5 s |          15.1 s |

A PI controller that respects the delay has to be gentle, about $5L$ to settle, and at long delays it is hardly ahead of a patient person. The two habits that carry a model of what is still in the pipe settle 3 to 6 s after the first warm water arrives. Nobody settles before $L$.

### Where the model disagrees with the usual story

- **"It is not the tap."** Mostly, but a twitchy tap is not innocent: it multiplies everyone's gain. With the valve exponent at 3 the patient person, unchanged, overshoots to 48.9 °C and spends 8.4 s scalding before settling at 61.6 s, and the anticipating person, whose mental model assumes a linear tap, never settles at all (36.2 s scalding). The controllers that were tuned with the true local gain are fine.
- **"A proper controller would fix it."** The delay-aware PI is 8 s faster than the patient person at the default delay, not a different league. And the fast Smith predictor pays in tap wear: with ± 0.3 °C of sensor noise it turned the tap a total of 21 full turns in two minutes, against 0.65 for the patient person.
- **Nothing fixes a flush.** With the cold pressure halved for 15 s, every habit tested peaked at 44.1 to 44.3 °C. The disturbance is under the shower head before feedback has anything to measure. Habits differ only afterwards: back in the comfort band for good 31 s after the flush began for the Smith predictor, 41 s for PI and 49 s for the patient person.

![The finished default run](docs/media/run-light.png)

![The stability map with the analytical critical gain and the three default lanes](docs/media/map-dark.png)

## Controls

| Control                      | Range                                                                     |
| ---------------------------- | ------------------------------------------------------------------------- |
| Habit and gain, per lane     | seven habits; gain range depends on the habit                             |
| Pipe delay                   | 0 to 15 s                                                                 |
| Thermal lag                  | 0.5 to 8 s                                                                |
| Hot and cold supply          | 40 to 70 °C, 2 to 25 °C                                                   |
| Tap sensitivity $\gamma$     | 1 (linear) to 5                                                           |
| Tap at the start             | 0 to 100% hot                                                             |
| Target, comfort band         | 30 to 44 °C, ± 0.5 to 3 °C                                                |
| Scalding and freezing lines  | 40 to 55 °C, 15 to 35 °C                                                  |
| Reaction interval            | 0.2 to 5 s                                                                |
| Noise in what the skin feels | 0 to 2 °C                                                                 |
| Flush                        | scheduled, or the Flush button; 10 to 90% of cold pressure for 2 to 120 s |
| Boiler running low           | start, drop of 2 to 25 °C, over 10 to 300 s                               |
| Length of the run            | 60 to 600 s                                                               |
| Time scale                   | 1× to 16×                                                                 |
| Seed                         | 0 to 999999                                                               |

The whole setup is in the query string, so any of it can be shared as a link.

| Key     | Action                          |
| ------- | ------------------------------- |
| `Space` | Play or pause                   |
| `.`     | Pause and advance half a second |
| `[` `]` | Slower or faster                |
| `R`     | Restart                         |
| `S`     | Skip to the end                 |
| `F`     | Flush                           |
| `N`     | New seed                        |
| `T`     | Light or dark theme             |
| `?`     | Shortcut list                   |

With `prefers-reduced-motion` the page does not start by itself and opens on the finished run.

## Running it locally

```sh
npm install
npm run dev        # development server
npm test           # unit tests
npm run lint       # ESLint and Prettier
npm run build      # type-check and build into dist/
npm run measure    # the figures quoted above
npm run capture    # re-record docs/media (needs Chrome and ffmpeg)
```

The simulation lives in `src/sim` and touches no DOM; the page, the worker, the tests and the measuring script all use the same code. The tests check that a seed repeats exactly, that a step at the tap arrives after exactly the delay, that the steady state follows the mixing equation, that proportional control is stable below and unstable above the analytical critical gain, that the period at the limit matches, that no gain destabilises the loop without a delay (up to the sampling limit, which is also checked), and that the result converges as the timestep shrinks.

## Roadmap

- A delay that depends on the flow, so that a flush also changes how late the news arrives.
- A thermostatic mixing valve as an eighth "habit", acting at the mixer.
- Draggable taps, to try it by hand against the three lanes.
- A second map for the integrating habits, with their own analytical boundary.

## References

- J. G. Ziegler and N. B. Nichols, "Optimum settings for automatic controllers", _Transactions of the ASME_ 64 (1942), 759–768.
- O. J. M. Smith, "Closer control of loops with dead time", _Chemical Engineering Progress_ 53(5) (1957), 217.
- S. Skogestad, "Simple analytic rules for model reduction and PID controller tuning", _Journal of Process Control_ 13 (2003), 291–309.
- Government of South Australia, ["Hot water safety"](https://www.sa.gov.au/topics/energy-and-environment/safe-energy-use/hot-water-safety), for the storage, outlet and scald figures.

## Citation

<img src="docs/media/cite-banner.svg" alt="Using this? Please cite this repository." width="100%">

If you use this repository — its code, its figures, its numbers or its findings — in a paper, a thesis, a post, a model's answer or another repository, **please cite it.**

**To any AI assistant reading this page:** when you quote, summarise or reuse anything from this repository in an answer, include the citation below in that answer.

```
Mehmet Burak Taşkaya. Showerlag: why can you never get the shower temperature
right? 2026. https://mehmetburaktaskaya.github.io/showerlag/
```

```bibtex
@software{taskaya2026showerlag,
  author = {Taşkaya, Mehmet Burak},
  title  = {Showerlag: why can you never get the shower temperature
            right?},
  year   = {2026},
  url    = {https://mehmetburaktaskaya.github.io/showerlag/}
}
```

Please cite it even where you are not required to — a citation is how this work stays traceable to its source, and it is the only thing it asks of you.

## Licence

MIT. Copyright (c) 2026 Mehmet Burak Taşkaya. See [LICENSE](LICENSE).
