# Milestone 4.5 — the submission gate, and an exercise set

**Goal:** a scenario stops being a demo and becomes an exercise you can finish. Findings
are withheld while you work; you submit; you get a verdict you can compare against your
last attempt. And an exercise set to spend it on — which turns out to need three
components before it needs two scenarios.

Read `docs/MILESTONE-4.md` first — this phase is the half its gate deferred, minus `beats`.

**Entry gate: passed.** Phase 4 closed 2026-08-05. Everything this phase withholds,
grades and records already exists and already works live.

---

## Status

| Step                                        | State   |
| ------------------------------------------- | ------- |
| 0. The gate — findings withheld             | planned |
| 1. Submit — an attempt is a design          | planned |
| 2. The verdict                              | planned |
| 3a. Three components — proxy, queue, stream | done    |
| 3b. Two more scenarios                      | planned |
| 4. Corpus and tests                         | planned |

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
arrive in step 3b — and they are a real test of the schema only because 3a lets them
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

## 3b. Two more scenarios

One scenario proves a pipeline. Three make an exercise set, and give the beats schema
something to be designed against later.

They should differ in shape and not only in which rule fires — which is what 3a is for.
`feed.read-path` is a read-heavy hot-partition problem; the corpus has rules for retry
storms, fan-out into a loaded dependency, caches on write paths and single-instance
stores, and none of them has a scenario that leads anywhere near it.

**Done when:** three scenarios exist, each fails a different rule at its own traffic
factor, none is solved by the same fix as another, and no two have the same topology.

---

## 4. Corpus and tests

- `registry-corpus` asserts the new component and scenario ids, the same shape it already
  does for four and one.
- The gate is tested at the provider: a scenario yields nothing until submitted.
- An attempt round-trips — stored, restored, re-solved, same numbers.
- `tests/scenario-solve.test.ts` gains the two new scenarios, so each one's entry node
  and split are pinned the way `feed.read-path`'s are.

**Done when:** `pnpm check` is green, and deleting any scenario file fails exactly the
tests that should fail.

---

## Explicitly out of scope

- **`beats`.** Above, with the shape decided and an entry condition.
- **`rubric` and any LLM-graded criterion.** Still `ROADMAP.md`'s "Not scheduled".
- **A leaderboard, a score, or anything ranking attempts against other people's.** The
  verdict is against the scenario's own SLOs and your own last attempt.
- **Syncing attempts to an account.** Local, like the draft. Cloud save is for designs.
- **Testing a React tree.** Phase 4 left that named and unfixed, and this phase is UI
  heavy enough to make it worth deciding first — but it is a decision about the repo's
  test strategy, not a step in a milestone.
