# Milestone 4.5 — the submission gate, and an exercise set

**Goal:** a scenario stops being a demo and becomes an exercise you can finish. Findings
are withheld while you work; you submit; you get a verdict you can compare against your
last attempt. And an exercise set to spend it on — which turns out to need three
components before it needs two scenarios.

Read `docs/MILESTONE-4.md` first — this phase is the half its gate deferred, minus `beats`.

**Entry gate: passed.** Phase 4 closed 2026-08-05. Everything this phase withholds,
grades and records already exists and already works live.

**Closed 2026-08-06.** All seven steps done. Two things landed that this scoping did not
plan for and `ROADMAP.md` records: React became testable, and `src/` was reorganised into
bounded contexts. Both were debts the phase kept tripping over — the first is why the gate
could be tested where it lives rather than only as a predicate.

---

## Status

| Step                                        | State |
| ------------------------------------------- | ----- |
| 0. The gate — findings withheld             | done  |
| 1. Submit — an attempt is a design          | done  |
| 2. The verdict                              | done  |
| 3a. Three components — proxy, queue, stream | done  |
| 3b. The cache arm leaves the SPOF rule      | done  |
| 3c. Two more scenarios                      | done  |
| 4. Corpus and tests                         | done  |

Scenarios come last of the three deliberately. 3a widened what a design can contain and 3b
widens what a design can be told, and a scenario is authored against both.

---

## Decisions taken at the gate

| Question                           | Decision                                                                                                                                                                                                                                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Do `beats` ship here?              | **No**, and not for scheduling reasons. See "Why beats are not here" below — the decision about their shape is recorded so it is not re-litigated, but building them against one scenario that declares none is the mistake `inContainer` already made.                             |
| Is practice a mode you choose?     | **No.** Every scenario withholds. One route, one behaviour. The cost is accepted: there is no way to open a scenario and simply read how something is modelled.                                                                                                                     |
| Are SLOs withheld too?             | **No, and this is the whole shape of the thing.** SLOs say WHETHER you are failing; findings say WHY. The quest log keeps grading live, so you know the p99 is over budget — you are not told which node is the reason.                                                             |
| Does the traffic slider stay free? | **Yes.** Finding where it breaks is the exercise. A gate on the slider would be a gate on simulating, which invariant 6 forbids.                                                                                                                                                    |
| What does an attempt store?        | **A design, never a result.** Phase 3.5 settled this for history — _"you store scenes, never results"_ — and `solve()` being pure means a stored design plus its pinned inputs re-solves to the same numbers. An attempt is a design, a workload, a traffic factor and a timestamp. |
| Does submitting need an account?   | **No.** Attempts live in IndexedDB beside the scenario's own autosave slot. Invariant 12: a scenario is reachable signed out, so finishing one must be too.                                                                                                                         |
| Does submitting end the exercise?  | **No.** Findings stay revealed for that attempt and you can keep working with them — which is the tool's ordinary behaviour. Starting a fresh attempt closes the gate again.                                                                                                        |

---

## Why beats are not here

`TeachingBeat` has been declared and unused since Phase 0, and the phase's original name
promised it. Deferred anyway, for a reason this repo has already learned once.

`NodePredicate.inContainer` and `EdgePredicate.crossesContainer` are implemented by the
Phase 3 matcher and declared by no rule, because nothing in the UI creates a container.
`CLAUDE.md` keeps that in its open questions with the reason attached: **a rule that
matches nothing reads as coverage.** Beats implemented against a corpus where no scenario
declares one is the same shape, and this time it costs a schema change too.

**The shape is decided, so it is not argued again.** A beat points at a rule:

```yaml
beats:
  - id: hot-partition
    at: { trafficFactor: 4 }
    firesOn: datastore.hot-partition # ← the checkable half
    expect: The store saturates while its replicas sit idle.
    lesson: >
      Capacity is set by the hottest shard, not the total…
    resolvedBy:
      hasComponent: [cache.redis]
```

