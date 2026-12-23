# The solver's ten opportunities, scoped

_Investigated 2026-08-30. Evidence, not decisions._

The audit of `packages/kzkt/src/simulation` (17 modules, 4,971 lines) left ten improvement
opportunities, ranked by argument rather than by reading the code they would touch. This is the
reading. It changed the ranking twice, and one of those is not an improvement at all — it is a
live defect that the audit's own framing walked past.

## 0. The two findings that reordered the list

### `retry.budget` is declared, persisted, documented as the fix — and read by nothing

`design.ts:82`:

```ts
/** Retry budget as a fraction of base load — the actual fix for storms. */
budget: z.number().optional(),
```

`retry-storm.yaml`, the `explain` paragraph a user is shown when the tool finds a storm, ends:

> Adding replicas can fix it and so can a timeout, but **the thing that actually bounds it is a
> retry budget.**

The only reader of the field is `design/format/document.ts:206`, which round-trips it to disk.
No solver code reads it, no rule matches on it, no inspector control sets it. **So the tool
names the real fix, the schema has the field for it, the file format preserves it, and setting
it does nothing to any number.**

This is the failure `CLAUDE.md` already records three times in different clothes — a bound
nothing enforces reading as a promise, `breakerOpen` hardcoded `false` reading as implemented,
`push.ts` that could not push. It is found the same way each time: reading the product's own
words against the code. It also means what the audit filed as **O6 — a caller deadline, needs a
schema discussion** is two things, and the first needs no schema decision at all because the
decision was made at Phase 0.

### `queueingFactor` has a second consumer, and it is the fix resolver

`design/fix.ts:383` replays the walk's congestion arithmetic — `queueingFactor`, the drain cap,
and `exceedance` — to prove a candidate replica count clears a timeout threshold:

```ts
const congestion = queueingFactor(servedRps / effectiveRps);
const drainMs = ((resolved.queueDepth * replicas) / effectiveRps) * 1000;
const nodeP99 = Math.min(
  resolved.serviceTimeMs.p99 * congestion,
  resolved.serviceTimeMs.p99 + drainMs,
);
```

Its own comment says so: _"`walkNode`'s own congestion multiplier and bounded-queue drain cap
(`graph.ts`), replayed for a candidate."_ Two rules resolve fixes through this path
(`retry-without-timeout`, `sync-no-timeout-into-saturated`, plus `breaker-would-trip` on
`to.replicas`), and `tests/design/resolve-fix.test.ts` is 925 lines.

**So O3 and O5 both touch two places, not one.** A congestion change applied only in `graph.ts`
makes `resolveFix` prove a number the solver then disagrees with — which is worse than either
value being wrong, because the fix button's whole claim is that it proved its answer. Neither
opportunity is harder than the audit said; both are wider.

## 1. The ranking, after reading the code

| #      | Opp | What                           | Engine change | Numbers move | Effort | Files                                           |
| ------ | --- | ------------------------------ | ------------- | ------------ | ------ | ----------------------------------------------- |
| **1**  | O7  | Queue-drain finding            | **none (v1)** | no           | XS     | one `.yaml`                                     |
| **2**  | O6a | Honour `retry.budget`          | yes           | only if set  | S      | `edge.ts`, inspector                            |
| **3**  | O2  | Latency into the fixed point   | yes           | yes ↑        | M      | `graph.ts`, `solve.ts`                          |
| ~~4~~  | O8  | Publish what is computed       | no            | no           | S      | **built 2026-08-31 — half of it was not a gap** |
| **5**  | O1  | Mixture quantiles              | yes           | yes          | M      | `graph.ts`, `edge.ts`                           |
| **6**  | O4  | Retried-call tails             | yes           | yes ↑        | M      | `edge.ts`                                       |
| **7**  | O5  | Fleet-aware queueing           | yes           | yes ↓        | S      | `node.ts`, **`fix.ts`**                         |
| ~~8~~  | O3  | Tail widening under load       | —             | —            | —      | **closed 2026-08-31 — see §4**                  |
| **9**  | O9  | Priority shedding              | yes           | yes          | M      | `graph.ts`, schema                              |
| **10** | O10 | Decline again                  | none          | no           | —      | done, `docs` only                               |
| —      | O6b | A time deadline (`deadlineMs`) | yes           | only if set  | M      | schema — **stays a discussion**                 |

