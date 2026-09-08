# Phase 2 — retries, timeouts, and the fixed point

**Goal:** put a retry policy on an edge, saturate what it points at, and watch the load
multiply back on itself until the design either settles somewhere terrible or does not
settle at all.

This is where propagation stops being a forward pass. `docs/evidence/design-doc.md` §4 and
`docs/reference/SCHEMA.md` both state it the same way:

```
attempted(e) = base(e) × (1 + expectedRetries(e, failureRate(target)))
```

Offered load depends on downstream failure rate; downstream failure rate depends on offered
load. Neither side can be computed first, so it iterates.

`ROADMAP.md` calls this the most differentiated work in the project, and `DESIGN.md:443` is
blunter: propagation and the fixed point are the differentiated part, and everything after
is table stakes a competitor already ships.

Read `CLAUDE.md` first — the invariants there are not negotiable within this milestone.
Invariant 1 (`solve()` is pure) and invariant 2 (per-class vector) are the two this phase
is most likely to be tempted to bend.

**Entry gate: passed.** Milestone 1's closing check — _is this fun to poke at?_ — was
answered yes on 2026-08-01 and recorded in `ROADMAP.md`, `docs/roadmaps/01-the-thing-runs.md` and
`DEVLOG.md`.

---

## Status

| Step                                             | State |
| ------------------------------------------------ | ----- |
| 0. Rename `engine/solve/` → `engine/solver/`     | done  |
| 1. Failure arithmetic — `solver/failure.ts`      | done  |
| 1b. Parity test pinning today's numbers          | done  |
| 2. Restructure the iteration                     | done  |
| 3. Errors propagate upstream                     | done  |
| 4. Outcome classification and findings           | done  |
| 5. Latency cost of retries                       | done  |
| 6. Surface it — edge panel and findings strip    | done  |
| 7. Registry corpus — a cache to point a retry at | done  |

Step 0 was not planned. It came out of asking why the folder was the only verb in
`engine/`, and it happened first because the rename gets more expensive with every file
step 2 adds.

## Decisions taken at the gate