`expect` and `lesson` stay prose, shown and never checked — which is what the schema's own
comment already says. What is checkable is that a named rule fired at that traffic factor
(the beat arrived) and later did not (it was resolved). That reuses the Phase 3 matcher
instead of inventing a second vocabulary for the same failures, and it is why `resolvedBy`
needs splitting: "component ids or rule ids" is two different checks behind one field.

**Entry condition, so this does not drift forever:** beats are ready when three scenarios
want them and the schema above survives being written against all three. Two of those
arrive in step 3c — and they are a real test of the schema only because 3a and 3b let them
differ in shape, not merely in which rule fires.

---

## What already exists

- **SLO grading, live.** `engine/slo.ts` and the quest log. Nothing here needs a grader —
  the verdict reads the same `gradeSlos` the board already shows.
- **One provider between findings and every consumer.** `FindingsProvider` feeds the board
  marks, the bar badge and two tooltips. The gate is one place, not four.
- **A local persistence path with a slot per document.** `autosaveSlot` already namespaces
  a scenario apart from the draft and from saved designs.
- **Purity, and a precedent for trusting it.** `solve()` is pure and the history timeline
  already re-solves stored designs rather than storing numbers.
- **A scenario corpus that fails loudly.** Step 6 of Phase 4 left `registry-corpus`, a
  broken fixture and a solve-the-chain anchor. Two more scenarios inherit all of it.

---

## 0. The gate — findings withheld

`FindingsProvider` yields nothing while a scenario is unsubmitted. One gate, at the
provider, so the board's marks, the bar's badge and both tooltips go quiet together and
no consumer needs to know the mode exists.

What does NOT change: the numbers. Node status colours, utilisation, p99, the SLO count
in the quest log — all live. You can see the store is at 320%; you are not told that a
rule calls it a hot partition.

**Done when:** a scenario opens with no findings anywhere, the same design opened as a
draft shows them all, and nothing in `board.tsx` or the tooltips branches on practice —
they receive an empty list and behave as they already do for a clean design.

**Closed 2026-08-05, and the diff is one file.** `FindingsProvider` is the only thing that
changed: the four surfaces downstream already returned nothing for an empty list, so none
of them learned that a withheld mode exists. `FindingsSummary` in particular had
`if (findings.length === 0) return null` sitting there from the day it was written.

The decision itself is `engine/findings-gate.ts` rather than an expression inside the
memo, and that is deliberate twice over. It is a policy question — should this reader see
this yet — not a rendering one, so it should be legible without opening a component. And
it is the only part of the gate that can be tested at all today, since nothing in this repo
renders a React tree under test. What stays unverified by machine is that the provider
calls it, which is a thing a reader can see.

**Not inside `collectFindings`,** which was considered and is one branch cheaper. That
function answers what a ruleset says about a design, which is a fact about the two of
them; whether the reader has earned it is a fact about a screen. It would also make the
evaluator lie to its other callers — `rule-corpus` and the checks that validated the 3c
starters both evaluate rules against designs, and one handed a scenario would get silence
from a function whose name promises otherwise.

3c raised the stakes on this without meaning to: `checkout.fan-out` ships its retry finding
in the starter, so before the gate it handed you the answer before you had read the brief.

---

## 1. Submit — an attempt is a design

A submit action on the quest log freezes what you have: the design, the workload it was
pinned to, the traffic factor, and when. Not the solve output — that re-derives, and
storing it would be the first place the stored numbers and the real ones could disagree.

Attempts go to IndexedDB, keyed off the scenario the way `autosaveSlot` already keys the
work in progress. No account, no network.

**Done when:** submitting records an attempt, reloading finds it, and a stored attempt
re-solved gives the same `system` figures it did at submission — the same property
`solver-parity.test.ts` pins for the engine generally.

---

## 2. The verdict

What the quest log becomes once you submit: each SLO with its verdict, the findings that
were withheld, and — from the second attempt on — the previous attempt beside it.

