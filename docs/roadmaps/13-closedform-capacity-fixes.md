# Phase 13 — Closed-form capacity fixes, and the one rule that needs to search

**Goal:** carry `Rule.fix` onto the three rules `docs/roadmaps/12-apply-a-rules-fix.md` deferred —
`breaker.would-be-tripping`, `datastore.hot-partition`, `solve.retry-storm` — all three gating
on solved state rather than a declared field, which is why Phase 12 left them for "an actual
re-solve search loop." Real investigation of the solver's own formulas at this phase's gate
found that guess wrong in an interesting way: two of the three invert in closed form with no
search at all, and only one genuinely needs to call `solve()` more than once.

**Entry gate: named at the Phase 12 gate, scoped the same day.** `docs/roadmaps/12-apply-a-rules-fix.md`
explicitly deferred these three — "needs an actual re-solve search loop, no static conjunct
available... own future phase." Picked up immediately rather than left in "Not scheduled," the
same continuation Phase 3.5 was to Phase 3.

---

## Status

| Step                                                                               | State                 |
| ---------------------------------------------------------------------------------- | --------------------- |
| 0. Fix mechanism confirmed at the gate — closed-form inversion, and where it stops | done                  |
| 1. `datastore.hot-partition` — closed-form, no search                              | done                  |
| 2. `breaker.would-be-tripping` — rule simplified, message corrected, capacity fix  | done                  |
| 3. `solve.retry-storm` — the one real search loop                                  | done                  |
| 4. Corpus and tests                                                                | done, folded into 1–3 |

---

## Why this isn't the "search-loop phase" `MILESTONE-12.md` named it

Phase 12 split every rule's conjuncts into "declared" and "solved," and assumed everything
solved would need the same treatment as everything else solved — pick a candidate, re-solve,
check, repeat. That assumption didn't survive reading the actual formulas behind these three
rules. `skewPenalty` and `edgeTimeoutRate` are both closed-form functions the solver computes
in one pass, not fixed-point outputs. The one thing among the three that actually is a
fixed-point output is `amplification`, because retried load raising offered load raising
failure rate raising more retries is the specific cyclic structure Phase 2 built the iteration
to handle. Everything else that looks solved here is either that cycle or a one-way walk, and
a one-way walk inverts without ever calling `solve()` twice.

**The axis that actually matters is "needs `solve()`," not "closed-form vs. search," and step 2
sharpened that distinction.** `datastore.hot-partition`'s formula was clean enough to invert
symbolically in one shot; `breaker.would-be-tripping`'s isn't — a node's own latency is a
bounded-queue cap composed with a log-normal survival function, piecewise rather than one
expression. Both ended up implemented as a **local, bounded search over a pure formula** —
step 1 for a different reason (a floating-point correction on top of the algebra), step 2
because no clean algebraic inverse exists at all. Neither ever calls `solve()`; both evaluate
the same kind of cheap, local, already-declared-or-already-solved arithmetic a handful of times
instead of once. That's the property this phase's title is actually claiming for these two
rules — "closed-form" undersold it slightly, since the mechanism itself turned out to be
"local search over closed-form arithmetic" for both, not just one.

---

## The three rules, resolved

### `datastore.hot-partition` — closed-form, no search

`capacityFrom` (`src/simulation/solver/node.ts:253`) gives `skewPenalty = evenKeyRps /
effectiveRps`, which reduces algebraically to

```
skewPenalty = 1 + keySkew × (shardCount − 1)
```

— a function of two **declared** fields, no offered load, no queueing, nothing solved at all.
The rule's two conjuncts (`utilisation: {gte:1}`, `skewPenalty: {gte:1.5}`) only need one to
flip, same as every Tier 1a rule in Phase 12.

**`keySkew` is not the lever.** It is asserted the identical way `hitRate` is — "the model
cannot know it, the user supplies it" (`docs/roadmaps/05-fallbacks.md`) — and patching it down to
silence the rule is the exact non-fix the corpus already rejected once, for a different rule:
"Turning the hit rate down would also silence the rule and would be the non-fix — that changes
what the design claims about itself, not what happens when [it fails]"
(`tests/rule-corpus.test.ts`, `cache.single-instance`). Capacity is the only legitimate lever
left.

**Capacity inverts too, without a search.** `utilisation = offeredRps / effectiveRps(replicas)`,
and `effectiveRps` is piecewise-linear in `replicas` up to the leader bound (`shardCount ×
rpsPerReplica`) and flat beyond it (`node.ts:244-263`). Reading the node's currently-solved
`offeredRps` once — safe here, not the Tier 1b trap, because `offeredRps` is
upstream-determined rather than inflated by this node's own saturation — gives an exact
minimum `replicas` algebraically. Past the leader bound, `replicas` alone cannot clear it and
`shardCount` has to rise too, which the `ROOMY_STORE` fixture already demonstrates is a real,
tested repair shape (`tests/rule-corpus.test.ts:97`, its own comment on why shards move with
replicas).

