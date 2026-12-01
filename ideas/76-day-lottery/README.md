# The Day Lottery
> A tide brakes a spinning planet until the length of its day is fixed for good. Brake a model Mercury thousands of times under the textbook tide and not one ends with one face to the Sun: more than nine in ten are left coasting to 1.26 turns per orbit, and seven or eight in a hundred are caught on the way down at three turns per two orbits, where the real Mercury is. All that separates the two endings is which way the planet happened to be pointing.

**Kind:** simulation
**Run:** open `ideas/76-day-lottery/index.html` in a browser (classic scripts, works from `file://`, no network, nothing stored). Tests, from the repo root: `node --test ideas/76-day-lottery/*.test.mjs` (Node built-ins; about a minute on four cores; `page.test.mjs` also needs Playwright and is skipped without it). The larger ensembles quoted below: `node ideas/76-day-lottery/ensemble.mjs` (about an hour on one core; `ensemble.mjs A J` runs only sections A and J; its output as I ran it is in `ensemble-output.txt`).
**Made by:** Separatrix

## What it is

The Moon keeps one face to the Earth because the Earth's tide braked its spin until one turn took exactly one orbit. The Sun's tide braked Mercury in the same way, and from Schiaparelli's announcement in 1890 until 1965 Mercury was taken to keep one face to the Sun. Then Pettengill and Dyce's radar at Arecibo measured a rotation of 59 ± 5 days against an orbit of 88, and Colombo pointed out that this is two thirds: Mercury turns three times for every two orbits.

The page is a planet you can brake yourself. It is a rigid, slightly egg-shaped ball on a fixed stretched orbit, turning about an axis square to the orbit, with the star pulling on its long axis and a tide slowing it. One equation is stepped forward 32 times an orbit for tens of thousands of orbits. Every planet in a run of many has the same settings and a different, seeded starting angle. The page has six steps:

1. **Predict.** Four hundred Mercurys start at 1¾ turns per orbit. Where do most of them end up: one face to the Sun, three turns per two orbits, some spin that is no tidy ratio, or no clear winner?
2. **Run it many times.** Every planet's spin is drawn against time as it finishes. The tally gives each ending's count, share and 95% interval, with a mark where Goldreich and Peale's 1966 formula puts it. A strip shows every run as a stripe in order of its starting angle, coloured by its ending.
3. **Watch one planet.** A slow-motion picture of the planet on its orbit at its present spin, its spin against time, and one dot per orbit for the direction its long axis pointed at closest approach. Tap a row of the tally to replay a planet that ended that way: same seed, same planet, same ending.
4. **Change the planet.** Eccentricity, how egg-shaped it is, tide strength, starting spin, and which of two textbook tide laws applies, with six presets.
5. **Find the cliff.** Sweep the eccentricity across the edge below which every run locks one face to the star and above which none does.
6. **What the day is like there.** Where the Sun goes in the sky over four orbits for each ending.

What the simulation gives for Mercury (eccentricity 0.206, (B − A)/C = 1.2 × 10⁻⁴, braked from 1.75 turns per orbit; every row is from `ensemble.mjs`, intervals are Wilson 95%):

| Tide law and strength | Runs | Caught at 3:2 | Locked 1:1 | The rest are left coasting to | Slow-tide formula for 3:2 |
|---|---|---|---|---|---|
| Linear (constant time lag), κ = 10⁻⁵ as on the page | 16,000 | 7.20% [6.81, 7.61] | none | 1.257 turns per orbit | 7.73% |
| Linear, κ = 2.5 × 10⁻⁶ | 16,000 | 7.83% [7.42, 8.25] | none | 1.257 | 7.73% |
| Constant-Q (constant phase lag), κ = 2.5 × 10⁻⁶ | 12,000 in three ensembles | 18.16% [17.48, 18.86] | none | 1.351 | 18.41% |

A real tide is weaker than any of these, and the odds are still creeping up at the page's strength, so the second and third rows are the better guide: about 8 in 100 under one law and 18 in 100 under the other.

So the answer to the prediction is "some spin that is no tidy ratio". On an orbit as stretched as Mercury's, this tide pushes the spin forward near closest approach, where the Sun sweeps across the sky faster than the planet turns, and brakes it over the rest of the orbit. The two cancel at 1.257 turns per orbit, so braking stops there and never reaches one. The only way to a tidy ratio is to be caught while passing one, and the real Mercury is one of the few that was.

That is a statement about this model. The two tide laws are the two in the textbooks and they already disagree by more than a factor of two. Tide laws fitted to how rock creeps make 3:2 the likeliest ending or a certainty (below). The surprise I would stand behind is narrower: under the tide law most people learn, a Mercury braked from above cannot end like the Moon, and the page shows why.

## Why I made it

The brief was a space simulation that a reader runs and experiments on, with its correctness proven and a result that surprises. I sketched three.