| Question                                                     | Decision                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Expr` escape hatch — `CLAUDE.md` says decide before Phase 2 | **Stays removed.** This phase applies no pressure to it: retries and timeouts are plain numbers on edges, not capacity formulas, so no archetype gap appears. Reinstating stays additive — one arm on `NumericValue`. Asked and declined, not still open. |
| Circuit breakers                                             | **Phase 5**, per `ROADMAP.md`.                                                                                                                                                                                                                            |
| `RetryPolicy.budget`                                         | **Phase 5**, with breakers. Both are mitigations; this phase makes the storm visible and explicable, not fixable. Revisit at step 4 — see the note under damping.                                                                                         |
| Timeout → failure conversion                                 | **Exponential tail**, `exp(−T/mean)`. Same M/M/1 assumption the latency model already rests on, and smooth, so no cliff artefact.                                                                                                                         |
| Findings UI                                                  | **Minimal read-only surface here.** Phase 3 owns the real one. Without it, this phase's headline output is invisible outside a test.                                                                                                                      |

---

## What already exists

More standing infrastructure than expected. Do not rebuild any of it.

- **`patchEdge` is already ready.** `EdgePatch = Edge.partial()`, re-parses through
  `Edge.safeParse`, and distinguishes "key absent, leave alone" from "key present and
  undefined, clear it" (`commands.ts:250-291`). Adding retry and timeout controls needs
  **zero reducer changes**
- **The whole failure model is already in the schema**, and dead: `timeoutMs`, `retry`,
  `circuitBreaker`, `fallback` on `Edge`, plus `EdgeState.timeoutRate` and
  `EdgeState.breakerOpen`, which are hardcoded to `0` and `false`
  <br>_(Superseded, and left as written because this is the record of what Phase 2 started
  from. `timeoutRate` is computed now. `breakerOpen` and the breaker inputs were deleted
  instead — a closed-form steady state has no window to count failures in, so the honest
  version is a Rule. See `EdgeState` and ADR-018.)_
- **The iteration harness exists** — `settle`, `MAX_ITERATIONS`, `CONVERGENCE_EPSILON`,
  `divergence`. It simply has no retry term
- **Amplified edges will speed up for free.** `flow-dashes.ts` derives `dashSpeed` from
  `EdgeState.attemptedRps`, which retries will finally move
- **`Derivation.terms[].fromEdge`** is declared and never populated — the natural hook for a
  retry or timeout term

**The seam is one line.** `solver/solve.ts:138-140` multiplies by `fanout × share` and not by
attempts; `:413` reads `attempts`, but only inside the display-only `edgeStates`.

### Two live bugs, to fix before wiring retries

Both are the same drift class step 2 exists to close, one layer up.

1. **`contributorsTo` (`solve.ts:240-253`) and `edgeStates` (`:403-415`) omit
   `forwardedFraction`**, which `round()` applies at `:132-140`. For an edge leaving a cache
   with `hitRate: 0.9`, `EdgeState.baseRps` and `Derivation.contributors[].rps` report **ten
   times** the load that actually flows. The cache test only asserts node `offeredRps`, so it
   passes. Extract one `edgeContribution(edge, servedFromSource, classId)` and call it from
   all three sites. Do this **before** retries, or the multiplier lands on a wrong base.
2. **`totalLatency` (`:381-398`) has no memoisation** and re-walks each target once per path,
   so a diamond of depth _d_ costs 2^d. It is called once per node today; per round it is
   called ~60× more. Memoise on `(nodeId, classId)` — but **only cache when the walk did not
   hit its cycle guard**, or a cyclic scene's path-dependent result stops matching today's
   bit for bit.

Also build a `SceneIndex` once per `solve()`. `componentFor` and `capacityFor` currently do
`scene.nodes.find` inside the round, which is O(V²) per round before the per-round multiplier.

---

## 1. Failure arithmetic — DONE

`src/engine/solver/failure.ts`, four functions, nothing importing them yet.

- `timeoutRate(meanLatencyMs, timeoutMs?)` — exponential tail, `0` when no timeout
- `combineFailures(...rates)` — `1 − Π(1 − r)`, at-least-one rather than a sum
- `attemptMultiplier(failureRate, attempts)` — `(1 − p^N)/(1 − p)`, guarded near `p = 1`
- `residualFailure(failureRate, attempts)` — `p^N`, what still fails after every attempt

Plus `meanFromP99`, which was not in the original design and is load-bearing. `exp(−T/mean)`
needs a mean; the solver has a p99, because that is what the registry states and what the
queueing factor inflates. Feeding the p99 in directly reports a timeout set exactly at the
downstream service's p99 as firing **37% of the time instead of 1%** — plausible-looking, and wrong in
the direction that makes every sensibly-configured timeout look catastrophic. The conversion
calibrates against the one quantile the registry actually states, so it adds no second
distributional assumption beyond the M/M/1 one already in play.

**Done when:** the arithmetic is pinned by tests before anything consumes it. — Met. Tests
assert properties rather than hand-computed constants, after two first-draft assertions
failed on their own arithmetic.

## 1b. Parity test — pin today's numbers first

`tests/solver-parity.test.ts`: run the chain at 0.5/1/1.5/4/8×, the cache scene and the
capped cycle, and assert every node's `offeredRps`, `servedRps`, `utilisation`, `latencyMs`,
`queueDepth`, `status` and every edge's `baseRps` to six decimal places against literals.

Written against **today's** code, before step 2 touches anything. This is the only mechanical
enforcement the identity constraint below can have, and the only way to find out whether the
relative convergence predicate is genuinely safe rather than merely argued.

**Done when:** it passes on unmodified code, and every subsequent step either keeps it green
or changes its literals with the reason recorded.

## 2. Restructure the iteration

**One state variable.** The fixed point is over `offered: Map<nodeId, ClassRates>` alone.
Served, utilisation, latency, error rates, timeout rates and attempt multipliers are all
_derived_ — pure functions of `offered` within a round. That makes the fixed point
well-defined (`offered = F(offered)`), keeps determinism trivial, and means the convergence
test examines one map rather than six. Nested loops would be a Gauss–Seidel scheme whose
answer depends on node ordering, and with cycles there is no ordering to pick.

Keep the recursion — depth is bounded and it avoids `let` — but thread one `SettleState`
record so damping and detection history ride along without growing the parameter list.

**Ordering inside a round runs opposite to the obvious reading.** A node's error rate is the
_last_ thing computed at it, not the first: `timeoutRate` needs only the target's latency,
`failureRate` needs that plus the target's error rate, and `residualFailure` feeds the
**caller's** error rate. Sequenced the other way it needs two walks with a circular
dependency between them. **One post-order walk computing latency and error rate together
dissolves it**, because at each node both are functions of children already final.

Then one linear sweep for async edges. They get a timeout rate and attempts — a producer
retrying a failed publish is real load — but contribute to neither the caller's latency nor
its error rate. That also keeps them out of the cycle guard.

`solve.ts` is 496 lines against a 500-line budget, so the split is forced. Make it a
responsibility split rather than a line-count one: `class-rates.ts`, `failure.ts` (done),
`resolve.ts` for the per-round walk, `propagate.ts` for the fixed point, `findings.ts`, and
`solve.ts` reduced to assembly.

Raise `MAX_ITERATIONS` from 24 to 64 — graph depth plus a geometric tail near criticality.
The docs say ~50; 64 costs nothing, and 24 was chosen for a loop that always settled.

**Done when:** the parity test is green and no edge in any fixture carries a `retry`.

### The design docs are wrong about what a retry storm looks like

`DESIGN.md:246` and `SCHEMA.md:94` both say **"non-convergence _is_ the retry storm"**, and
`SCHEMA.md:96` calls it the single most valuable output the engine can produce. Under this
closed form that is false, and building to it would ship a headline finding that never fires
on the case it was written for.

`attemptMultiplier` is bounded by `N`, and `served ≤ capacity`. So in any cycle containing
one node with a ceiling, load is bounded by `entries × ∏fanout × ∏N`. **A retry storm
converges — to a terrible fixed point.** Non-convergence stays what it is today: a cycle with
no ceiling anywhere, which is a degenerate scene rather than a storm.

So the storm is reported from **amplification at a settled solution**, not from
`converged: false`. `SolveResult.divergence` is already independent of `converged`, and
`EdgeState.amplification` already exists, so this costs a finding rather than a schema
change. Both source documents carry a pointer here and are corrected when step 4 lands —
quietly diverging from a design doc is worse than correcting it.

### Damping defaults off, because the map is monotone

An early draft had under-relaxation on by default. That was wrong twice over: it would have
broken the identity constraint, since damping changes the path and a changed path changes the
last digits under a tolerance-based stop.

Every feedback signal is a function of node _totals_ — `shedRate` is proportional and
class-blind; utilisation drives latency drives timeout rate drives failure rate drives the
multiplier — and every stage is non-decreasing. Started from the minimum state (entries only),
Kleene iteration on a monotone bounded map gives a **non-decreasing, convergent** sequence.
Alternation is impossible in the class-uniform case.

There is exactly one hole, and it is the model's only oscillation source: **per-class
`fanout`/`share`/`carries` combined with proportional shedding.** When a node saturates,
classes compete for capacity; class A growing pushes B's served share down, and if they leave
on edges with different fan-outs a downstream total can fall while an upstream one rises. That
non-monotonicity exists today — this phase only gives it a feedback path.

So `α = 1` by default, and damping is a **conditional second stage**, engaged on detection and
halved to a floor of `0.125`. `α = 0.5` is the right first value for a reason worth a comment:
the damped eigenvalue is `1 + α(λ−1)`, a clean period-2 alternation is `λ = −1`, and α = 0.5
maps that to exactly 0.

Two existing bounds do most of the real work and should be commented as load-bearing rather
than cosmetic. `MAX_UTILISATION_FOR_LATENCY = 0.985` caps the queueing gain at 66.7, without
which `dL/du = p99/(1−u)²` is unbounded and no α saves you. And `RetryPolicy.budget` caps
per-edge gain at `1 + budget`.

> **Reconsider the budget deferral at step 4.** It is scoped to Phase 5 with breakers, but it
> is the one bound that makes a storm _stoppable_, and "add a budget, watch it stop" is the
> demonstration this phase exists for. Decide once the storm actually reproduces.

**Fix the convergence predicate while here.** It is currently absolute and class-blind —
`Math.abs(totalOf(before) − totalOf(after)) < 0.5` — so offsetting per-class swings read as
settled, which under per-class retries is wrong rather than merely coarse. Go relative, per
class, over the union of keys, with an absolute floor. Note the tradeoff: relative is tighter
below 5,000 rps and looser above, which is exactly what step 1b exists to check.

## 3. Errors propagate upstream

`SCHEMA.md:104` — rejection propagates upstream as error rate. A caller whose synchronous
downstream service still fails after every retry inherits `residualFailure` into its own error rate.

This is the line that makes cascading failure emergent rather than a feature, and it does
**not** require retries to be present: with `attempts: 1` the multiplier is 1 and no load
changes, but `residualFailure = p` still flows upward.

**Done when:** a saturated store drives its caller's error rate up with no retry policy
anywhere in the scene.

## 4. Outcome classification and findings

Four outcomes, and only one of them says "storm".

| outcome       | `converged` | finding                                                                                       |
| ------------- | ----------- | --------------------------------------------------------------------------------------------- |
| `settled`     | true        | `solve.retry-storm` when amplification is over threshold at a saturated node — **this is it** |
| `growing`     | false       | `solve.did-not-converge` — today's message, for a cycle with no ceiling                       |
| `oscillating` | false       | `solve.oscillates` — a limit cycle, not a runaway                                             |
| `unfinished`  | false       | `solve.still-settling` — an unfinished sum at the cap, not a finding about the design         |

`tests/solve.test.ts:286` asserts the old id, and changes deliberately.

**Fix the divergence reducer while here.** `solve.ts:167-175` computes
`totalOf(rates) / capacity.effectiveRps`, which is `0` for every capacity-less node — so in
the only scene that currently triggers it (two clients in a loop) `worst.nodeId` stays `""`
and the finding ships with `subjects: []`. It names nothing. Fall back to the largest offered
total, with round-over-round growth as the amplification.

Two more findings, in the tradition of `solve.async-latency-not-modelled`:

- **`solve.retry-backoff-not-modelled`** (info) — `RetryPolicy.backoff` and `.jitter` are
  unread, because there is no base delay in the schema to integrate. Backoff makes a storm
  _slower_, not smaller, and pretending otherwise would flatter the design
- **`solve.sync-cycle-latency-truncated`** (warn) — the latency walk's cycle guard returns
  `own` on re-entry, so a synchronous cycle under-reports latency, therefore timeout rate,
  therefore retries. It **systematically understates the storm in the topology most likely to
  have one.** Say so plainly: the number shown is a floor

**Done when:** a saturated chain with retries reports `solve.retry-storm` while
`converged` is still `true`.

## 5. Latency cost of retries

A retried request is slower. It enters in the sync walk, as the caller's wait:

```
perAttemptWaitMs = timeoutMs ? min(targetLatencyMs, timeoutMs) : targetLatencyMs
waitMs           = attempts × perAttemptWaitMs
latencyMs(n)     = ownLatencyMs(n) + max(0, ...waitMs over sync out-edges)
```

`min(L, T)` is **exact rather than an approximation** on the p99 track: truncating a
distribution at T caps every quantile at T. With no timeout it collapses to `attempts = 1`
and `waitMs = targetLatencyMs` — today's `own + max(...downstream)`, term for term.

Four simplifications to name in comments, each somewhere the model is knowingly thin:

1. A request that times out at T has spent T, not the downstream service's full latency. This is also why
   a timeout **lowers** the caller's p99 while **raising** its error rate — the trade the tool
   exists to make visible
2. Expected attempts × per-attempt wait is not a p99. The p99 of a retried call is a
   convolution of quantiles; there is one quantile here and no distribution. First-order, and
   it moves in the right direction
3. Backoff and jitter are not modelled — see the finding above
4. Fan-out does not multiply latency (today's behaviour: parallel calls) but it **does**
   multiply failure, `(1 − residual)^fanout`, because a request needing three responses fails
   if any one of them fails entirely. Write that asymmetry down where both live

## 6. Surface it

**Edge panel.** `inspector/edge-panel.tsx` has two controls today, mode and fan-out. Add
`retry.attempts` and `timeoutMs`, dispatched through the existing `patchEdge` with a
`coalesceKey`, following the `setFanout` pattern.

> Note the existing wart before copying it: `setFanout` writes a **scalar**, collapsing the
> `byClass` wrapper, while the read beside it is per-class. With two traffic classes it
> silently overwrites both. Retry is explicitly the per-class field — `"reads are safe to
retry and writes usually aren't"` — so either avoid the pattern or fix it while there.

