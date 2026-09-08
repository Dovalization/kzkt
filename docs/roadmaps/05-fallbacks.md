# Phase 5 — Fallbacks, breakers, and what it costs

**Goal:** the failure model stops being only about what breaks, and starts being about what
you did to survive it — and the board gains the axis the free competitor does not have.

`ROADMAP.md` has carried this phase as one sentence since Phase 0. Scoping it turned up
that the three parts are in very different states, which is the first thing to say.

**Entry gate: passed.** Phase 4.5 closed 2026-08-06. Nothing here is blocked, and two of
the three parts have their implementation already described in the schema comments that
declared them.

---

## Status

| Step                                           | State |
| ---------------------------------------------- | ----- |
| 0. Cost units in the registry                  | done  |
| 1. Cost through the solver                     | done  |
| 2. Currency at the grading boundary            | done  |
| 3. Fallbacks — the residual an edge hands back | done  |
| 4. Breakers — a declared open fraction         | done  |
| 5. Corpus, tests and the parity re-pin         | done  |

Cost first, and deliberately. It is additive — a new number nothing else reads — where
steps 3 and 4 both move figures the parity test pins. Landing the safe half first keeps the
re-pin to one commit with one reason.

---

## What is already true, which changes the shape of this phase

**Circuit breakers are nearly done.** `breaker.would-be-tripping` ships the one claim a
clockless model can make; `modelLimitsFrom` prints the honest limit on the edge itself; and
`EdgeState.breakerOpen` was deleted on purpose, because "is it open" is a question about a
moment and a closed-form steady state has no moment to answer it about.

**Fallbacks are declared and read by nothing**, and the field's own comment already names
the implementation: _"Wiring it attenuates the residual an edge hands its caller in
`resolve.ts`, turning some inherited failure into a degraded success. That moves settled
numbers, which is the other reason it waits for its phase."_ That is the work, written down
before the phase that does it.

**Cost is untouched.** `costMonthly` is one of the five metrics `Slo` accepts and the only
one `solve()` does not report, so it grades `not-modelled` forever —
`scenario-solve.test.ts` asserts no scenario ships one, precisely so a green tick never
appears for a number nobody computed.

**`counterfactual.ts` exists** with `withNodeDown` and `compareSolves`, which is machinery
this phase can reach for rather than build.

---

## Decisions taken at the gate

| Question                            | Decision                                                                                                                                                                                                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Does cost produce a dollar figure?  | **Units in the model, currency at the boundary.** The registry carries dimensionless weights and the solver totals them. One rate converts to currency where SLOs are graded. See below — this is the phase's central decision.                                          |
| Where does the conversion live?     | **`scenario/slo.ts`**, which is already the unit-conversion seam: it is where solver fractions become SLO percent, and its own comment says so. `solve()` never sees a currency.                                                                                         |
| How does a breaker avoid the clock? | **The open fraction is asserted, not derived.** You state how often it is open; the engine propagates the consequence. Same shape as `keySkew` and `hitRate` — the user supplies a number the model cannot know, and the solver does the arithmetic honestly from there. |
| Do fallbacks move settled numbers?  | **Yes, and so do breakers.** Both change `resolve.ts`'s residual. That needs the parity test re-pinned with the reason recorded in its header, and it needs saying out loud before it lands rather than after.                                                           |
| Does `breakerOpen` come back?       | **No, and the reason it went is untouched.** It was a boolean about a moment; `openFraction` asserts how often. The rejected share becomes a named contribution in the breakdown, not a state field — see step 4.                                                        |
| Is cost a headline?                 | **No.** It goes where `p99` and `errors` already are, in the same weight. A cost figure rendered larger than a latency figure would be the tool telling a team which axis matters, which is exactly the judgement it exists to leave with them.                          |

---

## Cost: units in the model, currency at the boundary

The competitive claim is real — _"53 replicas is a very different decision at a given
monthly spend"_ — and cost is also where overclaiming would do the most damage. A p99 of
86.6ms reads as a model output. `$780/month` reads as a quote, and the first team to check
it against a bill stops trusting the rest of the board.

So the model never produces one.

```
registry     app-server:  costUnits: 1.0   per replica   (cited, like every capacity number)
             nosql:       costUnits: 2.5
             cache:       costUnits: 0.8

solve()      system.costUnits: 14.2        dimensionless, pure, comparable

slo.ts       × rate (usd per unit-month)   ← the ONE assumption, stated once
             costMonthly ≤ 1000            gradable at last
```