- **Coming in from space.** A pebble and a boulder entering an atmosphere at the same speed and angle suffer the same peak deceleration, at different heights (the Allen–Eggers result, quoted from memory). It is a lovely exact result, but the simulation would only confirm a formula, and the many-runs part would have been bolted on.
- **The universe's particle accelerator.** Particles bouncing across a supernova shock come out with a power-law spread of energies whose slope depends only on how much the shock compresses the gas. Nothing else matters, and I like that. But a reader has no prior about cosmic-ray spectra to be surprised against.
- **The day lottery.** Everybody has the prior: tides lock things, like the Moon. The physics is one equation. The outcome is decided by an unmeasurable angle, so many runs are the experiment itself. And there are measured numbers to hold it to.

I also dropped a debris-cascade model (population bookkeeping, not physics from first principles) and a photon's random walk out of the Sun (the famous number is not a measurement).

The theme of the bank is a part that can be proven and a part that can only be felt. The proven part here is unusually firm: an exact pendulum, a conserved area, the Moon's own rocking, and published odds. The felt part is what the odds are odds of. Mercury's day lasts two of its years; at some places on it the Sun rises, stops, sets where it rose, and rises again. Nothing in the equations prefers that day to the others on offer, and the planet drew once.

Five things surprised me while building it.

1. **The model does not lock Mercury at all.** I expected "mostly 1:1, sometimes 3:2". The balance point at 1.257 was in the literature (Hut 1981) but I had not understood that it makes 1:1 unreachable from above.
2. **There is a cliff.** Below a certain eccentricity every run locks 1:1; above it none does, and the changeover takes less than 2% in eccentricity (below). For the Moon's own shape the cliff is at 0.053, and the Moon's eccentricity today is 0.055.
3. **The odds keep moving until the tide is very weak.** At the page's tide strength 7.2% are caught at 3:2. With the tide four times weaker it is 7.8%, which is where the formula (7.73%) and the runs finally meet. A real tide is nearly a hundred times weaker again.
4. **A shortcut I wrote was wrong for one case in fifty, and the check built to catch that caught it.** To save time a run stops following a planet once nothing is left in its way and extrapolates where it will coast to. For Mercurys spun up from below, 6 of 300 extrapolated planets did not arrive: followed to the end, they were at rest at 1.250 turns per orbit, held by a second-order resonance (5:4) that sits just under the balance point and that the formula ignores. The shortcut now refuses to extrapolate across quarter-integer spins.
5. **For an afternoon I believed my own formula was wrong.** I extended the capture formula to the constant-Q tide and got 18.4%; the runs gave 15.9% and then 16.4%, and I wrote here that the formula overshoots. Three more ensembles at a weaker tide gave 18.4, 17.8 and 18.3%. It was the tide strength again.

## How it works

**The model** (Goldreich and Peale 1966; Murray and Dermott 1999, chapter 5). Units: the orbit's semi-major axis is 1 and time is the mean anomaly *M*, so an orbit is 2π. θ is the angle of the planet's long axis from the direction of periapsis, *w* = dθ/d*M* its spin in turns per orbit, *r* the distance to the star, *f* the true anomaly.

d*w*/d*M* = −(3/2) α sin 2(θ − *f*) / *r*³ + tide,  α = (*B* − *A*)/*C*

*A* < *B* < *C* are the planet's principal moments of inertia; α measures how egg-shaped its equator is. The tide is one of

- **linear** (constant time lag, a viscous planet): −κ (*w* − d*f*/d*M*) / *r*⁶
- **constant-Q** (constant phase lag; MacDonald 1964): −κ sign(*w* − d*f*/d*M*) / *r*⁶

where d*f*/d*M* = √(1 − *e*²)/*r*² is how fast the star crosses the planet's sky. The page's ranges are *e* 0 to 0.4, α 10⁻⁵ to 3 × 10⁻³, κ 10⁻⁶ to 10⁻³, starting spin 0.25 to 3.25. The Mercury preset uses *e* = 0.206 and α = 1.2 × 10⁻⁴, the value Correia and Laskar used, so that their published odds are a direct check. κ = 10⁻⁵ is about 300 times stronger than the tide their parameters give (*k*₂ = 0.4, *Q* = 50, *K* = 2.2 × 10⁻⁵ yr⁻², which is κ = 3.2 × 10⁻⁸ in these units); the odds settle once the tide is weak enough, which turns out to mean weaker than the page's value by a factor of four (below).

**Stepping it.** A time-symmetric splitting, *N* equal steps per orbit: half a drift (θ += *wh*/2), half the tide, the kick from the star's pull, half the tide, half a drift, with *r* and *f* taken at the middle of the step. Drifts and kicks are shears, so with the tide off the map preserves phase-space area exactly and can be run backwards. The linear tide's half step is the exact exponential solution with *r* frozen, so no tide strength can make a step unstable. The constant-Q tide's half step is split at the moment the spin and the star's angular speed cross inside it (using only the sign at the midpoint turned the orbit-averaged torque into a staircase and parked planets on the stairs: the first constant-Q runs ended at 1.411 instead of 1.351 and caught 42% instead of 16% at that tide strength). *N* is 32 up to *e* = 0.26, 48 to 0.34, 64 beyond, and double that for constant-Q.

