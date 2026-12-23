# Phase 61 — one name for each thing

**Status:** started 2026-12-07, when step 2 of Phase 56 landed. The product owner took the four
decisions of step 1 on the same day, and the standard terms below. `docs/reference/GLOSSARY.md`
has its Simulation section. The seven other sections of step 2 wait for their scout passes. Step
3 can start now. Phase 56 closed on 2026-12-09, so the files that it changed can take their new
names.

**Goal:** each thing has one name in the code, in the documents and on the screen. One glossary
holds the names, and a check keeps them.

## Why now

`docs/evidence/scope-vocabulary.md` read the solver and found 12 things with two names or more,
and 7 words with several meanings. Three documents define terms, and none of them holds the nouns
of the solver. The product owner agreed that the glossary starts when step 2 of Phase 56 lands,
because the glossary changes no code.

## What the product owner decided

The first three rows come from the scope note. The other four are the decisions of step 1.

| Subject                    | Decision                                                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The place in the sequence  | Steps 1 and 2 start when step 2 of Phase 56 lands. Steps 3 to 6 start after Phase 56 closes. The open questions below narrowed this to the files that Phase 56 changes       |
| How far the renames go     | Rings 1 and 2 of the scope note. The rule ids and the keys of a design file keep their names. The reviews below reversed this for the keys and the rule ids                  |
| The name of the phase      | One name for each thing                                                                                                                                                      |
| The home of the glossary   | A new document, `docs/reference/GLOSSARY.md`, with one section for each context. `strategic-ddd.md` and `MODEL.md` point to it                                               |
| The word on the screen, V7 | The interview of step 2 chooses it. The screen changes in step 6 or in Phase 59, whichever comes first. The key `segments` keeps its name                                    |
| The reach of the pass      | Each bounded context of `strategic-ddd.md`, and not only Simulation                                                                                                          |
| The rule after the phase   | The glossary is the authority. A new term gets its row in the commit that first uses it. A rename needs the product owner, and one commit changes the row and each use of it |

## What the reach to each context changes

**The evidence covers the solver and nothing more.** The scouts of the scope note read the solver
folder, `output.ts` and three documents. Each other context needs the same method before its
section of the glossary. Scouts read the context, and a check confirms each claim in the code.

**Eight contexts get a section.** They are Simulation, Design, Scenario, Registry, Board, Render,
Git provider and Workspace. Simulation goes first, because its evidence exists.

**Some names come from outside a context, and they keep their form.** A key of the design file is
in ring 4. A word of git, such as a tree or a ref, keeps its meaning in Workspace. The glossary
gives each of these names beside its term, as it does for a rule id.

**The size is XL.** The scope note sized the phase L for one context.

## What the interview for Simulation decided

The product owner chose a name for each row of V4 to V16 on 2026-12-07. `GLOSSARY.md` holds each
term, and its table "Names that change" gives each rename with its step.

| Row | The thing                            | The name                                                                 |
| --- | ------------------------------------ | ------------------------------------------------------------------------ |
| V4  | One pass of the solve                | "round". The standard terms below replaced it with "iteration"           |
| V5  | The solve stops moving               | "settle". The standard terms below replaced it with "converge"           |
| V6  | A path that returns to its start     | "cycle", on the screen too                                               |
| V7  | One kind of request                  | "request type". The standard terms below chose "request class"           |
| V8  | The number that scales the traffic   | "traffic factor"                                                         |
| V9  | A p99                                | The quantile is in the name: `latencyP99Ms`. The review below widened it |
| V10 | The share of the requests that fail  | "error rate". The rule of kinds below makes it `errorShare` in the code  |
| V11 | How a solve ended                    | The field `status`, for the type `SolveStatus`                           |
| V12 | The record of how a number was made  | The field `derivation`, for the type `Derivation`                        |
| V13 | One part of the data of a store      | "shard". "Partition" is for an event stream and nothing else             |
| V14 | The rate that a ceiling search tries | One name, which the interview of step 4 chooses                          |
| V15 | A value that changes its name        | The name that it has where it is made. Step 4 chooses each name          |
| V16 | Seven words with several meanings    | One meaning keeps each word. The table below gives the other meanings    |

