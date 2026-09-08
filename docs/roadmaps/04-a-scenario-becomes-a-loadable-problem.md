# Phase 4 — a scenario becomes a loadable problem

**Goal:** ship the `Scenario` document kind end to end — a picker seeds a fresh design from
a scenario's workload, its SLOs grade live against `solve()` output, and one real scenario
exists in `registry/scenarios/` to prove the pipeline against something that isn't a
fixture.

`ROADMAP.md`'s one-liner for this phase is bigger than what ships here: _"Practice mode
takes workload and SLOs from the Scenario... and withholds findings until submission."_
That withhold-until-submit gate, and the guided `beats` sequence built to grade against it,
are decided out at the gate below and move to **Phase 4.5** — named rather than folded in
silently, the same way Phase 3 split off 3.5 when design diff and run history turned out to
be a different machine than the rest of interrogation.

Read `CLAUDE.md` first. Invariant 3 (design params are sparse) and invariant 4 (workload is
not part of the Design) are the two this phase leans on hardest: a scenario-seeded design is
still just a `Design`, and its workload is still a pinned input to `solve()` — only now that
input can come from a document instead of from the panel.

**Entry gate: passed.** Phase 3.5 closed 2026-08-02 and nothing in it blocks this — `Scenario`
has been a complete, unimported schema since Phase 0.

---

## Status

| Step                                         | State |
| -------------------------------------------- | ----- |
| 0. Registry — scenario validation            | done  |
| 1. Author one scenario                       | done  |
| 2. Solve input — scenario overrides workload | done  |
| 3. SLO readout                               | done  |
| 4. Brief and requirements surface            | done  |
| 5. Entry point — the picker                  | done  |
| 6. Corpus and tests                          | done  |

---

## Decisions taken at the gate

| Question                                                     | Decision                                                                                                                                                                                                                                        |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does the full withhold-until-submit practice loop ship here? | **No.** A scenario-seeded design streams findings live, same as any other design. Submission, grading gates and the graded-result view move to **Phase 4.5**.                                                                                   |
| Do `beats` ship here?                                        | **No.** `TeachingBeat` stays declared and unused this phase — the same treatment `owners` already gets on nodes. Beats are what the submission gate exists to grade against, so they move to 4.5 with it rather than shipping half-connected.   |
| Does `rubric` get graded?                                    | **No.** Its own doc comment scopes it to "the language layer," and `ROADMAP.md`'s "Not scheduled" list defers LLM narration and grading outright. `slos` — mechanical, numeric, checkable against `solve()` output — is what this phase grades. |
| How many scenarios ship in the corpus?                       | **One.** Proves validation, seeding and grading end to end. A second is cheap once the first works; six rules taught the same lesson in Milestone 3.                                                                                            |
| Is the workload panel editable while a scenario is active?   | **No.** `WorkloadPanel` goes read-only when `design.scenarioId` is set — the workload is the scenario's claim about the problem, not the reader's to relitigate mid-exercise. Team mode is unaffected.                                          |
| Where do SLOs render?                                        | **In `TrafficBar`**, beside the system stats they're a claim about — `p99`, `errorRate` and friends already live there.                                                                                                                         |
| Where do the brief and requirements render?                  | **In the inspector**, above the account block — the one region visible regardless of what's selected on the board.                                                                                                                              |
| Where does the picker live?                                  | **Beside "new design."** Not a separate page or route; starting from a scenario is a variant of starting a design, not a different product surface.                                                                                             |

---

## What already exists

More than any milestone so far. This is the first of the four where step 0 is not a rename
or a schema change.

- **`Scenario` is a complete Zod schema and nothing imports it** (`schema/workload.ts:102`,
  `schema: "sdc/scenario@1"`). `title`, `difficulty`, `brief`, `requirements`, `workload`,
  `slos` — everything this phase grades against — has been sitting there since Phase 0
