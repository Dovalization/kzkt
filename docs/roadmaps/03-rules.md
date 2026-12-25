# Phase 3 — rules, and asking the board questions

**Goal:** ship six rules that say something the colours on the board did not already say,
and two ways to interrogate a design rather than wait for it to complain.

`docs/evidence/design-doc.md:351-353` is the whole brief, and it is one paragraph:

> **Advisory must not nag.** Severity-ranked, collapsed by default, plus explicit
> interrogation modes: _what breaks if this dies_, _where's my bottleneck at 10×_, _compare
> this to before I added the queue_. Ship six rules, not sixty.

Two halves, and they are the same idea from both ends. Rules push — the tool volunteers what
it noticed. Interrogation pulls — you ask a question and get an answer. A tool with only the
first is a linter, and a linter that fires on a design you are still drawing gets turned off.

Read `CLAUDE.md` first. Invariant 6 (every scene is always simulable) and invariant 7
(`accepts` ranks, never forbids) are the two this phase is most likely to be tempted to bend:
a rule is the thing those invariants deferred to, and the temptation is to let it start
blocking.

**Entry gate: passed.** Phase 2's closing check — _is the amplification legible, can you
see that the store is at 400% because the app server is trying three times_ — was answered
yes on 2026-08-01. That answer is load-bearing here. `docs/roadmaps/02-retries.md` said so at the
time: if the number were right but the story unreadable, **the rules engine would be papering
over a presentation failure.**

---

## Status

| Step                                            | State |
| ----------------------------------------------- | ----- |
| 0. Schema — the changes that get dearer later   | done  |
| 1. The trust boundary — rules load and validate | done  |
| 2. Leaf predicates                              | done  |
| 3. The matcher                                  | done  |
| 4. Ranking and supersession                     | done  |
| 5. The six rules                                | done  |
| 6. Where rules run                              | done  |
| 7. The findings surface                         | done  |
| 8. Interrogation — what breaks if this dies     | done  |
| 9. Interrogation — where's my bottleneck at 10× | done  |
| 10. Tests, and the false-positive guard         | done  |

---

## Decisions taken at the gate

| Question                                    | Decision                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Do all three interrogation modes land here? | **No.** _What breaks if this dies_ and _bottleneck at 10×_ do — they are one mechanism, a counterfactual solve, with two presets. _Compare this to before I added the queue_ needs `SceneDiff` and a history rail, which is a different machine; it gets its own entry on `ROADMAP.md`.                            |
| `Matcher.path`                              | **Removed**, on the same evidence-first basis as `Expr`. No candidate rule needs an unbounded walk, and reinstating stays additive — one arm.                                                                                                                                                                      |
| Endpoints, now that `path` is gone          | **`EdgePredicate` gains `from` and `to`.** The fixed node → edge → node shape at the one position every rule actually wants it, with no backtracking. Net schema change is smaller than `path` was.                                                                                                                |
| `Cmp`                                       | **Renamed `NumericPredicate`.** See step 0.                                                                                                                                                                                                                                                                        |
| Container predicates                        | **Implemented, deliberately unused.** Containers cannot be authored in the UI, so a rule declaring one fires on nothing — and a rule that matches nothing reads as coverage. Stated in the code rather than silently skipped.                                                                                      |
| Do rules fire at rest, or only under load?  | **Both, asked as three of each; landed as two and four.** A design that is structurally wrong should say so before the slider moves, and everything needing a number waits for one. The ratio shifted when the weakest static rule was cut and its replacement turned out to be a load rule — see the slate in §5. |
| Where the matcher runs                      | **Beside `solve()`, never inside it.** `solver/findings.ts:48-51` already drew this line in code.                                                                                                                                                                                                                  |
| Findings surface                            | **Collapsed section at the bottom of the existing `<aside>`,** expanding upward over the inspector and never over the board.                                                                                                                                                                                       |

---

## What already exists

More than in either previous milestone. Almost nothing here needs inventing — it needs
deciding and connecting.

- **The entire rule format is already in the schema and entirely dead.** `Rule`, `Matcher`,
  `Cmp`, `NodePredicate`, `EdgePredicate` at `src/engine/schema.ts:650-733` are complete Zod
  schemas that **nothing imports**. That is what makes step 0's renames free, and it is why
  they happen first
- **`Finding` is already the solver's output shape** (`schema.ts:950-956`), and seven
  `solve.*` findings ship through it. They are the reference for tone and for the
  `message` / `explain` split — one sentence, then the paragraph that teaches
- **`scripts/build-registry.ts:44-46` already walks `registry/rules/`.** Only its `validate`
  column is `null`, and its comment saying `Rule` has no schema is stale
- **A node kill needs no schema change at all.** `NodeState.status` already includes `"down"`
  (`schema.ts:911`) and `statusFor` already returns it at `replicas <= 0` (`solver/solve.ts:55`).
  The counterfactual is `{ ...node, replicas: 0 }` and a second `solve()`
- **`solve()` is pure**, so a counterfactual is a second call rather than a second engine
- **`solveKey()` exists and has no consumer outside tests.** The 10× sweep was expected to be
  its first. It was not, and the reasoning is in §9 — the plan wanted it, and it did not fit
- **Selection is already split by kind** and the renderer already takes both sets
  (`board.tsx:129-134`), so a finding that names subjects has somewhere to send them

### Seven defects to fix in flight

Small, all in the blast radius, all cheaper now than later.

1. **`registry/rules/` and `registry/scenarios/` are empty _and untracked by git_.** No
   `.gitkeep`, so `readdirSync` throws on a fresh clone and `pnpm build` fails for anyone who
   has never run this repo. This milestone fills `rules/`; `scenarios/` needs a tracked
   placeholder or a tolerant read, and leaving it is not an option once the other one works
2. **`Finding.subjects: string[]` does not say node or edge.** `solve.retry-storm` puts edge
   ids in it, `solve.did-not-converge` puts node ids. Nothing downstream can tell, so
   click-to-select cannot be built without guessing
3. **`FindingsStrip` keys on `finding.ruleId`** (`traffic-bar.tsx:129`) — correct only while
   one rule yields one finding. The component is replaced here anyway
4. **`indexById` hardcodes `registry/components:`** in its duplicate-id error
   (`lib/registry-validate.ts:53`), so a duplicate rule id would report the wrong directory
5. **`build-registry.ts:37-42`'s comment is stale.** It says neither `Rule` nor `Scenario` has
   a schema. `Rule` does
6. **`warn` severity is the only orphan colour.** `error` and `info` use theme tokens;
   `warn` uses raw `bg-amber-500/15 text-amber-600 dark:text-amber-400`, and `globals.css:16-18`
   says outright there is no light mode, so the `dark:` variant is dead. That same file's
   header defers status colours to "when there is a solver to drive them" — there is one now
7. **`Derivation.contributors` is documented "Clickable in the UI"** (`schema.ts:938`) and is
   not. The findings panel is the first thing outside the canvas ever to set the selection;
   wire both through it at once

---

## 0. Schema — the changes that get dearer later