**Why this is better than pricing the components.** Both approaches carry the same
uncertainty; they differ in where a reader has to go to audit it. Seven component prices is
seven things to check and seven places to be wrong. One rate is one number, visible, that a
team can set to their own blended cost — and until they do, every comparison the board
makes is still exactly right, because a ratio does not care what the unit is worth.

**What the solver gains:** `NodeState.costUnits` and `system.costUnits`. Nothing else —
cost does not feed back into capacity, latency or errors, and must not. It is a readout
over the same design, not a term in the fixed point.

**Settled at step 2:** where the rate is stored. `InteractionState.costRate` — session state
beside `trafficFactor`, `undefined` by default, excluded from `contentHash` and never
reaching `solveKey` because it never reaches `solve()` at all. `scenario/slo.ts` is the only
reader: `gradeSlo`/`gradeSlos` take it as an optional third argument and compute
`costUnits × rate` for the `costMonthly` case, so `SolveResult` carries no `costMonthly`
field for nothing to ever fill in. `ScenarioLog` gained the one control that sets it, shown
only when a scenario actually declares a `costMonthly` objective — none does yet, which is
step 5's opening, not a gap in this one.

---

## 3. Fallbacks — the residual an edge hands back

`fallback: "none" | "stale_cache" | "default_value" | "shed"` has been declared since Phase
0 and read by nothing.

A fallback is a **steady-state claim needing no clock**: when the downstream service is failing, some
share of what would have been an error becomes a degraded success instead. That is
attenuation on the residual `resolve.ts` already computes, and it is the difference between
a design that fails and one that degrades — which is most of what resilience work actually
is, and the board currently cannot show at all.

Each arm needs its own honest attenuation and its own model limit:

- `stale_cache` — the error becomes a success, and the staleness is not modelled. Say so.
- `default_value` — same, and the correctness cost is not modelled either.
- `shed` — the error becomes a fast rejection: latency down, errors unchanged. It is the
  one arm that does not improve the error rate, which is worth the panel saying.
- `none` — the current behaviour, so a design that states it changes nothing.

**Done when:** each arm changes the caller's inherited error rate in the direction its name
claims, `none` is byte-identical to today, and every arm prints what it does not model.

**Settled at step 3.** `stale_cache` and `default_value` remove the residual entirely —
`attenuateResidual(residual, fallback)` in `edge-call.ts` — because from the caller's side a
fallback response IS a response; what differs between the two arms is only which model limit
`model-limits.ts` prints (staleness vs. correctness), not the arithmetic. `shed` leaves the
residual untouched and instead subtracts the doomed final attempt's wait in `edgeWaitMs`:
`(attemptMultiplier(failureRate, attempts) − residualFailure(failureRate, attempts)) ×
perAttemptWaitMs`, so the error rate is provably unchanged and only latency moves. `none` and
an undeclared fallback both leave every function exactly as it was — confirmed by the full
existing corpus, none of which declares `fallback`, moving zero parity-pinned numbers.

---

## 4. Breakers — a declared open fraction

`circuitBreaker` gains `openFraction`: how much of the time you assert the breaker is open.
The solver then does the consequence, which is entirely steady-state — that share of calls
fails fast rather than waiting, so the caller's latency falls and its error rate rises, and
the downstream service sees that share of load removed.

This is the same bargain `keySkew` and `hitRate` already strike: the model cannot know the
number, the user asserts it, and everything downstream is honest arithmetic. What stays
unmodelled is what always was — the tripping, the half-open probes, the recovery — and
`modelLimitsFrom` keeps saying so, with its caption narrowed to match what is now modelled.

**`breaker.would-be-tripping` gets more useful, not less.** It fires when the timeout rate
is high enough that a breaker would not be sitting closed. With `openFraction` declared,
that finding can now say the sharper thing: you have asserted 0% open on an edge losing a
fifth of its calls, and those two claims disagree.

### `EdgeState.breakerOpen` stays deleted — asked and settled at this gate

The obvious move once a fraction is declared is to bring the field back. It should not come
back, and the reason it went is untouched.

`breakerOpen` was a **boolean**: _is it open_. That is a question about a moment, and a
closed-form steady state has no moment to answer it about. `openFraction` does not change
that — it lets you assert HOW OFTEN, which is a different question with a different shape.
Restoring the boolean would be worse now than before it was deleted: a `breakerOpen: false`
sitting beside an `openFraction: 0.2` reads as a contradiction rather than as an absence.

**What is real is the thing underneath the question.** With a fraction declared, the
caller's error rate has two sources — genuine downstream failures, and calls the breaker
rejected — and reading `errorRate` alone cannot tell them apart. A reader looking at 20%
deserves to know which.

That is already solved here, twice, and neither solution is a state boolean:

- **`NodeState.errorBreakdown`** exists for precisely this distinction, and its comment
  says so: _"a struggling dependency can push `inheritedRate` up while this node's own
  capacity is fine. Reading `errorRate` alone cannot tell those apart."_ A breaker's share
  is a third source in exactly that sense.
- **`Derivation.terms`** carries `{ label, value, unit, fromEdge }` — the named
  contributions behind a number. "Rejected by breaker: 240 rps" is a term.

So the addition is a **named contribution, not a state field**. Same information, and it
cannot be misread as a claim about a moment.

The asymmetry is what makes this work and is worth keeping straight: `openFraction` belongs
on the `Edge` because you assert it, and its consequence belongs in the breakdown because
the solver derives it. Echoing an input back onto `EdgeState` would be neither.

**Done when:** an asserted open fraction moves the caller's latency down and its errors up,
removes that share of load from the downstream service, and an edge that declares no fraction solves
exactly as it does today — and the rejected share is attributable in the breakdown rather
than folded anonymously into `errorRate`.

**Settled at step 4.** `edgeContribution` (`edge.ts`) multiplies by `(1 − f)` — one site, so
`advanceRound`'s offered load, `contributorsTo`'s derivation and `EdgeState.baseRps` all see
the reduction for free rather than three copies of the same discount. `edgeWaitMs` discounts
its own result by the same factor at the very end, after the retry arithmetic, so a call that
never attempted the downstream service costs nothing rather than one attempt's worth of nothing. The
residual feeding `inheritedRate` combines `breakerOpenFraction(edge)` in with
`residualFailure(...)` via `combineFailures` before `attenuateResidual` runs — which turned
out not to need a new combinator: `combineFailures(f, r) = f + (1−f)r` is algebraically the
same mixture "certain failure with probability f, else r" would be, so reframing it as
"two independent chances the same call fails" costs nothing and reuses what already existed.
Fallback and breaker compose for free from the same ordering — a `stale_cache`/`default_value`
fallback declared alongside a breaker absorbs what the breaker itself rejects too.

The "sign-off needed" risk below turned out not to fire for this step either, the same way it
did not for step 3: no scenario or corpus fixture declares `circuitBreaker.openFraction`, and
`breakerOpenFraction` is `0` — every formula above collapses to what it already computed — on
every edge that does not, so the full existing suite moved zero parity-pinned numbers.

`ErrorBreakdown` gained a third field, `breakerRejectedRate` — CLAUDE.md's own answer to
"where does the rejected share live" — computed the same shape as `inheritedRate` but over a
parallel per-child series that isolates just the breaker's own guaranteed-fail term, with no
`fanoutAmplifiedFailure`: a breaker gates the logical request once, not each of its fanned-out
calls independently. It is not a fourth thing that needs summing against the other two —
`combineFailures(ownRate, inheritedRate)` still reconstructs `errorRate` exactly, pinned by
the same identity test the plain two-field breakdown already had.

`modelLimitsFrom`'s circuit-breaker caption now reads the declared shape rather than only the
declaration's presence: with a fraction asserted, it narrows to name what still needs a
clock — the tripping, the half-open probes, the recovery — instead of claiming none of it is
modelled.

---

## 5. Corpus, tests and the parity re-pin

- Every component gains `costUnits` with a confidence tier; `registry-corpus` asserts the
  coverage the same way it asserts archetype coverage.
- A rule on cost is **deliberately not** in this phase. "This design costs a lot" is not a
  structural finding, and a rule that fires on expense would be the tool having an opinion
  about a budget it cannot see.
- `solver-parity.test.ts` is re-pinned **once**, at the end, with both moves named in its
  "Deliberate moves since the pin" section — that header exists for exactly this.
- A scenario finally ships a `costMonthly` SLO, which is the check that the whole conversion
  path works end to end.

**Done when:** `pnpm check` is green, the parity re-pin has one commit and one reason, and a
design with no `fallback` and no `openFraction` produces the numbers it produces today.

**Settled at step 5.** The first two bullets turned out to already be true: `costUnits` plus
a cited confidence tier landed on every provisioned component at step 0, enforced twice over
— `ComponentDef`'s own `superRefine` fails the build on a number with no tier, and
`registry-corpus`'s "gives every provisioned component a cost weight" test asserts the
coverage `traffic.client` is the one deliberate exception to. No cost rule was added; nothing
in this phase gave one a reason to exist.

`solver-parity.test.ts` gained one entry under its "Deliberate moves since the pin" header,
naming both step 3 and step 4 together and recording what the parity suite itself already
proved by staying green through both: neither move touches `NodePin`'s six fields (offered,
served, utilisation, latency, queue depth, status) on any fixture here, because none declares
`fallback` or `circuitBreaker`. Cost is absent from `NodePin` for the same structural reason
it cannot feed back into the fixed point.

