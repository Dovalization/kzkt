# Phase 12 — Apply a rule's fix, for the rules that can prove it

**Goal:** let a Rule finding carry a fix that previews as a diff and applies as a real
`Command` on confirm — a competing tool can only print "add a replica" as a sentence; this project's own
document model can offer to do it and show the recomputed result before committing.
Deliberately narrower than "auto-fix everything": scoped to the rules whose fix can be
_proven_ to clear the finding by pure predicate logic against the rule's own `match`
clause, with no re-solve search loop and no guessed number. The harder tier — search-based
capacity fixes — is out of scope here, named for its own future phase rather than folded in
half-built.

**Entry gate: not from "Not scheduled."** Surfaced across three parts of the same
conversation on 2026-08-08: the competitive walkthrough that found this project already
has the machinery the other project doesn't (`docs/roadmaps/11-a-richer-registry.md` flagged it and deferred it on
purpose), a direct investigation into that machinery, and a full audit of the 13 shipped
rules that this phase's scope turned out to depend on.

---

## Status

| Step                                                                         | State                 |
| ---------------------------------------------------------------------------- | --------------------- |
| 0. Fix-declaration schema and the Tier 1b value source confirmed at the gate | done                  |
| 1. Tier 1a — four rules, zero new authored data                              | done                  |
| 2. Tier 1b — two rules, the value-source decision applied                    | done                  |
| 3. The UI — preview, findings-diff, apply                                    | done                  |
| 4. Corpus and tests                                                          | done, folded into 1–3 |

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
- **Derived from the downstream service's own resolved latency**, already sitting in
  `context.solution.nodes[to.node]` by the time the rule fired — e.g. downstream service p99 plus a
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
`docs/roadmaps/11-a-richer-registry.md` already applied to declining a guessed group split:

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

## Step 0 — the fix schema, confirmed

`Finding.subjects` turned out not to help: an edge-kind rule's subjects are only the edge id
(`matcher.ts`) even when the match reaches into `edge.from.node` — `cache.single-instance`'s
own finding never names the cache node it is about. A fix needs its own way to point at
where the fixable field lives relative to the match, not a reuse of what the finding already
reports.

The first draft used a separate `target` classifier (`node | edge | fromNode | toNode`)
every rule had to fill in. Dropped in favor of one concept instead of two:

```yaml
fix:
  field: mode
  valueFrom: # Tier 1b only — omitted means "derive from this rule's own match predicate on `field`"
    kind: downstreamServiceTime
    percentile: p99
    margin: 2.0
```

`field` is a **path**, spelled exactly the way `EdgePredicate` already nests things in
`match` — bare (`mode`, `replicas`, `fanout`, `timeoutMs`) for the ordinary case, where the
fixable value lives on the same thing the rule matched; dotted (`from.replicas`) only when
it lives on one of an edge's two endpoint nodes instead, mirroring the identical
`edge.from.node...` nesting `cache.single-instance`'s own `match` already uses. No second
field to learn — the one exception is a longer string in the same slot everyone else fills
with a short one, not a different shape. Reshaping the rule's own `match` to avoid even
that (e.g. combining a node clause and an edge clause under `kind: all`) was considered and
rejected: `cache.single-instance` is edge-kind on purpose, specifically so it cannot fire
vacuously on a disconnected cache with nothing behind it (its own in-file comment), and an
`all` matcher's node-set and edge-set are independent — nothing would still tie the
qualifying cache to a real outgoing edge. Simplifying the fix schema is not worth
reintroducing that bug.

Applied to all six:

| Rule                             | field           | value                              |
| -------------------------------- | --------------- | ---------------------------------- |
| `spof.single-instance-store`     | `replicas`      | derived: `{eq:1}` → `2`            |
| `cache.single-instance`          | `from.replicas` | derived: `{eq:1}` → `2`            |
| `fanout.into-loaded-dependency`  | `fanout`        | derived: `{gt:1}` → `1`            |
| `network.cross-zone-sync-call`   | `mode`          | derived: the other enum value      |
| `retry.without-timeout`          | `timeoutMs`     | `valueFrom: downstreamServiceTime` |
| `sync.no-timeout-into-saturated` | `timeoutMs`     | `valueFrom: downstreamServiceTime` |