- **`TeachingBeat` and `Slo` are complete too** (`workload.ts:78-100`). `beats` stays
  optional and unused this phase, the same way `Matcher.path` sat unused before Milestone 3
  gave it a reason not to exist
- **`Design.scenarioId` already exists** (`design.ts:213`), optional, read by nothing
- **`SolveResult.system` already reports four of `Slo.metric`'s five values** —
  `p95`, `p99`, `errorRate`, `availability` (`solver/system-metrics.ts:75-78`). Grading an
  SLO is `solution.system[slo.metric] <slo.op> slo.value`, not new solver work. Only
  `costMonthly` is missing, and that is expected — cost modelling is Phase 5
- **`build-registry.ts` already has a `scenarios` row** in its `SOURCES` table, `validate:
null`, with a comment naming this exact phase as where it changes
- **`SCENARIO_DOCUMENTS` is already emitted by the generated bundle** — `Record<string,
unknown> = {}` today, but the shape a scenario would arrive in is already there
- **`indexById` is already generic** (`registry-validate.ts:69`), typed over `{ id: string
}` and taking its error-message source as a parameter. No per-kind hardcoding to fix here,
  unlike Milestone 3's own defect against `ComponentDef`
- **The workload panel already has a place for this to land.** The read/write ratio work
  that shipped just before this milestone gives a scenario's `workload` a clean two-class
  shape to be authored as, and the panel a read-only mode is a small subtraction from rather
  than an addition to

---

## 0. Registry — scenario validation

Wire `Scenario` into the same trust boundary `ComponentDef` and `Rule` already go through.
Nothing here is new shape, only new wiring:

- **`validateScenario`** in `registry-validate.ts`, the same one-line shape as
  `validateComponent`/`validateRule`:
  `validateAgainst(Scenario, document, filename)`.
- **`build-registry.ts`'s `SOURCES` row for `scenarios`** gets `validate: validateScenario`
  in place of `null`. The comment above it naming "Phase 4" comes out with it — the reason
  it existed stops being true.
- **`loadScenarioRegistry()`** in `registry.ts`, `indexById` over `SCENARIO_DOCUMENTS` the
  same way components and rules already are, and a **`CLIENT_SCENARIOS`** export beside
  `CLIENT_REGISTRY` and `CLIENT_RULES`.

**Done when:** `pnpm check` is green with `registry/scenarios/` still empty (nothing to
validate yet, same tolerance `readDirectory` already gives an empty `rules/`), and a
deliberately malformed scenario fixture in `tests/fixtures/broken/` fails loudly, naming the
file and the field — the same test shape `registry-corpus.test.ts` already runs for a broken
component and a broken rule. — **Met.** 654 tests, `registry: 4 components, 9 rules, 0
scenarios` still the build's own summary line.

One note from doing it: `build-registry.ts`'s `collect()` had an `if (validate)` guard from
when `scenarios`' entry could be `null`. Every `SOURCES` row now carries a real validator, so
the guard had become dead — removed rather than left as insurance against a case the type no
longer allows.

---

## 1. Author one scenario

The one document that turns "the pipeline validates" into "the pipeline does something a
person would recognise as a problem." Built on the four components that already exist —
`client`, `app-server`, `cache`, `nosql-store` — so nothing here waits on a fifth.

Working premise, open to a better one: a read-heavy feed under load. Not a novel scenario —
`DESIGN.md`'s own pitch is _"try it on Twitter's feed first"_ — but the first time it
becomes a document instead of a line of copy.

```yaml
schema: sdc/scenario@1
id: feed.read-path
title: The feed, under load
difficulty: easy
brief: >
  A social feed's read path. Most scrolls hit the same handful of hot posts, and the
  traffic that matters is the traffic after launch, not before it.
requirements:
  - Keep the read path fast as traffic grows
  - Don't lose more than 1 in 100 requests
workload:
  rps: 2000
  classes:
    - id: read
      label: Reads
      source: client
      kind: read
      rate: { share: 0.95 }
    - id: write
      label: Writes
      source: client
      kind: write
      rate: { share: 0.05 }
slos:
  - metric: p99
    op: "<="
    value: 200
    unit: ms
  - metric: errorRate
    op: "<="
    value: 1
    unit: percent
```

