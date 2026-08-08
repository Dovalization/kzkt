# Milestone 12 — Apply a rule's fix, for the rules that can prove it

**Goal:** let a Rule finding carry a fix that previews as a diff and applies as a real
`Command` on confirm — another project can only print "add a replica" as a sentence; this project's own
document model can offer to do it and show the recomputed result before committing.
Deliberately narrower than "auto-fix everything": scoped to the rules whose fix can be
_proven_ to clear the finding by pure predicate logic against the rule's own `match`
clause, with no re-solve search loop and no guessed number. The harder tier — search-based
capacity fixes — is out of scope here, named for its own future phase rather than folded in
half-built.

**Entry gate: not from "Not scheduled."** Surfaced across three parts of the same
conversation on 2026-08-08: the another project competitive walkthrough that found this project already
has the machinery another project doesn't (`docs/MILESTONE-11.md` flagged it and deferred it on
purpose), a direct investigation into that machinery, and a full audit of the 13 shipped
rules that this phase's scope turned out to depend on.

---

## Status

| Step                                                                         | State       |
| ---------------------------------------------------------------------------- | ----------- |
| 0. Fix-declaration schema and the Tier 1b value source confirmed at the gate | not started |
| 1. Tier 1a — four rules, zero new authored data                              | not started |
| 2. Tier 1b — two rules, the value-source decision applied                    | not started |
| 3. The UI — preview, findings-diff, apply                                    | not started |
| 4. Corpus and tests                                                          | not started |

---

## The mechanism this phase is built on

`matchesEdge`/`matchesNode` (`src/simulation/rules/predicates.ts`) are conjunctions —
`ifStated(where.mode, ...) && ifStated(where.hasTimeout, ...) && ifStated(where.crossesGroup,
...) && ...`. A rule fires only when every stated conjunct holds, which means the converse
is a fix for free: flipping **any one** conjunct false clears the whole finding. It does not
need to be the deepest cause, and it does not need to touch every conjunct — the fastest fix
is whichever conjunct is cheapest to flip, not whichever one the underlying problem "really"
is.

That converse is only _provable without re-solving_ when the flipped conjunct tests a
**static, declared field** — `replicas`, `fanout`, `mode`, `hasTimeout` read straight off the
`Design`, not `utilisation`/`status`/`skewPenalty`/`amplification`/`timeoutRate` computed by
`solve()`. A static conjunct's truth value is known the instant the field changes; a
solved-state conjunct's truth value is only known after a fresh solve, which is exactly the
search loop this phase is declining to build yet. This is the line the whole scope below is
drawn on — not "easy fixes vs. hard fixes" in some vague sense, but "provable by predicate
logic alone" vs. "provable only by re-solving."

---

## The four tiers, checked against every shipped rule's actual `match`

**Tier 1a — the clearing value is computable directly from the rule's own `match`, nothing
new authored (4 rules):**