Same reasoning as Phase 2's step 0 rename: every one of these is a find-and-replace today
and a corpus migration once six YAML files and a matcher reference them.

**Remove the `path` arm from `Matcher`** — the hand-written type and the `z.lazy` union both.
Record the reasoning in the comment the way `NumericValue` records `Expr`'s: it was declared
before there was a corpus, no candidate rule needs an unbounded walk, and what rules actually
want from it is endpoints. Reinstating is one arm.

**Add `from` and `to` to `EdgePredicate`**, both `NodePredicate.optional()`. `NodePredicate`
is declared above it, so this closes no cycle and needs no second `z.lazy`. This is the fixed
three-step path at the one position it is wanted, with no backtracking and no combinatorics:

```yaml
match:
  kind: edge
  where:
    edge:
      mode: sync
      hasTimeout: false
      to:
        node:
          utilisation: { gte: 1 }
```

**Rename `Cmp` → `NumericPredicate`.** Four call sites, no consumers. `Cmp` is an
abbreviation, and `code-style.md` allows those only where they are universal. The new name
says what it is, matches `NodePredicate` and `EdgePredicate` ten lines below — so "the
predicates are built out of predicates" reads true — and pairs with the existing
`NumericValue` alias at `schema.ts:52`: one marks a number, the other marks a test against one.

**Add a check requiring `NumericPredicate`'s object form to carry at least one of
`gt/gte/lt/lte/eq`.** An empty object is a vacuous conjunction that matches every number, so
`{ replicas: {} }` is a rule that fires on everything and looks deliberate. Per `CLAUDE.md`,
a rule the shape cannot express belongs on the schema as a check, where a contributor sees it
at build rather than in review.

**Widen `Finding.subjects` to `{ kind: "node" | "edge"; id: string }[]`.** Below the "Solver
output" divider, so it is a plain interface with no runtime cost and no Zod change. Touches
the seven findings in `solver/findings.ts` and the one `subjects.length` assertion in
`tests/simulation/solve.test.ts`.

**Export a named `Severity`** and use it in `Rule`, so the rank order in step 4 has somewhere
to be defined rather than being an inline enum indexed through `Rule["severity"]`.

**Done when:** `pnpm check` is green with the schema changed and nothing else, and
`tests/simulation/solver-parity.test.ts` has not moved a digit. — **Met.** 303 tests, parity literals
untouched.

Three notes from doing it.

`tests/simulation/solve.test.ts` needed no change after all. Its one assertion is
`subjects.length > 0`, which is true of both shapes — so the test that exists to check a
finding names something survived the reshaping without noticing it. Left as is.

**The typechecker caught every consumer but one.** `traffic-bar.tsx` called
`subjects.join(", ")`, which compiles against any array and would have rendered
`[object Object], [object Object]` in the findings tooltip. `Array.prototype.join` is one of
a handful of built-ins that swallow a type change silently, and no amount of `strict` helps.
Found by reading the call sites rather than by the build, which is the argument for doing
that before trusting a green typecheck on a widened type.

`tests/registry/rule-schema.test.ts` was not planned and is added, because these types are imported
by nothing: a wrong change to `Matcher` or `NumericPredicate` would have passed the entire
suite. It pins what the shape itself decides — the empty-comparison rejection, that a `path`
document now fails loudly rather than parsing into nothing, that `from`/`to` bottom out —
and leaves semantics to the matcher's own suite.

## 1. The trust boundary — rules load and validate

Components are data and so are rules, so rules get the same gate: one place they enter the
process, failing loudly and naming the file and the field.

- `lib/registry-validate.ts` gains `validateRule`. `indexById` is generalised off
  `ComponentDef` and its directory label parameterised
- `scripts/build-registry.ts` joins `rules` to the `validate` column, its stale comment goes,
  and `readDirectory` stops throwing on a directory that is not there
- `lib/registry.ts` gains `CLIENT_RULES`, loaded and re-validated exactly as `CLIENT_REGISTRY`
  is — the generated module stays untrusted input rather than a second source of truth

**`REGISTRY_VERSION` stays hashed over `COMPONENT_DOCUMENTS` only, and gains a comment saying
why.** It is `solveKey`'s input; rules run outside `solve()` and cannot change a number; and
folding them in would invalidate every cached solve because someone fixed a typo in a
`message`.

Broken-rule fixtures join `tests/fixtures/broken/` — a corpus that fails to load is not a
corpus, which is why the deliberately malformed ones live there and not in `registry/`.

**Done when:** a malformed rule fails `pnpm build` naming the file and the field, exactly as a
malformed component does, and a fresh clone builds. — **Met**, and both halves checked by hand
rather than inferred, because neither is reachable from the test suite. A fixture proves the
schema rejects a document; it does not prove the build is wired to the schema, and it says
nothing at all about a directory that is not there.

Dropping the empty-comparison fixture into `registry/rules/` and running `pnpm build:registry`:

```
registry build failed

registry/rules/_tmp-check.yaml
  match.where.node.replicas
    states no comparison — an empty object matches every number, which is a rule that always fires
```

And with `registry/rules/` and `registry/scenarios/` removed — which is exactly what a clone
sees, since git does not track empty directories — the build succeeds and emits a
byte-identical `registry.generated.ts`.

Two notes from doing it.

**The missing-directory fix is tolerance, not a `.gitkeep`.** A placeholder file would have
made the symptom go away while leaving the script asserting that a directory it does not
control must exist. A registry with no scenarios in it is a registry with no scenarios, not a
broken checkout — and `scenarios/` stays empty until Phase 4 either way.

**Rules load as an array, not a map.** Nothing looks a rule up by id; the matcher runs all of
them. They still go through `indexById` for the duplicate check, because `supersededBy` names
a rule by id and two rules sharing one makes suppression ambiguous rather than untidy. That
also gave `indexById` its `source` argument — it was hardcoded to `registry/components`, so a
duplicate rule id would have pointed a contributor at the wrong folder, and the message is the
whole value of that error.

`scenarios/` is left unvalidated on purpose. `Scenario` is a schema, but nothing loads one and
no file exists, so wiring it now would be wiring against nothing. It joins the `validate`
column in Phase 4.

## 2. Leaf predicates

`src/engine/rules/predicates.ts`. Pure. The registry arrives as an argument, the way
`SolveOptions.components` already does — `engine/` imports nothing from `lib/`.

`satisfies(value, predicate)` for `NumericPredicate`: a bare number means equality, and the
object form conjoins every key present.

Three things to write down in the code rather than leave to be discovered:

- **`fanout` is scalar in the predicate and per-class on the edge.** Match if _any_ class
  satisfies. There is one class today, so this is invisible until it is not
- **`hasRetry` and `hasTimeout` mean "declared for any class"**, unwrapping `byClass` the way
  `solver/findings.ts`'s `retryPoliciesOf` already does. `hasTimeout: false` is how a rule
  spells absence, which is why `none` is rarely needed
- **`inContainer` and `crossesContainer` are implemented and currently unreachable.** No rule
  declares them because nothing can author a container. Say so at the code, so the next reader
  does not conclude they were forgotten