**Mechanism:** `field: replicas`, `valueFrom: { kind: capacityForUtilisation }` — a new
`valueFrom.kind` computing the closed-form inverse above, reading the boundary each conjunct
already states in `match` (1 and 1.5) the same way Tier 1a already does, plus the node's
current `offeredRps` from `context.solution`. When the leader bound blocks a `replicas`-only
fix, the resolved fix is a `batch` of `setReplicas` + `setParam(shardCount)` — the same
`batch` shape `resolveFixForFinding` already builds across subjects, needed here **within one
subject** for the first time. `resolveFix`'s per-subject return type widens to allow more than
one `Command`; `resolveFixForFinding`'s flatten-then-dedupe step absorbs it without changing
its own contract.

### `breaker.would-be-tripping` — a rule correction, then a bounded search

Two defects surfaced at the gate, unrelated to search, worth fixing regardless of the rest of
this phase:

- **The match is a needless `all` of two edge clauses that collapses into one.**
  `hasCircuitBreaker` and `timeoutRate` are both fields on the same `EdgePredicate`
  (`src/registry/rule.ts:130,164`), and `retry-storm.yaml`'s own match already proves several
  edge fields combine fine in one `kind: edge` clause. Simplifying removes the only rule in the
  corpus whose match isn't `node` or `edge` — not just for this phase, for good: `resolveFix`
  never needs to learn `all`/`any`/`none` at all.
- **The message names an action that cannot clear this finding.** "Assert how often with an
  open fraction" is honest advice about making the OTHER numbers (latency, error breakdown)
  reflect a tripping breaker — `docs/roadmaps/05-fallbacks.md` already settled that `openFraction` does
  not change `timeoutRate`. The message conflates "is the model honest about this?" with "is
  this a structural problem?" and only answers the first. Reworded to point at capacity, the
  thing that actually clears the finding.

`edgeTimeoutRate` (`src/simulation/solver/edge.ts:434`) is `exceedance(p50, p99, timeoutMs)`, a
log-normal survival function — `P(X>T) = Φ(−ln(T/m)/σ)` — smooth, monotonic, and individually
invertible. What isn't clean is what feeds it: a node's own latency is `min(serviceTime ×
congestion, serviceTime + drainTime)`, a bounded-queue cap on top of `queueingFactor`'s
congestion multiplier, piecewise rather than one expression. Composing three invertible stages
symbolically through a `min()` case-split turned out to be the wrong amount of hand-derivation
to trust — step 2 searches instead, still without ever calling `solve()` more than the one time
already sitting in `context.solution`. See step 2 below for what shipped and why.

**Raising `timeoutMs` is ruled out, for the same reason a solved value was ruled out in Phase 12.** The downstream service's `p50`/`p99` feeding `exceedance` are inflated by the very saturation this
rule fires on; deriving a new threshold from them repeats the Tier 1b mistake this project
already corrected once — and taken far enough, it stops being a timeout at all, which is the
failure mode `retry.without-timeout` exists to flag elsewhere.

**Open, not closed at the gate:** a downstream service's total latency can include latency from its own
downstream calls (the walk is recursive). "Give the downstream service room" may mean capacity on a node
further down the chain, not the immediate downstream service — still a one-way DAG walk, not a fixed
point, but a longer derivation than this scoping pass has chased to the end. Settled during
step 2, not before it, the same posture Phase 12 took toward the Tier 1b value source before
correcting it. **Resolved narrow rather than chased to the end:** step 2 guards on it —
`isWaitEligible` on the downstream service's own outgoing edges — and throws rather than attempt a fix
whose latency it cannot attribute. Retries on the fixed edge itself turned out to be a second,
independent way the same "offered load stays fixed" assumption can break, caught while
implementing rather than at the gate; step 2 guards on that too.

**Mechanism:** `field: to.replicas`, a new `valueFrom.kind: capacityForTimeoutRate` — reusing
the existing dotted-path convention (`from.`/`to.`) rather than inventing anything, since the
fixable value already lives on the edge's `to` node exactly the way `cache.single-instance`'s
`from.replicas` does today.

### `solve.retry-storm` — the one real search loop