**The Tier 1b value source changed from what this doc first proposed, and the correction is
worth keeping on record.** The original idea — derive the timeout from the downstream service's
_solved_ p99 — is wrong: under the exact conditions that trigger these two rules (a
saturated downstream service), the solved p99 is already elevated by queueing delay, so the derived
timeout would be "however slow it currently is while broken," which barely protects the
caller at all. The value source is instead the downstream service's **declared**
`capacity.serviceTimeMs.p99` — the component's own healthy service time, sitting on
`context.components` with no solve needed at all. "Comfortably exceed how long this call
takes when nothing is wrong, then give up" is what a timeout is for, and reading a declared
number keeps this phase's whole `fix` mechanism — Tier 1a and 1b both — free of any
re-solve loop, one step further than this doc originally scoped. The margin (`2.0`, i.e.
double the declared p99) is a judgement call recorded here and, once authored into the rule
files themselves, held to the same in-file justification standard
`datastore.hot-partition`'s 1.5 skew threshold already carries — a number that can be
argued with, not a bare literal.

## Step 1 — Tier 1a, live

`Fix` landed on `Rule` (`src/registry/rule.ts`) exactly as specified — `field` plus an
optional `valueFrom` neither of these four rules sets. `src/design/fix.ts`'s `resolveFix`
takes a rule, one subject of a finding it fired, and the design, and returns the `Command`
that clears it: `setReplicas` for a bare `replicas`/`from.replicas`, `patchEdge` for
`mode`/`fanout`. It is deliberately narrow rather than a fully generic path-walker — those
are the only fields these four rules name, and anything else throws a descriptive error
rather than guessing a `Command` shape for it, the same posture `kubernetes-import`'s
`componentIdFor` already takes toward a resource it cannot confidently map. Living in
`design/`, not `simulation/`, on the same precedent `diff.ts` already sets one file over:
pure and headless, reading `Finding`/`Rule` types without ever calling `solve()` or
`evaluateRules()` itself — the caller already has a fired finding in hand.

All four rules carry `fix:` now — `spof.single-instance-store` and `cache.single-instance`
both derive `2` from their shared `replicas: { eq: 1 }`, `fanout.into-loaded-dependency`
derives `1` from `fanout: { gt: 1 }`, `network.cross-zone-sync-call` derives `async` as the
other value of `mode`'s two-valued enum. `tests/design/resolve-fix.test.ts` checks both halves for
each: the exact `Command` `resolveFix` builds, and — applying it and re-solving — that the
rule it targeted no longer fires. All five tests (four rules plus a no-fix-declared error
case) passed on the first run. 919 tests, up from 914.

## Step 2 — Tier 1b, live

`resolveFix` gained `components: ReadonlyMap<string, ComponentDef>` as a fourth argument and
a `downstreamServiceTime` value source: given the edge a fix targets, resolve its `to` node's
`ComponentDef` and call `resolveCapacity(node, component)` — the identical pure function
`matchesNode` already uses to resolve every DECLARED capacity field, never `solve()` — read
`.serviceTimeMs[percentile]`, multiply by `margin`, round. `resolveCapacity` accounting for
a node's own `params` override (and the p50/p99 ratio it preserves,
`solver/node.ts`'s `scaleServiceTime`) came for free from reusing it rather than reading
`ComponentDef.capacity` directly, which would have silently ignored a per-node override.

Both rules carry `fix: { field: timeoutMs, valueFrom: { kind: downstreamServiceTime, percentile:
p99, margin: 2.0 } }` now. `tests/design/resolve-fix.test.ts` added two cases proving the exact
computed value against real registry numbers rather than a mocked capacity —
`compute.app_server`'s declared p99 of 45 producing a 90ms timeout for
`retry.without-timeout`, `storage.nosql`'s declared p99 of 18 producing 36ms for
`sync.no-timeout-into-saturated`, the second case deliberately built with the downstream service
actually saturated (`trafficFactor: 8`) to prove the fix reads the declared number and not
the elevated solved one sitting right next to it in the same solve. All seven tests (six
rules plus the no-fix-declared case) passed on the first run. 921 tests, up from 919.

Both Tier 1a and Tier 1b are now live with no re-solve loop anywhere in `resolveFix` —
confirming the step 0 correction (deriving from declared capacity, not solved state) held
up under real numbers, not just the reasoning that motivated it.

## Step 3 — the UI, live

Two additions closed the gap between "`resolveFix` returns the right `Command`" and "a
person can act on it." `compareFindings(before, after)`
(`src/simulation/rules/findings-pipeline.ts`) is the findings-side counterpart to
`compareSolves()` the design docs above already called for — it diffs two `Finding[]` lists
by `ruleId` into `{cleared, appeared}`, the same shape a fix preview needs to say what it
clears and whether it introduces anything new. `resolveFixForFinding(rule, finding, design,
components)` (`src/design/fix.ts`) is `resolveFix` lifted from one subject to a whole
finding: it maps every subject a finding names, dedupes identical commands (two edges out
of the same under-replicated cache resolve to the same `setReplicas` twice), and wraps two
or more distinct commands in `{op: "batch", label: rule.title, commands}` so applying a
multi-subject fix is one undo entry, matching `board.tsx`'s own `insertComponent`
convention of a `batch.label` identical to the `dispatch()` label.