**Done when:** each predicate field is exercised against a real scene, in both directions. —
**Met**, 22 tests. Built on the shipped registry rather than a stub `ComponentDef`, because two
of the decisions under test are about what the registry says and a stub would let both pass
while proving neither. `utilisation` comes from an actual `solve()`, so it is the number the
board would show.

Three decisions that were not in the plan, all of them about absence.

**A param resolves against its registry default, not off `node.params`.** This is invariant 3
arriving somewhere new. Params are sparse — absence means the default is in force, not that
there is no value — and the solver already resolves them through `affects`, while the
inspector already falls back to `spec.default` for display. A rule reading `node.params` raw
would be the only one of the three seeing something different, so a rule about a cache's hit
rate would go quiet on every cache nobody had touched. It has to see `0.85`, because that is
the hit rate.

**A text param resolves to nothing, even when set.** Invariant 10 keeps free text out of the
solver because that is where LLM plausibility would leak into the numbers. A finding is
deterministic output too, so the boundary is the same one, one layer out. Enum params are also
strings and match normally — _"partitioning strategy is `range`"_ is exactly the kind of claim
a rule should be able to make, and `storage.nosql` already documents that range partitioning
is how you get a hot shard.

**`hasTimeout` reads emptiness, not falsiness.** A timeout of `0` is still a timeout, and
reading it as absent would make the one rule about missing timeouts miss the tightest one
anybody could set. _(Reversed on 2026-12-25: the solver reads 0 or less as a caller that waits
forever, so the rules do too. MODEL.md §8 item 45.)_

Also, `satisfies(undefined, …)` is always false. That matters most for `utilisation`, which is
absent for a node the solver did not reach: "no number" has to read as _this rule has nothing
to say_ rather than as zero, or a rule fires on nodes that were never solved.

One extraction. Unwrapping a `byClass` field to ask about the field rather than about a class
is now its third occurrence — `retryPoliciesOf` in the solver was the first, `fanout` and
`timeoutMs` here are the second and third — so `declaredValues` moves to `by-class.ts`, which
is its honest home, and `retryPoliciesOf` is deleted in favour of it.

## 3. The matcher

`src/engine/rules/matcher.ts`.

```
evaluate(matcher, context) → { nodes: Set<string>; edges: Set<string> }
```

Set semantics, not per-subject predicate semantics: `all` intersects per kind, `any` unions,
`none` complements within the scene. Intersection is what makes the natural rule read
naturally — `all: [{node: {archetype: datastore}}, {node: {replicas: {eq: 1}}}]` — without a
subject having to be a node and an edge at once.

Iteration follows document order, so subject ordering is stable across runs. Findings ride the
same determinism contract `solve()` does; a rule that reorders its subjects between identical
inputs would break run history the same way an unseeded RNG would.

**The trap worth naming:** `all` of a node matcher and an edge matcher intersects to empty on
both kinds. It parses, it validates, and it never fires. The type system cannot catch it and
neither can a schema check — step 10's corpus test is the guard.

**Done when:** each combinator is pinned, including what `none` does to the kind it was not
given. — **Met**, 12 tests. The fixture's node and edge ids are deliberately anti-alphabetical,
so a result that came out sorted rather than in document order fails loudly instead of looking
right.

**`none` needed a notion of what a matcher is _about_, and it needed it badly.** Complementing
both kinds unconditionally is the obvious implementation and it is wrong: a node matcher's edge
set is empty, and the complement of empty is everything — so `none: { of: <a node matcher> }`
would have matched every edge in the scene. "No stateful node with one replica" would quietly
also have meant "every edge", on a rule whose text says nothing about edges at all. Fixed with
a structural `domainOf`, computed before the matcher is run against anything, so `none`
complements only the kinds its inner matcher addresses.

That is the second time this milestone that the honest answer was _absence is not the same as
emptiness_ — `hasTimeout` in step 2 was the first. Worth watching for a third.

**Every combinator is written as a filter over the scene, not as a set operation over the
arms.** Same answers, but the ordering then belongs to the document rather than to whichever
arm happened to run first, and `Finding.subjects` inherits it. A rule whose subjects reordered
between identical inputs would break run history the same way an unseeded RNG would. There is
a test asserting `all: [a, b]` and `all: [b, a]` agree, which is the cheap version of that
claim.

**One schema addition, not in the plan.** `all.of` and `any.of` are now `.min(1)`. An empty
`all` conjoins over nothing and matches everything; an empty `any` matches nothing. Same class
of mistake as the empty `NumericPredicate`, same treatment — rejected at build, where a
contributor sees it.

## 4. Ranking and supersession

`src/engine/rules/evaluate.ts`. **One `Finding` per rule, with its subjects listed** — not one
finding per matched subject. That keeps `supersededBy`'s rule-level semantics honest, keeps
the collapsed summary able to say "3 nodes" instead of repeating one message three times, and
means a rule id remains a usable key.

- **Ranking** is severity descending, then subject count descending, then `ruleId`. A total
  order, no clock, no locale-sensitive comparison
- **`supersededBy` is single-pass, not transitive.** It asks whether the other rule _fired_,
  which is the schema's own wording, so the set is computed once rather than as a fixed point
- **It resolves against the merged list**, so a registry rule can be superseded by a `solve.*`
  finding. That is not incidental: `retry.without-timeout` yielding to `solve.retry-storm` is
  the shipped demonstration. When the storm is actually happening, the storm is the headline
  and the configuration note is noise

**Done when:** ranking is total, suppression fires on what matched, and both lists reach one
surface through one comparator. — **Met**, 17 tests.

**The plan's own reasoning about `supersededBy` was wrong, and writing the test found it.**
The draft above claimed single-pass _avoids_ the cycle problem that a fixed point would have.
It does not. Single-pass buys termination and nothing else: two rules each saying "the other
one covers it" suppress each other under either scheme, and the problem they were both written
to report goes unreported. Nothing appears and nothing complains — the failure `code-style.md`
names as the harder one to notice.

So the guard moved to where rules enter the process. `checkSupersession` runs in
`loadRuleRegistry` and rejects any cycle, direct or through a chain, for the same reason
duplicate ids are rejected there: it needs every rule at once, so it cannot live on the schema.
A `supersededBy` naming something that is not a rule is deliberately **not** an error — it may
legitimately be a solver finding, and unlike a cycle it fails safe, since the suppression
simply never happens and the finding still appears. Guard the silent failure, not the loud one.

That check had a bug of exactly the kind it exists to catch, and the test caught it: seeding
the visited set with the starting rule blocks the one edge that closes the cycle, so every
cycle read as acyclic and the check passed everything. A guard that silently never fires is
worse than no guard. `next === target` is now tested before the visited guard, and the guard
bounds the walk rather than deciding it.

**`Finding` gained a `title`.** Mapping `Rule` → `Finding` surfaced that `Rule.title` had
nowhere to go — a declared field about to be silently dropped, which is the pattern this
milestone keeps finding. Rather than widen `Finding` again at step 7, it happens here and the
seven solver findings get titles too. Three levels of detail now exist on both sides: `title`
names it in a few words for a collapsed row, `message` is the specific claim, `explain` is the
paragraph that teaches.