The corpus's own comment already says why nothing else works: "A retry budget is the real
answer and this model has no term for one, so the repair the model can actually show is the
other one the rule names" (`tests/rule-corpus.test.ts:286`) — capacity on the saturated
downstream service. `amplification` (`src/simulation/solver/edge.ts:720`, `attemptedRps / baseRps`) is a
genuine fixed-point output: retried load raises offered load, which raises failure rate, which
raises retries. There is no algebraic shortcut through a cycle Phase 2 built specifically
because it doesn't have one.

**What "search" means here, concretely:** reuse `searchCapacity`/`smallestClearing` unchanged
— the exact same shardCount-aware three-phase shape steps 1–2 already built — but with a
`clearsAt` that builds a candidate `Design` through the real `Command`s this fix would issue
(`applyCommands`) and calls the real `solve()` on it, checking whether `amplification` on the
firing edge has dropped under the rule's own threshold (1.5). Assumed monotonic — more
capacity strictly reduces saturation, hence retries, hence amplification — confirmed by a test
against real solved numbers at three replica counts, not asserted. Stops at the smallest
`replicas` that clears it, which is also the cheapest in `costUnits` — no separate
cheapest-vs-first-fix decision needed, bisection-to-a-boundary gives the cheapest fix for
free. Give-up bound: the same `CAPACITY_SEARCH_GIVE_UP_AT` (100,000) steps 1–2 already use,
not a smaller one — doubling reaches it in under twenty evaluations regardless of cost per
evaluation, and a real `solve()` call measured in low single-digit milliseconds against the
designs this phase tests, so the "small multiple of `shardCount`" this doc first floated
turned out to be an unneeded optimization rather than a real constraint.

**Mechanism:** `field: to.replicas`, `valueFrom.kind: capacitySearch` — the one `valueFrom`
kind in this phase whose resolution calls `solve()`. Everywhere else in `resolveFix` stays
exactly as pure as Phase 12 left it. Neither of the other two capacity fixes' preconditions
applies: no "leaf downstream service" guard, since a real `solve()` walks recursive latency correctly on
its own; no "no retry" guard, since retries are the entire reason this rule fires.

---

## Open questions, resolved at the gate

| Question                                                                               | Resolution                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is reducing `keySkew` a legitimate fix?                                                | **No.** Asserted the same way `hitRate` is; patching it down is the non-fix the corpus already rejected once, for a different rule.                                                                                                                      |
| Is reading solved `offeredRps` once, then inverting, the Tier 1b mistake again?        | **No.** `offeredRps` is upstream-determined, not inflated by this node's own saturation — an input, not the contaminated output the p99 case was. Even where retries could inflate it, the bias is toward MORE provisioned capacity, the safe direction. |
| Does `breaker.would-be-tripping`'s message need fixing regardless of a `fix` shipping? | **Yes.** It names an action (`openFraction`) that cannot clear the finding it's attached to — a real defect, independent of this phase.                                                                                                                  |
| Is the `all` composition in `breaker.would-be-tripping` worth simplifying?             | **Yes, confirmed rather than assumed** — both fields live on one `EdgePredicate`, and another rule already proves multi-field edge matches work. Collapsing it means `resolveFix` never needs `all`/`any`/`none` support at all.                         |
| Is a whole phase still worth it for what might be one rule needing real search?        | **Yes, scoped as three rules, three mechanisms** — two closed-form inversions and one real search loop, not three copies of the same thing.                                                                                                              |

---

## Step 0 — the fix mechanism, confirmed

`Fix.valueFrom` (`src/registry/rule.ts`) widened from a single object to a `z.discriminatedUnion`
carrying four kinds: `downstreamServiceTime` unchanged from Phase 12, plus `capacityForUtilisation`,
`capacityForTimeoutRate` and `capacitySearch` — schema'd now, none implemented yet. All three
new kinds take no authored parameters: every number they need is either the boundary `match`
already states or a value already sitting in `context.solution`, the same "nothing authored"
property Tier 1a had.

The bigger change is `resolveFix`'s own return type: `Command` widened to `readonly Command[]`.
The leader bound forces this — `datastore.hot-partition`'s fix needs `shardCount` to rise
alongside `replicas` once `replicas` alone can't clear the leader-bound cap, two mutations for
one subject, which no existing shape could express without either nesting a `batch` inside a
`batch` or teaching `resolveFixForFinding` two different code paths. Neither was necessary:
`resolveFixForFinding`'s dedup step changed from `.map` to `.flatMap` and nothing else about
it did — the flatten happens before dedup, so a rule that batches internally and a rule that
fires on several subjects land in the exact same flat, deduplicated list. All six shipped
Tier 1a/1b rules return a one-element array today; nothing about their behavior changed,
confirmed by re-running `tests/resolve-fix.test.ts` with every assertion updated to expect an
array and every `applyCommand` call site replaced by a small `applyFix` helper that reduces
over however many commands come back.