`fix-preview.tsx` is the affordance itself, following `blast-radius.tsx`'s exact
non-committal shape rather than inventing a new one — there is no Dialog/modal pattern
anywhere in this codebase, and a fix preview is a counterfactual question in the same sense
a blast radius is: compute on click, hold in local `useState`, never touch the store until
confirmed. "Preview fix" resolves the command, applies it to a candidate design in memory,
solves the candidate, and shows both `compareSolves()` and `compareFindings()` against the
live solution and findings; "Apply fix" dispatches the exact previewed command through
`designStore.getState().dispatch(command, `applied fix: ${rule.title}`)`, the same real
`Command` path a hand-made edit takes. `findings-summary.tsx`'s expanded finding row renders
it beside the existing `explain` paragraph, gated on `rule?.fix` — absent for the seven
rules with no fix, so nothing here changes what a prose-only finding looks like.

Verified live in the browser, not only headlessly, per this project's own standard for UI
changes: the scenario "The checkout that retries itself down" ships a starter design that
already triggers `retry.without-timeout` (three retry attempts, no timeout, on the App
Server → NoSQL Store edge). After submitting the scenario (findings are withheld
pre-submission — `shouldWithholdFindings`, expected behavior, not a bug), the finding
appeared, "Preview fix" computed "p99 +0 ms / errors +0.0% / Clears: Retrying a call that
can wait forever," and "Apply fix" produced a real history entry ("applied fix: Retrying a
call that can wait forever"), set both segments' `Timeout (ms)` to `36` — `storage.nosql`'s
declared p99 (18) × the rule's `margin` (2.0), confirming `downstreamServiceTime` correctly
resolved the edge's `to` node rather than its `from` node — and the findings badge
disappeared entirely, confirming the finding cleared for real rather than only in the
preview. (Separately, this session hit a pre-existing `PrismaClientValidationError` —
`design.findUnique`/`.upsert` calling a `userId_scenarioId` compound key the generated
Prisma client doesn't recognize, breaking scenario-attempt persistence — unrelated to this
phase and not touched; `resolveFixForFinding`'s own effect is local Zustand state, which is
why the fix applied and cleared correctly despite it.)

`tests/design/resolve-fix.test.ts` gained a `describe("resolveFixForFinding")` block: one test
proving the dedup case (`cache.single-instance` firing on two edges out of one cache
resolves to a single `setReplicas`, not two), one proving the batch case (`
spof.single-instance-store` firing on two unrelated solo stores resolves to a `batch` of two
distinct commands, and applying it clears both). `tests/simulation/rule-findings-pipeline.test.ts`
gained a `describe("compareFindings")` block — cleared, appeared, a finding whose subject
set shrank but whose `ruleId` survived, and the unchanged case. All new tests passed
alongside the full suite; `pnpm check` stayed green throughout.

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

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 12 — Apply a rule's fix, for the rules that can prove it

_Phases 12 and 13 are written up after the fact, on 2026-08-10, from `ROADMAP.md`, the
milestone docs and the commits — both closed on 2026-08-08 and neither got an entry at the
time. Everything below is checkable against those; what a contemporaneous entry would have
added is the dead ends that left no trace, and those are gone. Phase 14 below was logged as
it happened._

Not a backlog item. `docs/roadmaps/11-a-richer-registry.md` deferred the idea and Phase 12 picked it up the
same day Phase 11 closed: a Rule finding that previews its own fix as a diff and applies it
as a real `Command`, rather than only printing a sentence about what to do.

#### The observation that scoped the whole phase

Every rule's `match` is an AND of independent conditions, so flipping any **one** conjunct
false clears the finding. And when the conjunct you flip is a **declared** field rather than
solved state, the fix is provably correct without ever calling `solve()` again — nothing
downstream can move the number you just set.

That one line sorts all 13 shipped rules. Four are free, with no authored data at all
(`spof.single-instance-store`, `cache.single-instance`, `fanout.into-loaded-dependency`,
`network.cross-zone-sync-call`) — the clearing value falls straight out of the rule's own
predicate: `{eq: 1}` means 2, `{gt: 1}` means 1, an enum means the other member. Two more
need a value from somewhere, because they gate on a field being _absent_ rather than on a
threshold (`retry.without-timeout`, `sync.no-timeout-into-saturated`). Three gate purely on
solved state and were left for Phase 13. Three stay prose-only indefinitely — all
structural, all genuinely ambiguous about which topology change is "the" fix.

