# The solver vocabulary: eighteen observations, each checked in the code

_Dated 2026-12-07, during step 2 of Phase 56._

## Status

The product owner asked for this record on 2026-12-07. It holds 18 observations, V1 to V18,
about the names in the solver and in the documents that describe it.

Nothing in the product changed. This note holds no decision. It ends with the scope of Phase 61.

The product owner agreed the place, the reach and the name of that phase on 2026-12-07. The
section "What the product owner agreed" records each decision, and `ROADMAP.md` holds the
sequence.

The product owner decided each item of "Still open" on the same day.
`docs/roadmaps/61-one-name-for-each-thing.md` records the decisions, and it changed the reach to
each bounded context.

## Why now

Step 2 of Phase 56 added `ceiling.ts`, which has 1,195 lines. On 2026-12-07 a naming interview
on that step asked eight questions and changed 20 names. One value had four names there:
`root`, `searched`, `previousSearched` and `startAt`.

The product owner then wrote:

> we should consider a broader variable name and vocabulary pass in the future, seems like these
> are getting too complex, and the problem may be that we're changing the names of things too
> often, or calling things by other names

That sentence gives two possible causes. This note measures each one. The first cause was true
in August, and it is not true now. The second cause is true now.

## The method: five scouts read, then a check of each claim

A scout is a language model that reads one set of files and changes nothing. Five scouts read
the code and the documents on 2026-12-07. Each scout returned names, lines and quotes, and none
recommended a name.

| Scout | What it read                                                            |
| ----- | ----------------------------------------------------------------------- |
| 1     | `ceiling.ts`                                                            |
| 2     | `walk.ts`, `node.ts`, `by-segment.ts`                                   |
| 3     | `graph.ts`, `solve.ts`, `design-index.ts`, `edge.ts`, `node-state.ts`   |
| 4     | `MODEL.md`, `STE-TERMS.md`, `strategic-ddd.md`, `output.ts`             |
| 5     | The git history of the solver folder and of `output.ts`, in 133 commits |

The solver folder is `packages/kzkt/src/simulation/solver/`, and `output.ts` is one folder
above it. The working tree held step 2 of Phase 56, and no commit held that step.

**The report of a scout is a lead, and it is not a measurement.** A check followed the reports.
`grep`, `git` or a read of the lines confirmed each claim in this note. The note says so where
no check confirmed a claim. A check corrected three claims, and the section "Three claims that
a check corrected" records them.

`docs/evidence/testbeds/vocabulary/scout-reports.md` holds the five reports as they came back.
They hold more claims than this note, and nothing checked those.

The counts in this note come from these commands, at the root of the repository:

```sh
S=packages/kzkt/src/simulation/solver
wc -l $S/*.ts                                    # the size of the solver
grep -ih "ceiling" $S/*.ts | wc -l               # the lines that hold a word
grep -rw "latencyMs" src --include='*.ts*' | wc -l   # the lines that use a name
grep -ci "request type" docs/reference/JOURNEYS.md   # a term in a document
```

A count of the lines that hold a word also counts a longer word. For example, `rate` counts
`iterate`. A count of the lines that use a name also counts a local of the same name.

## The first cause: names changed often in August, and seldom after

**V1. The renames came in sweeps.** Scout 5 found approximately 85 renames of an identifier in
24 commits, between 2026-08-01 and 2026-09-03. The count is a floor, because the scout read
only the first 10 to 25 pairs of each large commit. Eight commits hold most of the renames:

| Commit     | Date       | Subject                                                          |
| ---------- | ---------- | ---------------------------------------------------------------- |
| `569edc3d` | 2026-08-02 | name things after what they are, not how they were built         |
| `d31a3f38` | 2026-08-06 | rename traffic class to traffic segment everywhere               |
| `91b5ba6d` | 2026-08-06 | fallback attenuation, and a naming/placement audit               |
| `4ce04618` | 2026-08-14 | retire "own", and name the ref lookup it hid                     |
| `24e5a944` | 2026-08-25 | a preposition leads — 40 conversions, and the field rule settled |
| `cda20899` | 2026-08-25 | Outcome splits into Status and Result, and 24 more names finish  |
| `a698eae2` | 2026-08-25 | the type vocabulary, decided rather than inherited               |
| `0eeb2a2f` | 2026-08-25 | the naming sweep closes at zero                                  |