| Word        | The meaning that keeps the word          | The other meanings get                                           |
| ----------- | ---------------------------------------- | ---------------------------------------------------------------- |
| ceiling     | The rate that a thread pool lets through | "capacity", "shed threshold", "cap", and "rate from concurrency" |
| rate        | Requests per second                      | A fraction holds its noun. The limit of a node is its capacity   |
| settled     | The status, now `converged`              | `LastIteration` and `LastIterationNode`                          |
| step        | A jump in the time of a request          | "trial", for one pass of a search                                |
| budget      | The retry budget                         | "attempts", and words that say what the caller waits on          |
| hold        | No meaning keeps it                      | Two terms, "own work" and "call wait". Their sum is holding time |
| utilisation | The charged rate over capacity           | "Usage" for a time. The standard terms put "utilisation" back    |

**"Hold" goes, and its two parts get names.** The product owner chose to show own work and call
wait as two terms in the inspector, not one term with a new name. That is a change to a
derivation, and "Still open" has the question that it raises.

## What the review of the glossary decided

The product owner asked for a second pass over the glossary on 2026-12-07. A check of each row
against the code and the screen found three rows that were wrong, and six more things with two
names. The product owner decided each one on the same day.

| Subject                    | Decision                                                                                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The time spent on calls    | "call wait" at each statistic. `downstreamMs` becomes `callWaitP99Ms`, in place of V9's `downstreamP99Ms`, and the face says "call wait". "Downstream" keeps one meaning: the nodes that a node calls |
| Utilisation                | "usage", the word on the node face. The code says what it measures: `chargedUsage` on a node, and `offeredUsage` for the divergence figure                                                            |
| Headroom                   | The traffic factor up to which no node saturates. The spare rate of one node is "spare capacity"                                                                                                      |
| `queueDepth` in the output | It becomes `backlog`, the word on the face. "Queue depth" is the key of the registry and nothing else                                                                                                 |
| Occupancy                  | "in flight" in the code and on the face. The face label "held" goes                                                                                                                                   |
| The skew on a store's face | "skew penalty", so that it does not read as the param "Key skew"                                                                                                                                      |
| A statistic in a time name | A new rule: a time holds `P50`, `P99` or `Mean` in its name. The two terms of the old hold are `ownWorkMeanMs` and `callWaitMeanMs`                                                                   |
| The layout                 | Six tables in the Simulation section, one for each subject                                                                                                                                            |

**Congestion needed no decision.** The code says "congestion" 54 times and `MODEL.md` 21 times.
"Queueing factor" was a word of the scope note and of the first draft.

**The three rows that were wrong.** Own work said "with no wait", but congestion stretches it in
a node that is not full. Pool wait said "the wait for a free thread", which `MODEL.md` says and
the code does not. "Status" held the status of a solve, and the status of a node had no row.

## What the review of standard terms decided

The product owner asked on 2026-12-07 where the glossary uses a word of its own for a thing that
the field names. They took the term of the field in each case. Three of these reverse decisions
of the same day: "round", "settle" and "usage".

| The thing                           | The term of the field                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| One pass of the solve               | "iteration", on the screen too. The code already says `MAX_ITERATIONS`                            |
| The solve stops moving              | "converge". The status is `converged`, and the rule id `solve.did-not-converge` agrees            |
| A solve that still moves at 64      | The status `growing` becomes `diverging`                                                          |
| The charged rate over capacity      | "utilisation", on the node face too. The code says `chargedUtilisationRatio`                      |
| The offered rate over capacity      | "traffic intensity", `trafficIntensityRatio`                                                      |
| The rates of a node                 | "admitted rate" for the accepted rate, and "throughput" for the served rate                       |
| One kind of request                 | "request class", in the code too. The key `segments` goes to the key interview of step 6          |
| The rate at which a full node works | "service rate", `serviceRps`                                                                      |
| The copies of a shard               | "replication factor"                                                                              |
| The most that a queue holds         | "queue capacity". The key `queueDepth` becomes `queueCapacity`, with a migration                  |
| Own work plus call wait             | "holding time", the sum that pool wait needs. The inspector keeps the two terms                   |
| The stretch of a service time       | "stretch factor", in place of "congestion"                                                        |
| A storm that continues by itself    | "metastable failure", and "vulnerable" above the recovery. Step 6 chooses the words on the screen |
| The latency that a chain must meet  | "latency objective", in place of "latency target"                                                 |

**Eight rules came out of the reviews.** `GLOSSARY.md` holds the rules for terms, and
`code-style.md` holds the rules for functions.