The comparison is the reason attempts are stored at all. "p99 340ms, now 180ms, and the
SPOF finding is gone" is the sentence this phase exists to be able to write, and
`design-diff` already knows how to say what changed between two designs.

**Done when:** submitting reveals every withheld finding and grades every SLO, a second
attempt shows both, and starting a fresh attempt closes the gate again.

---

## 3a. Three components — proxy, queue, stream

The palette is the constraint on scenario variety, and it is a data gap rather than an
engine one:

```
archetypes the solver simulates   7   client proxy service datastore cache queue stream
components in the registry        4   client       service datastore cache
                        now       7   + net.load_balancer  queue.broker  stream.log
```

`node-figures.ts` already declares figure rows for `proxy`, `queue` and `stream`.
`spof.single-instance-store` already matches `[datastore, cache, queue, stream]`.
`Edge.mode: async` has been in the schema since Phase 0 with nothing good to point at.
The archetype machinery is finished; three YAML files are missing.

That is invariant 9 working exactly as intended — contributors set numbers, they never
write behaviour — and it is why this is a registry step rather than an engine one.

Without it, every scenario is client → service → store (± cache): three different
failures wearing the same silhouette. With it, a queue absorbing a spike, a stream
backing up and a proxy fanning out are all expressible, and the async edge mode becomes
reachable rather than declared.

**Done when:** all seven archetypes have at least one component, a design can be built
that fires `spof.single-instance-store` on a queue rather than a store, and
`tests/registry-corpus.test.ts` guards the new ids the way it guards the four.

**Closed 2026-08-05.** The guard turned out to be worth stating as coverage rather than as
ids: `registry-corpus` now asserts that no archetype in `Archetype.options` is missing a
component, which is the property the step is actually about and which a count of seven
would not have caught. `rule-corpus` pins the other half — the SPOF rule firing on a
single-instance queue and on a stream, and going quiet when the broker is replicated.
Removing `queue.yaml` fails exactly those two tests and nothing else.

---

## 3b. The cache arm leaves the SPOF rule

`spof.single-instance-store` matches `[datastore, cache, queue, stream]` and asserts one
consequence:

> losing it loses the data, not just the capacity

True of a datastore, a queue and a stream. **False of a cache** — being reconstructible
from the source of truth is what makes something a cache rather than a store. Losing one
does not lose data; it puts every read onto the origin at once.

3a made this worse rather than introducing it. The rule was authored in Phase 3 against a
list of four, and the two arms added last are the two the sentence fits best, which leaves
the cache as the only member being told something untrue about itself.

**The corpus already demonstrates the defect.** `rule-corpus`'s shared `cache` fixture is
`replicas: 1`, and it is the design the suite holds up as _correct_ — "nothing about a
cache in front of reads", the case asserting the rule stays quiet on a good design. SPOF
fires on it. Nothing fails, because the assertions are `not.toContain` on a different
rule id, so the corpus has been shipping a design it calls good and warns about.

### The split

`cache` comes off the SPOF match, leaving `[datastore, queue, stream]` — otherwise both
rules fire on one node and the reader gets two findings for one decision. A new
`cache.single-instance` takes it, framed on the real hazard: the origin absorbing what the
cache was answering. `cache.` is an established prefix (`cache.on-write-path`).

The reason to split rather than to reword the shared message: **the repairs differ in
kind.** Replicating a datastore buys durability; replicating a cache stops the origin
melting. A message general enough to cover both says only "one instance of a stateful
thing is risky", which does not tell you which risk you are taking — and it would cost the
datastore message the specificity that makes it credible.

### Say how much, not just that

The weak version fires on every single-instance cache. Whether that matters depends
entirely on the hit rate: a cache answering 95% of reads means the origin sees twenty
times its current read load when the cache goes, and one answering 20% means it sees
1.25×. Same topology, two very different findings — and a rule that cannot tell them apart
is the "second way of saying something is busy" the corpus is written to avoid.