**One assertion worth keeping for its own sake:** a merely saturated design produces _no_
solver findings at all. At 8× the store is well past capacity and `solveFindings` says nothing,
because that a design is bad is not a fact about the solve — the iteration went fine. It is the
rules/solver boundary in a single line, and it is the clearest argument that rules were the
missing half rather than a nicety.

## 5. The six rules

`registry/rules/*.yaml`. `explain` should teach, not scold — the same anti-fortune-cookie
principle as `doesNot` on components, and the same reason the derivation panel shows the
equation instead of the answer.

**Static — fire before the slider moves**

| id                           | severity | matches                                                                              |
| ---------------------------- | -------- | ------------------------------------------------------------------------------------ |
| `spof.single-instance-store` | warn     | node: archetype in `datastore` / `cache` / `queue` / `stream`, `replicas: { eq: 1 }` |
| `retry.without-timeout`      | error    | edge: `hasRetry: true`, `hasTimeout: false`; supersededBy `solve.retry-storm`        |

**Under load — need a solve**

| id                               | severity | matches                                                                   |
| -------------------------------- | -------- | ------------------------------------------------------------------------- |
| `sync.no-timeout-into-saturated` | error    | edge: `mode: sync`, `hasTimeout: false`, `to` node `status: saturated`    |
| `service.blocked-not-busy`       | warn     | node: archetype `service`, `status: queueing`, `utilisation: { lt: 0.5 }` |
| `datastore.hot-partition`        | warn     | node: archetype `datastore`, `hottestShardUtilisation: { gte: 1 }`        |
| `fanout.into-loaded-dependency`  | warn     | edge: `fanout: { gt: 1 }`, `to` node `utilisation: { gte: 0.8 }`          |

### The slate was tested against its own closing check, before it was written

The check at the end of this milestone asks whether a finding says anything the board did not
already say. Applying it to the draft six ahead of authoring them changed two.

**`client.direct-to-datastore` is cut.** The board draws the edge; the user drew it on purpose.
The rule amounts to noticing what someone did deliberately, and its only real content was the
teaching in `explain` — onboarding value, not reasoning value. Replaced by
`service.blocked-not-busy`, which is Phase 1's own hard case: twenty replicas at 27%
utilisation, comfortable by every measure except that every worker is blocked on a saturated
store. The board shows amber next to a low percentage, which reads as a contradiction; this is
the rule that resolves it.

**`datastore.hot-partition` was written against a proxy**, and `code-style.md:1276` forbids
exactly that: _write rules against the thing, not a proxy… the tell is that the fixed version
trips the rule as loudly as the broken one._ The draft matched `keySkew ≥ 0.3` together with
`utilisation ≥ 0.7` — but fix the skew by adding shards and both are still true. The thing
itself is `hottestShardUtilisation`, which the solver has computed since Phase 1.

**Both fixes needed the same schema change**, and the cause is worth recording rather than the
symptom. `NodeState` reports `status`, `queueDepth`, `latencyMs`, `errorRate` and
`hottestShardUtilisation`; `NodePredicate` exposed exactly one of them, `utilisation`. The rule
language could see less than the user could. All six now cross over, and `NodeState.status` is
typed from the same `NodeStatus` enum the predicate matches on, so a seventh status cannot
become reportable by the solver and unmatchable by every rule.

`status` is the one that is not a number and it earns its place alone: _queueing at 27%_ has no
numeric threshold, because the number in question is low.

### Why the SPOF rule is about stores and not about replicas

The obvious rule — _any node with one replica_ — was drafted and cut. **Every node this app
creates starts at `replicas: 1`**: the seed client (`new-scene.ts:36`) and every insertion
(`board.tsx:180`). That rule would fire on every node the moment it was placed.

It would not be a false positive. One replica _is_ a single point of failure. It would be
worse: a true finding that fires on everything, and therefore carries no information. A tool
that greets each new node with a warning is a tool whose warnings get ignored, and by then
the ones that matter are ignored with them.

Narrowing to stateful archetypes is the version with content. A stateless `service` at one
replica is a number someone can change on the node face in one click, and often a deliberate
choice for something small. A `datastore` at one replica is a data-loss story that adding
replicas later does not retroactively fix. The rule says the second thing and stays quiet
about the first.

Left unfixed and worth its own look: `replicas: 1` is arguably the wrong insertion default for
a datastore. Changing it is a product decision about what a freshly-dropped node claims to be,
not a rule, and it does not belong in this milestone.

### Why no rule uses `carries`

The natural sixth rule is `cache.on-write-path` — an edge carrying a write class into a
`cache`, which is where the corpus's own best line lives: _"Does NOT help writes — every write
still reaches the datastore behind it."_

It cannot ship. **The default workload declares exactly one traffic class, `"default"`**
(`engine/workload.ts:60`), and nothing in the UI can add a second. A rule keyed on class names
would match nothing in every scene anyone can currently build, and `code-style.md:1268` is
blunt about what that is worth: _a rule that matches nothing is worse than no rule — it reads
as coverage._

Deferred for that reason and recorded here, so that whoever makes workload classes authorable
knows there is a rule waiting for them.

### Done when, and two things the model does not do

**Done when:** every rule fires on a scene built to trip it and stays silent on the same scene
repaired. — **Met**, 23 tests. The repair is a real fix in each case — scale the store, set a
timeout, remove the fan-out — rather than a differently-shaped scene, because a rule that
survives the fix is the failure `code-style.md` names.

Also asserted: a freshly seeded scene produces **nothing**. The first thing anyone sees is one
client on an empty board, and a tool that greets that with findings is a tool whose findings
get ignored.

**`hottestShardUtilisation` is algebraically identical to `utilisation`.** Not approximately —
exactly. `utilisation = offered ÷ effectiveRps` where `effectiveRps = nominalRps ÷ (shards ×
hottestShardShare)`, and `hottestShardUtilisation = offered × hottestShardShare × shards ÷
nominalRps`. The same expression twice. So the field carries no information the other does not,
and matching it would have been matching `utilisation` under a name that implied otherwise —
which is worse than the proxy it was meant to replace, because it reads as precision.

`datastore.hot-partition` therefore matches `keySkew` together with `utilisation` after all,
which is not a proxy on inspection: adding shards raises `hottestShardShare` toward `keySkew`
and drops `utilisation`, so the rule does stop firing when the design is repaired. The earlier
reasoning that condemned it was wrong. What the widening genuinely bought was `status`, and
`service.blocked-not-busy` still could not be written without it.

**`keySkew` does not defeat scaling in this model, though the docs say it does.** `capacity.ts`
calls it _"the parameter that makes 'just add replicas' visibly fail to fix a hot key"_, and
`nosql-store.yaml` promises _"Does NOT get faster by adding replicas when one partition is
hot."_ Neither is true as implemented: `effectiveRps` scales linearly with `replicas` at any
skew, so a skewed store at 140% drops to 47% on three replicas. Adding _shards_ does behave as
advertised — a hot key stays on one shard, so splitting further shrinks every shard while the
hot one keeps its share.