## 2. Each one, against the code

### O7 — the queue-drain finding. **v1 is a YAML file and nothing else.**

The audit called this "no physics change, possibly one derived reading". The reading says v1
needs neither. `EdgePredicate` carries `from` and `to` as full `NodePredicate`s
(`registry/rule.ts`), so the question _"is this queue's consumer failing to keep up"_ is already
expressible:

```yaml
match:
  kind: edge
  where:
    edge:
      from: { node: { archetype: queue } }
      to: { node: { status: [saturated, shedding] } }
```

Zero engine change, zero moved numbers, no sign-off — a registry addition, which is the cheapest
kind of change this project has. The corpus can exercise it: `checkout-fanout.yaml:62` has a
`queue.broker` with a consumer behind it, and `ingest-write-path.yaml:59` a `stream.log`.

A v2 with a real ratio — inflow against the consumer's drain capacity, so the finding can say
_at what rung_ — needs a derived `NodeState` field and a `NodePredicate` clause to match it.
Worth doing after v1 proves the finding earns its place, not before.

**The one thing to check before writing it:** whether a saturated consumer is a good enough
proxy for a growing backlog. It is not exactly the same claim — a consumer can be saturated and
still draining if the queue's inflow is below its ceiling — so the rule's copy has to say what it
actually observed rather than overclaim a backlog it did not measure.

### O6a — honour `retry.budget`. **The field exists; the wiring does not.**