The thirteenth is the interesting one. `service.blocked-not-busy`'s real lever sits on a
downstream node its own `match` never names, so it is not a search problem waiting for a
bigger hammer — it is a missing mechanism, and saying so was worth more than filing it with
the search group and discovering that later.

#### `Finding.subjects` looked like the answer and wasn't

The obvious way to point a fix at a field is to reuse what the finding already reports. It
doesn't work: an edge-kind rule's subjects are only the edge id, even when the match reaches
into `edge.from.node`. `cache.single-instance`'s finding never names the cache node it is
actually about. A fix needs its own way to say where the fixable field lives _relative to
the match_.

The first draft answered that with a separate `target` classifier — `node | edge | fromNode
| toNode`, filled in by every rule. It collapsed into one concept instead of two: `field` is
a **path**, spelled exactly the way `EdgePredicate` already nests things in `match`. Bare
for the ordinary case, dotted (`from.replicas`) only when the value lives on one of an
edge's endpoints. Five of the six rules write a short string in that slot and one writes a
longer one; nobody learns a second vocabulary.

Reshaping `cache.single-instance`'s own `match` to avoid even that was considered and
rejected. It is edge-kind on purpose, so it cannot fire vacuously on a disconnected cache
with nothing behind it, and an `all` matcher's node-set and edge-set are independent —
nothing would still tie the qualifying cache to a real outgoing edge. Simplifying a schema
is not worth reintroducing a bug the rule was deliberately shaped to avoid.

#### The Tier 1b correction, which inverted the value source

The first proposal derived a timeout from the downstream service's **solved** p99. That is wrong, and
wrong in a way that only shows up if you check it against the conditions the rule fires
under: these two rules trigger on a _saturated_ downstream service, whose solved p99 is already inflated
by queueing delay. The derived timeout would have been "however slow it currently is while
broken" — a number that barely protects the caller at all, computed with great precision.

The value source is the downstream service's **declared** `capacity.serviceTimeMs.p99` instead — its
healthy service time, sitting on `context.components` with no solve needed. "Comfortably
exceed how long this call takes when nothing is wrong, then give up" is what a timeout is
for. The correction also bought something the phase hadn't scoped: with Tier 1b reading a
declared number, `resolveFix` has no re-solve loop anywhere in it, for either tier.

#### The UI had no pattern to copy, and that was the answer

There is no Dialog or modal pattern anywhere in this codebase — a fact that reads as a gap
until you notice `blast-radius.tsx` already solves the same problem. A fix preview is a
counterfactual question in exactly the sense a blast radius is: compute on click, hold it in
local state, never touch the store until confirmed. `fix-preview.tsx` follows that shape
rather than inventing one.

The preview shows in a `Dialog`, the first one in this codebase. The content of a fix outgrew a findings row that
expands in place: a sentence, two readings, two lists of findings and a real commit action. A preview is one
transient decision, not a workspace that somebody leaves open. This is not a precedent to use a modal elsewhere.

Two supporting pieces: `compareFindings()`, the findings-side counterpart to the
`compareSolves()` that already backed blast radius and design diff, and
`resolveFixForFinding()`, which lifts `resolveFix` from one subject to a whole finding —
deduping identical commands (two edges out of the same under-replicated cache resolve to the
same `setReplicas` twice) and batching distinct ones into a single undo entry.

Verified in the browser rather than only headlessly, per this project's own standard.
"The checkout that retries itself down" ships a starter design already tripping
`retry.without-timeout`; apply set both segments' timeout to 36ms — `storage.nosql`'s
declared p99 of 18 times the rule's margin of 2.0, which also confirms `downstream serviceServiceTime`
resolved the edge's `to` node and not its `from` — and the findings badge disappeared. The
badge is the part that matters: the preview agreeing with itself proves nothing.

A rule audit run alongside the scoping found one real defect the same day.
`sync.no-timeout-into-saturated` had no cross-reference to `solve.retry-storm` despite the
two co-firing on the most common real shape. Fixed with an explanatory sentence rather than
a blanket `supersededBy` — they name genuinely different mechanisms, and the first is real
even with zero retries declared.

927 tests. Phase 12 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

**Closed 2026-08-08.** The idea `docs/roadmaps/11-a-richer-registry.md` deferred, picked up the
same day: a Rule finding that can preview its own fix as a diff and apply it as a real
`Command` on confirm, rather than only printing a sentence about what to do.