The rule's copy is written to what the model does, not to what the `doesNot` line claims. Left
as a finding rather than fixed here: making replicas ineffective under skew is a solver change,
it moves numbers, and this milestone's identity constraint says no number moves.

## 6. Where rules run

`evaluateRules(scene, solution, rules, components)` is pure and lives in `engine/rules/`. It is
called in a `useMemo` beside `solve()`, and one provider merges and ranks both lists through
the comparator from step 4.

**`SolveResult.findings` stays solver-only.** The boundary is already drawn in code and it is
the right one: findings about the solve are facts about an iteration, findings from rules are
claims about a design. Merging them inside `solve()` would make the engine registry-aware in a
second way and put a contributor's YAML inside the function whose purity everything else rests
on.

**Done when:** `SolveResult.findings` is unchanged in content, and every consumer reads the
merged list instead. — **Met**, and checked in the browser rather than only in the suite. At 8×
on the chain the strip carries three findings, ranked: two errors then a warning, against a
store at 133% and an app server at 89%. No console errors.

**A provider of its own, not a wider `SolutionProvider`.** The engine keeps rules and the
solver as separate mechanisms; the chrome mirrors that rather than flattening it. `FindingsProvider`
nests inside `SolutionProvider`, which is the dependency direction made structural — rules read
the solution and can never feed it.

**The style checker caught the first attempt, and it was right to.** `FindingsProvider` needs
the whole scene, so it selected `state.scene` and tripped ST001 — whose one exemption,
`WHOLE_SCENE_SUBSCRIBERS`, currently names `solution-provider.tsx` alone. Adding a second entry
would have been the easy fix and the wrong one: `code-style.md` is explicit that the escape
hatch is where a rule quietly stops meaning what it says, and it has the scar to prove it.

So `SolutionProvider` now hands out the scene it solved alongside the answer, and
`FindingsProvider` subscribes to nothing. The exemption list stays at one entry, and the
pairing gets stronger rather than merely quieter: anything reading a solution has to reason
about the scene it came from — `Derivation.contributors` names edge ids, `Finding.subjects`
names node and edge ids — and handing both out together means no reader can pair a fresh scene
with a stale answer.

**One behaviour worth recording as correct rather than missing.** At 8× the store is saturated
and `retry.without-timeout` is still on screen, which looks like the `supersededBy` link not
working. It is working: `solve.retry-storm` needs amplification past 1.5, and three attempts
against a 25% shed rate give `(1 − p³)/(1 − p) ≈ 1.31`. A mild overload with retries on it is
not a storm, and the configuration note is the right thing to be showing.

## 7. The findings surface

`src/components/canvas/findings-panel.tsx`, pinned to the bottom of the `<aside>` in
`workspace.tsx`. Collapsed to one line by default — `▲ 3 issues · 1 error` — expanding upward
over the inspector.

Never over the board. The inspector is a sidebar rather than a modal because you cannot
occlude the system while someone pokes it, and a findings panel that covers the graph it is
describing fails the same test for the same reason.

- Hand-rolled collapse, consistent with a codebase whose only shadcn primitive is `button.tsx`.
  `insertion-menu.tsx` is the local precedent for escape and outside-pointer dismissal
- A row is severity, message, subject count. Expanding a row shows `explain`. Clicking a row
  sets the selection, partitioned by the subject kind step 0 added — which drives the
  inspector, so the two panels compose instead of competing for the same 320px
- Promote `warn` to a `--warning` token in `globals.css`, mirroring `STATUS_COLOUR.queueing`,
  and drop the dead `dark:` variant. That file's own header deferred status colours until
  there was a solver to drive them; there is one
- Delete `FindingsStrip` from `traffic-bar.tsx`, and make `Derivation.contributors` clickable
  while the first non-canvas selection source is being built

**Done when:** a design with a real problem shows a ranked finding, collapsed, and clicking it
selects what it names. — **Met**, checked at the canvas. At 8× the sidebar reads
`● 3 findings · 2 errors · 1 warning · Show`, and opening it lists them ranked: two red rows,
then the amber one, each with its title, its message and `1 edge`.

**One click does both, and that turned out to be the right call rather than a compromise.**
Clicking a row opens its `explain` _and_ selects its subjects — so choosing "Waiting
indefinitely on something saturated" put the `api → db` edge under the inspector directly
above, showing mode `sync`, fan-out 3, attempts 1, timeout `none`. The finding says what is
wrong; the panel above it shows the fields that make it wrong; the board highlights the edge.
Three surfaces, one gesture, no hunting for a secondary control.

That is what "the two panels compose" was supposed to buy, and it is the first time the
inspector has been driven by anything other than the canvas.

**`Derivation.contributors` is clickable at last.** `schema.ts` has described them as
"Clickable in the UI" since the first solver and nothing delivered it; the findings panel made
selecting-from-the-sidebar an ordinary thing to do, so the last few lines were free. Clicking
`default · 48,000 rps · 100%` on the store's derivation jumps to the edge that produced it —
following a number back to its cause, which is the difference between a derivation you read
and one you can argue with.

**The style checker caught the file's shape**, RC008: props interfaces come before the
component, subcomponents after. `traffic-bar.tsx` already did it that way and the new file
did not.

One observation, not fixed: **the selected-edge highlight is subtle.** The renderer swaps an
edge to `PALETTE.nodeSelected`, which against the existing flow-dash blue is a small step —
selecting an edge from the panel is unmistakable in the inspector and easy to miss on the
board. Pre-existing Phase 1 treatment rather than anything this step introduced, and worth a
look now that selection has a second source driving it.

## 8. Interrogation — what breaks if this dies

`src/engine/counterfactual.ts`. Pure.

```
withNodeDown(scene, nodeId)          → Scene         // replicas: 0
compareSystems(before, after)        → SystemDelta   // p99, errorRate, availability, totalRps
                                                     // plus per-node status transitions
```

No schema change: `statusFor` already returns `"down"` at `replicas <= 0`, so killing a node is
expressible in the model as it stands. Solve twice, diff the results, name what changed.

**This is a counterfactual, never a `Command`.** It must not touch the scene, the history or
the content hash. The obvious wrong move is to apply it so you can see it — which would put a
node kill in the undo stack and change the design's identity to ask a question about it.

**Carried forward rather than buried:** `docs/evidence/design-doc.md:492` and `:530` still list the
other project's `Chaos` tab as unexamined, and it sits directly in front of this mode. Watch it
before deciding how far this goes.

**Done when:** killing a node answers with what changed, and the scene is provably untouched —
same content hash before and after. — **Met**, 8 tests, and the untouched half is asserted
through `hashScene` rather than object equality: that hash is what a design's identity _is_.

Killing the store on the seed chain now reads:

```
IF THIS DIES
p99      −4 ms
errors   +60.0%
TAKES WITH IT
Client       +99.9% errors
App Server   +99.9% errors
```

### The bug that had been waiting for a caller

