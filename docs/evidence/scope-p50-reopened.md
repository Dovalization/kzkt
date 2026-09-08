# The queueing approximation, reopened by its own trigger — 2026-08-31

`scope-solver-opportunities.md` §4 closed the p50 the same day this was written, and closed it
well: the derivation is sound, the cost breakdown is honest, and the verdict follows from both.
It also left a trigger rather than a date.

> **Closed. Re-ask if a component ever ships with `σ` outside `[0.563, 0.988]`** — outside those
> roots the cancellation reverses sign and the p99 starts to drift.

**Two candidates were checked and one of them fired.** `realtime.socket_server` looked like the
sharper of the two — it ships `p50 == p99` today — and turned out not to be a trigger at all:
the bounded-queue plateau binds on that component from the first request, so the approximation
this note is about never runs there (§3). What did fire is `serviceTimeP99Ms`, which shipped
hours after the closure in the same session, hands `σ` to the user, and comes with an importer
that writes it from a trace.

The registry is not the problem. **The registry stopped being the only author** is.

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

### ~~`realtime.socket_server` ships `p50 == p99`~~ — checked, and it is not a trigger

`packages/kzkt/registry/components/realtime-server.yaml` declares `serviceTimeMs: { p50: 900000,
p99: 900000 }` — ratio 1.00, `σ = 0`, a deterministic service time, the furthest-outside shape in
the registry. Simulated as an M/G/1 sojourn it understates the p99 by 54% at every load.

**And none of that reaches the model, because this component never runs the formula.**
`walkNode` takes `min(serviceP99 × congestion, serviceP99 + drainMs)`, and for a held connection
the second arm wins from the first request and never stops winning:

| utilisation | congestion arm | plateau arm | wins    |
| ----------- | -------------- | ----------- | ------- |
| 45%         | 1,636,364 ms   | 909,216 ms  | plateau |
| 90%         | 9,000,000 ms   | 909,216 ms  | plateau |
| 180%        | 60,000,000 ms  | 909,216 ms  | plateau |

A 512-slot queue at 222 joins/sec drains in **9.2 seconds**, beside a connection that lasts
**900**. So the queue is never the story, and `queueingFactor` — the approximation whose error
this note is about — is dead code on this path.

It is the only component where that is true. Checked across all fourteen, at the derived
`rpsPerReplica` where a component states none:

| binds at ρ = 0.45                | binds at ρ = 0.90                             |
| -------------------------------- | --------------------------------------------- |
| congestion, 13 of 14             | congestion for 6, plateau for 7               |
| plateau: `compute.realtime` only | plateau: `compute.realtime` and the slow ones |

**So the shape band matters for the thirteen and not for this one** — which is the opposite of
what the row in §2 suggests, and the reason that row said to read the code before believing it.

**One thing did come out of looking, and it is not about the p50.** The rule that exists to stop
a held connection reaching the headline — `realtime.held-connection-sync` — matches `mode: sync`
only. Measured:

| edge into `compute.realtime`                    | headline p99   | rule fires                      |
| ----------------------------------------------- | -------------- | ------------------------------- |
| `async` (the component's own `inboundEdgeMode`) | 0 ms           | —                               |
| `sync`                                          | 909,234 ms     | `realtime.held-connection-sync` |
| `async` + `awaited: true`                       | **909,234 ms** | **none**                        |

`awaited` reproduced the exact number the rule was written against — its `explain` cites "2731
seconds beside a request path of 78 milliseconds" — and fired nothing. That was anticipated in
the rule's own `fix` comment rather than missed: _"a caller that genuinely blocks on a reply over
the connection says so by setting `awaited`, and then means it."_

**The carve-out is withdrawn and the rule is widened** _(2026-08-31)_. The objection is that the
two things are not the same: blocking on a REPLY is legitimate, and `serviceTimeMs` on this
component is the SESSION, so the model charges the session however it was spelled. The escape
hatch let somebody say they meant it and gave them something else. There is no field here that
means "the round trip inside the socket" — the honest version of that is a separate edge.

`EdgePredicate.onCallerBudget` is the repair: one question where the design had two spellings,
reading the solver's own `isWaitEligible` rather than asking a fourth time. The fix names the
predicate rather than `mode`, because taking an edge off the budget is two fields — an `async`
edge still declaring `awaited: true` is on the budget exactly as a `sync` one is.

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

**D. Do nothing, and narrow the claim instead.** `docs/roadmaps/46-the-three-numbers-the-sizing-claim.md` §7 already carries "absent
means zero for a network hop" as a stated limitation. "A measured pair much flatter or wider than
the registry's shapes is outside what the queueing approximation covers" is the same kind of
sentence, and it is honest. It is also the option that leaves a number wrong on the board.

## 6. What is not known

- **Where the real boundary should sit.** §2 measures at ρ = 0.5 and 0.9 with one seed per cell.
  A band anyone gates on wants the error surface mapped properly, including ρ = 0.99, and the
  criterion chosen deliberately — 10% is a number this note picked to have one.
- ~~**What measured ratios actually look like.**~~ — **measured 2026-09-01 against 40 million
  production calls; see `scope-alibaba-traces.md`.** The answer inverts the premise this note was
  written on. Flat shapes are a real minority (21–30%); the larger population is **wider** than
  the band (45–57%), and only about a quarter of production services sit inside it. Both
  directions understate — which one dominates is what changed.

  It also moves the decision between A–D. A band that a quarter of real inputs satisfy is not a
  band to gate on (A) or clamp to (B) without a much better reason than either currently has, and
  D's "state it as a limitation" has to state something considerably stronger than the sentence
  this note drafted for it.

- **Whether the trace importer should refuse a pair it cannot model.** It already declines to
  write a p99 from fewer than 100 spans, on the same reasoning — a number that would mislead is
  worse than the registry's guess. The shape band may deserve the same treatment, which would
  make this an importer change rather than a solver one.