No topology. `Scenario` has no field for one — `requirements` says what the design has to
do, not what it has to look like, and the exercise is building something that does it.

**Done when:** the file validates against `Scenario` through step 0's new gate, and loading
it through `loadScenarioRegistry()` in a test produces exactly one entry keyed
`feed.read-path` (dotted, matching the `namespace.thing` convention `spof.single-instance-store`
and the rest of the rule corpus already use — the id in the doc above was corrected to match
once it came time to actually write the file). — **Met.** `registry: 4 components, 9 rules,
1 scenarios`, 655 tests.

One finding from doing it, load-bearing for step 2: `design-provider.tsx` seeds every new
design with `createSeedScene(() => crypto.randomUUID())` — the client node's id is random,
not the literal `client` a scenario's `workload.classes[].source` names. A scenario-seeded
design cannot reuse that call unchanged; step 2 (or step 5, wherever the picker actually
constructs the design) has to mint the entry node with a fixed, known id instead. Flagged in
a comment on the shipped YAML rather than worked around here, since fixing it means deciding
where that fixed id lives — a constant both the picker and every future scenario's `source`
agree on — which is squarely step 2's problem, not step 1's.

---

## 2. Solve input — scenario overrides workload

Where a design's workload currently comes from `createDefaultWorkload` or whatever the panel
has since written, branch on `design.scenarioId`: when set, `workload` for `solve()` comes
from the referenced `Scenario` instead. The traffic slider still multiplies it — a scenario
pins the shape of the load, not the position of the slider.

`WorkloadPanel` reads `design.scenarioId` and renders read-only when it is set — the "Enters
at" select, the ratio slider and the advanced editor all become display rather than input,
with a line naming the scenario the workload came from.

**Done when:** dropping a component onto a scenario-seeded design changes `solution.nodes`
as it would anywhere else, but editing the workload panel does nothing — no `setWorkload`
call fires — and a test pins that `solve()` on a scenario-seeded design uses
`scenario.workload`, not the design's own default. — **Met.** 666 tests, `pnpm check` green.

**The fixed entry-node id, decided at the start of this step:** `createSeedScene`'s node id
is minted by `crypto.randomUUID()`, but a `Scenario`'s `workload.classes[].source` is
written once, ahead of any design that will answer it. `SCENARIO_ENTRY_NODE_ID = "client"`
(`engine/new-design.ts`) and a new `createScenarioSeedScene(idFactory, scenario)` give every
scenario-seeded design's entry node that fixed id, so every scenario's `source: client` is
true by construction rather than by convention nobody enforces.

**Two seed functions rather than one with an argument.** `createScenarioSeedDesign` is
deliberately not `createSeedDesign` with a flag: the two mint the entry node's id from
opposite sources — random would be wrong for a scenario for the same reason fixed would be
wrong for a blank design — and a shared function hiding that behind a parameter reads as one
case of the other rather than as the two different guarantees they are.

**One finding that widened this step's blast radius.** `workloadForSolve` fixed what
`solve()` itself uses, but four OTHER consumers read `state.workload` straight from the
design store, independently of `solution-provider.tsx`: `TrafficBar`'s per-class breakdown,
`FindingsProvider`'s `carriesKind` lookup, `board.tsx`'s critical-path walk and its
imperative write-class subscription for the renderer, and `HistoryTimeline`'s per-point
re-solve. Caught live, not in a test: the workload panel read 95% reads / 5% writes for the
one scenario in the corpus while the traffic bar's own footer read 5% / 95% for the same
design — the exact "two readers of one number disagree" failure `classEntryRates`'s own doc
comment already names as the thing to avoid. No test in this repo exercises a whole React
tree, so this was caught by loading a scenario-seeded design live in the browser rather than
by `pnpm check` — worth remembering for step 3 and step 4, which add more surfaces reading
solved state.