**A node the solver reported as `down` was serving 100% of its load.**
`Capacity.effectiveRps` is `0` in two situations that mean opposite things — a client, which
declares no `rpsPerReplica` and is a traffic source, and a node scaled to zero replicas, which
is dead. `servedFrom`'s guard was `effectiveRps > 0`, which read both as "no ceiling" and
served everything through.

Nothing caught it because nothing had ever produced a dead node. `statusFor` has returned
`down` since Phase 1 with no caller, so the branch and the rest of the model had never been
in the same room. **A declared-and-never-driven branch agreeing with the model turns out to be
a coincidence** — this is the fourth thing this milestone has found sitting behind that
pattern, after `Rule`, `Derivation.contributors` and `Rule.title`.

Fixed by discriminating on `resolved.rpsPerReplica`, exactly as `statusFor` already does:
whether a thing has a throughput limit at all is a property of the component, not of how many
copies are running. `tests/simulation/solver-parity.test.ts` did not move a digit — the only behaviour
that changes is a case that was previously incoherent.

### The answer is in errors, not in status

The design above said "per-node status transitions", and that would have shipped an empty
answer for the case the feature exists to explain. **A hard-down dependency fails fast.** Its
latency collapses to its own service time, so callers are never blocked, their occupancy never
rises, and `status` — driven by utilisation and in-flight work — does not move at all. The app
server stays `Healthy` while losing 99.9% of its requests.

So `NodeImpact` reports `errorRate` always and `status` only when there is one to report. The
same property shows up in the headline: **killing the store makes p99 go _down_ by 4 ms**,
which is correct, initially startling, and precisely the kind of thing a tool for reasoning
about systems should be willing to say.

### Two things the browser found

`system.totalRps` is the rate _entering_ the graph, so it never moves under a node kill — the
panel showed a permanent `served +0 rps`, which reads as a number that failed to update rather
than one that correctly did not. Now rendered only when it moved; the field stays on
`SolveComparison` because the traffic sweep does move it.

And nodes are unlabelled until someone renames one, so "takes with it" was naming an id prefix:
`4badaa52 · +99.9% errors`. It falls back to the registry's component name now — `Client`,
`App Server` — which is what is written on the board.

**Carried forward, still unresolved:** the other project's `Chaos` tab remains unexamined
(`docs/evidence/design-doc.md:492`, `:530`), and it sits directly in front of this mode.

## 9. Interrogation — where's my bottleneck at 10×

Sweep `trafficFactor` over a fixed ladder inside the slider's own 0–16 range, and report per
node the first factor at which it stops being `healthy`. N pure solves, on demand rather than
per frame, memoised on `solveKey` — which finally gets a consumer outside a test.

**Done when:** the answer is an ordering — _"the store goes first, at 2×; the app server
follows at 6×"_ — and not a second copy of the utilisation column sorted differently. —
**Met**, 10 tests, and checked at the canvas:

```
WHERE IT GIVES WAY
NoSQL Store starts queueing    67% · 4×
App Server starts queueing     44% · 4×
```

**It lives in the inspector's empty state.** "Nothing selected" had always been a dead end, and
a selection-driven inspector with no selection is exactly where a question about the _whole_
design belongs. Select a node and you get that node; select nothing and you get the design.

Later, the sweep left the inspector's empty state for the traffic control, where the slider already draws
the axis that the sweep answers on.

**The ladder is not powers of two**, and the reason is the acceptance criterion. Doubling makes
every answer a factor-of-two interval, and "somewhere between 2× and 4×" is not an ordering.
`[1, 1.5, 2, 3, 4, 6, 8, 12, 16]` — nine rungs, all solved, and only a solved rung is ever
reported. Interpolating "3.4×" from solves at 3 and 4 would claim a precision this model does
not have.

**It reports the first strain, not the first failure** — `queueing` rather than `saturated`. A
node crosses `QUEUEING_UTILISATION` well before it crosses 100%, and the earlier signal leaves
room to act where the later one is a report on a decision already made.

### Ties are the ordinary case, and scene order got them backwards

The browser found this immediately. On the seed chain the store and the app server give way on
the **same rung**, because that is what backpressure does: the store fills, its latency rises,
and the caller's concurrency runs out behind it. Ordered by position in the document the app
server came first — which reads as _"the app server is the bottleneck"_ when it is the symptom.

Ties now break on utilisation, fullest first, and the panel shows the percentage so the tie is
legible rather than merely resolved: `67% · 4×` against `44% · 4×` says which one is full and
which is waiting.

### `solveKey` did not earn its consumer

The plan wanted the sweep memoised on `solveKey`, "which finally gets a consumer outside a
test". It does not, and that was a goal in search of a justification. `useMemo` keyed on the
provider's already-memoised input gives exactly the same caching by reference; `solveKey` is a
content hash, for a cache that has to survive a change of object identity, and nothing here
does. Using it to retire a TODO would be the API equivalent of a rule that matches nothing.

What the sweep does need is narrower, and it is a correctness point as much as a cost one:
**`trafficFactor` is deliberately not a dependency.** The sweep supplies its own ladder, so its
answer does not depend on where the slider is — and including it would re-run nine solves per
frame of a slider drag to produce an identical result.

Once asked it stays live, which was worth having: scaling the store from 3 replicas to 12 drops
it off the list entirely, in place, while you watch.

## 10. Tests, and the false-positive guard

`tests/matcher.test.ts`, `tests/rules.test.ts`, `tests/counterfactual.test.ts`, and a corpus
test that asserts, for **every** rule shipped:

- it fires on a fixture built to trip it, and
- it stays silent on a fixture built not to.

The second half is the point, and it is the lesson this repo already learned building its own
declarative checker. `code-style.md:1276` — write rules against the thing, not a proxy, and
_the tell is that the fixed version trips the rule as loudly as the broken one._
`code-style.md:1293` — _a false positive is not the smaller failure. A rule that fires on
correct code gets worked around — renamed, restructured, or disabled — and takes the checker's
credibility with it._ And `:1291` — a rule that stops firing is the harder failure to notice,
which is why the silent half is asserted rather than assumed.

**Done when:** every shipped rule is asserted in both directions, and nothing exported by this
milestone is untested. — **Met.** 408 tests, up from 292 at the start of the phase.

| Suite             | Tests |
| ----------------- | ----- |
| `rule-schema`     | 12    |
| `rule-predicates` | 27    |
| `rule-matcher`    | 12    |
| `rule-evaluate`   | 17    |
| `rule-corpus`     | 24    |
| `counterfactual`  | 8     |
| `traffic-sweep`   | 10    |

Named per subject rather than the `matcher.test.ts` / `rules.test.ts` this section first
guessed at, so the prefix groups them and nothing collides with the solver's own suites.

### The guard needed a guard

Most of this landed alongside its own step, so the work here was auditing rather than writing —
and the audit found the false-positive guard was enforced **by convention**. It was a hand-
written `describe` per rule, which means a seventh rule added without one ships untested while
the file still reads as complete. That is precisely the defect the rules themselves are written
to avoid: it looked like coverage.