The canonical formulation (Google SRE's) is a rate cap: retries may not exceed some fraction of
base traffic, fleet-wide, so a failing dependency cannot be retried into the ground. The
declared field's own comment already says exactly that — _"as a fraction of base load"_.

Where it lands: `attemptMultiplier(failureRate, attempts)` in `edge.ts:64` is the one function
that turns failure into load, and `edgeAttempts` (`edge.ts:413`) is the one that reads the
policy. A budget caps the multiplier:

```
multiplier = min( (1 − p^N)/(1 − p),  1 + budget )
```

so `budget: 0.1` means "attempts may add at most 10% on top of base load", which is what the
fraction means. Absence leaves today's behaviour exactly — the same shape every optional field
in this schema has.

Three things that make this the cheapest high-value item after O7:

- **No settled number moves** until somebody sets a budget. Nothing in the corpus does today, so
  `solver-parity.test.ts` and `scenario-solve.test.ts` are untouched by construction.
- **`edgeWaitMs` gets it for free.** It already calls `attemptMultiplier`, so capping there caps
  the latency charge and the load charge with one change — the same "one series feeds both"
  property the module doc argues for.
- **It closes the loop on the tool's own advice.** `retry-storm`'s `explain` recommends a retry
  budget; today a user who follows that advice sees no change. That is the shape of defect the
  arrowhead entry in `CLAUDE.md` is about.

**What needs deciding, and it is small:** whether the cap is per edge (what the field's position
implies) or fleet-wide per target (what the SRE practice means). Per edge is what the schema can
express today and is the honest v1; the difference only shows on a target with several callers.

### O2 — latency into the fixed point

The guard is `graph.ts:326`: on re-entry, return the node's own latency with `downstreamMs: 0`
and flag `wasTruncatedByCycleGuard`. That flag propagates up (`graph.ts:448`), suppresses the
memo (`graph.ts:462`), collects into `truncatedCycleNodeIds` (`graph.ts:521`) and fires
`solve.sync-cycle-latency-truncated` (`solve.ts:388`).

The change: carry last round's `latencyByNodeSegment` into `RoundWalk` and seed re-entry from it
instead of truncating. The plumbing is small — `resolveRoundFacts` already returns exactly that
table, and `advanceRound` already holds it — but the round becomes stateful in a second
quantity, which is the part to design rather than type.

**What the parity suite can prove before any argument about numbers:** an acyclic design must
come out bit-identical, because the guard never fires on one. That is mechanically checkable
against all of `solver-parity.test.ts` and the whole corpus — the registry has no cyclic starter.

**Existing coverage of the case, and it is thin.** `solve.test.ts:820` and
`rule-findings-pipeline.test.ts:199` assert the finding fires; `solve.test.ts:824` asserts a
ceiling-less loop gives up rather than hanging. Nothing pins a cyclic design's latency VALUE,
which is both why this is safe to change and why it needs new tests written before the change,
not after.

**The convergence question is genuinely open** and should not be hand-waved: latency feedback
runs through `edgeTimeoutRate` → `attemptMultiplier` → load → utilisation → congestion → latency,
which is monotone but not obviously contractive. The drain plateau (`graph.ts:313`) bounds it
from above for any node declaring a `queueDepth`, and an undeclared queue resolves to `Infinity`
— so the bound that makes this safe is exactly the one most components do not state. Either the
existing damping generalises or the finding changes from "this is a floor" to "this cycle's
latency diverges", and the second is still strictly more honest than today.

### O8 — publish what is already computed

Two gaps, both plumbing:

- `EdgeSegmentLoad.waitMs` (`edge.ts:527`) holds a per-segment, per-track wait and
  `toEdgeState` collapses it to the worst segment. `EdgeState.bySegment` (`output.ts`) carries
  `attemptedRps`, `baseRps` and `timeoutRate` but not `waitMs`. The type's own docstring names
  the cost: an edge where writes time out and reads sail through has one blended number.
- A shedding node's `latencyMs` covers two populations. `toNodeState` says so in a comment —
  _"splitting them needs a second latency field, and nothing reads one yet"_ — and `servedFraction`
  already knows the split.

Both are additive optional fields. No settled number moves; the panels grow a row.

**Built 2026-08-31, and the second half turned out not to be a gap.** The shed population is
already published, by the field that means it: `shedRate` combines into `nodeFailureRate`, so
`errorBreakdown.nodeRate` IS the refused share, separated from what the node inherited. Measured
on a store at 4x — 55% offered but not served, 55% `errorRate`, all of it `nodeRate`. A second
latency field would report roughly zero for requests that never entered. The comment claiming the
gap is corrected instead.

The first half was real and one thing more: `EdgeState.bySegment` now carries `waitMs` AND
`setsCallerWait`, since `criticalEdges` was already keyed by `(edge, segment, track)` and
throwing two thirds of that away. Both are absent on an unawaited async edge, on the same terms
as their headline counterparts.

**And the surface came with it, deliberately.** `bySegment` has live readers on the board
(`edge-marks.ts` builds its flow tracks from it) but nothing rendered the per-segment figures, so
adding a field and stopping would have been the shape this project keeps finding — a value
computed, published, and read by nothing. The edge panel breaks the segments out past one, and
the critical-path sentence gains the qualifier it could not previously make: "this one sets its
p99 **for Writes**".

### O1 — mixture quantiles

Two sites, and they must move together: `graph.ts:396` (`waitOn`'s filter) and `edge.ts:663`
(`criticalEdges`'s candidate filter). The comment on the second exists to say it mirrors the
first line for line — if only one gains a smooth weighting, the board marks a critical edge the
walk did not use.

The cheap v1 the audit proposed — weight a child's wait by a smooth function of reach rather
than gating it — is expressible entirely inside those two filters and needs no root-finder.
The full mixture inversion needs a bisection helper and a decision about max-of-mixtures that
the cheap version does not.

**Blast radius is the largest of any item here.** Every design with a cache or a `share` has
children near a gate, so `solve.test.ts` (1,769 lines), `scenario-solve.test.ts` and
`solver-parity.test.ts` all move. Worth landing alone.

### O4 — retried-call tails

One function: `edgeWaitMs` (`edge.ts:487`). Its own docstring already contains the case for the
change and the excuse that expired — _"still first-order, and still not a p99: the p99 of a
retried call is a convolution of quantiles, and this has one quantile and no distribution."_ It
has a distribution now; `toSigma`/`toMean` are in the same file.

Parity constraint, checkable first: at `attempts: 1` the multiplier is exactly 1 and the result
must be `targetLatencyMs` term for term. The corpus has retries on few edges, so the moved set
should be small and attributable.

Note the interaction: `edgeWaitMs` is called from both the walk (`graph.ts:400`) and the edge
reading (`edge.ts:562`), which the code deliberately keeps calling the same functions in the
same order so the reconstruction stays exact. A change here must preserve that.

### O5 — fleet-aware queueing, and O3 — tail widening (O3 is closed; see §4)

Both change `queueingFactor` (`node.ts:404`) and therefore both must change `fix.ts:383` in the
same commit — see §0. `node.replicas` is available at both call sites
(`graph.ts:301` holds the `DesignIndexEntry`; `fix.ts`'s `clearsAt` takes replicas as a
parameter), so neither needs new plumbing to get the input.

**O3 needs a derivation before it needs code, and it is the cheapest task on this page.** The
current code calls the M/M/1 stretch exact, and for an exponential sojourn time it is: every
quantile scales by `1/(1−ρ)`. The question is whether that stays true when the service base is
log-normal rather than exponential — i.e. whether the fitted σ should grow with ρ. An hour of
maths either promotes this to the top of the list or closes it with a documented reason, and it
is the only item here whose ANSWER is unknown rather than its cost.

### O9 — priority shedding

`servedFraction` (`graph.ts:138`) returns one fraction applied to every segment uniformly at
`servedRates` (`graph.ts:171`). A priority version returns a per-segment vector.

Two reasons this stays last among the buildable items, both already named in the audit and both
confirmed by the code. It is the first **policy** input — every other input describes what a
component is, this describes what it prefers. And proportional shedding is half of the model's
only non-monotonicity: the `SettleState` docstring (`graph.ts:695`) names _"per-segment
`fanout`/`share`/`carries` combined with proportional shedding"_ as the single reason damping
exists at all. Changing that mechanism means re-examining whether α still converges, which is a
larger question than the feature.

### O10 — decline again

No code. Already carries its reopening trigger as of this audit.

### O6b — a time deadline

Genuinely new schema, and it stays a discussion. Worth separating from O6a rather than bundling:
a rate budget and a time deadline are different mechanisms with different failure modes, and
O6a needs no decision while this one does. Re-ask once `retry.budget` is honoured and somebody
still wants a wall-clock cap.

## 3. What this suggests about sequence

Nothing here is a decision. But the reading supports one ordering the argument alone did not:

**The two cheapest items are also the two that close gaps between what the product SAYS and what
it does.** O7 lets the tool state a fact about async paths it already knows and never says; O6a
makes the fix its own marquee finding recommends actually do something. Neither moves a settled
number, so neither needs the sign-off cycle, and both are the kind of defect this project has
learned it only finds by reading its own output rather than its tests — `docs/roadmaps/40-propose-from-the-canvas.md`,
_"a unit test checks that a value is passed through faithfully; it never asks whether the value
is worth passing."_

Then O2, which is the honest physics work, with its identity constraint proved first.

Then the O3 derivation, whose answer reorders everything below it.

## 4. O3, derived — and it closes rather than promotes

_Added 2026-08-31. The one item whose ANSWER was unknown rather than its cost._

§2 called the tail-widening derivation "the cheapest high-value task on this page", because it
would either promote O3 to the top of the ranking or close it with a reason. It closes it. The
audit's guess — _"timeout rates are understated at high ρ"_ — is **wrong in its conclusion and
right in its premise**, which is a distinction worth keeping.

### The premise, which holds

`walkNode` multiplies both quantiles by `1/(1−ρ)`, so the fitted `σ` — the tail WIDTH — never
changes with load. The docstring called that "exact rather than convenient", and the
justification it gave is real but does not apply: M/M/1's sojourn time is exponential, so every
quantile of it does stretch by exactly `1/(1−ρ)`. **This model's service time is log-normal.**
That makes it M/G/1, where the claim is an approximation.

And the tail genuinely does widen. In heavy traffic the waiting time dominates and approaches an
exponential regardless of how narrow the service distribution was, so the sojourn's `p99/p50`
climbs toward the exponential's `ln(100)/ln(2) = 6.64`. Simulated, 4M requests per point:

| component            | declared ratio | ratio at ρ=0.5 | ρ=0.7 | ρ=0.9 | ρ=0.95 |
| -------------------- | -------------- | -------------- | ----- | ----- | ------ |
| `compute.app_server` | 3.75           | 4.97           | 5.58  | 6.20  | 6.19   |
| `storage.nosql`      | 6.00           | 7.12           | 7.19  | 6.87  | 6.37   |
| `net.load_balancer`  | 4.00           | 5.18           | 5.75  | 6.28  | 6.23   |

The model holds column 2 at every load. So the premise is correct: the width is wrong.

### The conclusion, which does not

**The p99 is right anyway, and not by luck.** Two errors cancel:

- The M/M/1 factor assumes service as variable as an exponential (`C² = 1`). Every shipped
  component is **less** variable — `C² = e^(σ²) − 1` gives 0.38, 0.81 and 0.43 — and
  Pollaczek–Khinchine says waiting scales with `(1 + C²)/2`, so the model **overstates** delay.
- Holding the width fixed **understates** the tail.

At the p99 those are nearly equal and opposite. Setting the model's `p99_S/(1−ρ)` equal to the
heavy-traffic `T̄·ln(100)` with `T̄ → S̄(1+C²)/(2(1−ρ))`, and substituting the log-normal's
`S̄ = m·e^{σ²/2}` and `1 + C² = e^{σ²}`:

```
z₉₉·σ = 1.5σ² + ln(ln(100)/2)
1.5σ² − 2.3263σ + 0.8340 = 0     →     σ = 0.563  or  σ = 0.988
```

**The two roots bracket every shape parameter the registry declares** — 0.568, 0.770 and 0.596 —
so the cancellation is structural for the range of `σ` a plausible service-time distribution
has, rather than a coincidence of three numbers. It also predicts the ordering of the residual
error: `storage.nosql` sits mid-bracket at 0.770 and should be worst. It is.

Measured against the simulation:

| component            | p99 error, ρ = 0.5 → 0.95 | p50 error   | mean error  |
| -------------------- | ------------------------- | ----------- | ----------- |
| `compute.app_server` | −1% → +5%                 | +31% → +73% | +28% → +41% |
| `storage.nosql`      | −3% → +12%                | +15% → +19% | +7% → +10%  |
| `net.load_balancer`  | −0% → +6%                 | +29% → +65% | —           |

And on the quantity that actually feeds back into the model — the timeout rate, which drives
retries — `exceedance` is calibrated at the p99 and stays there:

| timeout set at | model says | actually exceeds |
| -------------- | ---------- | ---------------- |
| the p99        | 1.00%      | 0.59% – 1.11%    |
| half the p99   | 7.7–13.4%  | 8.7–10.9%        |
| twice the p99  | 0.02–0.06% | 0.00–0.02%       |

At the p99 the error is under half a percentage point everywhere. Away from it the error is a
couple of points and runs in **both** directions depending on the component, rather than
systematically understating.

### What is actually wrong, and why it stays

The p50, overstated by 15–73%, and the mean with it by 7–41%. Both grow with load.

They matter to occupancy rather than to timeouts: `toMean` feeds Little's Law, which feeds
`inFlightRatio`, which is what turns a node `queueing`. So the model reports a node as holding
more work than it does, and says "queueing" slightly early. **That is an overstatement, which is
the direction `CLAUDE.md` asks for.**

### Why the p50 is wrong, in one sentence

**At 50% utilisation, half of arriving requests find the node idle and wait zero.** Their latency
is the service time and nothing else; the model charges them the full 2× anyway. So the true
distribution is a MIXTURE — some requests sail through, some queue — and `queueingFactor` has one
multiplier for everyone. At ρ = 0.5 the model says 24ms, the simulation says 18.3ms, and the raw
service median is 12ms: the truth sits between "no wait" and "the average wait", because the
MEDIAN request waits less than the mean while a minority waits a great deal.

That is also why the error grows with load and why it lands on the p50 rather than the p99: the
waited-zero population shrinks as ρ rises, but so does the median's distance from the tail.

### What replacing it would actually cost

Recorded because "not worth it" is a claim, and the next person to ask deserves the working
rather than the verdict.

**1. The formula needs a second input.** Pollaczek–Khinchine gives the mean wait as
`ρ·S̄·(1 + C²) / (2(1 − ρ))`, where `C²` is the service time's variability — 1 for an exponential,
0.38–0.81 for the shipped components. No new registry field is needed, since `C² = e^{σ²} − 1`
and `σ` is already fitted. But `queueingFactor(utilisation)` becomes
`queueingFactor(utilisation, shape)` and has to return TWO factors where it now returns one.

**2. The quantiles have no closed form, and that is the real problem.** The mean above is easy;
the p50 and p99 of M/G/1 waiting time are not — the distribution is known only through its
Laplace transform. Three ways out, each with a cost:

- **Heavy-traffic approximation** — treat the wait as exponential. Good when busy, wrong when
  quiet, because it misses the waited-zero atom entirely, which is the very thing causing the
  error being fixed.
- **Interpolate** between the light and heavy regimes. Workable, and it trades a principled
  approximation for a hand-tuned one.
- **Invert the transform numerically.** Correct, and it puts iterative numerics inside the walk
  in a package that is deliberately dependency-free and hand-rolls its own normal CDF.

**3. It lands in two places.** `design/fix.ts:383` replays this arithmetic to prove a rule's
replica count clears a timeout. Solver and replay diverging means the fix button proves a number
the board disagrees with — see §0. `tests/design/resolve-fix.test.ts` is 925 lines.

**4. The drain plateau needs rethinking.** `min(service × congestion, service + drainMs)` caps
both tracks with one expression today. With two factors, what a bounded queue does to the median
versus the tail becomes its own question.

**5. Roughly 170 pinned figures re-derive**, since every node with load reports a different p50,
therefore a different mean, therefore different occupancy and possibly a different status:
`solver-parity` ~60, `solve` ~68, `node` 15, `edge-caller-wait` 10, `resolve-fix` 10,
`scenario-solve` 8.

**6. And the part that is not mechanical: nine SLO objectives across four scenarios were measured
against this model.** `ingest-write-path.yaml` reasons in its own comments — _"1.5x lands on
149.5 and a budget met by half a millisecond is false precision"_ — so every threshold and every
traffic-ladder crossing a scenario teaches from would need re-deriving, not just re-pinning.

**What it buys:** p99 from within ~12% to perhaps ~2%; p50 from +73% to accurate; mean and
occupancy from +41% to accurate; `queueing` firing at the right load instead of early.

**What it costs:** rewriting the core latency model, re-deriving four scenarios' teaching
thresholds, and re-pinning ~170 assertions — to make a secondary number accurate and a warning
fire slightly later, on a tool whose first page says it exists to find retry storms and single
points of failure rather than to answer "twelve instances or fourteen".

**Closed 2026-08-30, REOPENED 2026-08-31 (`scope-p50-reopened.md`), and its FOUNDATION
questioned 2026-09-01 (`scope-alibaba-traces.md` §5).** The analysis below simulates M/G/**1**.
Production latency joined against observed CPU on 14 million instance-minutes does not inflate
the way a single server does — it is flat to 80% CPU, and M/M/c with a `c` this registry already
declares (`concurrency`, 128 on an app server) fits what is observed where `c = 1` does not.
That does not make the arithmetic below wrong; it questions whether it was run against the right
queue. The cancellation, the bracket and "the p99 is right anyway, and not by luck" all rest on
the single-server assumption.

**Read the follow-up before acting on that**, because it is weaker than this paragraph first
made it sound. Both load proxies show flat latency and neither observes a system near capacity —
90% of production instance-minutes sit under 25% CPU — so the striking divergence is in a tail of
about a thousand observations, and the question is unresolved rather than answered. Settling it
needs a system driven to saturation on purpose, which a production trace is not.

The original reopening, which stands on its own terms: Not by `realtime.socket_server`, which ships `p50 == p99` and looked
like the obvious candidate — the bounded-queue plateau binds on that component from the first
request, so this approximation never runs there. By `serviceTimeP99Ms`, which shipped that
afternoon and handed `σ` to the user. The cost analysis below stands and is not what changed; what changed is that
the registry no longer controls the shape, and measured against simulation the p50's direction
REVERSES past about `p99/p50 = 8`, so "overstated, which is the safe direction" holds for the
shipped spread and not beyond it.

The original wording, kept because the trigger is the part that worked:

> **Closed. Re-ask if a component ever ships with `σ` outside `[0.563, 0.988]`** — outside those
> roots the cancellation reverses sign and the p99 starts to drift, which is the trigger worth
> watching rather than the calendar. A pair narrower than about `p99/p50 = 3.7` or wider than
> about `9.9` leaves the bracket.

The docstring that called this "exact" has been corrected in place: `solver/walk.ts`.

## 5. Re-ranked 2026-08-31, after O3 — two items demoted by evidence

The §1 ranking was made before the tail-widening derivation existed. That derivation changed
what is known about the p50 and the p99, and two of the remaining items depend on exactly that.

### O1 falls, because its cliff lives on the wrong track

`waitOn` gates a child out of a quantile track when its `reach` drops below `1 − q`, which snaps
a number in a step rather than sliding it. Measured against the corpus, edge by edge and segment
by segment:

| edge                      | reach     | p50 gate (`> 0.5`)      | p99 gate (`> 0.01`) |
| ------------------------- | --------- | ----------------------- | ------------------- |
| `checkout/history-ledger` | 0.150     | out                     | in                  |
| `feed/cdn-edge`           | **0.400** | out — 0.1 from the gate | in                  |

**Nothing is near the p99 gate.** The lowest reach in the whole corpus is 0.15, fifteen times
above `0.01`. The cliff is a p50-track phenomenon in practice: `cdn-edge` sits at 0.400 because
`cache.cdn` declares a 0.6 hit rate, so tuning that to 0.45 would snap the entire downstream path
into the p50 in one step — on a slider somebody would actually move.

That is real, and it is second-order against what §4 measured on the same number: the p50 is
overstated by 15–73% by the congestion factor. Smoothing the mixture gate on a track that carries
a 73% scale error is refining the wrong end of one figure. **O1 becomes worth doing after the p50's
larger problem is worth doing, and §4 concluded that one is not.**

### O5 becomes riskier rather than cheapest, and this is the load-bearing part

§4's conclusion is that the p99 is accurate **because two errors cancel** — the M/M/1 factor
overstates delay for service less variable than exponential, by as much as the fixed tail width
understates it.

O5 replaces that factor with a fleet-aware one, which is SMALLER for large fleets. That changes
the scale error and **breaks the cancellation**, on the one track everything downstream trusts.
So O5 can no longer be judged on its own terms: it needs §4's derivation redone for M/M/c before
it is safe to attempt, or it silently degrades the p99 while appearing to improve the model. The
audit called it "the cheapest of the five"; it is not, and the reason is not effort.

### What that leaves at the top: O4

- It improves the **p99**, which §4 established is the well-calibrated track and the one
  `exceedance` keys off.
- Timeouts key off the p99 and timeouts drive retries, so it sharpens the mechanism the tool is
  built around, on exactly the edges where failure is high and retries are firing.
- Small blast radius — few corpus edges declare a retry at all.
- A clean identity the parity suite can prove before any number is argued: `attempts: 1` collapses
  to `targetLatencyMs` term for term.
- Its own docstring's excuse has expired: _"the p99 of a retried call is a convolution of
  quantiles, and this has one quantile and no distribution"_ — it has had a distribution since the
  log-normal fit landed.

**The caveat, stated before the work rather than after.** The current expression is a
mean-flavoured quantity reported on a p99 track, so correcting it makes retried edges SLOWER —
more timeouts, more retries. That is an understatement being corrected, which is the unsafe
direction, so it takes the same measure-then-sign-off treatment O2 took.

### The ranking as it now stands

| #     | Opp | Status                                                             |
| ----- | --- | ------------------------------------------------------------------ |
| **1** | O4  | Retried-call tails — next                                          |
| 2     | O6b | A time deadline — schema decision, less urgent now O6a has shipped |
| 3     | O9  | Priority shedding — scoping note first                             |
| 4     | O1  | Mixture quantiles — behind the p50's scale error                   |
| 5     | O5  | Fleet-aware queueing — needs §4 redone for M/M/c first             |

## 6. O4, built 2026-08-31 — measured, and the naive fix was worse

§5 put O4 first. Building it needed one thing settled before any code: whether the obvious
estimator actually helps. It does not, and the one that does is a different shape.

### What was wrong

`edgeWaitMs` computed `E[attempts] × the track's own quantile` — a mean multiplied by a
quantile. Two errors ride on that and they pull in **opposite** directions:

- **Sum of quantiles beats quantile of sum.** Three attempts do not all have their bad day at
  once, so multiplying a p99 by three overstates.
- **The mean attempt count is not the tail attempt count.** At the p99 you are in the unlucky
  case that spent every attempt, not the average one, so multiplying by `E[N]` understates.

Which wins depends on the design, which is why the audit's guess that this was a systematic
understatement was half right. Simulated, 2M draws a point:

| pair  | timeout | failure | attempts | track | current | truth | error    |
| ----- | ------- | ------- | -------- | ----- | ------- | ----- | -------- |
| 12/45 | none    | 0.9     | 3        | p99   | 121.95  | 87.47 | **+39%** |
| 12/45 | 20 ms   | 0.7     | 3        | p99   | 43.80   | 56.35 | **−22%** |
| 3/18  | 8 ms    | 0.8     | 5        | p50   | 10.08   | 11.80 | −15%     |
| 12/45 | none    | 0.0     | 3        | both  | exact   | exact | 0%       |

### The naive fix makes it worse where the design is correct

Moment-matching the whole total to one log-normal — Fenton–Wilkinson, the obvious move — was
tried first. It is better with no timeout (+39% → +7%) and **worse with one** (−22% → +28%,
−6% → +29%), because a heavily-truncated total is spiky: it clusters near `T`, `2T`, `3T`, and a
single log-normal smooths those into a fat tail it does not have.

That matters more than it sounds. An edge with retries and no timeout already fires
`retry.without-timeout`; the timeout case is the CORRECT configuration the tool recommends. A
fix that is accurate on condemned designs and wrong on repaired ones is the shape `edgeWaitMs`'s
own history already records — _"it made the tool penalise the practice it exists to teach"_.

### What works: keep `N` discrete, smooth the sum

Moment-match each conditional sum of `k` attempts — that part Fenton–Wilkinson gets right — then
**mix over `k`** with the attempt-count probabilities rather than collapsing them to a mean, and
invert the mixture by bisection. Mean absolute error over eighteen cases: **8.0% → 2.0%**, worst
case 39% → 6%, and `p = 0` stays exact.

### What it cost

- **3 of 20 corpus points moved**, all on `checkout.fan-out` — the only starter that retries.
  8× went 481.6 → 470.1 ms (−2.4%), 16× went 508.5 → 512.5 (+0.8%), 4× moved in its ninth
  decimal. **`errorRate` is identical at every rung**: the wait changed, not the failure.
- **The parity suite did not move at all**, and that is the fixture rather than the change —
  every case in it either declares no retry or drives no failure, so `isRetried` routes them
  down the exact expression they always took.
- **2.4× on the one scenario that uses it** — 0.49 → 1.19 ms. Only designs with a live retry pay
  it. The step count was set from the precision the answer is read at rather than from cost;
  measured, the search is the smaller half of that (18 steps still costs 0.87 ms), so a coarser
  search would buy little. If it bites, the fix is a Newton step from a bracketed start.

### Two things found while building, both by a property test

A bound test — "the wait stays between one attempt and the whole budget" — caught the estimator
returning **62.9 ms for two attempts at a 30 ms timeout**, a wait no request in that design can
have. A log-normal fitted to a truncated sum's moments still has an unbounded tail, and the
bracket was letting it through. With a timeout, `attempts × timeout` is a HARD bound rather than
a search hint, and it is one now.

And the remaining simplification is named rather than hidden: attempts are iid, so a timing-out
attempt and a successful one are drawn from the same distribution. Correcting that needs the
failure split into timeout and downstream-error halves, and `edgeFailureRate` combines them
before this ever sees them.