Both new `replicas`-targeting branches (`resolveFix`'s `target.kind === "node"` path, which
`breaker.would-be-tripping`'s and `solve.retry-storm`'s `field: to.replicas` resolve through
just as much as `datastore.hot-partition`'s bare `field: replicas` does) throw honestly for
any `valueFrom.kind` other than `undefined` — Tier 1a's own "read the boundary from `match`"
path — rather than silently computing a Tier 1a-shaped answer for a mechanism that doesn't
exist yet. Proven by a new test that synthesizes a rule declaring an unimplemented
`valueFrom.kind` before any shipped rule does — `capacitySearch` once step 1 gave
`capacityForUtilisation` a real implementation to fall through to instead. 928 tests, up from 927. `pnpm check` green throughout, and the running app's behavior is unchanged — no rule
ships a new `valueFrom.kind` yet, so this step was purely additive at the schema and type
level.

## Step 1 — `datastore.hot-partition`, live

`fix: { field: replicas, valueFrom: { kind: capacityForUtilisation } }` landed on the rule
exactly as scoped. `capacityForUtilisation` (`src/design/fix.ts`) reads the node's currently
solved `offeredRps` once, resolves its declared `rpsPerReplica`/`shardCount`/`keySkew` via
`resolveCapacity`, and inverts `capacityFrom`'s own formula for the minimum `replicas` — or,
past the leader bound, the minimum `replicas = shardCount = N` — that brings `utilisation`
under the boundary the rule's own `match` states. `resolveFix`'s `target.kind === "node"`
branch wires it in beside Tier 1a's `undefined`-`valueFrom` path, exactly the shape step 0
prepared: one command when `replicas` alone clears it, a `[setReplicas, setParam(shardCount)]`
pair — the first real use of the widened return type — when it doesn't.

**A correction worth keeping on record, the same standard Phase 12 held Tier 1b's value
source to.** The first version computed the leader-bound `N` as `Math.floor((1 − keySkew) /
headroom) + 1` and stopped there, trusting the algebra. A test caught it wrong: for
`keySkew: 0.3`, `shardCount` should have come out to `8`, and the raw arithmetic produced
`7` — floating-point division landed `(1 − keySkew) / headroom` at `6.999999999999998`
instead of the exact `7`, and flooring that short silently under-provisioned by one. `N = 7`
does not clear the finding (confirmed by re-solving: `utilisation` lands at almost exactly
`1`, still failing `< 1`). The fix is a bounded verification, not a search: `clearsWith`
replays `capacityFrom`'s formula for a candidate, and `nudgedUntilItClears` checks up to four
consecutive integers — a correction for representable-number error, not the iterative,
whole-graph `solve()` loop step 3 is scoped for. Every fix this phase computes now gets this
same closed-form verification before being returned, not just the leader-bound branch.

Three new tests in `tests/resolve-fix.test.ts`, each verified by re-solving, not by the
`Command` shape alone: `replicas` alone clearing it below the leader bound (`keySkew: 0.6`,
`replicas` 1 → 2), the joint `replicas`/`shardCount` case above (`keySkew: 0.3`, both 4 → 8),
and a case with no capacity fix at all — `keySkew: 0.6` at high enough load that
`hottestShardShare`'s floor (`keySkew` itself, as `shardCount → ∞`) can never drop enough,
throwing rather than returning a command that would not clear the finding. A fourth test on
`resolveFixForFinding` confirms the flatten-then-dedupe step from step 0 actually absorbs a
single subject's two-command fix into a real, applicable `batch` rather than only being
exercised by the multi-subject case. 932 tests, up from 928.

## Step 2 — `breaker.would-be-tripping`, live

The rule shipped both corrections named at the gate. `match` is one `kind: edge` clause
naming `hasCircuitBreaker` and `timeoutRate` together, not an `all` of two — `resolveFix`
still never needs to learn `all`/`any`/`none`. `message` no longer suggests `openFraction`;
it states the finding plainly, and `explain` gained a closing sentence naming capacity as
what actually clears it, right after the existing paragraph on what `openFraction` does and
doesn't do.

**The mechanism turned out to need a search, not an inversion — reframing step 1 along with
it.** Composing `exceedance`'s log-normal survival function with the bounded-queue latency
model (`min(serviceTime × congestion, serviceTime + drainTime)`, from `walkNode` in
`graph.ts`) has no clean symbolic inverse — each stage is easy to evaluate forward and hard
to invert as one expression, and the drain-time cap makes the whole thing piecewise besides.
Since the composed function stays monotonic (more capacity never raises a timeout rate), a
local bisection over integer `replicas` finds the same answer algebra would have, evaluating
the real forward arithmetic — `queueingFactor`, `exceedance`, and `capacityFrom`'s own
shedding/leader-bound formulas — a handful of times instead of deriving one expression. Two
new shared helpers carry this: `smallestClearing` (an unbounded exponential-then-bisect
search over a monotonic predicate) and `searchCapacity` (the shardCount-aware three-phase
shape — unbounded, below the leader bound, jointly past it — every capacity fix in this file
needs). Never calls `solve()`; every input is a value already declared or already sitting in
`context.solution`, same guarantee step 1 shipped, just reached by evaluating the formula
several times rather than once.

**`capacityForUtilisation` was refactored onto the same two helpers, and it fixed a real,
latent bug in the process.** The closed-form algebra's `effectiveRps` computation applied
`min(replicas, shardCount)` unconditionally; for an unsharded component (`shardCount: 1`),
that caps capacity at one replica's worth forever, since `min(replicas, 1)` is `1` no matter
how large `replicas` gets. `datastore.hot-partition` never exercised this — `skewPenalty`
cannot reach its `1.5` boundary on a `shardCount: 1` node in the first place, so the rule
structurally excludes the case the bug lived in. `capacityForTimeoutRate`'s downstream service can be any
archetype, unsharded ones included, and would have hit it on the first ordinary service. The
shared `effectiveRpsFor` now branches on `shardCount > 1` exactly the way the real
`capacityFrom` does, closing the gap for both fixes at once. Step 1's four existing tests
passed unchanged after the refactor, confirming the search reproduces the old algebra's
answers exactly where the algebra was already correct.

Two preconditions keep `offeredRps` valid across every candidate the search tries, both
throwing rather than guessing: the downstream service must have no wait-eligible outgoing edge of its own
(`isWaitEligible`, reused directly rather than re-derived — a downstream service waiting on something
downstream has latency this fix cannot attribute), and the edge must declare no retry (a
retried edge's offered load falls as its failure rate falls, exactly the feedback loop
`solve.retry-storm` is scoped to search over instead). A third, narrower precondition also
throws: `timeoutMs` must be declared uniformly, not per segment, since the solved
`timeoutRate` this rule reads is attempt-weighted across segments and inverting that against
several different thresholds at once isn't built.

Six new tests in `tests/resolve-fix.test.ts`, every clearing case verified by re-solving:
`replicas` alone clearing it with an unsharded downstream service (`compute.app_server`, 1 → 6), the
joint `replicas`/`shardCount` case with a sharded downstream service (`storage.nosql`, 4 → 5), a
`timeoutMs` tighter than the downstream service's own baseline latency can ever clear, and the three
guards — a downstream service with its own downstream call, a declared retry, and a per-segment
`timeoutMs` — each throwing rather than returning a fix that might not hold. 938 tests, up
from 932.

## Step 3 — `solve.retry-storm`, live

`fix: { field: to.replicas, valueFrom: { kind: capacitySearch } }` landed on the rule exactly
as scoped. `capacitySearch` (`src/design/fix.ts`) is the shortest of the three mechanisms to
read, because it delegates almost everything to code that already existed: `applyCommands`
builds a candidate `Design` through the same `setReplicas`/`setParam` pair the other two
capacity fixes already issue, `solve()` runs it for real, and `searchCapacity` — unmodified
from steps 1–2 — bisects over `clearsAt` exactly as it does for the other two rules. The only
new code is the roughly ten lines connecting those three pieces and reading
`candidateSolution.edges[edgeId].amplification` back out.

**Neither of the other two fixes' preconditions survived contact with this rule, and for
good reason.** "No downstream wait on the downstream service" existed specifically because a hand-rolled
local formula cannot walk past one node; a real `solve()` call walks the whole graph
correctly by construction, so the precondition has nothing left to protect against. "No
retry on the fixed edge" existed to keep a local formula's fixed-`offeredRps` assumption
valid; `solve()` has no such assumption, and retries are the reason `amplification` exists as
a field at all — requiring their absence would make this rule's own fix inapplicable to
every case the rule fires on. Both gaps close themselves once the mechanism stops
approximating and starts calling the real solver.

**Monotonicity, confirmed rather than assumed**, closing the one thing `docs/roadmaps/13-closedform-capacity-fixes.md`
left unverified since the gate: a new test re-solves the same design at `replicas` 1, 2 and 3
and asserts `amplification` strictly decreases across all three — 2.61 → 2.10 → 1.0005 in the
concrete numbers the test pins, the last value being the asymptotic floor once retries are no
longer needed at all. Two more tests confirm the search itself: an unsharded downstream service clearing
on `replicas` alone (1 → 3), and a sharded one needing the joint leader-bound case (4 → 5,
`replicas` and `shardCount` together) — the same shape `datastore.hot-partition` and
`breaker.would-be-tripping` each needed, now proven a third time against a genuinely
fixed-point quantity rather than a local formula. Every `resolveFix` call in these tests
completed in single-digit milliseconds, confirming the give-up bound discussion above rather
than merely asserting it.

A "no capacity fix within reach" case is not among them — unlike the other two rules, one
isn't constructible against the current registry. No shipped component exposes a settable
`baseErrorRate`, and `amplification`'s asymptotic floor as capacity grows is bounded by that
field alone; every registry component's default is low enough that the floor sits barely
above `1.0`, well under this rule's `1.5` boundary. The give-up path itself is not
unexercised, though — `datastore.hot-partition`'s own "no fix within reach" test already
proves `smallestClearing`'s bound-exhaustion behavior against the identical shared helper.

Three new tests in `tests/resolve-fix.test.ts`. 941 tests, up from 938.

---

## Explicitly out of scope

- `service.blocked-not-busy` — still needs a "which node is this blocked on" mechanism before
  a fix is even well-posed; untouched by anything found here.
- The three structural "never" rules from Phase 12 — unchanged.
- Any rule whose fix would require walking a call chain more than one hop deep for a capacity
  target — if `breaker.would-be-tripping`'s recursive-latency question forces that, it is named
  honestly rather than approximated.
- A generic "search any field to clear any solved-state predicate" engine. Every mechanism in
  this phase is named for the one formula it inverts, the same posture `resolveFix` already
  takes toward everything Phase 12 shipped — narrow and descriptive-on-failure, not a
  path-walker.

## Done when

- `datastore.hot-partition` and `breaker.would-be-tripping` clear without ever calling
  `solve()` — a test changing the underlying formula's inputs and confirming the fix still
  tracks the boundary, not today's numbers, the same standard Phase 12 held Tier 1a to. (Both
  ended up resolved by a local search over a pure formula rather than one-shot algebra —
  `docs/roadmaps/13-closedform-capacity-fixes.md`'s own step 2 write-up records why — but "no `solve()` call" is the
  property that actually mattered, and it held for both.)