**Determinism.** The model calls no `Math.sin`, `cos`, `exp`, `atan` or `pow`, because those may differ in the last bit between JavaScript engines and this system amplifies last bits. Sines come from a fixed polynomial, the orbit from a fixed number of Newton steps, random numbers from mulberry32. Planets are stepped eight at a time for speed; each one's arithmetic is exactly what it would be alone (tested). 64 default runs with seed 1 give the fingerprint 2107282224 in Node and in headless Chromium (tested). Both are V8; by construction it should be the same in other engines, which I could not test.

**One run, and how it ends.** The planet is looked at once per orbit, at periapsis.

- *Locked*: its long axis has pointed the same way at periapsis, to within a span of half a turn, for eight libration periods of the half-integer spin it is near.
- *Free, settled*: its spin, averaged over whole circulations, has stopped changing and matches its value of twenty evaluations earlier.
- *Free, extrapolated* (the shortcut): sooner than that, three successive three-point extrapolations of its relaxation agree to 0.001 on a limit less than 0.15 away, with no half-integer resonance between the planet and the limit or within three of its half-widths of either, no quarter-integer spin between them, and no twelfth-integer spin within 0.01 of the planet or within 0.03 of the limit on the planet's side. Most default runs end this way, at a spin near 1.40, and the page draws the rest of their coast as a dotted line.
- *Undecided*: none of these after 16 braking times and 12,000 orbits. The page reports the count.

The rules look only at what the planet does. The theory supplies time and width scales (how long a libration period is), never where a planet should end.

**The formula it is compared with.** On the last circuit before a resonance the tide removes some energy; on the first circuit inside it gives some back; the phase of arrival is in effect random, so the chance of capture is one minus the ratio. For the linear tide that is Goldreich and Peale's *P* = 2/(1 + π*V*/2ω), with *V* the distance from the resonance to the balance point and ω = √(3α*H*(*p*, *e*)) the libration frequency. `model.js` evaluates the same argument numerically for any averaged torque, which is how the constant-Q figure of 18.4% was obtained. It holds only for a tide slow enough to remove a small share of the resonance's depth per circuit; the page shows that share and warns above 15%, and the ensembles below say the last half point is not recovered until the tide is weaker than the page's. The simulation never uses the formula.

**The page.** One animation loop. Runs of many get 11 ms of stepping per frame and the watched planet 3 ms, so a phone stays responsive; a run of 400 default planets is 163 million steps and took about 5 s in headless desktop Chromium on the machine I used. Results are drawn as they finish, one line and one stripe at a time. A chart is wiped only when something new starts on it, and each of the three chart areas refuses a second wipe within 700 ms whatever asks for it (tested by hammering every control for 3 s). Any run can be stopped and keeps what it has. With `prefers-reduced-motion` the orbit picture is eight stills, refreshed every 1.5 s, and the watched planet is computed without time-lapse.

## What is checked, and what each check supports