**A second pass, after the fix, on the fix itself.** Four call sites patched independently
is its own smell, so the shape got a second look rather than stopping at green. Two of the
five direct readers were forced — `board.tsx`'s Zustand subscription and (originally)
`history-timeline.tsx`'s per-point loop run where a scoped-to-the-current-design hook cannot
reach — but the other three were only "direct" because nothing offered an alternative:

- `board.tsx`'s imperative `writeClasses` update collapsed into a `useEffect` off
  `useSolveInput().workload`, the same ref-and-effect pattern every other pushed value in
  that file already used (`solutionRef`, `edgeFindingsRef`, …). Deletes the manual
  `workloadForSolve(state...) !== workloadForSolve(previous...)` comparison entirely —
  React's own dependency array does that check for free.
- `SolutionProvider` gained a `useScenario()` export alongside `useSolution`/`useSolvedScene`/
  `useSolveInput`, so `WorkloadPanel` asks the provider instead of calling `scenarioFor`
  itself — one path to "is a scenario active," not two that have to agree.
- `history-timeline.tsx` turned out not to need per-point resolution at all: no command
  reads or writes `scenarioId`, and `sceneAt` always starts from `base` or a snapshot, both
  carrying the same one `base` does — so `scenarioId` is invariant across a document's whole
  history, and the current design's resolved workload is already correct for every historical
  point. Reused `useSolveInput().workload` rather than resolving fresh per point.

That left `scenarioFor`/`workloadForSolve` called from exactly one place outside their own
definitions — `SolutionProvider`. Moved there from `lib/registry.ts` on that basis:
`lib/registry.ts` still owns loading and holding the registry (`CLIENT_SCENARIOS` stays),
but resolving one of its documents against a specific design is `solution-provider.tsx`'s
question now, colocated with its one caller. `tests/registry.test.ts` moved with it, renamed
`tests/solution-provider.test.ts` — the first test file in the repo importing directly from
`components/`, though only for plain exported functions, not anything rendered.

---

## 3. SLO readout

Each of `scenario.slos` rendered live in `TrafficBar`, beside `totalRps`, `p99` and
`errorRate` — the same numbers, read against a target instead of read alone. Pass is the
`healthy` colour; fail is the `error` colour; both are computed fresh every solve, the same
way the existing system stats are.

**Done when:** an SLO on a scenario-seeded design changes colour the instant a design change
crosses its threshold — no separate "check SLOs" action — and a unit test covers the
comparison function directly: five metrics, both operators, one pass and one fail each.
— **Met.** 676 tests, `pnpm check` green.

**The factor of a hundred is the whole step.** `solve()` reports `errorRate` and
`availability` as fractions of one; an SLO writes them as percent. A comparison that skips
the conversion reads `0.02 <= 1` and calls a two percent failure rate a pass — green through
exactly the collapse the readout exists to catch. `engine/slo.ts` converts into the SLO's
own unit, and every test touching those two metrics is really a test of that.

What makes the conversion _total_ rather than hopeful is a new check on `Slo` itself: the
unit each metric has to be written in (`p95`/`p99` in `ms`, `errorRate`/`availability` in
`percent`, `costMonthly` in `usd_month`). A schema check rather than a test, per the
convention in `CLAUDE.md` — a contributor writing `errorRate: 0.01, unit: count` hits it at
load with the file and field named, instead of shipping a threshold a hundred times too
large that parses and reads correctly to a human.

**`SolveResult.system.sloResults` is gone**, and its `sloResults: []` stub in
`system-metrics.ts` with it. It was declared in Phase 0 and filled with an empty array on
every solve since. Grading turned out to belong outside the solver — a `Scenario` is not an
input to `solve()`, invariant 4 pins the workload and nothing else — so the field could only
ever have stayed empty, which is a `SolveResult` claiming to carry something it does not.
Nothing read it. If Phase 4.5's submission gate wants graded results in the solve output it
will need the scenario passed in, which is a decision to take then rather than a field kept
warm for it.