**This is reachable, and it is a schema gap rather than an engine one.** `NodeState.hitRate`
already carries the resolved value — explicitly "resolved rather than the registry's
default" — and `NodePredicate` does not expose it. That omission contradicts the comment
sitting directly above those arms:

> All six mirror `NodeState` exactly, and the totality is the point: a rule that cannot
> name the number it means has to match a proxy instead, and a proxy keeps firing after
> the fix.

So the arm is owed on the schema's own stated principle, independent of this rule. One
field on `NodePredicate`, one `ifStated` line in `predicates.ts` beside `skewPenalty`, and
the rule can say `hitRate: { gte: 0.8 }` and mean it.

**Matched on the miss edge, not on the cache.** A node matcher fires on a cache with
nothing connected behind it, where "it hands the reads to what is behind it" is a sentence
about nothing — and a rule that is vacuously true on a half-drawn design is exactly how the
corpus loses the credibility it is written to protect. `EdgePredicate.from` takes a whole
`NodePredicate` and exists for this ("almost every useful edge rule is really about an
endpoint"), so it needed no new arm: an edge out of the cache cannot exist without an
origin on the other end. The mark lands on the miss edge, which reads better than the node
did — the thing the message points at is the thing the mark is attached to.

**Deliberately not attempted:** a counterfactual solve — "what would the origin's
utilisation be at `hitRate: 0`". That is a second fixed point per cache, and the hit rate
is the amplification factor already. If the sharper claim is ever wanted, it is a solver
change and belongs in a phase that says so.

**Done when:** SPOF matches three archetypes and stays silent on a single-replica cache;
`cache.single-instance` fires on a high-hit-rate one and not on a marginal one;
`NodePredicate.hitRate` exists and is exercised; the shared `cache` fixture in
`rule-corpus` produces no finding it is not testing for; and `CASES` covers the new rule —
which its set-equality check enforces without anyone remembering to.

---

## 3c. Two more scenarios

One scenario proves a pipeline. Three make an exercise set, and give the beats schema
something to be designed against later.

They should differ in shape and not only in which rule fires — which is what 3a is for.
`feed.read-path` is a read-heavy hot-partition problem; the corpus has rules for retry
storms, fan-out into a loaded dependency, caches on write paths and single-instance
stores, and none of them has a scenario that leads anywhere near it.

**Done when:** three scenarios exist, each fails a different rule at its own traffic
factor, none is solved by the same fix as another, and no two have the same topology.

**Closed 2026-08-05, with a schema addition that was not in the plan.** A scenario can now
ship a `starter` — the system as it already stands — so "no two have the same topology"
became a property of the corpus rather than a hope about what a reader would build.

| scenario            | starter | holds to | gives way                         | repair                                |
| ------------------- | ------- | -------- | --------------------------------- | ------------------------------------- |
| `feed.read-path`    | none    | —        | what you build                    | cache, shard                          |
| `ingest.write-path` | 3 nodes | 1x       | p99 at 1.5x, errors at 4x         | take the write off the caller's clock |
| `checkout.fan-out`  | 4 nodes | 4x       | everything at 8x, err 0.06% → 57% | timeout, capacity                     |

`feed.read-path` keeps no starter deliberately: one scenario that builds from nothing is
worth having, and it keeps both branches of the check below exercised by the corpus itself
rather than only by a fixture.

Three things fell out of it that are worth naming.

**The starter made a real check writable.** `TrafficClass.source` naming a node that does
not exist injects no traffic, and the solver answers a confident zero with every SLO
passing — the exact failure `tests/scenario-solve.test.ts` was written to catch for the
scenarios someone remembered to test. With a starter the reachable ids are known at parse
time, so it is a check on the shape now, failing at load with the file and field named. The
starterless branch is checkable too: the design is the lone entry node, so `client` is the
only id that can resolve.

**Every number here was measured, not chosen.** The first draft of `ingest` failed its own
p99 at 1x, which makes "it has held for a year" a lie and reads as authored either way.
The budgets sit where the solver actually put the curve, and both scenarios were solved
through their intended repair to confirm they are winnable — 77ms at 2x for ingest, 118ms
and 0.06% at 8x for checkout.

**It found `fitCamera` dead.** Framing a design has existed and been tested since the
camera reversal with no caller, so a 4-node starter opened with its first and last node off
opposite edges. Wiring it exposed the second half: the `0.5` zoom margin was a leftover
from the pitched camera, where it kept content off the vanishing line. Square-on it is just
halving, and the tests never caught it because none of them asked whether the fit fits.
They do now.

---

## 4. Corpus and tests

- `registry-corpus` asserts the new scenario ids. The component half landed with 3a, as
  archetype coverage rather than as a list of ids — see that step for why.
- `rule-corpus` gains a case for `cache.single-instance`, which its set-equality check
  demands rather than trusts, and a silence for SPOF on a single-replica cache.
- ~~The gate is tested at the provider~~ — **done**, once React became testable. See the
  resolved entry below; `tests/components/findings-provider.test.tsx` mounts the real
  provider stack and asserts a scenario yields nothing while the same design opened as a
  draft yields everything.
- An attempt round-trips — stored, restored, re-solved, same numbers.
- `tests/scenario-solve.test.ts` gains the two new scenarios, so each one's entry node
  and split are pinned the way `feed.read-path`'s are.

**Done when:** `pnpm check` is green, and deleting any scenario file fails exactly the
tests that should fail.

**Closed 2026-08-05.** Four of the five bullets landed with the work they belonged to
rather than in a batch at the end, which is the better outcome and worth noting: a corpus
assertion written beside the thing it guards is one nobody has to remember.

The done-when needed a correction. Deleting `checkout.fan-out` fails **22 files**, not a
handful, because every component test mounts it — `CLAUDE.md` prefers editing `registry/`
over inventing fixtures, so these drive a real scenario, and that coupling is the price.
"Exactly the tests that should fail" is the wrong target; **failing legibly** is the right
one, and it was not being met. `ScenarioLog` renders `null` for an id it cannot resolve —
correct behaviour — so the tests reported _"Unable to find an element with the text:
Brief"_: a missing panel, when the truth was a missing scenario.

`tests/components/scenario-fixture.ts` throws at import instead. Removing the scenario now
produces three messages across the whole suite, each naming the cause: the corpus id list,
`scenarioOrThrow`, and the fixture guard.

---

## Explicitly out of scope

- **`beats`.** Above, with the shape decided and an entry condition.
- **`rubric` and any LLM-graded criterion.** Still `ROADMAP.md`'s "Not scheduled".
- **A leaderboard, a score, or anything ranking attempts against other people's.** The
  verdict is against the scenario's own SLOs and your own last attempt.
- **Syncing attempts to an account.** Local, like the draft. Cloud save is for designs.
- ~~**Testing a React tree.**~~ — **resolved 2026-08-05: jsdom, as a second Vitest
  project.** It was listed here as a decision rather than a step, and the decision was
  taken: `@testing-library/react` over `jsdom`, in a `dom` project beside the existing
  `node` one so the 714 node tests keep their two-second run and pay no jsdom startup.
  `tests/setup-dom.ts` carries what jsdom lacks and Testing Library assumes — inert
  `ResizeObserver` and `matchMedia` stubs, without which Base UI's popover throws on
  mount, plus an explicit `afterEach(cleanup)` because this repo does not set
  `globals: true` and the automatic hook therefore never fires.

  **Mounting `Board` stays out.** Pixi touches `window` at import and `workspace.tsx` loads
  it through `next/dynamic({ ssr: false })`; that surface is verified in a browser, where
  layout is real. Everything else is plain React.

  The first suite went to what this phase had already claimed and could not check: the gate
  through `FindingsProvider` rather than through its predicate — which is step 4's _"the
  gate is tested at the provider"_ — plus the quest log's three untested decisions and
  `FindingsSummary` returning `null`, the one line the whole gate leans on.
