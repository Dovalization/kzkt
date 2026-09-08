# Phase 7 — Async latency semantics

**Goal:** a caller that publishes onto a queue and genuinely waits for what comes back
should have that wait — and whatever failure comes back with it — on its own budget. Today
every async edge is invisible to the walk, unconditionally, and the model already says so is
wrong: `EdgeState.callerWaitMs`'s own schema comment names this exact gap by name.

**Entry gate: passed.** Phase 5 closed 2026-08-06. Nothing here is blocked, and the shape
this phase needs has been written down twice already, independently, in `docs/evidence/design-doc.md` and
`docs/reference/SCHEMA.md` — both landed on the same one-line prediction without either citing the
other.

---

## Status

| Step                                                  | State |
| ----------------------------------------------------- | ----- |
| 0. Schema — `Edge.awaited`                            | done  |
| 1. Solver — widen the walk-eligible edge set          | done  |
| 2. Model limits — narrow the async-latency caption    | done  |
| 3. Corpus — a fixture that proves the gap and the fix | done  |
| 4. Tests and docs                                     | done  |

---

## What is already true, which changes the shape of this phase

**The split is already clean, which is what makes this small.** `Edge.mode` decides two
things today, and only one of them is the problem. Load never branches on it —
`advanceRound` (`src/simulation/solver/graph.ts`) applies `edgeContribution` and
`attemptMultiplier` to every edge regardless of mode, with the reasoning stated in its own
comment: _"a producer retrying a failed publish is real load."_ Latency and failure DO
branch on it, and in exactly one place: `DesignIndex.syncOutEdges` filters
`design.edges` down to `edge.mode === "sync"` before grouping by source node
(`graph.ts:102-103`), and `walkNode`'s recursion only ever visits `syncOutEdges.get(nodeId)`
(`graph.ts:355`). An async edge isn't walked SLOWLY or DISCOUNTED — it is never offered to
the walk at all, which is also why `EdgeState.callerWaitMs` is `undefined` on one rather than
`0`: zero would read as instant, and this is a call nobody is timing.

**The gap is already named in the schema, in its own words:**
`src/simulation/output.ts`, on `EdgeState.callerWaitMs`:

> "ABSENT on an async edge, rather than zero. An async edge is outside the caller's budget
> entirely... That absence also makes the open question visible for the first time:
> request/reply over a queue IS waited on, and this model does not say so."

And in the registry, `queue.yaml`'s own `doesNot` copy states the same limitation from the
component's side, verbatim: _"Does NOT help a synchronous caller waiting for the answer —
that call still waits."_ Three places in this codebase already agree on what's wrong before
this phase writes a line of code.

**The proposed shape has been written down twice, and is this phase's starting point rather
than its discovery.** `docs/evidence/design-doc.md` and `docs/reference/SCHEMA.md`, independently: _"Currently async
edges are excluded from the caller's latency budget entirely. That's right for
fire-and-forget, wrong for request/reply-over-a-queue. May need an explicit `awaited`
flag."_ Nothing in the schema builds toward this today — `Edge` has no `awaited` field, no
`reply`, no correlation id, and no component's ports declare anything reply-shaped. This is
genuinely greenfield, not a partial feature with a missing edge.

**Three tests already pin today's semantics as correctness properties, not as an oversight:**

- `tests/solve.test.ts` — _"leaves an async downstream service out of the caller's budget, and says
  so"_ — asserts async latency stays out of the caller's total AND that `modelLimitsFrom`
  reports the `async-latency` limit.
- `tests/solve.test.ts` — _"lets an async edge's retries add load without adding to the
  caller's latency"_ — the load/latency split, pinned directly: retries raise the downstream service's
  `offeredRps` while the caller's `latencyMs` stays bit-for-bit unchanged.
- `tests/edge-caller-wait.test.ts` — _"says nothing at all about an async edge"_ — asserts
  `callerWaitMs`/`setsCallerWait` are `undefined`, not zero.