It is a table now, checked against `loadRuleRegistry()`. Verified by dropping a seventh rule
into `registry/rules/` and watching the suite fail on both `ships six rules, not sixty` and
`tests every rule it ships` — because `eslint.config.ts` is right that a fence nobody has seen
bite is a comment.

Each case also names its repair — _"bound the wait with a timeout"_, _"batch the calls away"_ —
so the generated test reads `goes quiet once you give the downstream service room`. A reader can check that
the repair is a real fix rather than a differently-shaped scene that happens not to match, which
is the only thing separating this guard from a second way of asserting the rule fires.

The discriminations that are **not** repairs are kept separate and hand-written: a
single-replica stateless service, an evenly distributed store at the same load, a service that
is simply busy rather than blocked. Those are where each rule stops being another way of saying
"something is busy", and they do not fit a generated pair.

### What is not tested, deliberately

**No component tests.** There are none anywhere in this repo and this milestone did not start
the practice; the four new UI surfaces were checked in the browser instead, which is where the
last three milestones found the bugs the suite missed — and did again here, twice.

**`solve.oscillates` and `solve.still-settling` still have no direct assertion**, carried over
from Phase 2. Both need a scene where damping engages, and this record records that none of
Phase 2's fixtures ever did. Constructing one is real work and it is Phase 2's debt, not
this one's. Recorded rather than quietly skipped.

Five exported symbols are unreferenced by any test — `BreakingPoint`, `MatchSet`, `NodeImpact`,
`RuleContext`, `SolveComparison`. All five are types, which erase at build and are exercised
through the functions that return them. Every exported **function** in `engine/rules/` and
`engine/counterfactual.ts` is covered.

---

## The identity constraint

**No number moves.** `solve()` is untouched except for the shape of `Finding.subjects`, so
`tests/simulation/solver-parity.test.ts` stays green to six decimal places with its literals unchanged.

Rules read the solution and never feed it. That is the same boundary invariant 10 draws around
the language layer, applied one layer down: a rule can say a datastore is a single point of
failure, and it cannot make it slower.

Two consequences worth being explicit about:

- **A rule never gates.** Invariant 6 — every scene is always simulable. A finding lowers
  confidence, never availability, and there is no state in which the board refuses to run
  because a rule fired
- **A rule never blocks a connection.** Invariant 7 — `accepts` ranks rather than forbids
  precisely so that a questionable topology becomes a Rule finding instead of a hard stop

**And that second promise is currently unkept.** `docs/reference/SCHEMA.md` makes it in as many words: _let
someone wire a cache to a load balancer, then have a Rule say it's odd._ No rule in this corpus
does. The one candidate, `client.direct-to-datastore`, was cut for saying nothing the board did
not already show — which was the right call on its own terms and leaves the promise
outstanding. Recorded rather than fixed with a weak rule, because shipping one to close a
documentation gap is how a corpus gets its first passenger. The honest reading is that
invariant 7 is a constraint on the _insertion menu_, which holds, and that the Rule half of it
is waiting for a topology worth objecting to — most likely a container-shaped one, which is
blocked on container authoring.

## Constraints that are not negotiable

- **`engine/` imports nothing** from `app`, `components`, `render`, `store` or `lib`. The
  registry arrives as an argument, as it already does for `solve()`
- **`evaluateRules` is pure.** Same inputs, same findings, same order
- **Rules are data, not code.** The matcher is deliberately weak; if a check cannot be
  expressed in it, that is evidence of a missing derived metric in the solver, not of a
  missing expression language. This is the first phase to apply real pressure to the `Expr`
  decision — expect the pull, and re-ask only when a real rule cannot be written, not on a
  schedule
- **The LLM layer touches none of this.** It explains and grades; findings are computed

## Explicitly out of scope

- **_Compare this to before I added the queue._** Needs `SceneDiff` implemented and a history
  rail to pick a point from. The substrate is there — `sceneAt()` already reconstructs the
  scene at any cursor, `SceneDiff` is fully typed with a solved `impact` block — but it is a
  different mechanism from a counterfactual and it gets its own entry
- **Container authoring**, and therefore every container-shaped rule
- **Multi-class workloads**, and therefore `cache.on-write-path`
- **Circuit breakers, retry budgets, fallbacks** — Phase 5, unchanged
- **Scenarios, beats, grading** — Phase 4, unchanged
- **Hedging findings by confidence tier.** `docs/reference/SCHEMA.md` floats down-weighting a finding
  whose capacity number is only an `estimate`. Real, and not now

## The check at the end — ANSWERED YES, 2026-08-02

Build a design with a genuine structural problem and read the findings.

The question is not whether they are correct. It is whether any of them says something the
board did not already say. If the rules only restate what the colours showed — the red node is
saturated, the amber one is queueing — then they are decoration, and six is five too many.

A different question from Phase 1's and Phase 2's, and the same shape: written down
before the work starts, kept out of the hands of the person doing it, answered separately at
the end.

**Answered by Guilherme, at the canvas: it's legible.** Phase 3 is closed.

Kept short on purpose, as its two predecessors were. The value of this gate is that it was
asked as a real question before the answer was assumed — and this time the question had teeth,
because applying it to the rule slate _before_ authoring cut one rule and rewrote another.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 3 — Rules, and asking the board questions

The rule format had been written in Phase 0 and never touched since. `Rule`, `Matcher`,
`NodePredicate`, `EdgePredicate` — complete Zod schemas, ~80 lines, imported by nothing.
`registry/rules/` was an empty folder the build script already walked. So this phase was
mostly not invention. It was deciding what the format meant, connecting it, and discovering
what a design goes wrong about when nobody has run it.

#### The pattern the whole phase kept finding

Five things had been declared and never driven, and every one of them was wrong in a way
nothing could have noticed.

`Rule.title` had nowhere to go — `Finding` carried `message` and `explain` and no title, so
mapping one to the other would have dropped a field silently. `Derivation.contributors` had
carried the comment "Clickable in the UI" since the first solver and was not clickable.
`Matcher.path` was an arm no rule wanted, removed on the same evidence-first basis as `Expr`
and replaced by `from`/`to` on `EdgePredicate` — which is the fixed three-step shape every
candidate rule actually wanted, at the one position it wanted it.

The worst was `statusFor`'s `down` branch. It has returned `down` for a node with capacity
and no replicas since Phase 1, and nothing had ever produced such a node — so when the
counterfactual finally did, it turned out **a node the solver reported as dead was serving
100% of its load**. `Capacity.effectiveRps` is `0` both for a client, which declares no
`rpsPerReplica` and is a traffic source, and for a node scaled to zero replicas, which is
dead; `servedFrom`'s guard was `effectiveRps > 0` and read both as "no ceiling". A
declared-and-never-driven branch agreeing with the rest of the model turns out to be a
coincidence. `tests/simulation/solver-parity.test.ts` did not move a digit when it was fixed — the only
behaviour that changed had never been coherent.

#### Absence is not emptiness

Three times, in three different files, the honest answer was the same distinction.