| Rule                        | Decision                                                                                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The term of the field first | A project term needs a reason. A column "Standard term" in each table gives the term of the field                                                                                                      |
| Kinds in names              | Each number that is not a time or a rate ends in its kind: `Share`, `Ratio`, `Percent` or `Count`. A standard term gets one too: `errorRate` becomes `errorShare`                                      |
| No flag arguments           | A boolean that switches a function between two formulas makes two functions                                                                                                                            |
| A verb starts each function | `compute`, `get` and `build` join the verbs, each with one meaning. `read` and `write` stay the verbs of the app's own storage. Pure geometry loses its bare nouns                                     |
| Reserved words              | "Capacity", "ceiling" and "iteration" have one meaning in each context                                                                                                                                 |
| A ratchet                   | The checks of step 3 list the names that break a rule on the day that each check lands. No entry is added, and a name leaves its list when it is renamed                                               |
| The keys                    | The keys of a design file and two families of rule ids are in the renames too. The review of keys below decided each one                                                                               |
| Named conditions            | PR004 checks each `if`, `while` and ternary in each file, and not only JSX. A condition of three terms or more gets a name. A `return` stays out, because the name of its function names the condition |

**`create` keeps one meaning.** It makes a thing that lives on after the call: state that changes,
a resource to release, or a record that lasts. `build` makes a plain value. The product owner
chose this on 2026-12-07. Of the 17 exported `create` names, four make a plain value and become
`build` names: `createSeedDesign`, `createScenarioSeedDesign`, `createDefaultWorkload` and
`createProjector`. `createBundle` stores nothing, and becomes `bundleRepository`, the verb of git.

**Two answers meet at one name.** The product owner kept the qualifier "charged" on utilisation,
and chose a kind for each number. Together, the two give `chargedUtilisationRatio`.

## What the review of keys decided

The product owner asked on 2026-12-07 whether the other keys change too, and took each rename.
A design file is where a param value starts. A key that keeps an old name makes the value change
its name at the boundary, which V15 forbids.

**One format version, `@8`, renames 14 keys, and its migration reads the old keys.** The CLI is
not on npm, so the migration has no users outside this repository yet. `GLOSSARY.md`, "Keys and
rule ids that step 6 renames", lists each key.

**Two families of rule ids change too.** `datastore.hot-partition` becomes `datastore.hot-shard`,
and each `breaker.` id becomes a `circuit-breaker.` id. The reader of `kzkt.config.yaml` accepts
an old id and says that it changed. So the change does not break a config, and the config still
needs no `schema:` line.

**One label disagreed with the glossary, and it changed on the same day.** The label of
`rpsPerReplica` said "Throughput per replica", and throughput is the rate that a node serves. The
product owner asked for the fix at once. The label is "Capacity per replica" now. Six more texts
said "throughput" for capacity, and they changed with it. They are the inspector reading of the
same figure, the meaning of the status `queueing`, and four sentences of the registry.

## What the open questions decided

The product owner took three of the open questions on 2026-12-07.

| Question                                    | Decision                                                                                                                                                                |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which sentence about pool wait is correct   | The comment on `poolWaitMs`: a request in a full node keeps its thread for that time. The wait for a free thread is the drain. `MODEL.md` changed, and no figure moved  |
| How the scouts of the other contexts run    | Read-only Sonnet agents, one for each context, all seven at once. A check in the code confirms each claim before it goes into the glossary                              |
| Whether the renames outside Simulation wait | Only a file that Phase 56 still changes waits: the solver, the solve output and the node card. Step 3 can start now, and so can the renames of a context with a section |

## What the rules review of 2026-12-10 decided

The product owner reviewed the rules of naming on 2026-12-10, after the first batch of renames.
This section supersedes three decisions above: "Kinds in names", the `compute` verb of "A verb
starts each function", and "Two answers meet at one name". The text above stays as the record of
2026-12-07. `code-style.md` and `GLOSSARY.md` hold the rules as they are now.

