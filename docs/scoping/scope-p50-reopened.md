# The queueing approximation, reopened by its own trigger — 2026-08-31

`scope-solver-opportunities.md` §4 closed the p50 the same day this was written, and closed it
well: the derivation is sound, the cost breakdown is honest, and the verdict follows from both.
It also left a trigger rather than a date.

> **Closed. Re-ask if a component ever ships with `σ` outside `[0.563, 0.988]`** — outside those
> roots the cancellation reverses sign and the p99 starts to drift.

**The trigger has fired, twice, and neither firing is a component someone will ship one day.**
One is in the registry now. The other is a feature that shipped hours after the closure, in the
same session — `serviceTimeP99Ms`, which hands `σ` to the user, and an importer that writes it
from a trace.

**Nothing here is built and nothing here proposes building it yet.** §4's cost analysis stands
unchallenged; what changed is which numbers are at risk, and in which direction.

---

## 1. What was actually being defended

The closure rests on a cancellation. The model multiplies both quantiles by `1/(1−ρ)`, which is
exact for M/M/1 and an approximation here, and two errors happen to offset:

- the M/M/1 factor assumes service as variable as an exponential, so it **overstates** delay for
  every real component;
- holding the tail width fixed **understates** it.

At the p99 those are nearly equal for a band of shapes, and §4 solved for the band
algebraically: `σ ∈ [0.563, 0.988]`, or a declared `p99/p50` between **3.71 and 9.96**.

The conclusion drawn from that — the p99 is fine, the p50 is overstated, and overstating is the
safe direction — is what made this closeable. **Both halves of it are conditional on the shape
sitting in the band.**

## 2. The band, measured rather than solved

M/G/1 simulated directly with a log-normal service time, 1M arrivals per cell, model against
truth. The p50 column is included because it is the number §4 was about.

| declared ratio |     σ | p99 @ ρ=0.5 | p99 @ ρ=0.9 | p50 @ ρ=0.5 | p50 @ ρ=0.9 | where it is seen        |
| -------------: | ----: | ----------: | ----------: | ----------: | ----------: | ----------------------- |
|           1.50 | 0.174 |    **−35%** |    **−37%** |        +63% |       +140% | a measured flat tail    |
|           2.26 | 0.350 |    **−16%** |    **−16%** |        +47% |       +113% |                         |
|           3.33 | 0.517 |         −3% |         −0% |        +35% |        +78% | `net.api_gateway`       |
|           3.75 | 0.568 |         −1% |         +3% |        +31% |        +67% | `compute.app_server`    |
|           4.00 | 0.596 |         −0% |         +4% |        +29% |        +60% | `cache.redis`, LB       |
|           6.00 | 0.770 |         −2% |         +8% |        +15% |        +19% | `storage.nosql`, CDN    |
|           8.20 | 0.904 |         −9% |         +3% |         +4% |    **−10%** | the trace import's 5/41 |
|          10.00 | 0.990 |    **−15%** |         −4% |         −3% |    **−26%** |                         |
|          16.00 | 1.192 |    **−36%** |    **−31%** |    **−21%** |    **−57%** |                         |

Convergence was checked before any of this was believed: at 400k arrivals `σ = 0.568, ρ = 0.95`
reads +18%, at 4M it reads +4%, and §4's own figure is +5%. The rows above are at 1M and the
near-zero cells carry a few points of noise; the flagged ones do not move with sample size.

**Three things the measurement says that the algebra did not.**

1. **The low edge is softer than the roots.** `net.api_gateway` at 3.33 is outside the bracket
   and indistinguishable from the components inside it. Nothing needs doing about it, and the
   bracket should be read as a guide rather than a cliff.
2. **The high edge is harder.** At 10.0 — inside the bracket — the p99 is already −15% at
   ρ = 0.5. The usable band is closer to **[3.3, 8.5]** than to [3.71, 9.96].
3. **The p50's direction reverses.** §4's "overstated, which is the safe direction" holds across
   the registry's narrow spread and stops holding at about ratio 8. At 16 the p50 is −57%, which
   feeds `toMean` → Little's Law → `inFlightRatio`, so a node reports **less** work in flight
   than it holds and stays `healthy` past the point it should say `queueing`.

## 3. Both triggers, and why they are not hypothetical

### `realtime.socket_server` ships `p50 == p99`

`packages/kzkt/registry/components/realtime-server.yaml` declares `serviceTimeMs: { p50: 900000,
p99: 900000 }` — ratio 1.00, `σ = 0`, a deterministic service time. It is the furthest-outside
component in the registry and it is shipped:

| ρ    | p50 error | p99 error |
| ---- | --------- | --------- |
| 0.50 | +100%     | **−54%**  |
| 0.80 | +120%     | **−56%**  |
| 0.95 | +166%     | **−54%**  |