**`costMonthly` reads `not-modelled`, not `pass`.** It is the one metric the schema accepts
and the solver does not report until Phase 5, and a green tick for a number never computed is
the overclaim `CLAUDE.md` calls unrecoverable. Three states, not a boolean.

**Verified live, because no test in this repo exercises a React tree** — the same gap step 2
recorded. With the picker still unbuilt (step 5), the design was seeded through
`window.sceneStore`, which is what those dev globals are for: one `compute.app_server` behind
the client, then the traffic slider walked up. p99 crossed at 1.25x (135ms → 216ms against
200ms) and the error budget at 1.5x (0.0% → 5.0% against 1%), each flipping independently and
on the solve rather than on any action. Colours read back as `rgb(52,211,153)` and
`rgb(248,113,113)` — `STATUS_COLOUR.healthy` and `SEVERITY_COLOUR.error` exactly, reached
through `toCssColour` the way `legend-popover` and both canvas tooltips already do. Removing
`scenarioId` removes the readout, which is the other half of the condition.

---

## 4. Brief and requirements surface

`scenario.brief` and `scenario.requirements` shown in the inspector, above the account
block — visible with nothing selected, so a reader always has the problem statement in
view, not just the numbers grading it.

**Done when:** opening a scenario-seeded design with nothing selected shows the brief and
every requirement, and deselecting after picking a node returns to it rather than leaving
the inspector empty. — **Met.** 677 tests, `pnpm check` green.

It landed on **two** surfaces rather than one, because the stated condition only covers
half of the need: an inspector is selection-driven, so the brief is gone the moment you
click a node — and re-reading what you were asked for should not cost you your selection.
So `ScenarioBrief` is one component with two homes: the inspector when nothing is
selected, and a popover in the traffic bar. `FindingsSummary` is the precedent for the
shape and the home — the bar is where claims about the whole design live.

**Step 3's SLO readout merged into that popover rather than sitting beside it.** Two
triggers for one scenario was two openings of the same thing, and a requirement read
without the number grading it is half an answer — `2. Don't lose more than 1 in 100
requests` and `errors ≤ 1.0%   0.0%` are the same claim twice, so they belong in one
panel. The trigger carries the title and the met count: which problem, and how it is
going, without a click.

Placed FIRST in the no-selection inspector rather than under the workload: the traffic
below it is the scenario's claim about the load, and everything under that is how the
design is doing against the problem stated here.

Verified in the browser, since nothing here exercises a React tree: brief and both
requirements present with nothing selected, replaced by the node panel on select, back on
deselect, and absent entirely on `/draft`.

---

## 5. Entry point — the picker

The smallest defensible version: an item beside "new design" that lists `CLIENT_SCENARIOS`
by title and difficulty, and creates a design seeded the way any new design is (a lone
`client` node, invariant per `SCHEMA.md`) with `scenarioId` set to the one picked.

**Done when:** picking a scenario from a cold start lands on a design with one node, the
scenario's brief showing, and the workload panel already read-only and already showing the
scenario's split. — **Met.**

Scoped wider than "an item beside new design", and the gate decision that put it there was
overturned on the way: `/designs` redirects a signed-out reader to `/sign-in`, so a picker
living only there would have put bundled registry content behind a login — the thing
`CLAUDE.md` says must be an explicit decision, not a side effect.

So scenarios got routes of their own. `/scenarios` is public and lists them; `/scenarios/[id]`
opens one as a canvas that is local exactly as the draft is — seeded from the scenario,
autosaving to a slot of its own, never writing a row. `?design=<id>` became `/designs/[id]`
in the same pass, and `/` became a menu rather than a canvas, with the draft at `/draft`.

---

## 6. Corpus and tests