**V2. One convention changed twice in 19 days.** A helper that converts a value was `xOf`.
`91b5ba6d` made it `xFrom`, and `24e5a944` made it `toX`. One helper had four names in 24
days: `rawDeltaOf`, `undampedDeltaOf`, `undampedDeltaFrom` and `toUndampedDelta`. The rule is
in `code-style.md` now, in "A preposition may lead, never trail".

**V3. A replace across files damaged text three times.**

- `91b5ba6d` changed `totalOffered` to `totalFromfered`. The name stayed for 25 days.
  `docs/roadmaps/interludes.md` records it.
- `4ce04618` changed the word "own" in comments. Scout 5 counted approximately 20 sentences.
  `c3e017fb` repaired them, and `totalFromfered`, on 2026-08-31.
- `a698eae2` put `WorkloadInput` in the code. It also changed one row of
  `docs/reference/strategic-ddd.md`. Before that commit, the row said to avoid `WorkloadSpec`.
  The row now says to avoid `WorkloadInput`, which is the name that the code has on 59 lines.
  Nothing repaired the row.

**After 2026-09-03, the renames almost stop.**

- From 2026-09-04 to 2026-12-06, 19 commits changed `packages/kzkt/src/simulation`. The
  subjects of two of them state a rename: `296992ae` and `cd66156c`, on 2026-12-06. They change
  four names, in `rules/predicates.ts` and in `observed.ts`.
- Scout 5 found no rename in the solver folder or in `output.ts` in that time. No second
  check confirmed that part.
- Scout 5 followed 19 names that never changed. `servedRps`, `latencyMs`, `effectiveRps`,
  `utilisation` and `outcome` are five of them.
- On 2026-12-07 the naming interview changed 20 names, in files that no commit holds.

Thus the first cause is not the problem today. Before the interview, the names in `ceiling.ts`
were new names, and not names that someone changed. The cost that the product owner saw comes
from the second cause.

## The second cause: one thing has two names or more

A check in the code confirmed each row. The last column says where a name leaves the solver.

| #   | The thing                                   | Its names                                                                                                                                                                                              | Where a user or a program sees it                      |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| V4  | One pass of the solve                       | `round` in `advanceRound`, `RoundFacts` and `calmRounds`. `iteration` in `MAX_ITERATIONS` and `iterations`. "pass" in the text of each finding                                                         | `iterations` is in the output. "pass" is on the screen |
| V5  | The solve stops moving                      | `hasSettledLoad = hasConverged(…)`, on one line. The status is `settled`. The finding `solve.did-not-converge` has the title "Load never settles"                                                      | The rule id and the title                              |
| V6  | A path that returns to its start            | `cycleNodeIds`, `waitCycleNodeIds` and `solve.sync-cycle-latency-unbounded`. The title of that finding is "Synchronous loop with no timeout"                                                           | The rule id and the title                              |
| V7  | One kind of request                         | `segment` in the code, on 643 lines. "request type" in the text of each finding and in the traffic bar. "segment" in the workload panel. "traffic segment" in `code-style.md` and `strategic-ddd.md`   | The screen says "segment" and "request type"           |
| V8  | The number that scales the traffic          | `trafficFactor` in the code. "traffic factor" in `MODEL.md` and `strategic-ddd.md`. "traffic multiplier" in `STE-TERMS.md`, `JOURNEYS.md` and `FORMAT.md`                                              | `trafficFactor` is in the input of a solve             |
| V9  | A p99                                       | `latencyMs` beside `latencyP50Ms`. `downstreamMs` beside `downstreamP50Ms`. The same value is `downstreamP99Ms` in `CycleSeed`                                                                         | `latencyMs` and `downstreamMs` are in the output       |
| V10 | The share of the requests that fail         | `failureBySegment`, `nodeFailureRate` and `inheritedFailureRate` in the solver. `errorRate`, `nodeRate` and `inheritedRate` in the output                                                              | The output                                             |
| V11 | How a solve ended                           | The type is `SolveStatus`, and the field is `outcome`. `strategic-ddd.md` says `Status`, and it says to avoid `Outcome`. `cda20899` changed the type and not the field                                 | `outcome` is in the output                             |
| V12 | The record of how the solver got a number   | The type is `Derivation`, and the field is `trace`                                                                                                                                                     | The output                                             |
| V13 | One part of the data of a store             | `shardCount` and `hottestShardShare` in the code. The rule is `datastore.hot-partition`. `MODEL.md` has "shard" on 10 lines and "partition" on 5. `STE-TERMS.md` keeps "partition" for an event stream | The rule id                                            |
| V14 | The rate that a ceiling search tries        | `rps`, `servedRps`, `tryRps`, `nextRps` and `askRps`, in `ceiling.ts`. The function that tests the rate is `excess` in one place and `at` in a second                                                  | Nowhere                                                |
| V15 | A value that changes its name on the way in | `copiesPerShard` gets the result of `writeCostMultiplier`. `writeServiceRatio` goes into `writeSlowdown`. `ceilingSearchRoots` arrives as `startAt`, and then as `start`                               | Nowhere                                                |