Also render `amplification` and `timeoutRate` in the readout. Both are in `EdgeState` today
and shown nowhere.

**Findings strip.** `TrafficBar` renders a bare `diverging` chip off `!solution.converged`.
Replace it with a real read-only findings readout — severity, message, subject. Nothing in
`src/` renders `findings` at all today, so without this the phase's headline output exists
only in tests. Minimal on purpose; Phase 3 replaces it.

**Done when:** you can select an edge, set attempts to 3, and watch the board change.

## 7. Registry corpus

There is **no cache component** in `registry/components/`, so `forwardedFraction` always
returns 1 in practice and `hitRate` is exercised only by a locally-defined `ComponentDef` in
a test. Adding one was deferred out of Milestone 1 step 1 to "step 3 or 5, where there is
something to see them do" — a retry storm is that something.

Add `cache` at minimum. `queue` and `worker` make async retries meaningful and take the corpus
to six of the seven archetypes.

---

## The identity constraint

**A scene declaring neither `retry` nor `timeoutMs` on any edge produces identical
`offeredRps`, `servedRps`, `utilisation`, `latencyMs`, `queueDepth`, `status`,
`hottestShardUtilisation`, `system.totalRps` and `system.errorRate`.**

`NodeState.errorRate` and `byClass[].errorRate` are the deliberate exceptions — they gain a
downstream term from step 3. No current test asserts them, so nothing fails, but it is a
semantics change and belongs in `DEVLOG.md` rather than smuggled.