| Rule                        | Decision                                                                                                                                                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compute` retires           | `get` answers a question about its arguments. `build` makes a new thing                                                                                                                                                                                                                            |
| `find` is a search          | `find` searches among candidates and can come back empty. A part or a figure that can be absent is `get`, and its type says so                                                                                                                                                                     |
| `plan` names commands       | A function that returns the commands of a gesture and changes nothing is `plan` and the action, for example `planArrange`. It replaces `build`, one word, and `Command` or `Commands`                                                                                                              |
| `derive` and `memoise`      | `derive` builds the `Derivation` record of a figure. `memoise` returns a function that keeps the answer for each input                                                                                                                                                                             |
| A preposition can come last | A name that leads with a verb may end in a preposition when the noun of that preposition is the first argument. Otherwise the parameters change order, one function in each commit. CS014 does not warn on a trailing `Of`, `For` or `From` now                                                    |
| A term, then a unit         | A number is the term of the field and its unit, as the field writes the term: `errorRate`, `utilisation`, `replicas`, `trafficFactor`. A kind word comes last only where the name is not a quantity without it, as in `retryBudgetShare`. This reverses "Kinds in names" and "a factor is a ratio" |
| A private name is short     | A function that only its file uses drops the words that its file or its arguments say. `to` leads a conversion of one value                                                                                                                                                                        |
| `Pct`                       | A percent ends in `Pct`, and `Pct` joins the universal abbreviations                                                                                                                                                                                                                               |

**Five keys change in `@8`, not 14.** The key `segments` becomes `requestClasses`, and
`rpsPerReplica` becomes `replicaCapacityRps`. The key `queueDepth` becomes `queueCapacity`,
`budget` becomes `budgetShare`, and `openFraction` becomes `openShare`. `Share` is the one kind word for a number from 0 to 1. The share of the time that a circuit breaker is open is `openShare`.

The other nine keys keep their names, because each one is a term of the field. The key `shardCount` keeps its name too.

**Later on 2026-12-10, a sixth key changed.** The product owner renamed `shardCount` to `shards`, as `partitions` and `replicas` are.

**Eight landed names change again.** `STORM_RATIO`, `threadCount`, `nodeErrorShare`,
`inheritedErrorShare` and `stretchRatio` follow the rule of a term and a unit. `computeTrial`,
`computeLoadAt` and `computeLoadOn` follow the retirement of `compute`. A rename moves no figure.

**Utilisation on a node is `utilisation`.** The row of the glossary says that it is the charged
rate over capacity, so the qualifier "charged" repeats the row. The figure of the divergence is
`trafficIntensity`.

## Steps

1. ~~**The decisions.**~~ Done on 2026-12-07.
2. **The glossary.** One section for each context in `docs/reference/GLOSSARY.md`. Each term has
   one row: its meaning in one sentence, its form in the code, its word on the screen, and
   its unit. The product owner chooses between two words in an interview, with the call sites of
   each option. Simulation goes first, with the rows V4 to V16. Each other context starts with a
   scout pass.
3. **The check.** A `Forbidden synonyms` table in `STE-TERMS.md` for prose, and a check of the
   names in the code of each context. It fails on a forbidden word. It also finds a number with no
   unit or kind, a function with no verb at its start, and a boolean that switches a formula.
   PR004 widens from JSX to each `if`, `while` and ternary, at three terms or more, and 62
   conditions break it today. Each check lists the names that break it on the day that it lands,
   and the list only gets shorter.
4. **The renames inside each context**, one thing in each commit. The verbs of the function
   names are part of this step, in each context.
5. **The words with several meanings.** Each meaning gets a name of its own.
6. **The names that leave a context.** They are the solve output, the keys of a design file, the
   documents that define terms and the words on the screen. One format version renames the
   keys, with one migration, and the reader of the config accepts each old rule id.

**"No figure moves" has two checks.** `tests/simulation/solver-parity.test.ts` passes with no change to a
figure. The sign-off harness of Phase 56, `docs/evidence/testbeds/concurrency-ceiling/signoff.ts`,
writes 108 solves to a file, and the file is the same before and after each rename.

## What went to production

- **2026-12-12, at `0bee3915`.** The public names are deployed. They are the format line
  `kzkt/design@1`, the rule ids with the notice for an old id, the names of the solve output and
  the words on the screen.
- **Still to come.** Inside the package, the word segment becomes request class. The word failure
  becomes error rate, where the value is a rate.

## Done when

- `docs/reference/GLOSSARY.md` has a section for each of the eight contexts. Each thing that has
  two names has one row, or a recorded reason for its second name.
- The check of step 3 fails on a forbidden word, and it passes on the tree.
- The lists of step 3 are empty.
- Each rename landed with no figure moved.
- The story suite and the journeys pass after step 6.

## Still open

- **How call wait is made, so that no figure moves.** The solver makes the mean hold from the
  p50 and the p99 of each path through the node. The mean of a sum is not the sum of the means of
  its parts from their own quantiles. One way is to make call wait the mean hold less own work, so
  that the two terms add to the old figure. The product owner decides this at step 5.
- **Whether four labels fit the node face.** "call wait", "in flight", "skew penalty" and
  "utilisation" are longer than the labels that they replace. Step 6 checks each one on the board.
  The face row has 150 units after its glyph.
- **How the rule of kinds reaches the board.** A position, a width and a zoom are numbers, and
  the Board section of the glossary decides their unit words.