`hasTimeout` reads emptiness rather than falsiness, because a timeout of `0` is still a
timeout and reading it as absent would make the one rule about missing timeouts miss the
tightest one anybody could set. `none` needed a structural notion of which side of the graph
its inner matcher was _about_ — a node matcher's edge set is empty, and the complement of
empty is everything, so `none: { of: <a node matcher> }` would have matched every edge in the
scene. And `checkSupersession` shipped with a walk that seeded its visited set with the
starting rule, which blocks the one edge that closes a cycle: every cycle read as acyclic and
the check passed everything. A guard that silently never fires is worse than no guard.

#### The plan was wrong twice, and writing the test is what found it

This record claimed single-pass `supersededBy` _avoids_ the cycle problem a fixed point would
have. It does not — two rules each saying "the other one covers it" suppress each other under
either scheme, and the problem they were both written to report goes unreported. Single-pass
buys termination and nothing else. The guard moved to where rules enter the process, for the
same reason duplicate ids are rejected there: it needs every rule at once, so it cannot live on
the schema.

And the blast radius was designed around "per-node status transitions", which would have
shipped an empty answer for the case the feature exists to explain. **A hard-down dependency
fails fast.** Its latency collapses to its own service time, so callers are never blocked,
their occupancy never rises, and `status` does not move at all — the app server sits at
`Healthy` while losing 99.9% of its requests. The same property shows up in the headline:
killing the store makes p99 go _down_ by 4ms, which is correct and worth being willing to say.

#### Six rules, tested against their own closing question before they were written

The milestone's closing check asks whether a finding says anything the board did not already
say. Applying it to the draft slate _before_ authoring changed two of the six.

`client.direct-to-datastore` was cut: the board draws the edge and the user drew it on purpose,
so the rule amounted to noticing a deliberate decision. Its replacement is Phase 1's own
hard case — twenty replicas at 27% utilisation with every worker blocked on a saturated store,
where the board shows amber beside a low number and reads as a contradiction.

`datastore.hot-partition` was written against a proxy, which `code-style.md` forbids by name.
Fixing that needed `NodePredicate` widened, because it exposed exactly one of the six numbers
`NodeState` reports: the rule language could see less than the user could. That widening is
what made the replacement rule possible at all — `status` is not a number, and _queueing at
27%_ has no numeric threshold because the number in question is low.

The proxy diagnosis then turned out to be wrong in an interesting way. `hottestShardUtilisation`
is not independent information — it is _algebraically identical_ to `utilisation`, the same
expression written twice. Matching it would have been matching `utilisation` under a name that
implied otherwise, which is worse than the proxy it was meant to replace because it reads as
precision. The rule matches `keySkew` with `utilisation` after all, and on inspection that is
not a proxy: adding shards drops `utilisation`, so it does stop firing when the design is
repaired.

#### Two things about the model, recorded rather than fixed

`hottestShardUtilisation` duplicates `utilisation` exactly, and has since Phase 1.

And **`keySkew` does not defeat scaling**, though `capacity.ts` calls it "the parameter that
makes 'just add replicas' visibly fail to fix a hot key" and `nosql-store.yaml` promises the
same in its `doesNot`. Neither holds: `effectiveRps` scales linearly with `replicas` at any
skew, so a skewed store at 140% drops to 47% on three replicas. Adding _shards_ does behave as
advertised. The rule's copy is written to what the model does rather than what the docs claim,
and the model is left alone — making replicas ineffective under skew moves numbers, and this
milestone's identity constraint forbids that.

#### Two rules of the repo's own that bit, and one goal that did not survive

`FindingsProvider` needs the whole scene, tripped ST001, and the easy fix was a second entry on
`WHOLE_SCENE_SUBSCRIBERS` — an exemption list with exactly one entry, which `code-style.md`
identifies as where a rule quietly stops meaning what it says. Instead `SolutionProvider` now
hands out the scene it _solved_ alongside the answer, so the exemption list stays at one and
the pairing gets stronger: no reader can put a fresh scene beside a stale result. RC008 caught
the findings panel's file shape twice over.

The plan wanted the traffic sweep memoised on `solveKey`, "which finally gets a consumer
outside a test". It does not. `useMemo` over the provider's already-memoised input gives the
same caching by reference, and `solveKey` is a content hash for a cache that must survive a
change of object identity — nothing here does. Retiring a TODO by finding somewhere to use an
API is the API equivalent of a rule that matches nothing.

#### The guard needed a guard

Most of the suite landed alongside its own step, so step 10 was an audit — and the audit found
the false-positive guard was enforced by convention. A hand-written `describe` per rule means a
seventh rule added without one ships untested while the file still reads as complete: exactly
the defect the rules themselves are written to avoid. It is a table checked against
`loadRuleRegistry()` now, verified by dropping a seventh rule in and watching the suite fail,
because a fence nobody has seen bite is a comment.

408 tests, up from 292. Every exported function in `engine/rules/` and
`engine/counterfactual.ts` is covered. Two gaps recorded rather than skipped: there are no
component tests anywhere in this repo and this phase did not start the practice, and
`solve.oscillates` / `solve.still-settling` still have no direct assertion, carried from
Phase 2 because both need a scene where damping engages and none of Phase 2's fixtures ever
did.

#### The answer

The question this phase was built around — does a finding say anything the board did not
already say, or is it decoration — was checked the way the last two were: at the canvas, with
a design that has a real problem, reading what came back.

**It's legible.** Phase 3 is closed.

Phase 3.5 is next: design diff and run history, split out of this phase because "compare this
to before I added the queue" is a different machine from a counterfactual solve. The substrate
is already built and unused — `sceneAt()` reconstructs the scene at any cursor, `SceneDiff` is
fully typed with a solved `impact` block, and `solve()` is pure, so re-solving an earlier
snapshot is exact rather than approximate.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

Six rules, not sixty. Severity-ranked, collapsed by default, plus two explicit
interrogation modes — what breaks if this dies, and where is my bottleneck at
10x. Rules push, interrogation pulls; a tool with only the first is a linter.

| Step                                            | State |
| ----------------------------------------------- | ----- |
| 0. Schema — the changes that get dearer later   | done  |
| 1. The trust boundary — rules load and validate | done  |
| 2. Leaf predicates                              | done  |
| 3. The matcher                                  | done  |
| 4. Ranking and supersession                     | done  |
| 5. The six rules                                | done  |
| 6. Where rules run                              | done  |
| 7. The findings surface                         | done  |
| 8. Interrogation — what breaks if this dies     | done  |
| 9. Interrogation — where's my bottleneck at 10× | done  |
| 10. Tests, and the false-positive guard         | done  |

**Phase 3 is closed.** All eleven steps built, and the check that closes it — does a finding
say anything the board did not already say, or is it decoration — answered yes on 2026-08-02.
Recorded above.

The rule format needed almost nothing invented — `Rule`, `Matcher`,
`NodePredicate` and `EdgePredicate` have been complete Zod schemas since Phase 0
and are imported by nothing. What this phase does is decide and connect them.
Two schema changes fall out of that: `Matcher.path` is removed on the same
evidence-first basis as `Expr`, and `EdgePredicate` gains `from`/`to` instead —
the fixed node → edge → node shape is what rules actually wanted from `path`.