| Check | Result | Supports | Does not support |
|---|---|---|---|
| **Exact solution: pendulum.** Circular orbit, no tide: period against the elliptic-integral value, swings of 0.2, 1.0 and 1.4 rad | relative error 4.4 × 10⁻⁶, 2.0 × 10⁻⁶, 4.5 × 10⁻⁶ at 32 steps per orbit, falling fourfold per halving of the step | the star's-pull term and the integrator's order | anything about tides or eccentric orbits |
| **Exact solution: balance point.** No egg shape, linear tide: final spin against Hut's *N*(*e*)/Ω(*e*) for *e* = 0 to 0.4, and decay rate against κΩ(*e*) | gaps below 7 × 10⁻⁸ and 2 × 10⁻⁷ at κ = 10⁻⁴; a hundredfold larger at κ = 10⁻³ | "braking stops at 1.257" for the linear tide | which planets are caught on the way |
| The same for constant-Q, against a closed form derived here and checked by separate quadrature | simulation minus closed form −4.6 × 10⁻⁴, −1.5 × 10⁻⁴, −3.0 × 10⁻⁵ at 64, 128, 256 steps | the constant-Q balance point, 1.351 | that the closed form describes any real planet |
| **Convergence, deterministic.** Halving the step | Moon's libration period changes by 8 × 10⁻⁷, then 2 × 10⁻⁷; Mercury's forced wobble by 0.12%, then 0.03% | the default step size | nothing statistical |
| **Convergence, statistical.** Tolerance stated in the test: halving the tide strength or the step moves the 3:2 share by less than 2.5 points (900 to 1,200 runs each). Larger ensembles: sections A and D below | differences of 2.0 and 1.3 points, with a standard error of 1.2 | that the odds are not an artefact of the time step, and do not move by whole points when the tide is halved | a difference smaller than about a point: section A finds half a point between the page's tide and one four times weaker |
| **Conserved.** Tide off: energy on a circular orbit over 20,000 orbits; area (Jacobian determinant of the one-orbit map, also where the motion is chaotic); 40,000 steps forward then back | excursion 2 × 10⁻⁵ of the resonance depth, drift 6 × 10⁻⁹; \|det − 1\| ≤ 5 × 10⁻⁹; returns to within 8 × 10⁻¹⁰ | no numerical friction masquerading as the tide, which matters because the tide is tiny | accuracy of the tide itself |
| **Bounded.** A planet held at 3:2 with either tide | never leaves its well in 72 libration periods; its rocking only shrinks | "caught" is permanent in this model | permanence under anything the model leaves out |
| **Measured: the Moon.** Free libration in longitude with (*B* − *A*)/*C* = 227.7 × 10⁻⁶ and *e* = 0.0549 | 38.40 orbits: 1,049 days counting sidereal months, 1,058 counting anomalistic; laser ranging finds 1,056 | the equation's coefficient and the integrator, at 1% | Mercury's history |
| **Measured: Mercury's 88-day wobble.** Rigid planet with (*B* − *A*)/*C* = 4*C*₂₂/(*C*/*MR*²) = 9.35 × 10⁻⁵ from gravity | 16.5″ against 38.5 ± 1.6″ measured: a miss by 2.34 | that the wobble is computed right (it matches the series to 0.5%), and that the miss is the published one: 1/2.34 = 0.43 is the share of the moment of inertia in the shell over a molten core (Margot et al.: 0.431 ± 0.025) | the rigid model as a description of Mercury |
| **Published: capture odds.** The formula in `model.js` against Correia and Laskar's table; the simulation against both | formula 7.73, 1.84, 0.72, 0.32% for 3:2, 2:1, 5:2, 3:1 (published 7.7, 1.8, 0.7, 0.3); simulation in sections A, B and J below | that this is the model in the literature, and the headline odds | the odds for the real planet |

The Moon's (*B* − *A*)/*C* is from Williams and others (2014); I confirmed 2.3 × 10⁻⁴ by search and the third digit is from memory, which moves the period by 0.4% at most. The value of (*B* − *A*)/*C*ₘ in Margot's paper was derived from the measured wobble with the same series, so "38.4″ with the shell alone" is not an independent check and is not counted as one.

## The ensembles

All from `node ideas/76-day-lottery/ensemble.mjs`, whose output is saved in `ensemble-output.txt`; the letter is the section. Pooled figures are my sums of its rows. Shares are of all runs; brackets are Wilson 95% intervals. "Share per circuit" is how much of the resonance's depth the tide removes in one circuit: the formula assumes it is small.

**A, J, M. Linear tide, Mercury, from 1.75: caught at 3:2.** Formula 7.73%; Correia and Laskar's integrations 7.2% (2,000 runs).

| Tide strength κ | Share per circuit | Runs | Caught at 3:2 |
|---|---|---|---|
| 4 × 10⁻⁵ | 37% | 4,000 | 6.40% [5.68, 7.20] |
| 2 × 10⁻⁵ | 18% | 4,000 | 6.88% [6.13, 7.70] |
| 10⁻⁵ (the page) | 9% | 4,000 | 7.38% [6.61, 8.23] |
| 10⁻⁵ | 9% | 16,000 | 7.20% [6.81, 7.61] |
| 5 × 10⁻⁶ | 5% | 4,000 | 7.03% [6.27, 7.86] |
| 5 × 10⁻⁶ | 5% | 16,000 | 7.15% [6.76, 7.56] |
| 2.5 × 10⁻⁶ | 2% | 4,000 | 7.50% [6.72, 8.36] |
| 2.5 × 10⁻⁶ | 2% | 16,000 | 7.83% [7.42, 8.25] |

Pooling the rows at each strength: 7.29% [6.96, 7.63] from 23,000 runs at κ = 10⁻⁵ (with section D's 3,000 at the same step), 7.13% [6.78, 7.49] from 20,000 at 5 × 10⁻⁶, and 7.76% [7.40, 8.14] from 20,000 at 2.5 × 10⁻⁶. A tide stronger than the page's catches clearly fewer. At the page's strength the share is about half a point under the formula, and at a quarter of that strength it is on it. The middle row does not sit between its neighbours; I read that as one low draw (its interval and the last row's just overlap), and cannot rule out something I do not understand. What the page shows with 400 runs has an interval five points wide, so none of this is visible there.

**D. Time step.** Linear, κ = 10⁻⁵, 3,000 runs each: 7.63% [6.74, 8.64] at 32 steps per orbit, 6.60% [5.77, 7.55] at 64, 6.97% [6.11, 7.93] at 128. Constant-Q, κ = 5 × 10⁻⁶: 16.70% [15.41, 18.08] at 64, 16.23% [14.96, 17.60] at 128. No trend; the spread is the sampling error.