None of these are in `solver-parity.test.ts`, so this isn't the strict pinned-figure risk
Phase 5 carried — but all three assert today's exact behavior as a property, and every one
of them declares plain `mode: "async"` with no new field. If the new field defaults to
"nothing changes," all three stay green by construction, the same guarantee `openFraction`
and `fallback` gave Phase 5.

**Stream fan-out is a different, adjacent question and stays out of this phase.** Both
`docs/evidence/design-doc.md` and `docs/reference/SCHEMA.md` keep it separate on purpose: one message to N consumers
doesn't cleanly express as `fanout` on a single edge, and probably needs a consumer-group
concept `Edge` doesn't have either. Conflating the two would make this phase's "done when"
unanswerable — it has its own open question and its own future phase.

---

## `Edge.awaited`, and the one line that carries the change

`Edge.awaited?: boolean`, meaningful alongside `mode: "async"` and a no-op (not rejected)
on a `sync` edge, the same looseness the schema already extends to `carries` naming a
segment that doesn't exist. `DesignIndex.syncOutEdges` widens its filter from
`edge.mode === "sync"` to `edge.mode === "sync" || edge.awaited === true` — one line, and
almost certainly a rename too, since it stops being sync-only the moment this lands.

**Why that one line is close to the whole change.** Every consumer of `syncOutEdges` already
keys off "is this edge one of my walked children," not off `mode` directly:
`walkNode`'s recursion, the `residuals` array that produces `inheritedRate`,
`waitOn`'s `Math.max` over children, and `criticalEdges`'s `setsCallerWait` marking all read
the SAME derived set. Widen what's eligible, and latency, failure inheritance and the
critical-path flag all follow for free — the same shape Phase 5's `edgeContribution` discount
took, one multiplication point serving three readers rather than three copies of the same
idea. `advanceRound` already ignores `mode` entirely, so load is provably unaffected: nothing
about `awaited` changes what a node is offered, only what its caller is charged for waiting.

**`modelLimitsFrom`'s `async-latency` caption should narrow, not disappear**, mirroring how
the circuit-breaker caption narrowed once `openFraction` became assertable (Phase 5 step 4).
Unawaited: the full claim stands, nothing here is on the budget. Awaited: the latency and
failure genuinely are modelled now, and what's left unmodelled shrinks to what a steady-state
walk was never going to reach anyway — queue depth as a bursty buffer, consistency lag,
literal message ordering.

---

## Decisions to confirm at the gate

Proposed, not settled — this table is what a sign-off conversation would actually be about,
the same way Phase 5's was.