- `breaker.would-be-tripping`'s match is one `kind: edge` clause, and its message names the
  action that actually clears the finding.
- `solve.retry-storm`'s search is proven monotonic before being relied on, not assumed — a
  test re-solving the same design at three replica counts and confirming `amplification`
  strictly decreases. Give-up-honestly is proven too, against the identical shared search
  helper rather than a retry-storm-specific case: no registry component exposes a settable
  `baseErrorRate`, so a genuinely unreachable fix isn't constructible for this rule, and
  `datastore.hot-partition`'s own "no fix within reach" test already exercises the same
  `smallestClearing` bound-exhaustion path both rules share.
- `resolveFix`'s widened per-subject return type is exercised by both branches — the ordinary
  single-`Command` case every earlier rule already took, and the new multi-command case the
  leader bound forces.
- `pnpm check` is green throughout.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 13 — Closed-form capacity fixes, and the one rule that needs to search

Also 2026-08-08, straight after 12, picking up the three rules it deferred to "an actual
re-solve search loop... own future phase."

#### The phase Phase 12 named was not the phase this turned out to be

Phase 12 sorted conjuncts into "declared" and "solved," then assumed everything solved would
need the same treatment: pick a candidate, re-solve, check, repeat. That assumption did not
survive reading the actual formulas.