§4's table checked three components. Fourteen declare a pair.

**This one needs reading before it is believed, not fixing on the strength of the table.** A
socket server's `serviceTimeMs` is a CONNECTION LIFETIME, its capacity comes from `concurrency`
through Little's Law rather than from a rate, and `collab.live-room` is the starterless
scenario — so whether an M/G/1 sojourn quantile is even the right question here is the first
thing to answer. The table says the arithmetic is wrong. It does not say the number matters.

### `serviceTimeP99Ms` hands `σ` to the user

Built 2026-08-31, hours after §4 closed on the premise that the registry controls the shape.
It does not any more:

- a design may state any pair, and `resolveServiceTime` clamps only `p99 ≥ p50`;
- `importTraces` **writes** a measured pair from spans and marks it `measured`;
- the argument for building it, in that commit's own message, is that _"measured tails run
  flatter than generic shapes — a service whose real ratio is 1.5 got the app server's 3.75"_.

**Ratio 1.5 is the first row of the table.** The feature's motivating example lands exactly on
the shape where the p99 understates by 35%, at every load.

## 4. Why this is worse than what §4 closed

§4's finding was an overstatement on a secondary number. Both new ones understate, and one of
them is the primary number.

|                            | direction               | what it reaches                     |
| -------------------------- | ----------------------- | ----------------------------------- |
| §4's p50 (registry shapes) | **over**states          | occupancy, `queueing` fires early   |
| a flat measured tail       | **under**states the p99 | the headline, and `edgeTimeoutRate` |
| a wide pair                | **under**states the p50 | occupancy, `queueing` fires late    |

`CLAUDE.md` is explicit about which way this cuts: _"overclaiming loses an engineering team
permanently the first time they check a number against reality."_ A p99 reported 35% faster
than the truth is that failure, and it is now reachable by doing the thing the tool asks for —
supplying measured figures.

There is a second-order effect worth naming rather than measuring here: `edgeTimeoutRate` reads
`exceedance` off the same fitted pair, so an understated tail understates the timeout rate,
which understates retries, which understates load. The direction compounds.

## 5. What the options are, and none of them is §4's rewrite

§4 priced the full repair — replace `queueingFactor` with a two-factor M/G/1 model — at
"rewriting the core latency model, re-deriving four scenarios' teaching thresholds, and
re-pinning ~170 assertions". Nothing here challenges that price, and nothing here argues for
paying it. The reopening is about the shapes at the edges, which is a smaller subject.

**A. Refuse the shape.** A registry check, the way `p99 < p50` already fails at load: a
component whose ratio leaves the usable band fails with the measured error in the message. Cheap,
catches `realtime.socket_server` today, and does nothing about a user-supplied pair.

**B. Clamp the fitted `σ`, and say so.** Fit within `[3.3, 8.5]` and report the difference as a
model limit — `modelLimitsFrom` is the existing seam for exactly this, and it is where the
circuit-breaker's clockless caveat already lives. Keeps every number inside the range the
cancellation covers, at the cost of quietly ignoring part of what a measurement said. That cost
is the whole objection: a tool that asks for measured figures and then declines to use them owes
the user a sentence, not a silent clamp.

**C. Correct only the width.** Widen the fitted tail with load toward the exponential, which is
the effect §4 measured and named. It fixes the flat-tail case, which is the newly reachable one,
without touching `queueingFactor` or the p50 — so the ~170 re-pins mostly do not happen, because
the p50 and the mean do not move. Needs its own derivation and its own simulation before anyone
believes the scope.

**D. Do nothing, and narrow the claim instead.** `docs/MILESTONE-46.md` §7 already carries "absent
means zero for a network hop" as a stated limitation. "A measured pair much flatter or wider than
the registry's shapes is outside what the queueing approximation covers" is the same kind of
sentence, and it is honest. It is also the option that leaves a number wrong on the board.

## 6. What is not known

- **Where the real boundary should sit.** §2 measures at ρ = 0.5 and 0.9 with one seed per cell.
  A band anyone gates on wants the error surface mapped properly, including ρ = 0.99, and the
  criterion chosen deliberately — 10% is a number this note picked to have one.
- **What measured ratios actually look like.** The 1.5 in the commit message is an argument, not
  a dataset. A handful of real OTLP exports would say whether the flat-tail regime is common or
  a corner, and that changes which of A–D is right.
- **Whether `realtime.socket_server`'s number is read by anything that matters.** §3 says what
  the arithmetic does and deliberately stops there.
- **Whether the trace importer should refuse a pair it cannot model.** It already declines to
  write a p99 from fewer than 100 spans, on the same reasoning — a number that would mislead is
  worse than the registry's guess. The shape band may deserve the same treatment, which would
  make this an importer change rather than a solver one.