Two rows need a note.

**V7 is the only row where the screen disagrees with itself.** The workload panel has "New
segment", "Segment name" and "Remove this segment?". The traffic bar and each finding have
"request type". Observation A70 of the product audit quotes "New segment", and no observation
is about the two words.

**V9 is the row that can cause a wrong figure.** A name with no quantile reads as a mean or as
a median. `latencyMs` is a p99. The reports found no place where the code reads it as a
different quantile.

## One word has several meanings

**V16.** A check confirmed each meaning at one place in the code, at the minimum. The second
column is the count of the lines of the solver that hold the word.

| Word        | Lines | Its meanings                                                                                                                                                                                                                                              |
| ----------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ceiling     | 190   | The rate that a thread pool lets through (`ceilings`). A rate from the concurrency (`ceilingFromConcurrency`). The rate of one shard (`oneShardCeiling`). The shed threshold ("the operating ceiling"). The largest value that a queueing factor can have |
| rate        | 602   | Requests in one second (`servedRps`). A probability (`failureRate`, `hitRate`). The limit of a node ("the node's rate"). A prefix for "from the rate only" (`rateState`)                                                                                  |
| settled     | 104   | The status `"settled"`. The type `Settled`, which also holds a solve that did not settle. `SettledNode`, a node after a solve of each status                                                                                                              |
| step        | 96    | A jump in the hold time (`isOnStep`, `STEP_MARGIN`). One pass of a search (`MAX_CEILING_STEPS`, `STALLED_STEPS`)                                                                                                                                          |
| budget      | 74    | A fraction of the load (`retryBudget`). A count of attempts (`attemptBudget`). A time ("the caller's budget")                                                                                                                                             |
| hold        | 127   | The median service time, in `rateFromConcurrency` (`holdMs`). The service time and the wait on each callee (`meanHoldMs`)                                                                                                                                 |
| utilisation | 61    | `NodeState.utilisation` uses the charged rate. `Divergence.utilisation` uses the offered rate                                                                                                                                                             |

The scouts list more words of this kind: `load`, `wait`, `share`, `shed`, `capacity`, `entry`,
`source`, `reach` and `floor`. Nothing checked those lists.

One word of this kind is in the documents and not in the solver. In `STE-TERMS.md`, headroom
is how far the traffic can increase. In `MODEL.md` §1.5, "throughput headroom" is the spare
rate of one node.

## Three documents define terms, and none holds the solver

**V17. No document defines the nouns of the solver.** Three documents define terms:

| Document                          | What it holds                                            |
| --------------------------------- | -------------------------------------------------------- |
| `code-style.md`                   | 13 terms, in "Use Product Vocabulary"                    |
| `docs/reference/strategic-ddd.md` | "Ubiquitous language", and a table of the words to avoid |
| `docs/reference/STE-TERMS.md`     | The approved terms for prose                             |

None of the three defines `offered`, `served`, `hold`, `ceiling`, `round` or `trial`. `MODEL.md`
uses those words, and it has no list of them.

The three documents disagree on V7 and V8. `STE-TERMS.md` states one of the two: "`MODEL.md`
calls it a segment". This table gives the count of the lines that hold each term:

| Document           | segment | request type | traffic factor | traffic multiplier |
| ------------------ | ------- | ------------ | -------------- | ------------------ |
| `MODEL.md`         | 34      | 1            | 3              | 0                  |
| `FORMAT.md`        | 31      | 0            | 0              | 1                  |
| `SCHEMA.md`        | 15      | 1            | 0              | 0                  |
| `strategic-ddd.md` | 4       | 0            | 2              | 0                  |
| `STE-TERMS.md`     | 2       | 2            | 0              | 3                  |
| `JOURNEYS.md`      | 0       | 22           | 0              | 6                  |

**V18. No check finds a second name.** `STE-TERMS.md` says how to add a `Forbidden synonyms`
table, and it has none. The STE checker reads that table for prose. No check reads an
identifier.

## Which names are public: four rings

A rename costs more when the name leaves the solver.

| Ring | The names                                                                          | What reads them                                                 | What a rename costs                       |
| ---- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------- |
| 1    | The names inside the solver: 13 files, 7,173 lines, 109 exported names             | The solver, and 38 test files                                   | An edit of each use. No figure can move   |
| 2    | The output and the input of a solve: `outcome`, `latencyMs`, `trafficFactor`       | The app, the tests, and each program that imports the package   | An edit of each use, in three trees       |
| 3    | The rule ids: `solve.did-not-converge`, `datastore.hot-partition`                  | `ignore` in `kzkt.config.yaml`, and the reports of `kzkt check` | A config file that names the old id fails |
| 4    | The keys of a design file and of the registry: `segments`, `bySegment`, `replicas` | Each design file. `FORMAT.md` is public API                     | A new format version, and a migration     |

The package is built and not published (`docs/roadmaps/23-kzkt-check.md`). Thus ring 2 has no
user outside this repository today. This table gives the lines that use each name of ring 2:

| Name            | Package | App | Tests |
| --------------- | ------- | --- | ----- |
| `latencyMs`     | 32      | 4   | 96    |
| `outcome`       | 35      | 62  | 79    |
| `iterations`    | 14      | 0   | 7     |
| `trafficFactor` | 17      | 56  | 149   |
| `WorkloadInput` | 59      | 25  | 73    |
| `segmentId`     | 214     | 50  | 6     |
| `bySegment`     | 38      | 12  | 82    |

## Three claims that a check corrected

- A scout said that one comment in `ceiling.ts` was out of date: "Ten times the relative
  tolerance of the stop rule". The comment is correct. The stop rule is
  `RELATIVE_CONVERGENCE_EPSILON` in `graph.ts`, which is 0.0001, and the constant is 0.001.
- A scout gave three comment blocks in `node.ts` as a sign of a rename. Each sits above a
  second comment block, and thus it describes no declaration. The blocks are the same at
  commit `aca0655b`, so they do not come from the work on the ceiling.
- Scout 5 found no rename after 2026-09-03. Its paths were the solver folder and `output.ts`.
  V3 gives the two commits of 2026-12-06 that rename outside those paths.

## Three leads that are not names

Each line was read in the code. None is a defect on this evidence.

- The comment on `Divergence.utilisation` in `output.ts` says that it is the same quantity as
  `NodeState.utilisation`. `divergenceAt` in `graph.ts` divides the offered rate by
  `effectiveRps`. `solve.ts` divides the charged rate. The two differ where a write costs more
  than a read. No solve of a design showed a difference. `MODEL.md` and
  `scope-simulation-audit.md` do not list it.