`skewPenalty` reduces to `1 + keySkew × (shardCount − 1)` — a function of two declared
fields with nothing solved in it at all. `edgeTimeoutRate` is `exceedance(p50, p99,
timeoutMs)`, a closed-form log-normal survival function. Neither is a fixed-point output.
Exactly one of the three is: `amplification`, because retried load raising offered load
raising failure rate raising more retries is the specific cyclic structure Phase 2 built the
iteration to handle. Everything else that _looked_ solved was a one-way walk, and a one-way
walk inverts without calling `solve()` twice.

So the axis that matters is **"needs `solve()`"**, not "closed-form versus search" — and
step 2 sharpened that further. `datastore.hot-partition`'s formula inverted symbolically in
one shot; `breaker.would-be-tripping`'s did not, because a node's own latency is a
bounded-queue cap composed with a log-normal survival function, piecewise rather than one
expression. Both shipped as a **local bounded search over a pure formula** — evaluating
cheap already-declared arithmetic a handful of times instead of once, never touching
`solve()`. The phase title undersells its own mechanism slightly, which is recorded rather
than retitled.

#### Two bugs the work surfaced, neither of them the work

Step 1's first version was wrong by one. Floating-point division landed a leader-bound case
just short of the exact integer the algebra meant, silently under-provisioning and not
actually clearing the finding — the failure mode where the fix applies, the number changes,
and the badge stays. Caught by a test, and fixed with a bounded verification against the
same closed-form formula: up to four candidate integers, never a re-solve. Every fix in the
phase carries it now.