`ingest.write-path` ships the `costMonthly ≤ $1000` objective — chosen over `checkout.fan-out`
because its own brief already names the tension a cost objective makes concrete: the fleet is
about to double, and the scenario's own comment records that the two fixes on the table
(scale the chain in place, or take the write off the device's clock) differ as much in cost as
they do in `p99`. `checkout.fan-out`'s fix is a retry policy, which does not move a replica
count either way — a cost objective there would have nothing to say. `feed.read-path` seeds a
lone client with no starter, so a budget against zero provisioned cost would pass forever;
`tests/scenario-solve.test.ts` records that reason directly rather than leaving the omission to
look like an oversight. Verified in the running app, not only in tests: `not-modelled` with no
rate set, `$650` / pass at $100 per unit-month, `$1,300` / fail at $200.

- **A cost rule.** Above, with the reason.
- **Cost as a headline.** It sits with `p99` and `errors`, at the same weight.
- **Per-provider or per-region rate tables.** One rate, user-set. A table of cloud prices is
  a maintenance burden that would go stale silently and make the tool look authoritative
  about something it is guessing at.
- **Reserved instances, spot, egress, storage tiers.** The unit is a replica-month. Every
  refinement past that is sizing, and this is not a sizing tool.
- **Modelling the breaker's tripping.** Still needs a clock. Still not happening.

---

## Sign-off needed before steps 3 and 4 land

Both change numbers the parity test pins, and the repo's convention is that a solver number
move is confirmed before it lands and recorded in the parity header afterwards. Worth
raising as its own moment rather than folding into a commit: the figures in
`docs/roadmaps/02-retries.md`, the scenario starters' measured budgets, and every screenshot in
its roadmap record are all downstream of them.

The scenarios are the specific risk. `ingest.write-path` fails p99 at 1.5× and
`checkout.fan-out` comes apart at 8×, and both were tuned to those exact crossings. If
attenuating a residual moves them, the scenarios need re-measuring — not the tests
re-pinning.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 5 — Fallbacks, breakers, and what it costs

**Closed 2026-08-06.** Full task breakdown, decisions and acceptance criteria in
`docs/roadmaps/05-fallbacks.md`.

Cost is the axis a free competitor does not have: 53 replicas is a very
different decision at a given monthly spend. It is also where overclaiming would
cost the most — a p99 reads as a model output and a dollar figure reads as a
quote, and the first team to check one against a bill stops trusting the board.
So the model produces **cost units** and one user-set rate converts them to
currency at the grading boundary, where `slo.ts` already turns solver fractions
into SLO percent. Seven component prices is seven things to audit; one rate is
one, and every comparison stays exactly right regardless of what the unit is
worth.

| Step                                           | State |
| ---------------------------------------------- | ----- |
| 0. Cost units in the registry                  | done  |
| 1. Cost through the solver                     | done  |
| 2. Currency at the grading boundary            | done  |
| 3. Fallbacks — the residual an edge hands back | done  |
| 4. Breakers — a declared open fraction         | done  |
| 5. Corpus, tests and the parity re-pin         | done  |

Scoping found the three parts in very different states, and that held up. **Fallbacks**
were declared and read by nothing, and their own schema comment already named the
implementation — attenuating the residual an edge hands its caller in `edge.ts`, which is
the difference between a design that fails and one that degrades. **Breakers** were nearly
done: the clockless claim shipped as a rule in Phase 3 and `EdgeState.breakerOpen` was
deleted on purpose, so what this phase added was an ASSERTED open fraction — the same
bargain `keySkew` and `hitRate` already strike, where the user supplies what the model
cannot know and the arithmetic downstream is honest. **Cost** turned out to be the
straightforward third of the three, landing first precisely because nothing else depended
on it: a readout over the settled design, never a term the fixed point feeds back into.

Both fallbacks and breakers move numbers the parity test pins, in principle — and the
scenarios were tuned to exact SLO crossings, `ingest.write-path` at 1.5x and
`checkout.fan-out` at 8x, which made this a sign-off moment rather than a commit note.
In practice neither move touched a single pinned figure: both are opt-in per edge, and no
scenario or corpus fixture declares `fallback` or `circuitBreaker` — the concern was real
enough to raise and confirm before landing, and confirming it was cheap. `ingest.write-path`
did gain a fourth objective, `costMonthly ≤ $1000` — the one scenario whose brief already
turns cost into a live tradeoff, since its two candidate fixes (scale the chain in place, or
take the write off the device's clock) cost as differently as they perform.