- `callersFirst` follows each edge into a node. `calleesFirst` follows only the edges that a
  caller waits on. The two names read as one order and its reverse, and the two orders are not
  that.
- A comment in `solve.ts` says "the walk was truncated". `9539da49` changed that word to
  "unsettled" in the code on 2026-08-30.

## The scope of Phase 61, in six steps

The phase is **Phase 61 — one name for each thing**. It changes names and words, and it moves
no figure.

| Step | Work                                                                                                                                                         | Ring         | The check                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ | --------------------------------------------------------------------- |
| 1    | The decisions of "Still open", in a record in `docs/roadmaps/`                                                                                               | None         | The product owner agrees each one                                     |
| 2    | One glossary for the simulation context. Each term has one row: its meaning in one sentence, its form in an identifier, its word on the screen, and its unit | Documents    | Each of V4 to V16 has one row, or a recorded reason for a second name |
| 3    | The check that keeps the glossary: a `Forbidden synonyms` table in `STE-TERMS.md` for prose, and a check of the identifiers under `simulation/`              | Tools        | The check fails on a forbidden word, and it passes after step 5       |
| 4    | The renames inside the solver, one thing in each commit: V4, V5, V6, V9, V10, V14 and V15                                                                    | 1            | No figure moves                                                       |
| 5    | The words of V16. Each meaning gets a name of its own                                                                                                        | 1            | No figure moves                                                       |
| 6    | The names of ring 2 (V9 to V12), the three documents of V17, `MODEL.md`, and the words on the screen (V7, V8)                                                | 2, documents | No figure moves. The story suite and the journeys pass                |

**Each choice between two words goes to the product owner.** Step 2 asks about each row of V4
to V16 in an interview, with the call sites of each option. The reports hold three lists of 25
terms as a start. The helper names of V2 are not part of the phase, because `code-style.md`
holds that rule.

**Rings 3 and 4 keep their names.** A rule id is in the config files of users, and a key is
in each design file. The glossary gives each of those names beside its term.

**"No figure moves" has two checks.** `tests/simulation/solver-parity.test.ts` passes with no change to a
figure. The sign-off harness of Phase 56,
`docs/evidence/testbeds/concurrency-ceiling/signoff.ts`, writes 108 solves to a file. The file
is the same before and after each rename.

**The renames start after Phase 56 closes.** Each step of Phase 56 changes the same files, and
the product owner signs off the difference of each step. A rename between two steps hides that
difference. The glossary changes no code, so it starts sooner. The steps of Phase 56 that follow
then take their new names from the glossary.

**The size is L.** Steps 1 to 5 are M. Step 6 adds the app and the tests of ring 2.

**One rule for the time before the phase starts.** New code in the solver uses a word that the
file already has. A name from a naming interview does not change again before step 2.

## What this note does not show

- The scouts read the solver folder, `output.ts` and three documents. No scout read the rules,
  the design context, the board or the app. The product owner asked for a broader pass, and
  this note has no evidence outside the solver.
- The count of 85 renames is a floor, and one scout made it.
- Nothing measured what a second name costs, for example the time to find a value under its
  other name. The note counts names. It does not show which names slowed the work.
- Nothing checked the three lists of 25 terms.

## What the product owner agreed on 2026-12-07

| Decision                  | Agreed                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| The place in the sequence | Steps 1 and 2 start when step 2 of Phase 56 lands. Steps 3 to 6 start after Phase 56 closes    |
| How far the renames go    | Rings 1 and 2. The package has no user outside this repository. Rings 3 and 4 keep their names |
| The name of the phase     | one name for each thing                                                                        |

## Still open

Each of these is a decision of the product owner, and step 1 asks each one.

- The home of the glossary: `MODEL.md`, `strategic-ddd.md`, or a new reference document.
- The word on the screen for V7. Phase 59 has the request types of the first hour, so the word
  can go there.
- If the pass covers more than the simulation context.
- The rule for a rename after the phase closes.