| Rule                            | Static conjunct                              | Clearing value                                      |
| ------------------------------- | -------------------------------------------- | --------------------------------------------------- |
| `spof.single-instance-store`    | `replicas: { eq: 1 }`                        | `2` — the adjacent non-matching integer             |
| `cache.single-instance`         | `replicas: { eq: 1 }` (on the edge's `from`) | `2`, same derivation                                |
| `fanout.into-loaded-dependency` | `fanout: { gt: 1 }`                          | `1` — the boundary on the non-matching side         |
| `network.cross-zone-sync-call`  | `mode: sync`                                 | `async` — the only other value of a two-valued enum |

A single generic routine — given a `NumericPredicate` (`{eq}`/`{gt}`/`{gte}`/...) or a
two-valued enum on a _static_ field, compute the nearest non-matching value — covers all
four. The fix declaration on each rule needs to name only **which field**; no rule authors a
number. This is the safest possible first slice: it reuses data the rule already states
(`match` itself) for both the check and the fix, and invents nothing.

**Tier 1b — still no re-solve loop, but the value doesn't already exist anywhere (2 rules):**

| Rule                             | Static conjunct     | The problem                                                                             |
| -------------------------------- | ------------------- | --------------------------------------------------------------------------------------- |
| `retry.without-timeout`          | `hasTimeout: false` | A presence check, not a threshold — there is no boundary to derive a timeout value from |
| `sync.no-timeout-into-saturated` | `hasTimeout: false` | Same                                                                                    |

Two candidates, neither free of a real decision:

- **A rule-authored constant.** Simple, predictable, but exactly the kind of unexplained
  number `ComponentDef.capacity.confidence` exists to put a tier and a note on elsewhere in
  this registry — a bare `timeoutMs: 100` on a Rule has no such mechanism today.
- **Derived from the callee's own resolved latency**, already sitting in
  `context.solution.nodes[to.node]` by the time the rule fired — e.g. callee p99 plus a
  margin. More honest, ties the fix to a real number already computed rather than an
  invented one, but the margin multiplier is itself a judgement call that needs the same
  "argued with" treatment `datastore.hot-partition`'s 1.5 skew threshold or
  `solve.retry-storm`'s 1.5 amplification threshold already get in their own comments.

**Decide at the gate.** Leaning toward derived-from-p99 — it is more consistent with this
project's refusal to state a number it cannot back — but the margin needs the same
comment-level justification every other judgement-call constant in the rule corpus already
carries, not a bare literal.

**Deferred — needs an actual re-solve search loop, no static conjunct available (3 rules),
own future phase:**

- `breaker.would-be-tripping` — `hasCircuitBreaker: true` (static) but gated by
  `timeoutRate: { gte: 0.2 }` (solved); the only sensible fix is capacity, not the breaker
  declaration itself.
- `datastore.hot-partition` — `utilisation: { gte: 1 }` and `skewPenalty: { gte: 1.5 }`, both
  solved.
- `solve.retry-storm` — `amplification: { gt: 1.5 }` and `to.status: saturated`, both solved.

All three would need the joint `replicas`+`shardCount` search the ROOMY_STORE test fixture
already hand-picks values for — real work, correctly not this phase's.

**Deferred — not even a search problem yet (1 rule):**

- `service.blocked-not-busy` fires on the _caller's_ own idle-but-queueing state
  (`status: queueing`, `utilisation: { lt: 0.5 }`, both about the node holding the finding).
  The actual lever is whatever this node is blocked on downstream, which the rule's own
  `match` never names. Searching a param on the firing node itself would search the wrong
  node entirely. Needs a mechanism to identify the blocking dependency before "search a
  param" is even the right question — not a bigger search, a different feature.

**Never, until a canonical single mutation exists (3 rules)** — all structural, all
genuinely ambiguous about which topology change is "the" fix, the same reasoning
`docs/MILESTONE-11.md` already applied to declining a guessed group split:

- `cache.on-write-path` — reroute which edges carry which segments; may need adding a new
  edge, not just editing an existing one.
- `ownership.crosses-into-datastore` — moving the caller into the store's group, or the
  store into the caller's, are both valid and this schema has no way to prefer one.
- `spof.replicas-share-deployment` — "split into more than one group" names no particular
  split.

---

## The rest of the mechanism, already confirmed to exist

- **Commands**: `setReplicas{nodeId, replicas}` and `setParam{nodeId, key, value}`
  (`src/design/commands.ts`) cover every Tier 1a/1b node-side fix; `patchEdge{edgeId, patch}`
  covers `fanout`, `mode`, and `timeoutMs` on the edge side. Nothing new needed at the
  mutation layer — invariant 8's whole point.
- **Preview needs two comparisons, not one.** `compareSolves()`
  (`src/simulation/solve-diff.ts`) already diffs solver metrics (p99, error rate,
  availability, affected nodes) between two `SolveResult`s, and already backs both
  `blast-radius.tsx` and `design-diff.tsx` — reused as-is for the metrics half of a fix
  preview. It does **not** diff findings. A fix preview additionally needs
  `evaluateRules(RULES, ...)` run on both the current and candidate design, diffed for
  which findings clear and which (if any) newly appear — a small addition, not new
  machinery, but not free either.
- **The UI seam**: `findings-summary.tsx`'s only current action is `setSelection(...)` on
  click. "Apply fix" is a new, additional affordance on the same row for a rule that
  declares one — it does not replace select-on-click, which stays useful independent of
  anything being fixed.
- **The flow**: build the candidate design (existing Command, not yet issued to the store)
  → solve it → run both comparisons → show the preview (metrics diff + findings diff,
  reusing `design-diff.tsx`'s own "two topologies, one pinned workload" presentation) →
  confirm issues the real Command, entering undo/diff/history exactly like a hand-made
  edit.

---

## Explicitly out of scope

- The three solved-state-only rules (`breaker.would-be-tripping`, `datastore.hot-partition`,
  `solve.retry-storm`) — the search-loop phase, not this one.
- `service.blocked-not-busy` — needs a "which node is actually blocking this" mechanism
  before a fix is even well-posed.
- The three structural rules — no fix ships until a canonical single mutation exists, if
  ever.
- Any change to the 13 rules' `match`/`message`/`explain` themselves. This phase adds a
  `fix` field; it does not reopen the rule audit from earlier in this conversation.
- Applying more than one fix at once, or suggesting a fix for a finding that has none —
  the UI affordance simply does not appear on a rule with no `fix` declared.

---

## Done when

- Every Tier 1a rule's fix value is computed from its own `match` clause, verified by a
  test that changes the underlying threshold and confirms the fix still tracks it rather
  than hardcoding today's boundary.
- Tier 1b's value-source decision is recorded with the same justification standard as
  every other judgement constant in the rule corpus — a comment, not a bare number.
- Applying a fix issues an existing `Command`, shows up in undo and design-diff exactly
  like a hand-made edit, and the finding it targeted no longer fires afterward — checked
  directly, not assumed.
- The preview shows both the metrics delta and which findings clear/appear, before
  anything is committed.
- `pnpm check` is green throughout.