| Question                                                      | Proposed                                                                       | Reasoning                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does `awaited` apply per edge, or propagate through a chain?  | Per edge, explicit, no propagation.                                            | Matches invariant 3 (sparse, only what's touched). Propagation would make "is this edge on my budget" unanswerable by looking at the edge alone — a reader would have to walk the whole path backward to find out. A round trip through a queue and its consumer needs BOTH edges marked.             |
| Does this need a literal reply edge / correlation id?         | No. The caller waits on whatever is downstream of the awaited edge, full stop. | Modelling a literal reply path is discrete-event machinery (invariant 1 forbids the clock that would need) for a fact the walk can already express without it: "waiting on X" already means "X is a synchronous child." A drawn reply edge would be decoration on a number the model gets either way. |
| Does this ship with a new scenario, or a corpus/test fixture? | Corpus/test fixture, not a new scenario.                                       | Zero scenarios use `mode: async` today. Inventing one to prove a schema field is a bigger ask than Phase 5's precedent — `costMonthly` landed on an EXISTING scenario whose brief already needed it. Nothing in the current three needs an awaited round trip to make its point.                      |

---

## Done when

- An edge declaring `mode: "async"` with no `awaited` (or `awaited: false`) solves identically
  to today, to the digit — the three tests above are untouched, and `pnpm check` stays green
  with no fixture anywhere in the corpus declaring the new field.
- `awaited: true` puts the target's latency and failure on the caller's budget exactly as a
  sync edge would: `EdgeState.callerWaitMs`/`setsCallerWait` are present rather than absent,
  and a failing consumer raises the caller's `errorBreakdown.inheritedRate`.
- `modelLimitsFrom`'s `async-latency` caption narrows on an awaited edge, the same shape the
  circuit-breaker caption already has for a declared `openFraction`.
- `CLAUDE.md`'s open-questions entry and both of `docs/evidence/design-doc.md`/`docs/reference/SCHEMA.md`'s
  independent "may need an `awaited` flag" notes get their resolution recorded, not just
  quietly satisfied.

**Settled.** All three proposals in the decision table above landed as proposed — none were
individually re-litigated, so record that plainly rather than implying a gate conversation
happened per row that didn't. `DesignIndex.syncOutEdges` was renamed along the way, proposed
in this doc as "almost certainly a rename too" — "sync out-edges" stopped being an accurate
name for what it held the moment the filter widened. Landed on `waitEligibleEdges` after a
few iterations in direct conversation: `walkedOutEdges` leaned on `walkNode`'s own internal
vocabulary rather than the real-world concept; `blockingOutEdges` named the real concept but
introduced "blocking," a word nothing else in the file used; `waitedOnEdges` read too much
like a boolean, sitting next to `isWaitEligible`'s own shape. `waitEligibleEdges` won on two
counts — "eligible" reads as an adjective rather than a verb, and it pairs directly with
`walkNode`'s own local `waitOn`, which is what it feeds.

`isWaitEligible` (`src/simulation/solver/edge.ts`) turned out to be necessary beyond
`buildDesignIndex`'s own filter: `criticalEdges` and `edgeStateFrom` independently
reconstruct the walk's logic to shape `EdgeState`, and both still filtered on bare
`edge.mode === "sync"` after the schema change — an awaited async edge would have been
walked for latency but never actually reported a `callerWaitMs`. All three now share the
one predicate, the same parity discipline `tests/edge-caller-wait.test.ts` already enforces
between the walk and its reconstruction.

Six new tests in `tests/solve.test.ts`'s "async, awaited" suite serve as this milestone's
corpus fixture, matching Phase 5's own precedent for `circuitBreaker.openFraction` — no
registry YAML declares `awaited` either, so there was nothing to add to
`registry-corpus.test.ts`'s coverage checks. The strongest of the six pins the central
design claim directly: an `awaited` async edge reproduces a `sync` edge's latency and error
rate to nine decimal places, on the same topology.

## Explicitly out of scope

- **Stream fan-out / consumer groups.** A different open question with its own future phase;
  conflating it here would make this phase's own scope unanswerable.
- **Discrete-event simulation of queue drain or backlog over time.** Invariant 1 stays in
  force — `awaited` widens who the existing steady-state walk visits, it does not add a
  clock, a timeline, or a notion of "how full is the queue right now."
- **Correlation ids or a literal reply edge.** See the decision table above.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 7 — Async latency semantics

**Closed 2026-08-06.** Full task breakdown, decisions and acceptance criteria in
`docs/roadmaps/07-async-latency-semantics.md`. Landed ahead of Phase 6 — nothing between the two required a
particular order, and this one's scope turned out to be as small as it looked.

An async edge was invisible to the latency and failure walk entirely, unconditionally —
right for fire-and-forget, wrong for a caller that genuinely waits on a reply over a
queue. The schema's own comment on `EdgeState.callerWaitMs` already named the gap, and
`docs/evidence/design-doc.md`/`docs/reference/SCHEMA.md` had independently proposed the same fix before this
phase existed to build it: `Edge.awaited`. Load was already blind to `mode` entirely, so
the whole change was widening which edges the walk treats as children — one filter, and
the existing recursive walk did latency, failure inheritance and critical-path marking
for free, the same shape Phase 5's breaker discount took.

The rename that fell out of it is worth carrying forward: `DesignIndex.syncOutEdges`
became `waitEligibleEdges`, paired with `isWaitEligible` — the predicate two other call
sites independently reconstructed to stay in parity with it. Both went through a couple
of tries first (`walkedOutEdges` leaned on `walkNode`'s own internal vocabulary;
`blockingOutEdges` and `waitedOnEdges` each read fine alone but wrong once placed next to
`isWaitEligible`), which is its own small lesson: a name earns its final shape by sitting
next to what it pairs with, not in isolation.