Step 2 found a latent one while refactoring step 1 onto shared helpers. `effectiveRps`
applied `min(replicas, shardCount)` unconditionally, so an unsharded component's capacity
was capped at one replica's worth forever — `min(replicas, 1)` is `1` however large
`replicas` grows. `datastore.hot-partition` never exercised it, because `skewPenalty` cannot
reach its boundary on a `shardCount: 1` node, so the rule structurally excludes the case the
bug lived in. `breaker.would-be-tripping`'s downstream service can be any archetype, and would have hit
it on the first ordinary service. Refactoring is what found it: the bug was invisible for as
long as only one caller existed.

Two small rule corrections rode along in step 2 rather than being fixed separately: a
needless `all` of two clauses that both live on the same `EdgePredicate` collapsing into one
edge match, and a `message` suggesting `circuitBreaker.openFraction` — which
`docs/roadmaps/05-fallbacks.md` had already established does not change the `timeoutRate` the rule
fires on, making it a suggested action that can never clear its own finding.

#### The one real search, and the preconditions that dissolved

`solve.retry-storm` is the only rule of the thirteen that needs to call `solve()` more than
once to compute its own fix. It is also the shortest of the three to read, because almost
everything was already built: `applyCommands` makes the candidate design, `solve()` runs it,
and `searchCapacity` bisects unmodified from steps 1 and 2. The new code is about ten lines
reading `amplification` back out.

Neither of the other two fixes' preconditions survived contact with it, and both for the
same reason. "No downstream wait on the downstream service" existed because a hand-rolled local formula
cannot walk past one node — a real `solve()` walks the whole graph by construction. "No
retry on the fixed edge" existed to protect a local formula's fixed-`offeredRps` assumption,
and retries are the entire reason `amplification` exists as a field; requiring their absence
would have made the fix inapplicable to every case its own rule fires on. Both guards close
themselves the moment the mechanism stops approximating.

Monotonicity was the one thing left unverified since the gate, and it is now a test rather
than an assumption: the same design re-solved at 1, 2 and 3 replicas, asserting
`amplification` strictly decreases — 2.61 → 2.10 → 1.0005, the last being the asymptotic
floor once retries are no longer needed.

One case is not tested, and the absence is recorded rather than papered over: "no fix within
reach" is not constructible for this rule against the current registry, because no shipped
component exposes a settable `baseErrorRate` and the floor sits well under the rule's
boundary. The give-up path itself is not unexercised — `datastore.hot-partition`'s own test
proves the identical shared helper.

941 tests, up from 927. Phase 13 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 13 — Closed-form capacity fixes, and the one rule that needs to search

**Closed 2026-08-08.** Full task breakdown, decisions and acceptance criteria in
`docs/roadmaps/13-closedform-capacity-fixes.md`. Picks up the three rules Phase 12 deferred to "an actual re-solve
search loop, no static conjunct available... own future phase" —
`breaker.would-be-tripping`, `datastore.hot-partition`, `solve.retry-storm` — the same day
Phase 12 closed.

Scoped as three different problems rather than the one "joint capacity search" Phase 12's own
text guessed at. Reading the actual formulas behind each rule found `skewPenalty` (`node.ts`)
reduces to `1 + keySkew × (shardCount − 1)`, a function of two declared fields with nothing
solved in it at all, and `edgeTimeoutRate` is `exceedance(p50, p99, timeoutMs)`, a closed-form,
invertible log-normal survival function — neither is a fixed-point output the way
`amplification` genuinely is. So `datastore.hot-partition` and `breaker.would-be-tripping` get
a new, still-search-free "invert the capacity formula, reading one already-solved value"
mechanism, and `solve.retry-storm` is the only rule of the three — of all thirteen, so far —
that actually needs to call `solve()` more than once to compute its own fix.

Two small, unrelated defects surfaced scoping `breaker.would-be-tripping` and are folded into
its step rather than fixed separately: its match is a needless `all` of two clauses that both
live on the same `EdgePredicate` and collapse into one `kind: edge` match, and its message
suggests asserting `circuitBreaker.openFraction` — which `docs/roadmaps/05-fallbacks.md` already
established does not change the `timeoutRate` this rule actually fires on, so the suggested
action can never clear the finding it's attached to.