Scoped narrower than "auto-fix every rule." Every `match` clause is an AND of independent
conditions, so flipping any one conjunct false clears the whole finding — and when that
conjunct is a static, declared field rather than solved state, the fix is provably correct
without ever calling `solve()` again. That line splits the 13 shipped rules into four
groups: 4 rules where the clearing value is computable directly from the rule's own
`match` with nothing authored (`spof.single-instance-store`, `cache.single-instance`,
`fanout.into-loaded-dependency`, `network.cross-zone-sync-call`); 2 more that still need no
re-solve loop but do need a value from somewhere since they gate on a field's absence, not
a threshold (`retry.without-timeout`, `sync.no-timeout-into-saturated`); 3 that gate purely
on solved state and need an actual capacity search, correctly left for a future phase
(`breaker.would-be-tripping`, `datastore.hot-partition`, `solve.retry-storm`); and one,
`service.blocked-not-busy`, whose real lever sits on a downstream node its own `match`
never names, so it isn't a search problem yet, it's a missing mechanism. Three more stay
prose-only indefinitely — `cache.on-write-path`, `ownership.crosses-into-datastore`,
`spof.replicas-share-deployment` — all structural, all genuinely ambiguous about which
topology change is "the" fix.

| Step                                                                         | State                 |
| ---------------------------------------------------------------------------- | --------------------- |
| 0. Fix-declaration schema and the Tier 1b value source confirmed at the gate | done                  |
| 1. Tier 1a — four rules, zero new authored data                              | done                  |
| 2. Tier 1b — two rules, the value-source decision applied                    | done                  |
| 3. The UI — preview, findings-diff, apply                                    | done                  |
| 4. Corpus and tests                                                          | done, folded into 1–3 |

Confirmed already, not assumed: the Command system has exactly the primitives this needs
(`setReplicas`, `setParam`, `patchEdge`) with nothing new to build at the mutation layer,
and `compareSolves()` already backs both `blast-radius.tsx` and `design-diff.tsx` for the
metrics half of a preview — though it diffs solver metrics only, not findings, so a fix
preview needs one small addition to also diff which findings clear.

A rule audit run alongside this scoping (2026-08-08) found one real defect fixed the same
day: `sync.no-timeout-into-saturated` had no cross-reference to `solve.retry-storm` despite
the two co-firing on the most common real shape (a sync edge, retries declared, no timeout,
into a saturated store) — fixed with an explanatory sentence rather than a blanket
`supersededBy`, since the two name genuinely different mechanisms (blocking propagation vs.
retry amplification) and the first is real even with zero retries declared.

The fix schema settled smaller than step 0 first drafted it: a separate `target` classifier
(`node | edge | fromNode | toNode`) every rule had to fill in collapsed into one concept —
`field` is a path spelled the way `EdgePredicate` already nests things (`from.replicas`),
so only `cache.single-instance` needs anything past a bare field name, and it reuses the
identical nesting its own `match` already wrote rather than a second vocabulary. Step 1
shipped all four Tier 1a rules on that schema — `src/design/fix.ts`'s `resolveFix` builds
the exact `Command` for each, proven by re-solving after applying it, not just by the
`Command` shape looking right. 919 tests, up from 906.

Step 2 shipped both Tier 1b rules on the value-source decision recorded above —
`resolveFix` reads a downstream service's DECLARED `serviceTimeMs` via `resolveCapacity`, the same pure
function every solved-state predicate's resolution already goes through, never `solve()`.
Proven against real registry numbers, not a mock: `compute.app_server`'s declared p99 (45)
producing a 90ms timeout, `storage.nosql`'s (18) producing 36ms, the second case built with
the downstream service actually saturated to confirm the fix reads the healthy declared number rather
than the elevated solved one sitting next to it in the same solve. Both tiers are now live
with no re-solve loop anywhere in `resolveFix`. 921 tests, up from 906.

Step 3 shipped the affordance itself: `compareFindings()`, the findings-side counterpart to
`compareSolves()`; `resolveFixForFinding()`, which lifts `resolveFix` from one subject to a
whole finding, deduped and batched into one undo entry; and `fix-preview.tsx`, which follows
`blast-radius.tsx`'s own non-committal preview shape rather than a new one — no Dialog
pattern exists anywhere in this codebase. Verified live in the browser against the
"checkout that retries itself down" scenario, whose starter design already trips
`retry.without-timeout`: preview computed the correct metrics and findings delta, and apply
issued a real `Command` that set both segments' timeout to 36ms — `storage.nosql`'s declared
p99 (18) × the rule's margin (2.0) — and cleared the finding for real, confirmed by the
findings badge disappearing rather than by the preview alone.