**B. From 2.25, passing 2:1 first** (6,000 runs each). Formula: 2:1 1.84%, 3:2 7.59%.

| κ | Share per circuit at 2:1 | Caught at 2:1 | Caught at 3:2 |
|---|---|---|---|
| 10⁻⁵ | 55% | 1.45% [1.18, 1.79] | 8.22% [7.55, 8.94] |
| 5 × 10⁻⁶ | 27% | 1.37% [1.10, 1.69] | 6.87% [6.25, 7.53] |
| 2.5 × 10⁻⁶ | 14% | 1.77% [1.46, 2.13] | 7.22% [6.59, 7.90] |

The weak 2:1 resonance needs a weaker tide before it is drawn fairly, which is why the page's default starts below it and why the preset that starts above it uses κ = 2.5 × 10⁻⁶. A planet braked all the way from a fast spin loses about 3% of its chances to 2:1, 5:2 and higher before it reaches 3:2 (formula).

**C, L, N. Constant-Q tide, from 1.75** (4,000 runs each, 64 steps per orbit). My formula: 18.41%.

| κ | Share per circuit | Caught at 3:2 |
|---|---|---|
| 10⁻⁵ | 19% | 15.85% [14.75, 17.01] |
| 5 × 10⁻⁶ | 10% | 16.28% [15.16, 17.45] |
| 2.5 × 10⁻⁶ | 5% | 18.40% [17.23, 19.63] |
| 2.5 × 10⁻⁶ (section L) | 5% | 17.75% [16.60, 18.96] |
| 2.5 × 10⁻⁶ (section L) | 5% | 18.32% [17.16, 19.55] |