| Step                                                                               | State                 |
| ---------------------------------------------------------------------------------- | --------------------- |
| 0. Fix mechanism confirmed at the gate — closed-form inversion, and where it stops | done                  |
| 1. `datastore.hot-partition` — closed-form, no search                              | done                  |
| 2. `breaker.would-be-tripping` — rule simplified, message corrected, capacity fix  | done                  |
| 3. `solve.retry-storm` — the one real search loop                                  | done                  |
| 4. Corpus and tests                                                                | done, folded into 1–3 |

Step 0 widened `Fix.valueFrom` (`src/registry/rule.ts`) to a discriminated union of four
kinds — `downstream serviceServiceTime` unchanged, plus `capacityForUtilisation`, `capacityForTimeoutRate`
and `capacitySearch`, schema'd now and implemented in steps 1–3 — and widened `resolveFix`'s
own return type from one `Command` to `readonly Command[]`, which the leader bound forces:
`datastore.hot-partition`'s fix needs `shardCount` to rise alongside `replicas` once `replicas`
alone can't clear the leader-bound cap, two mutations for one subject. `resolveFixForFinding`
absorbed it by changing `.map` to `.flatMap` and nothing else — flattening before deduplicating
means a rule that batches internally and a rule that fires on several subjects land in the
same flat list. Both new `replicas`-targeting paths throw honestly for any `valueFrom.kind`
without an implementation yet, rather than silently computing a Tier 1a-shaped answer for a
mechanism that isn't built — proven by a test that synthesizes a rule declaring an
unimplemented kind. 928 tests, up from 927; the running app's behavior is unchanged, since no
rule ships a new `valueFrom.kind` yet.

Step 1 shipped `datastore.hot-partition`'s fix on the mechanism step 0 prepared:
`capacityForUtilisation` reads the node's currently solved `offeredRps` once and inverts
`capacityFrom`'s own formula for the minimum `replicas` — or, past the leader bound, the
minimum `replicas = shardCount = N` — that clears `utilisation`'s own stated boundary. A test
caught the first version wrong: floating-point division landed a leader-bound case one short
of the exact integer the algebra meant, silently under-provisioning by one and not actually
clearing the finding. The fix is a bounded verification against the same closed-form formula
— up to four candidate integers, never a re-solve — not the real search loop step 3 is
scoped for; every fix this phase computes now carries it. 932 tests, up from 928.

Step 2 shipped `breaker.would-be-tripping`'s two rule corrections and its fix. Its
`edgeTimeoutRate` math turned out to have no clean symbolic inverse — a node's own latency is
a bounded-queue cap, piecewise, before the log-normal survival function that turns it into a
timeout rate — so `capacityForTimeoutRate` searches a local, pure formula rather than
inverting one, evaluating the real `queueingFactor`/`exceedance`/`capacityFrom` arithmetic a
handful of times instead of once. Still never calls `solve()`. Refactoring step 1's fix onto
the same shared search helpers surfaced a real latent bug in the process: its `effectiveRps`
formula capped an unsharded component's capacity at one replica's worth for any `replicas`
beyond 1, unreachable for `datastore.hot-partition` (whose rule structurally excludes
`shardCount: 1`) but not for a plain service — fixed for both fixes at once. Two new
preconditions throw rather than guess: the downstream service must have no downstream call of its own,
and the edge must declare no retry, both ways the "offered load stays fixed" assumption could
otherwise quietly break. 938 tests, up from 932.

Step 3 shipped `solve.retry-storm`'s fix — the shortest of the three to build, since it
delegates almost everything to code the other two steps already wrote. `capacitySearch`
builds a candidate `Design` through the same `Command`s the other fixes issue
(`applyCommands`), calls the real `solve()` on it, and reuses `searchCapacity` unmodified;
the only new code reads `amplification` back out and compares it to the rule's boundary.
Neither of the other two fixes' preconditions survived contact with this rule: "no downstream
wait" existed because a local formula cannot walk past one node, and a real `solve()` call
walks the whole graph correctly on its own; "no retry" existed to protect a fixed-`offeredRps`
assumption `solve()` doesn't need, and retries are the entire reason this rule fires.
Monotonicity — the one thing left unverified since the gate — is confirmed by a test
re-solving the same design at three replica counts and checking `amplification` strictly
decreases across all three, rather than assumed. A "no fix within reach" case isn't
constructible for this rule against the current registry (no component exposes a settable
`baseErrorRate`), so the give-up path is exercised through the identical shared
`smallestClearing` helper `datastore.hot-partition`'s own test already proves it against.
941 tests, up from 938.