- **`tests/registry-corpus.test.ts`** gains scenario coverage — the same shape it already
  gives components and rules: load, validate, assert the one expected id is present.
- **A broken-scenario fixture** in `tests/fixtures/broken/`, mirroring the broken component
  and broken rule already there — a corpus that fails to load is not a corpus, and that
  applies to scenarios as much as to anything else in the registry.
- **Unit tests on the SLO comparison** — the function step 3 introduces, tested directly
  rather than only through a rendered readout.
- **A test that a scenario-seeded design's `solve()` output matches hand-computed numbers**
  for `feed-read-path` at `trafficFactor: 1` — the same kind of parity anchor
  `solver-parity.test.ts` gives the engine generally, scoped to this one scenario.

**Done when:** `pnpm check` is green, and deleting `registry/scenarios/feed-read-path.yaml`
makes exactly the tests that should fail, fail — nothing passes by accident because it
never looked. — **Met.** 681 tests.

Three of the four bullets landed with the steps that needed them: corpus coverage and the
broken fixture with step 0, the SLO unit tests with step 3. The parity anchor is the one
this step added, and it is not really about the numbers.

Every other scenario test checks ONE link — the YAML parses, the seed design carries the
right entry node, `autosaveSlot` namespaces it. `tests/scenario-solve.test.ts` runs the
chain: registry, seeded design, `solve()`. Each link can hold while the chain does nothing,
and the way that happens is silent — a `source` that stopped matching the entry node id
injects no traffic and the solver reports a serene, entirely wrong zero. The anchor pins
2,000 rps in and a 1,900/100 split, so that failure reads as a broken test rather than as a
quiet day.

The deletion check ran: removing the YAML fails `registry-corpus`, `scenario-solve` and
`solution-provider`, and nothing else.

---

## Explicitly out of scope

Named here so a reviewer does not read their absence as an oversight.

- **The submission gate and withheld findings.** Phase 4.5.
- **`beats`.** Phase 4.5, with the gate they grade against.
- **`rubric` and any LLM-graded criterion.** `ROADMAP.md`'s "Not scheduled" list; revisit
  when LLM narration is scheduled at all.
- **`costMonthly` as a gradable SLO.** Cost modelling is Phase 5. A scenario declaring one
  in this phase would validate and then never resolve — so `feed-read-path` does not use it,
  and a future scenario that wants to should wait.
- **A second or third scenario.** One is the proof; more is Phase 4.5's problem or later,
  once the pipeline it exercises is trusted.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 4 — A scenario becomes a loadable problem

`Scenario` had been a complete, unimported schema since Phase 0: title, brief,
requirements, workload, SLOs, all parsed by nothing. This phase was meant to be wiring.
Most of it was. The parts that were not are the parts worth writing down.

#### The word that was in the way

Three separate naming problems turned out to be one. `Scene` named the document a user
draws — a graphics word doing a semantic job, in a codebase whose stated rule is that the
semantic model carries no renderer state. It also occupied the word the app needed for
something else, because a scenario is a screen you are on and so are the draft, the menu
and an open design.

So the document became `Design` and the screens became `Scene`: 243 references across 56
files, eleven filenames, and the storage names with them. `Scenario` was never at risk —
it is `scena`, not `scene`.

The migration is the half that would have bitten. Renaming the column moves the bytes and
not what they say: every stored design carries its own `schema` field, so `Design.parse`
would have rejected every row written before the rename. Two migrations — `ALTER TABLE
… RENAME COLUMN`, then a `jsonb_set` rewriting the literal — and the saved row still
parses. Checked before touching anything rather than after: `migrate dev` wanted a shadow
database and failed, so both were hand-written and applied with `migrate deploy`, which
needs none.

`docs/reference/SCHEMA.md` opened with "Four document kinds" over a table whose own last column
contradicted it — three written by contributors, one by the user in the app. Those are not
one kind of thing, and "document" now means the `Design` alone.

#### Where the entry point actually went