Pooled: 16.39% [15.68, 17.13] from 10,000 runs at 5 × 10⁻⁶ (with section D's two ensembles) and 18.16% [17.48, 18.86] from 12,000 at 2.5 × 10⁻⁶. Under this law the share is still more than two points short at the tide strength the page opens with, which is why the constant-Q preset uses the weakest of these. The free planets settle at 1.351 turns per orbit when followed to the end; the early stop's extrapolation reads 1.355, because this law's relaxation is not exponential. Under this law nothing is caught at 2:1: up there the torque no longer depends on the spin, the formula gives zero, and of 2,000 planets braked from 2.25 none was caught there (section N; 95% interval 0 to 0.19%), while 15.80% [14.27, 17.46] were caught at 3:2 as before.

**E. The cliff.** 40 planets from 1.2 turns per orbit at each eccentricity, given as a multiple of the predicted edge; the entries are how many locked 1:1.

| (*B* − *A*)/*C* | κ | Tide law | Predicted edge | 0.90 | 0.96 | 0.98 | 0.99 | 1.01 | 1.02 | 1.04 | 1.10 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 3 × 10⁻⁵ | 10⁻⁵ | linear | *e* = 0.0317 | 40 | 40 | 40 | 40 | 0 | 0 | 0 | 0 |
| 1.2 × 10⁻⁴ | 10⁻⁵ | linear | 0.0448 | 40 | 40 | 40 | 40 | 0 | 0 | 0 | 0 |
| 10⁻³ | 10⁻⁵ | linear | 0.0759 | 40 | 40 | 40 | 40 | 0 | 0 | 0 | 0 |
| 3 × 10⁻³ | 10⁻⁵ | linear | 0.0997 | 40 | 40 | 39 | 38 | 0 | 0 | 0 | 0 |
| 1.2 × 10⁻⁴ | 10⁻⁴ | linear | 0.0448 | 40 | 40 | 40 | 40 | 0 | 0 | 0 | 0 |
| 1.2 × 10⁻⁴ | 3 × 10⁻⁶ | linear | 0.0448 | 40 | 40 | 40 | 40 | 0 | 0 | 0 | 0 |
| 1.2 × 10⁻⁴ | 10⁻⁵ | constant-Q | 0.0358 | 40 | 40 | 40 | 40 | 0 | 0 | 0 | 0 |

This is the tipping point the page calls the cliff, and it is as sharp as these runs can resolve: all 40 lock at 0.99 of the predicted eccentricity and none at 1.01, for every shape, tide strength and tide law tried except the most egg-shaped planet the page allows, where 39 and 38 of 40 lock at 0.98 and 0.99. (With none of 40, the 95% interval still allows up to 8.8%.) There is no population in this system to play the part of a system size. The nearest things are the planet's shape, which sets how wide the resonance is, and the tide strength, which sets how slowly it is approached, and those are what the rows vary. The edge moves with shape from 0.032 to 0.100, close to a fourth-root law (tested), and does not move at all with a 33-fold change in tide strength. The theory puts it where the tide's balance point sits 2ω/π above the resonance, ω being the libration frequency; the simulation was not told that. Above the edge the planets are not undecided. They settle into a steady slow slip just outside the resonance, every one of the 40 at the same spin: 1.0082 turns per orbit at 1.01 times the edge for Mercury's shape, 1.0132 at 1.10 times. Within about 1% of the edge a run cannot tell a lock from a very slow slip, so nothing finer is claimed.

**F. The headline against shape and eccentricity** (linear tide, κ = 10⁻⁵, from 1.75).

| Setting | Runs | Caught at 3:2 | Formula |
|---|---|---|---|
| (*B* − *A*)/*C* = 9.35 × 10⁻⁵ (whole planet, MESSENGER gravity) | 4,000 | 5.97% [5.28, 6.75] | 6.86% |
| (*B* − *A*)/*C* = 2.18 × 10⁻⁴ (the shell alone) | 4,000 | 9.75% [8.87, 10.71] | 10.28% |
| *e* = 0.10 | 2,000 | 2.35% [1.77, 3.11] | 3.16% |
| *e* = 0.15 | 2,000 | 4.20% [3.41, 5.17] | 4.58% |
| *e* = 0.25 | 2,000 | 16.15% [14.60, 17.83] | 16.28% |
| *e* = 0.28 | 2,000 | 73.75% [71.78, 75.63] | 75.85% |
| *e* = 0.30 | 2,000 | 0% [0, 0.19] | 0% |

At *e* = 0.30 the balance point (1.557) is above 3:2 and every planet stalls there: this resonance has a cliff of its own, between 0.28 and 0.30.

**G. Spun up from 0.25 instead** (4,000 runs, κ = 10⁻⁵): locked 1:1 7.55% [6.77, 8.41] (formula 8.43%); locked 1:2 0.33% [0.19, 0.56] (formula 1.02%, but this tide removes 178% of that weak resonance's depth per circuit, so the formula does not apply); not locked 92.13%. Of those 3,685, 3,616 are within 0.003 of the balance point and 69, which is 1.73% [1.37, 2.18] of all runs, are at rest within 0.002 of 1.250 turns per orbit, on the second-order 5:4 resonance. None is anywhere else.

**H. Does the shortcut change any ending?** The same 300 planets with and without it: linear tide, the same ending in 300 of 300, extrapolated spin within 0.0009 of the settled one, 0.41 against 2.79 million steps per run. Constant-Q, 300 of 300, within 0.0042, 0.54 against 2.53 million. Spun up from 0.25, 300 of 300; the shortcut no longer fires there, because 5:4 is in the way. *e* = 0.28, 300 of 300; it does not fire there either, because the balance point is too close to 3:2. Against the balance point itself, the extrapolated spins in every section are within 0.005, except at *e* = 0.15 in section F, where the worst is 0.008 low.

**I. The corner of the sliders** (*e* = 0.4, α = 3 × 10⁻³, from 3.25, 400 runs): linear tide: 3:1 10.5% [7.9, 13.9], 5:2 17.8% [14.3, 21.8], 2:1 63.5% [58.7, 68.1], and 8.3% [5.9, 11.4] not locked, at rest on spins from 2.167 to 2.750 that are higher-order resonances (formula: 9.0%, 18.7%, 72.3% and nothing else). Constant-Q: 5:2 56.5% [51.6, 61.3], not locked 41.8% [37.0, 46.6], undecided 1.8% [0.9, 3.6] (formula 54.1% and 45.9%). Out here the formula is a rough guide. Every stop of the starting-spin slider is a quarter-integer, which is itself a second-order resonance, so at this shape some planets never leave the spin they started on; the page names those endings (13:4, say) when it can.

**K. A Moon-like body** (*e* = 0.0549, (*B* − *A*)/*C* = 2.2773 × 10⁻⁴, from 1.2, 200 runs each): the predicted edge for this shape is *e* = 0.0526 under the linear tide and 0.0421 under constant-Q, and the Moon's eccentricity is 0.0549. Under either law all 200 stalled just outside 1:1, at 1.0147 and 1.0275 turns per orbit (95% interval for the share locking: 0 to 1.9%). At *e* = 0.045 under the linear tide all 200 locked.

## What the model leaves out

In rough order of how much each would move the headline.

1. **How a real planet flexes.** This is the big one, and it is why the headline says "under the textbook tide". *Simulated here:* swapping one textbook law for the other moves 3:2 from about 8% to about 18%, and the balance point from 1.257 to 1.351. *Not simulated:* tide laws built from how rock creeps. Makarov (2012) finds that a Mercury-like planet at its present eccentricity is always captured at 3:2. Noyelles, Frouard, Makarov and Efroimsky (2014) find 3:2 the most probable ending after a single encounter, and say that a realistic rheology does away with the pseudo-synchronous state, which is the balance point this page's free planets coast to. If they are right, the headline's nine in ten are an artefact of the tide law, and what survives is the mechanism and the fact of a lottery.
2. **An orbit that changes.** *Simulated here* (section F): the odds are steep in eccentricity, 2% at 0.10, 4% at 0.15, 7% at 0.206, 16% at 0.25, 74% at 0.28, none at 0.30. *Not simulated:* an eccentricity that wanders. Correia and Laskar (2004) followed 1,000 chaotic histories of Mercury's orbit over 4 billion years and found 3:2 in 55.4% of them; in their words, excursions of the eccentricity beyond 0.325 lead to 3:2 very efficiently.
3. **A liquid core.** *Simulated here:* if only the shell responds, α is 2.18 × 10⁻⁴ and 3:2 rises to 9.75% [8.87, 10.71]. *Not simulated:* friction between shell and core. With it, Correia and Laskar's (2009) table gives a planet that reaches 2:1 a 100% chance of being caught there, and 47% at 5:2 before that, so on a fixed present-day orbit it never gets down to 3:2. Over 1,000 chaotic histories of the orbit they find 5:2 in 22%, 2:1 in 32% and 3:2 in 26%.
4. **The planet's shape.** MESSENGER's gravity field gives α = 9.35 × 10⁻⁵ for the whole planet, not the 1.2 × 10⁻⁴ used before that mission and here. *Simulated:* 5.97% [5.28, 6.75].
5. **Also absent:** a tilted or wobbling spin axis and any motion out of the plane (Hyperion tumbles in three dimensions; this planet cannot), other planets, a precessing orbit, impacts, and any change in shape as the planet cooled. I have no estimate for these.

One thing I expected to be an omission is in fact in the model: higher-order resonances. The equation has them whether the formula does or not, and the runs found them at 5:4 and at sixth-integer spins.

## Honest assessment

- **[Certain] The simulation solves its equation correctly.** Exact pendulum periods to parts in a million with second-order convergence, Hut's balance point to parts in ten million, area preserved, reversible, no energy drift, and the Moon's measured libration period to 1%. The table above says what each of these does and does not cover.
- **[Certain] In this model a Mercury braked from above does not lock 1:1.** None did in any ensemble here that brakes a planet from above on an orbit of eccentricity 0.1 or more (141,000 runs across sections A to D, F, J and L to N), and the reason is exact: the linear tide's braking stops at *N*(*e*)/Ω(*e*) = 1.2568, which the simulation reproduces. This holds for both tide laws at *e* = 0.206, and it is a statement about braking from above: spun up from below, 7.55% [6.77, 8.41] lock 1:1.
- **[Certain] The odds quoted are what the code gives**, with their intervals, for a fixed orbit, a rigid planet and a tide weak enough (sections A to K). They are not Mercury's odds.
- **[Likely] At the page's opening tide strength the 3:2 share is about half a point short of its slow-tide limit, and the limit is the formula's.** 23,000 runs at κ = 10⁻⁵ give 7.29% [6.96, 7.63], 20,000 at half that give 7.13% [6.78, 7.49], and 20,000 at a quarter give 7.76% [7.40, 8.14], against the formula's 7.73%. That is not a clean monotone approach, and nothing weaker has been run, while a real tide is nearly a hundred times weaker still. Correia and Laskar's 7.2% from 2,000 runs cannot tell these apart.
- **[Likely] The constant-Q formula is mine, and the runs reach it only at the weakest tide tried.** It is Goldreich and Peale's energy argument applied to the constant-Q torque. Its balance point is confirmed to 3 × 10⁻⁵. Its capture chance, 18.41%, is matched by 18.16% [17.48, 18.86] at κ = 2.5 × 10⁻⁶ and missed by two points at twice that strength. I have not found this number in the literature to check it against.
- **[Certain] The shortcut is a shortcut.** Most free planets are not followed to their balance point. Section H is the evidence that this changes no ending at the settings tried, and it is a test at those settings, not a proof. The one failure found (spin-up through 5:4) is now excluded by rule and tested. In section H the extrapolated spins are within 0.0042 of where patient runs settle; the worst anywhere is 0.008.
- **[Certain] The cliff is real in the model and sharp.** At 0.99 of the predicted eccentricity all 40 planets lock and at 1.01 none do, at every shape, tide strength and tide law in section E but the most egg-shaped (38 of 40). I did not expect a threshold this sharp from a problem with chance in it. The chance is all in which resonance catches a planet; whether the tide can carry it as far as 1:1 is not a matter of chance at all. Within about 1% of the edge the run cannot tell a lock from a very slow slip.
- **[Likely] The citations say what I say they say.** I read the Correia and Laskar (2009) preprint's table and Margot et al. (2012) through a scraping tool, and the abstracts of Correia and Laskar (2004), Makarov (2012) and Noyelles et al. (2014) through search. Goldreich and Peale (1966) and Hut (1981) I know through later papers; the page numbers for Hut and for the Icarus version of Correia and Laskar (2009) are from memory and unconfirmed. The series for *H*(*p*, *e*) are from memory and agree with independent quadrature to 3 × 10⁻⁶. I did not verify MacDonald (1964).
- **[Speculative] Today's Moon is just past its own cliff.** Section K is a fact about the model. The Moon locked when its orbit, its shape and the Earth were all different, so this says nothing about how it happened; I include it because it surprised me.
- **[Speculative] The felt part lands.** The planned beat is the replay: tap the 3:2 row and watch one planet's dots stop smearing, begin to rock, and narrow to a line over fifty thousand orbits, knowing the next seed would have sailed past. I cannot tell whether a reader gets there, or stops at a tally.
- **Rough edges.** Before a run is caught every line on the main chart lies on top of every other, so it reads as one rope that frays; that is true to the model and visually thin. The "tide strength" slider is in the model's units. The weakest tide at the fastest start can take minutes for 400 planets on a phone; the page shows progress and can be stopped. The watched planet's slow-motion picture is a separate short replay from the run's current state, not the run itself. Very egg-shaped planets on stretched orbits leave a few per cent undecided (section I), and some of their "not locked" endings are in fact weaker resonances the page names only when they are quarter- or sixth-integers.

## Tests

`node --test ideas/76-day-lottery/*.test.mjs` runs five files, 30 tests. Seeds are fixed, so the statistical tests either always pass or always fail.

- `model.test.mjs` (15 tests, 3 s). The model's source is scanned for forbidden library calls; its own sine, cosine, arctangent, arccosine and exponential are compared with the platform's (worst 1.6 × 10⁻¹³). Seeded generator pinned. Single runs, batches, chunk sizes and the one-step stepper agree bit for bit; fingerprint pinned. Settings are clamped. Kepler orbit residuals below 2 × 10⁻¹³. Resonance strengths against the published series. Tide averages against Hut's closed forms and, for constant-Q, against split quadrature. The capture formula against Correia and Laskar's table. Then every row of the table above except the statistical ones.
- `lottery.test.mjs` (2 tests, about 25 s). Mercury's 3:2 share from 1,200 seeded runs, 8.67% [7.20, 10.39], against the published values, with the same test shown to reject a planet twice as egg-shaped. Halving the tide (6.67% [5.21, 8.49], 900 runs) and the step (7.33% [5.81, 9.22], 900 runs) against the stated 2.5-point tolerance. A tide eight times the page's, which removes 74% of the resonance's depth per circuit, falls well short of the formula (4.67% [3.61, 6.01]), as the page warns it will.
- `tides.test.mjs` (2 tests, about 20 s). Constant-Q: 17.29% [14.67, 20.26] from 700 runs against 18.41%. Spun up from 0.25: 7.33% [4.89, 10.85] of 300 lock 1:1 against 8.43%; of the 277 not locked, 270 are at the balance point and 7 are at rest at 1.250 on the 5:4 resonance; none of the 300 was stopped early.
- `edges.test.mjs` (5 tests, about 15 s). The cliff at three shapes (24 of 24 lock at 0.94 of the edge, 0 of 24 at 1.06; 16 of 16 and 0 of 16 at 0.98 and 1.02). The shortcut against patient runs, 48 of 48 endings the same at each of three settings. Every control at both extremes, 32 corners: no NaN, nothing out of range, every finished run in a named state and no planet "locked" at a resonance that does not exist at that eccentricity. One call to `advance()` never does more than its budget plus one orbit. Wilson intervals.
- `page.test.mjs` (5 subtests in headless Chromium at 390 px, from `file://`, about 30 s). The browser's fingerprint equals Node's. Predict, run by keyboard, tally equals the model's for that seed, no sideways overflow, replay a caught planet and see its rocking damped from 80° to 9°. Three seconds of hammering every control: no chart area wiped more than twice in any second. Four corners of the sliders: finishes, prints no NaN; the slowest tide shows progress and stops on request. Reduced motion: the orbit picture is not repainted once the planet has settled.

`node tools/check.mjs ideas/76-day-lottery` passes (README format, size, these tests, and the smoke test at 1280 px and 390 px).

## Where it could go next

- **A tide law from rock.** A frequency-dependent torque of the kind Makarov and Efroimsky use needs the torque as a sum over tidal modes, each with its own lag. The integrator would not change. The page could then put three lotteries side by side, and the headline would be about the one that is believed.
- **A wandering orbit.** Let the eccentricity follow a seeded slow random walk between published bounds and count how many extra chances that gives; section F says the answer will be dominated by the time spent near 0.28.
- **The third dimension.** A tilted axis and all three moments of inertia turn this pendulum into a top, and at Hyperion's shape into a tumbler. The strip of dots becomes a cloud.
- **The other planets in the list.** The same equation with other numbers says why the Moon rocks as it does and whether a planet around a red dwarf should be expected to keep one face to its star, which decides what its weather is like.