An earlier draft stated this as "every existing number unchanged", which was too strong: it
would have suppressed the phase's headline claim, since cascading failure does not require
retries to be present.

### What this rests on, and what actually needs guarding

An early draft named four existing tests as "positioned to break". **Three of them are safe
by construction.** With no `retry`, `attempts = 1`, so `attemptMultiplier = (1 − p¹)/(1 − p)`
is exactly 1 for any failure rate; with no `timeoutMs`, `timeoutRate` is 0. The latency-curve
test, the async-budget equality and the entry-load coupling cannot move.

**What would break them is a default.** So:

> **Absent `timeoutMs` means an infinite timeout. Absent `retry` means one attempt. Never
> resolve a registry-level default into either.** Invariant 3 (scene params are sparse) and
> invariant 6 (every scene stays simulable), applied to the failure model.

Two things do need guarding:

| Risk                                                                                                                                                                                          | Guard                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trace.result ≈ node.utilisation` is asserted to 6dp, and `utilisationDerivation` **recomputes** the result independently of `fact.utilisation`. Two copies of one formula, agreeing by luck. | Extract `utilisationOf(offeredRps, capacity)` and route both through it. Then repeat the assertion on a scene _with_ retries, where drift has room. |
| The convergence predicate goes from absolute to relative, which is **looser above 5,000 rps**.                                                                                                | Step 1b.                                                                                                                                            |

---

## Constraints that are not negotiable

- **`solve()` stays pure** (invariant 1). No clock, no RNG. Damping is deterministic
- **Per-class vector throughout** (invariant 2). Never collapse to a scalar for convenience
- **No discrete-event simulation** (`CLAUDE.md`, "Do not"). Closed-form plus a fixed point
- **`engine/` imports nothing** from `app`, `components`, `render`, `store` or `lib`
- **Every scene stays simulable** (invariant 6). Missing `retry` means one attempt — never an
  error, never a "configure this before running" gate
- **Reasoning tool, not sizing tool.** Every new assumption gets named in the code, the way
  the M/M/1 and shed-population simplifications already are

## Explicitly out of scope

Circuit breakers, retry budgets, fallbacks — Phase 5. Rules and the matcher, and the real
findings UI — Phase 3. Scenarios and grading — Phase 4.

Two open questions this milestone deliberately does not resolve:

- **Async latency semantics**, already flagged in `CLAUDE.md`. Async edges sit outside the
  caller's budget, which is wrong for request/reply-over-a-queue. This phase keeps the current
  behaviour and does **not** apply timeouts to async edges. Flag it; do not quietly fix it
- **`CapacitySpec.queueDepth`** is declared on every component and read nowhere —
  `NodeState.queueDepth` is derived from concurrency instead. A bounded-queue model would want
  it. Note it; do not fix it here

## The check at the end

Build a chain with a retry policy pointed at something that saturates, and turn the traffic
up. The question is whether the amplification is **legible** — whether a reader can see that
the store is at 400% _because the app server is trying three times_, and not merely that it
is at 400%.

That is a different question from Milestone 1's, and it is the one Phase 3's rules are
downstream of. If the number is right but the story is not readable from the board and the
inspector, the rules engine will be papering over a presentation failure.