The gate said the picker would sit beside "new design". It could not: `NewDesignButton`
lives only on `/designs`, which redirects a signed-out reader to `/sign-in`, so the only
route to bundled registry content would have been through a login — the thing `CLAUDE.md`
says must be an explicit decision rather than a side effect.

So the routes split instead. `/scenarios` is public and lists the problems;
`/scenarios/[id]` opens one as a canvas that is local exactly as the draft is — seeded,
autosaving to a slot of its own, never writing a row. `?design=` became `/designs/[id]`,
because a design is a resource rather than a mode of one page, and a design that is not
yours now 404s instead of quietly rendering the draft. `/` became the way in.

#### The factor of a hundred

`solve()` reports `errorRate` and `availability` as fractions of one; an SLO writes them
as percent. A comparison that skips the conversion reads `0.02 <= 1` and calls a two
percent failure rate a pass — green through exactly the collapse the readout exists to
catch. `engine/slo.ts` converts into the SLO's unit, and a new check on `Slo` pins which
unit each metric may use, so the conversion is total rather than hopeful.

`costMonthly` reads `not-modelled`, never `pass`. It is the one metric the schema accepts
and the solver does not report, and a green tick for a number never computed is the
overclaim this tool cannot afford.

`SolveResult.system.sloResults` was deleted with it — declared in Phase 0, filled with an
empty array on every solve since. Grading turned out to belong outside the solver, because
a `Scenario` is not an input to `solve()`, so the field could only ever have stayed empty.

#### What the UI kept teaching

Three defects this phase, all found by looking rather than by testing. A scenario-seeded
design showed 95/5 in one panel and 5/95 in another, because five readers took the store's
raw workload instead of the resolved one. A trigger rendered as a plain span on scenarios,
so there was nothing to click where a control appeared to be. The quest log's collapsed
chip came out four times the width of its own title, because the detail stays in the DOM
for the height animation and an auto-width box shrink-to-fits to the max-content of a
paragraph it is not showing.

`vitest.config.ts` is `environment: "node"`. Nothing here exercises a React tree, and this
milestone's notes say so twice in its own acceptance criteria. That is the gap this phase
leaves behind, named rather than fixed: the engine is pure and tests beautifully, the board
is Pixi and cannot, and the React layer between them has no stance yet.

681 tests, up from 655. Phase 4 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 4 — A scenario becomes a loadable problem

**Closed 2026-08-05.** Full task breakdown, decisions and acceptance criteria in
`docs/roadmaps/04-a-scenario-becomes-a-loadable-problem.md`.

Narrower than this phase's name once promised. A picker seeds a fresh scene from a
`Scenario`'s workload; its SLOs grade live against `solve()` output, the same way team
mode's findings already stream live; one real scenario ships in `registry/scenarios/` to
prove the pipeline against something that isn't a fixture. `Scenario` has been a complete,
unimported schema since Phase 0 — this phase is almost entirely wiring, not invention.

| Step                                         | State |
| -------------------------------------------- | ----- |
| 0. Registry — scenario validation            | done  |
| 1. Author one scenario                       | done  |
| 2. Solve input — scenario overrides workload | done  |
| 3. SLO readout                               | done  |
| 4. Brief and requirements surface            | done  |
| 5. Entry point — the picker                  | done  |
| 6. Corpus and tests                          | done  |

Step 5 came out wider than scoped. "An item beside new design" would have put bundled
registry content behind a login, since `/designs` redirects a signed-out reader to
`/sign-in` — so scenarios took routes of their own, `?design=` became `/designs/[id]`, and
`/` became a menu rather than a canvas. The gate decision was overturned on the record
rather than worked around.

The withhold-until-submit practice-mode gate and the guided `beats` sequence — what the
phase's original one-liner actually described — are decided out at the gate and split into
**Phase 4.5**, the same way Phase 3 split off 3.5 rather than let a phase's closing date
quietly redefine what it shipped.
