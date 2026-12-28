# Glossary

**Canonical for the name of each domain term.** It defers to `STE-TERMS.md` for the STE rules.

**One name for each thing.** Each term has one row. The row gives its meaning in one sentence,
its form in the code, its word on the screen, its standard term and its unit. Phase 61 writes this
document, and `docs/roadmaps/61-one-name-for-each-thing.md` records each decision.

**This document is the authority for a name.** A new term gets its row in the commit that first
uses it. A rename needs the product owner, and one commit changes the row and each use of the
name.

**Some names in the code are not yet the names here.** Steps 4 to 6 of Phase 61 make the renames.
Each section has a table of the names that change, with the step that changes each one.

**The column "Standard term" gives the term of queueing theory or of the industry.** "Same" means
that the glossary uses that term. A symbol after it is the symbol of queueing theory. A dash means
that the field has no term for the thing.

## Rules for each context

| Rule                                           | What it says                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One value, one name                            | A value keeps one name from the place that makes it to each place that uses it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| The term of the field first                    | Use the term of queueing theory or of the industry. A project term needs a reason in the table "Project terms, and why"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A time states its statistic                    | A time that changes from request to request holds `P50`, `P99` or `Mean` in its name, for example `latencyP99Ms`. A field in a container whose name holds the statistic does not repeat it. A set value, for example `timeoutMs`, holds none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| A number states its unit, its term or its kind | A time ends in `Ms`, a rate ends in `Rps`, a size ends in `Bytes`, and an amount with no currency ends in `Units`. A term of the field is a quantity, and it is written as the field writes it, for example `errorRate`, `utilisation`, `replicas` or `trafficFactor`. A kind word comes last only where the name is not a quantity without it: `Share` from 0 to 1, `Ratio` for a quotient that can be more than 1, `Count`, `Index` or `Position`, as in `retryBudgetShare`. A percent ends in `Pct`. A field named `value`, `result`, `given` or `used` takes its unit from another field of its record, and `EPSILON` is the standard name of a tolerance. A section can name the words of a unit in a row "<name> unit", as the Board section does for a length in world units. A number that ends in one of those words states its unit, in that context only |
| A factor keeps its term                        | A factor that is a term of the field keeps the word `Factor`, as `trafficFactor`, `stretchFactor` and `replicationFactor` do. The product owner decided this on 2026-12-10, and it reverses "a factor is a ratio" of 2026-12-07                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A bare rate is requests/s                      | A bare "rate" means requests per second                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A share holds its noun                         | A rate that is a share always holds its noun: error rate, hit rate, timeout rate. In the code it keeps the word of the field, as `errorRate` does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The code can say more                          | A name in the code can add a qualifier or a kind to the word on the screen, as `hottestShardShare` does to "shard". It uses a different word only when its row gives the reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A reserved word has one meaning                | "Capacity", "ceiling" and "iteration" have one meaning in each context. A compound, for example "queue capacity", is a term of its own, with its own row and unit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| A key and a rule id change once                | Step 6 of Phase 61 renames the keys of a design file in the format `kzkt/design@1`, and `kzkt fmt` converts each file one time. A renamed rule id stays readable in a user's `kzkt.config.yaml`, and the reader says that it changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| A function starts with a verb                  | `code-style.md`, "Lead With A Verb", gives each verb and its meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| A person has one word                          | The person at the board is the user. A reader is a program that parses a design file, as in `FORMAT.md`. The person who decides what the product does is the product owner, not "the user". Records written before 2026-09-11 keep the old words, because they are the record                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Simulation

Six tables, one for each subject. A term is in one table, and the other tables use it.

### The solve

| Term           | Standard term         | Meaning                                                                                                                                                  | In code                                                        | On screen                   | Unit  |
| -------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------- | ----- |
| iteration      | fixed-point iteration | One pass that carries the load from each source through each edge, and then updates failures and retries                                                 | `IterationState`, `MAX_ITERATIONS`, `iterations`               | "iteration"                 | count |
| converge       | convergence           | The solve converges when no request class at any node changes by 0.01% of its load or more in one iteration                                              | `"converged"`, `isConverged`, `hasConverged`                   | "converges"                 | —     |
| fixed point    | Same                  | The loads at which the solve converges                                                                                                                   | —                                                              | —                           | —     |
| solve status   | —                     | How a solve ended. The table below gives the four values                                                                                                 | `SolveStatus`, the field `status`                              | —                           | —     |
| last iteration | —                     | The state after the final iteration of a solve, whatever its status                                                                                      | `LastIteration`, `LastIterationNode`                           | "the last iteration"        | —     |
| calm start     | —                     | A solve that starts from the loads of each first attempt, with no retries                                                                                | `"calm"`, `SolveStart`                                         | —                           | —     |
| storm start    | —                     | A solve that starts from the loads where each retried call spends each attempt that its budget allows                                                    | `"storm"`, `getAllAttemptLoads`, `STORM_FACTOR`                | "a storm"                   | —     |
| cycle          | Same                  | A path of edges that returns to the node where it starts                                                                                                 | `cycleNodeIds`, `waitCycleNodeIds`                             | "cycle"                     | —     |
| trial          | —                     | One pass of a search, which tries one rate, the trial rate                                                                                               | `trialRps`, `getTrial`, `MAX_CEILING_TRIALS`, `STALLED_TRIALS` | —                           | count |
| derivation     | —                     | The record that says how the solver got one number: the equation, its terms and the edges that added to it                                               | `Derivation`, `derivation`, `ceilingDerivation`, `derivations` | "Why", "Why it serves less" | —     |
| model limit    | —                     | Something that the solver ignores on each design                                                                                                         | —                                                              | —                           | —     |
| caveat         | —                     | A line in a component's file that says what the component does not do                                                                                    | `caveats`                                                      | "Caveats"                   | —     |
| issue          | —                     | What a rule or the solver found in a design. The list ranks the issues, and a scenario holds them back. The code says `Issue`, and said `Finding` before | `Issue`                                                        | "Issues", the tab           | —     |

| Solve status  | Meaning                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| `converged`   | The solve converged. Only this status makes the figures a fixed point                                          |
| `diverging`   | The iterations ran out, and in the last iteration the load still moved by more than 1% of the total            |
| `oscillating` | The iterations ran out, and the change of a load turned back in one iteration or more. This status comes first |
| `unfinished`  | The iterations ran out, and in the last iteration the load moved by 1% of the total or less                    |

A solve stops after 64 iterations. A load below 0.001 rps counts as 0.001 rps in the test of
convergence.

### Traffic and load

| Term               | Standard term                | Meaning                                                                                                                                              | In code                                                                      | On screen                                                                                             | Unit  |
| ------------------ | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----- |
| workload           | Same                         | The load pinned to a solve. It is not part of the design                                                                                             | `WorkloadInput`                                                              | "Traffic"                                                                                             | —     |
| rate limit         | Same                         | The most requests per second that a node lets in, as its provider or its gateway states it. It refuses the rest at once                              | the key `rateLimitRps`                                                       | "Rate limit", "Limit"                                                                                 | rps   |
| request class      | Same                         | One kind of request in a workload, with its own share of the traffic or its own fixed rate                                                           | `requestClass`, `requestClassId`, `byRequestClass`, the key `requestClasses` | "request", and "Requests" for the set                                                                 | —     |
| request class kind | —                            | Whether a request class reads or writes. A cache absorbs a read and cannot absorb a write                                                            | `RequestClassKind`, the key `kind`                                           | "Type" for the choice with "Read" and "Write", "reads" and "writes" for an amount, the tag "R" or "W" | —     |
| base rate          | —                            | The rate of a workload at a traffic factor of 1×. The traffic factor multiplies it                                                                   | the key `rps` of a workload                                                  | "Base rate"                                                                                           | rps   |
| traffic factor     | —                            | The number that multiplies each request class that has a share                                                                                       | `trafficFactor`                                                              | "Traffic, 3×"                                                                                         | ratio |
| factor unit        | —                            | A multiple of the design's base traffic. A number whose name ends in this word is a traffic factor                                                   | `Factor`                                                                     | "3×"                                                                                                  | ratio |
| headroom           | Same                         | The traffic factor where a node first stops being idle, healthy or failing, to the ladder's step. The headroom of a design is that of its worst node | `Headroom`, `useHeadroom`                                                    | the status as a verb: "saturates at ×2.4", "sheds at ×3", "holds to ×16"                              | ratio |
| recovery           | —                            | The highest traffic factor at which a solve from the storm start converges on the answer of the calm start                                           | `recoversUpTo`                                                               | "Recovers from a storm up to 4×"                                                                      | ratio |
| metastable failure | Same                         | A failure that continues after its trigger stops. In the solve, a storm start that converges on a worse answer                                       | —                                                                            | Step 6 chooses the words                                                                              | —     |
| vulnerable         | vulnerable state             | A design is vulnerable at a traffic factor above its recovery, because a storm there can start a metastable failure                                  | —                                                                            | Step 6 chooses the words                                                                              | —     |
| rate               | Same                         | Requests per second                                                                                                                                  | the suffix `Rps`                                                             | "rps"                                                                                                 | rps   |
| offered rate       | offered load, arrival rate λ | The rate that arrives at a node                                                                                                                      | `offeredRps`, `offered`                                                      | —                                                                                                     | rps   |
| demand             | Same                         | The rate that the ceiling search of a node must meet: the rate that its callers send, held to their ceilings                                         | `demandRps`                                                                  | —                                                                                                     | rps   |
| admitted rate      | Same                         | The rate that a node takes in: its capacity times its shed threshold. It refuses the rest                                                            | `admittedRps`                                                                | —                                                                                                     | rps   |
| conforming rate    | Same                         | The rate that a node's stated rate limit lets in. It refuses the rest at once                                                                        | `conformingRps`                                                              | —                                                                                                     | rps   |
| throughput         | Same, carried load           | The rate that a node serves                                                                                                                          | `throughputRps`                                                              | "throughput"                                                                                          | rps   |
| charged rate       | —                            | The offered rate, with each write counted at what it costs against a read                                                                            | `chargedLoad`                                                                | —                                                                                                     | rps   |
| sync call          | synchronous call             | A call on which the caller waits                                                                                                                     | `mode: "sync"`                                                               | —                                                                                                     | —     |
| async call         | asynchronous call            | A call on which the caller does not wait. An awaited async call is a sync call for latency and failure                                               | `mode: "async"`, `awaited`                                                   | "Asynchronous"                                                                                        | —     |
| fan-out            | Same                         | The calls that an edge makes to its target for each request that reaches its source. Ids and prose say "fan-out", and the key stays `fanout`         | the key `fanout`                                                             | "Fan-out"                                                                                             | ratio |

### Capacity and threads

| Term               | Standard term           | Meaning                                                                                                                                                       | In code                                            | On screen                                      | Unit                  |
| ------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------- | --------------------- |
| capacity           | Same, c·μ               | The most requests per second that a node can serve: its rate per replica times its replicas, and for a store no more than its hottest shard lets through      | `getCapacityAt`, `effectiveRps`, `Capacity`        | —                                              | rps                   |
| nominal capacity   | Same                    | The most requests per second that the replicas of a node serve at their stated rate, before a hot shard limits a store                                        | `nominalRps`                                       | the meter, for example "300 / 1.0k rps"        | rps                   |
| replica            | Same                    | One copy of a node that serves requests. The text says "replica", never "instance". The inspector heading "Fleet" stays                                       | the key `replicas`                                 | "Replicas"                                     | count                 |
| replica capacity   | Same                    | The most requests per second that one replica can serve                                                                                                       | the key `replicaCapacityRps`                       | "Capacity per replica"                         | rps                   |
| max replicas       | Same                    | The most replicas that an autoscaled fleet can reach                                                                                                          | the key `maxReplicas`                              | "Max replicas"                                 | count                 |
| utilisation        | Same, ρ                 | The charged rate of a node divided by its capacity. The text says "utilisation", never "busy" or "usage"                                                      | `utilisation`                                      | "utilisation"                                  | ratio                 |
| traffic intensity  | Same                    | The offered rate of a node divided by its capacity. It differs from utilisation where a write costs more than a read                                          | `trafficIntensity`                                 | "its own capacity"                             | ratio                 |
| spare capacity     | headroom                | The capacity of a node less its throughput                                                                                                                    | —                                                  | the meter                                      | rps                   |
| shed threshold     | load-shedding threshold | The utilisation above which a node refuses work and does not queue it                                                                                         | the key `shedAbove`                                | —                                              | ratio                 |
| shed share         | loss probability        | The share of the offered rate that a node does not serve                                                                                                      | `getShedShare`                                     | "Shed"                                         | share                 |
| target utilisation | Same                    | The utilisation that an autoscaled fleet scales its replicas to keep                                                                                          | the key `targetUtilisation`                        | "Holds at"                                     | share                 |
| concurrency        | concurrency limit       | The threads, the slots, the tickets or the connections of one replica. The text of the registry says "concurrency" for each of them                           | the key `concurrency`                              | "Concurrency per replica"                      | connections, requests |
| threads            | population, N           | The threads of the whole fleet: concurrency times replicas                                                                                                    | `threads`                                          | the term `threads`                             | count                 |
| servers            | Same, c                 | The requests that one replica works on at one time. Absent a declaration, its rate times its mean service time                                                | `servers`, the key `parallelServers`               | —                                              | count                 |
| in flight          | Same, L                 | The requests that a node holds at one time, against its limit                                                                                                 | `inFlight`, `inFlightRatio`                        | "in flight"                                    | count                 |
| backlog            | queue length, Lq        | The requests in flight beyond the limit, which wait in the queue                                                                                              | `backlog`                                          | "backlog"                                      | count                 |
| queue capacity     | buffer size, K          | The most requests that the queue of one replica holds                                                                                                         | the key `queueCapacity`                            | "Queue capacity"                               | count                 |
| shallow buffer     | finite buffer, M/M/c/K  | The places above the servers of a replica, when its threads and its queue leave 64 or fewer. Bursts fill them, so the node drops requests below its rate      | `ShallowBuffer`, `bufferCount`, `getShallowBuffer` | —                                              | count                 |
| burst drop         | blocking probability    | The share of the requests that a shallow buffer drops below the rate of its node                                                                              | `getBurstDropShare`                                | —                                              | share                 |
| stretch factor     | Same                    | The factor by which queueing stretches the service time of a node that is not full                                                                            | `stretchFactor`                                    | —                                              | ratio                 |
| service rate       | Same, c·μ               | The rate at which a full node works: the rate of its fleet, or its ceiling where that is lower                                                                | `serviceRps`                                       | —                                              | rps                   |
| closed network     | closed queueing network | The thread pool of one replica as a model: each thread holds one request, which works on a server and then waits on its calls                                 | `ClosedNetwork`, `getClosedNetworkRps`             | —                                              | —                     |
| ceiling            | —                       | In the text of the registry, the pool ceiling, and nothing else. The connections that a realtime server holds are its concurrency limit                       | `getPoolCeiling`, `derivePoolCeiling`, `ceilings`  | "Why it serves less"                           | rps                   |
| waited-on call     | —                       | The call that holds the most threads of a full node: the largest attempted rate times mean wait among the calls that hold its pool                            | `waitedOnEdgeId`                                   | "waits on", with the name of the node it calls | —                     |
| bottleneck         | Same                    | What holds a node or a design back: the limit that a node reaches first, or the node that reaches its limit first                                             | —                                                  | "Bottleneck"                                   | —                     |
| step               | knee                    | A rate at which the time of a request at a node jumps, because a queue that it waits on fills                                                                 | `isOnStep`, `STEP_MARGIN`                          | —                                              | rps                   |
| node status        | —                       | What a node does now, as one word. The table below gives the nine values                                                                                      | `NodeStatus`, the field `status`                   | the word on the node face                      | —                     |
| load status        | —                       | What the load does to the capacity of the node. The rules read it. It has the first seven values of the table below                                           | `LoadStatus`, the field `loadStatus`               | —                                              | —                     |
| past the break     | —                       | A figure that the model only estimates, because a node refuses calls, fails or never settles, or a node waits on one. A surface rounds it and marks it with ≈ | the fields `isPastBreak` and `isRatePastBreak`     | "≈800ms"                                       | —                     |
| cost units         | —                       | The cost of the design, the sum over its nodes, with no currency                                                                                              | `costUnits`                                        | —                                              | count                 |

| Node status   | On screen          | When                                             |
| ------------- | ------------------ | ------------------------------------------------ |
| `down`        | "down"             | The node has capacity and no replica runs        |
| `idle`        | "no traffic"       | No request arrives                               |
| `saturated`   | "saturated"        | The utilisation is 1 or more                     |
| `shedding`    | "shedding"         | The utilisation is above the shed threshold      |
| `limited`     | "rate limited"     | Its stated rate limit refuses load               |
| `queueing`    | "thread pool full" | The requests in flight reach the limit           |
| `healthy`     | "healthy"          | None of the above                                |
| `failing`     | "failing"          | The error rate is 1% or more                     |
| `unconverged` | "never settles"    | The node is on a loop whose load does not settle |

The solver tests the first seven values in the order of the table. They are the load status. The
node status is the first value that applies, in this order: `down`, `unconverged`, `saturated`,
`shedding`, `limited`, `queueing`, `failing`, `idle`, `healthy`. Only the nodes on the loop are
`unconverged`. A node that waits on the loop keeps its own word, and its figures show "—".

### Time

| Term                   | Standard term                    | Meaning                                                                                                                                                                                                                | In code                                                                                        | On screen                          | Unit |
| ---------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------- | ---- |
| latency                | Same, response time              | The time from when a request arrives at a node to when the node answers it                                                                                                                                             | `latencyP50Ms`, `latencyP99Ms`                                                                 | "p99"                              | ms   |
| response               | Same                             | What comes back from a call. It is never "answer"                                                                                                                                                                      | —                                                                                              | "response"                         | —    |
| p50, p99               | percentiles                      | The latency that 50% or 99% of the requests are faster than. "Quantile" names only the function of a share from 0 to 1                                                                                                 | the suffixes `P50Ms` and `P99Ms`                                                               | "p50", "p99"                       | ms   |
| path latency           | —                                | The sum of the latencies of the hops on one path                                                                                                                                                                       | —                                                                                              | —                                  | ms   |
| latency budget         | —                                | An allowance for a latency: a timeout or an objective. Never the sum of the hops                                                                                                                                       | —                                                                                              | —                                  | ms   |
| own work               | service time plus queueing delay | The service time of the node itself. In a node that is not full, the stretch factor stretches it                                                                                                                       | `ownWorkMeanMs`                                                                                | the term `ownWork`                 | ms   |
| service demand         | Same, D                          | The part of the own work that a request does on a server                                                                                                                                                               | `serviceDemandMeanMs`                                                                          | —                                  | ms   |
| call wait              | blocked time                     | The time that a request waits on its sync calls, while it keeps its thread                                                                                                                                             | `callWaitP50Ms`, `callWaitP99Ms`, `callWaitMeanMs`                                             | "call wait"                        | ms   |
| holding time           | Same                             | The time that a request keeps a thread for its own work and its calls: own work plus call wait                                                                                                                         | `holdingTimeMeanMs`                                                                            | the terms `ownWork` and `callWait` | ms   |
| effective holding time | —                                | Threads ÷ the most that the closed network of one replica serves: the holding time with the wait for a server                                                                                                          | `effectiveHoldingTimeMeanMs`                                                                   | —                                  | ms   |
| pool wait              | —                                | The time that a request waits for a thread. In a full node, threads ÷ service rate, less the holding time. Below the limit, the wait of the closed network, less the wait for a server that the stretch factor charges | `poolWaitMeanMs`, `poolWaitP99Ms`, and `poolWaitShare` for the share of the requests that wait | the term `poolWait`                | ms   |
| drain                  | drain time                       | The time that a full queue takes to empty at the service rate. A request in the queue waits this long for a free thread                                                                                                | `drainMs`                                                                                      | —                                  | ms   |
| network time           | network latency                  | The time that one call spends on the network, inside its timeout. Absent means zero                                                                                                                                    | the key `networkMs`                                                                            | "network"                          | ms   |
| timeout                | Same                             | How long a caller waits on a call before it stops                                                                                                                                                                      | `timeoutMs`                                                                                    | "Timeout (ms)"                     | ms   |
| latency objective      | service level objective          | The latency that a chain of calls must stay under                                                                                                                                                                      | —                                                                                              | —                                  | ms   |

A latency is the holding time, which is own work and call wait. In a full node, it is also the
drain and the pool wait.

### Failure and retries

| Term            | Standard term       | Meaning                                                                                                           | In code                                                                     | On screen            | Unit  |
| --------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------- | ----- |
| error rate      | Same                | The share of the requests that fail                                                                               | `errorRate`, `nodeErrorRate`, `inheritedErrorRate`, the key `errorRate`     | "errors"             | share |
| timeout rate    | Same                | The share of the attempts on an edge that reach their timeout                                                     | `timeoutRate`                                                               | —                    | share |
| failure parts   | —                   | The parts of the share of the calls on an edge that fail: refused by the breaker, failed at the target, timed out | `errorBreakdown`, `breakerRejectedRate`, `targetFailedRate`, `timedOutRate` | "Fails"              | share |
| availability    | Same                | The share of the requests of the system that succeed: 1 less the error rate                                       | `availability`                                                              | —                    | share |
| refused share   | —                   | The share of the offered rate that a stated rate limit refuses. On an edge, the share of its retried calls        | `getRefusedShare`, `getEdgeRefusedShare`, edge clause `refusedShare`        | "Refused", "refused" | share |
| token bucket    | Same                | How the event simulation applies a rate limit, with one second of tokens                                          | `takeToken`                                                                 | —                    | —     |
| attempts        | max attempts        | The most times that a caller sends one request, the first try included                                            | `attempts`, the key `attempts`                                              | "Attempts"           | count |
| retry budget    | Same                | The most extra load that retries can add, as a share of the load with no retries                                  | `retryBudgetShare`, the key `budgetShare`                                   | "Retry budget"       | share |
| amplification   | retry amplification | The attempted calls on an edge divided by its base calls. 1 is a call tried once                                  | `amplification`                                                             | "amplification"      | ratio |
| circuit breaker | Same                | A switch on an edge that stops the calls to a target that fails, for a time                                       | the key `circuitBreaker`, with `openShare` and `halfOpenProbes`             | —                    | —     |
| fallback        | Same                | What a caller answers when its call fails: nothing, a stale cache, a default, or a shed                           | the key `fallback`                                                          | —                    | —     |

### Data

| Term               | Standard term | Meaning                                                                                          | In code                       | On screen      | Unit  |
| ------------------ | ------------- | ------------------------------------------------------------------------------------------------ | ----------------------------- | -------------- | ----- |
| shard              | Same          | One part of the data of a store, with its own leader and copies                                  | `shards`, `hottestShardShare` | "Shards"       | count |
| replication factor | Same          | The copies of each shard: replicas ÷ shards                                                      | `replicationFactor`           | —              | count |
| key skew           | Same          | How uneven the keys of a store are, from 0 for even keys to 1                                    | the key `keySkew`             | "Key skew"     | share |
| skew penalty       | —             | How many times over an even key would out-serve this one                                         | `skewPenalty`                 | "skew penalty" | ratio |
| hit rate           | Same          | The share of the reads that a cache answers                                                      | the key `hitRate`             | "Hit rate"     | share |
| partition          | Same          | One part of an event stream that one consumer reads in order. A store has shards, not partitions | the key `partitions`          | "Partitions"   | count |

### Project terms, and why

| Term           | The term of the field            | Why the glossary keeps its own term                                              |
| -------------- | -------------------------------- | -------------------------------------------------------------------------------- |
| own work       | service time plus queueing delay | The field has no single noun for the sum                                         |
| call wait      | blocked time                     | "Blocked" does not say on what the thread waits                                  |
| threads        | population, N                    | On the board, a server is a node. The servers of a replica are a different count |
| backlog        | queue length, Lq                 | The node face says "backlog". "Queue length" reads as the queue capacity         |
| spare capacity | headroom                         | Headroom is a traffic factor of the whole design                                 |
| step           | knee                             | A knee is a bend in the curve of latency against rate. A step is a jump          |

### Names that change

| Today                                                                                                                | Becomes                                                                       | Step |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---- |
| `round`, `rounds`, and the `Round` types, as `RoundState`                                                            | `iteration`, `iterations`, and `Iteration` types, as `IterationState`         | 4, 6 |
| "round" and "pass", in the text of an issue                                                                          | "iteration"                                                                   | 6    |
| `"settled"`, `isSettled`                                                                                             | `"converged"`, `isConverged`                                                  | 6    |
| `"growing"`                                                                                                          | `"diverging"`                                                                 | 6    |
| `"growth-per-round"`, `growthPerRound`                                                                               | `"growth-per-iteration"`, `growthPerIteration`                                | 6    |
| `Settled`, `SettledNode`                                                                                             | `LastIteration`, `LastIterationNode`                                          | 5    |
| the field `outcome`                                                                                                  | `status`                                                                      | 6    |
| `STORM_RATIO`                                                                                                        | `STORM_FACTOR`                                                                | 4    |
| "loop", in the text of an issue                                                                                      | "cycle"                                                                       | 6    |
| the key `segments`, and `segment`, `segmentId`, `bySegment`                                                          | `requestClasses`, `requestClass`, `requestClassId`, `byRequestClass`          | 6    |
| "segment", in the workload panel                                                                                     | "request"                                                                     | 6    |
| "traffic multiplier", in the documents                                                                               | "traffic factor"                                                              | 6    |
| `acceptedRps`                                                                                                        | `admittedRps`                                                                 | 4    |
| `served`, and "served rate" in prose                                                                                 | "throughput" in prose                                                         | 6    |
| `latencyMs` and `latencyBreakdownMs`, the fields of a node's output                                                  | `latencyP99Ms`, `latencyP99BreakdownMs`                                       | 6    |
| `downstreamMs`, `downstreamP50Ms`, in the solver                                                                     | `callWaitP99Ms`, `callWaitP50Ms`                                              | 4    |
| `downstreamMs`, in the latency breakdown                                                                             | `callWaitMs`                                                                  | 6    |
| a `downstream` name that means the wait, as `hasDownstreamWait`                                                      | a `callWait` name, as `hasCallWait`                                           | 4    |
| "waiting", on the node face                                                                                          | "call wait"                                                                   | 6    |
| `holdMs`, in `rateFromConcurrency`                                                                                   | `serviceP50Ms`                                                                | 5    |
| `meanHoldMs`, the term `meanHold`                                                                                    | `holdingTimeMeanMs`, and two terms in the inspector: `ownWork` and `callWait` | 5    |
| `meanHoldIn`, `meanHolds`                                                                                            | a name with `effectiveHoldingTimeMeanMs`                                      | 5    |
| `poolWaitMs`                                                                                                         | `poolWaitMeanMs`                                                              | 5    |
| `workRps`                                                                                                            | `serviceRps`                                                                  | 4    |
| `Divergence.utilisation`                                                                                             | `trafficIntensity`                                                            | 6    |
| "usage", on the node face                                                                                            | "utilisation"                                                                 | 6    |
| "busy" and "usage", in the text of the rules                                                                         | "utilisation"                                                                 | 6    |
| "Idle", the status badge of a node                                                                                   | "No traffic"                                                                  | 6    |
| "instance", for a replica                                                                                            | "replica"                                                                     | 6    |
| `shedFraction`                                                                                                       | `getShedShare`                                                                | 4    |
| `isWaitEligible`, `waitEligibleEdges`                                                                                | `isAwaited`, `awaitedEdges`                                                   | 4    |
| "Ceiling", the label of the max replicas                                                                             | "Max replicas"                                                                | 6    |
| "request class" and "request type", on the screen and in the text of the rules                                       | "request"                                                                     | 6    |
| `congestion`, and the word in other names, as `nodeCongestion`                                                       | `stretchFactor`, as `nodeStretchFactor`                                       | 4    |
| "congestion" and "queueing factor", in prose                                                                         | "stretch factor"                                                              | 6    |
| the key `queueDepth`                                                                                                 | the key `queueCapacity`                                                       | 6    |
| "Max depth", the label of the queue capacity                                                                         | "Queue capacity"                                                              | 6    |
| `queueDepth`, in the output                                                                                          | `backlog`                                                                     | 6    |
| `occupancy: { inFlight, limit }`                                                                                     | `inFlight: { count, limit }`                                                  | 6    |
| "held", on the node face                                                                                             | "in flight"                                                                   | 6    |
| "throughput headroom", in `MODEL.md`                                                                                 | "spare capacity"                                                              | 6    |
| `copiesPerShard`                                                                                                     | `replicationFactor`                                                           | 4    |
| `nodeFailureRate`, `inheritedFailureRate`, `nodeErrorShare`, `inheritedErrorShare`                                   | `nodeErrorRate`, `inheritedErrorRate`                                         | 4    |
| `failureBySegment`, `failureByNodeSegment`, `errorShareByRequestClass`                                               | `errorRateByRequestClass`, `errorRateByNodeRequestClass`                      | 4    |
| `nodeRate`, `inheritedRate`, in `ErrorBreakdown`                                                                     | `nodeErrorRate`, `inheritedErrorRate`                                         | 6    |
| `attemptBudget`                                                                                                      | `attempts`                                                                    | 5    |
| "skew", on the node face                                                                                             | "skew penalty"                                                                | 6    |
| `trace`, `ceilingTrace`                                                                                              | `derivation`, `ceilingDerivation`                                             | 6    |
| "partition", for a store                                                                                             | "shard"                                                                       | 6    |
| "Partitions", the label of `shardCount` on a key-value store                                                         | "Shards"                                                                      | 6    |
| `oneShardCeiling`                                                                                                    | `oneShardCapacity`                                                            | 5    |
| "throughput ceiling", for the capacity of a node                                                                     | "capacity"                                                                    | 5    |
| "operating ceiling"                                                                                                  | "shed threshold"                                                              | 5    |
| `ceilingFromConcurrency`                                                                                             | a name that says "rate from concurrency"                                      | 5    |
| the largest value of congestion, as "ceiling"                                                                        | "cap"                                                                         | 5    |
| "the node's rate", for its limit                                                                                     | "the node's capacity"                                                         | 5    |
| `rateState`, `RateState`, `rateServed`, `rateFacts`, `rateRates`                                                     | a `capacityOnly` prefix, as `capacityOnlyState`                               | 5    |
| `MAX_CEILING_STEPS`, `STALLED_STEPS`                                                                                 | `MAX_CEILING_TRIALS`, `STALLED_TRIALS`                                        | 5    |
| `nextRps`, `tryRps`, `Point.rps`, for the rate that a trial tries                                                    | `trialRps`                                                                    | 4    |
| `askRps`, and the rate argument of the bracket functions, for the rate that a search must meet                       | `demandRps`                                                                   | 4    |
| `PoolSearch.excess`, `computeTrial`, and the arguments at and trial that hold it, for the function that tests a rate | `getTrial`                                                                    | 4    |
| "the caller's budget", for what reaches a caller                                                                     | "the caller waits on it", and "the caller's call wait"                        | 6    |
| "latency budget", for the sum of the hops on a path                                                                  | "path latency"                                                                | 6    |
| a value that changes its name on the way into a function                                                             | the name that it has where it is made                                         | 4    |

Phase 56 closed on 2026-12-09, so each row of this table can change now. The names
that this table leaves open come from an interview at their step.

**This table does not hold each number that has no unit, term or kind.** CS017 finds each exported constant and
each field of an exported type that has none, and the interview of step 4 names each one. The table holds the numbers of the rows above.

### Keys and rule ids that step 6 renames

The product owner decided each one on 2026-12-07. On 2026-12-10, a key that is a term of the field kept its name, and `shardCount` became `shards`, as `partitions` and `replicas` are. The keys change in the format `kzkt/design@1`, and `kzkt fmt`
converts each file to it one time. A key that only the registry uses changes with the code, and needs
no conversion, for example `shedAbove` and `baseErrorRate`.

The interviews of 2026-12-11 added the last eight rows. A renamed rule id stays readable in the
`ignore` list of `kzkt.config.yaml` and in `kzkt explain`, and the command says on stderr that the
id changed. `ignore` can also name an issue of the solver that can be switched off. The rule id
`spof.single-instance-store` keeps its name.

| Today                                      | Becomes                               | Where                     |
| ------------------------------------------ | ------------------------------------- | ------------------------- |
| `segments`                                 | `requestClasses`                      | The workload and profiles |
| `rpsPerReplica`                            | `replicaCapacityRps`                  | A node's params           |
| `queueDepth`                               | `queueCapacity`                       | A node's params           |
| `budget`                                   | `budgetShare`                         | The retry of an edge      |
| `openFraction`                             | `openShare`                           | A circuit breaker         |
| `shardCount`                               | `shards`                              | A node's params           |
| `datastore.hot-partition`                  | `datastore.hot-shard`                 | A rule id                 |
| `breaker.` and each id after it            | `circuit-breaker.` and the same id    | Rule ids                  |
| `rate:`                                    | `traffic:`                            | A request class           |
| `sync.no-timeout-into-saturated`           | `sync.without-timeout-into-saturated` | A rule id                 |
| `fanout.into-loaded-dependency`            | `fan-out.into-loaded-dependency`      | A rule id                 |
| `scale.autoscaler-at-ceiling`              | `scale.autoscaler-at-max-replicas`    | A rule id                 |
| `service.thread-pool-full-near-capacity`   | `service.thread-pool-full`            | A rule id                 |
| `service.thread-pool-full-utilisation-low` | `service.thread-pool-full`            | A rule id                 |
| `atAutoscaleCeiling`                       | `atMaxReplicas`                       | The node clause of a rule |
| `solve.still-settling`                     | `solve.still-converging`              | An issue of the solver    |
| `via`                                      | `waypoints`                           | The route of an edge      |
| "node"                                     | `nodeId`                              | An end of an edge         |
| "share"                                    | `trafficShare`                        | An edge                   |
| `errorThreshold`                           | `errorRateThreshold`                  | A circuit breaker         |
| "source"                                   | `entryNodeId`                         | A request class           |

These keys follow the rules already: `replicas`, `concurrency`, `errorRate`, `hitRate`, `keySkew`,
`partitions`, `fanout`, `attempts`, `halfOpenProbes`, `timeoutMs`, `networkMs`, `serviceTimeP50Ms`,
`serviceTimeP99Ms`, `openMs` and `payloadBytes`. The rule id
`solve.did-not-converge` agrees with the glossary now.

### What the glossary found

- **`strategic-ddd.md` says to avoid `WorkloadInput`, and the code uses it.** Commit `a698eae2`
  chose `WorkloadInput` on 2026-08-25. A text replacement in the same commit also changed the
  row of the words to avoid. Step 6 corrects the row.
- **The workload dialog has the accessible name "WorkloadInput".** The same replacement changed
  `aria-label="Workload"` in `traffic-control.tsx`. A screen reader says the name of a type.
- **Two documents gave pool wait two meanings.** `MODEL.md` said that a request in a full node
  waits for a free thread. The comment on `poolWaitMs` said that the request keeps its thread.
  The product owner chose the comment on 2026-12-07: the wait for a free thread is the drain.
  `MODEL.md` changed.
- **A comment gives the wrong formula for utilisation.** `node-figures.ts` says that the figure
  is the offered rate over the rate of the fleet. The solver divides the charged rate by the
  capacity.

## Registry

Three tables, one for each subject. A term is in one table, and the other tables use it. The
product owner decided the names of this section in an interview on 2026-12-11.

### Files and ids

| Term             | Standard term | Meaning                                                                                                                                                    | In code                                       | On screen                                  | Unit |
| ---------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------ | ---- |
| component        | —             | One kind of node that the registry defines in one YAML file, for example the SQL store                                                                     | `ComponentDefinition`, `COMPONENT_REGISTRY`   | "Components", in the palette               | —    |
| rule             | —             | A check in the registry that reports an issue when its condition is true                                                                                   | `Rule`, `RULES`                               | —                                          | —    |
| scenario         | —             | A problem that a user can load: a brief, a starter design, a workload and objectives                                                                       | `Scenario`, `SCENARIOS`                       | —                                          | —    |
| difficulty       | —             | How hard a scenario is, as its file states it: easy, medium or hard. The screen does not show it                                                           | the key `difficulty`                          | —                                          | —    |
| id               | —             | The name of a component, a rule or a scenario. The name of its file is the id with each dot written as a dash. A design file and `kzkt.config.yaml` use it | the field `id`, the key `component` of a node | the rule id, in the output of `kzkt check` | —    |
| title            | —             | The name of a component, a rule or a scenario on the screen, in sentence case                                                                              | the key `title`                               | "SQL store", in the palette                | —    |
| archetype        | —             | One of the seven behaviours that a component takes its formulas from                                                                                       | `Archetype`                                   | —                                          | —    |
| category         | —             | The group of a component in the palette. The file holds a kebab-case id, and the screen shows its label. No formula reads it                               | `category`                                    | "Storage"                                  | —    |
| registry version | FNV-1a hash   | A hash of the component files, which changes when one of the files changes                                                                                 | `REGISTRY_VERSION`, `RULES_VERSION`, `fnv1a`  | —                                          | —    |
| index by id      | —             | A map from each id to its item, which stops with an error on a duplicate id                                                                                | `buildIndexById`                              | —                                          | —    |

### Declared figures and params

| Term            | Standard term | Meaning                                                                                                                                                                                                                                                                           | In code                                                                              | On screen                                     | Unit |
| --------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------- | ---- |
| baseline        | —             | The figures that a component declares for its own work: service time, concurrency, errors, cost and sharding. Their names say "baseline", never "capacity"                                                                                                                        | `Baseline`, the key `baseline`, `baselineReadersByField`, `CITED_BASELINE_FIELDS`    | —                                             | —    |
| capacity        | Same, c·μ     | A request rate, and nothing else, in the text and the labels of the registry                                                                                                                                                                                                      | the key `replicaCapacityRps`                                                         | "Capacity per replica"                        | rps  |
| pool            | Same          | A word that always takes its noun: a connection pool, a thread pool or a backend pool                                                                                                                                                                                             | —                                                                                    | —                                             | —    |
| solver field    | —             | A figure of a component that the solver reads and that a param can change                                                                                                                                                                                                         | `SolverField`, `CONFIDENCE_KEY`, `SOLVER_FIELD_DOMAIN`                               | —                                             | —    |
| setting scope   | —             | What a setting holds for: the whole node, or each of its replicas. Shards and key skew hold for the node. Each other solver field holds for one replica. A param that feeds no solver field states its scope                                                                      | `SettingScope`, `SOLVER_FIELD_SCOPE`, `getParamScope`, the key `scope`               | "Fleet", "Performance"                        | —    |
| fixed replicas  | —             | A component whose replicas the team cannot change, such as a client or a third-party API. The board offers no stepper and no autoscaling for it                                                                                                                                   | the key `fixedReplicas`                                                              | —                                             | —    |
| confidence tier | —             | How the registry knows a default figure: from a benchmark, a vendor claim, a rule of thumb or an estimate                                                                                                                                                                         | `ConfidenceTier`, `"benchmarked"`, `"vendor-claim"`, `"rule-of-thumb"`, `"estimate"` | —                                             | —    |
| citation        | —             | The source of a figure: its confidence tier, a link and the date when someone read the link. Its note says only what the figure rests on: the source, the assumption, and when the figure is wrong                                                                                | `Cited`, `url`, `readOn`                                                             | —                                             | —    |
| param           | parameter     | A setting of a node that a user can change in the inspector                                                                                                                                                                                                                       | `Param`                                                                              | the label of the param                        | —    |
| label           | —             | The words of a param: the term of the key. What a count counts is the unit of the param, as `connections`, and not a word in the label. A label that names a time in the word of its component, as "Added latency (p50)", keeps that word, and its help text starts with the term | `label`                                                                              | "Concurrency per replica"                     | —    |
| unit            | Same          | The unit of a number param or of an objective                                                                                                                                                                                                                                     | `Unit`, `"share"`, `"usd-per-month"`                                                 | —                                             | —    |
| port            | Same          | An input or an output that a component declares by name, which an edge end can name                                                                                                                                                                                               | `Port`, the key `ports`                                                              | "Callers" for an input, "Calls" for an output | —    |
| kind            | discriminant  | The key that says which variant of a union a record is. Each union uses it                                                                                                                                                                                                        | `kind`                                                                               | —                                             | —    |

### Rules and scenarios

| Term                         | Standard term           | Meaning                                                                                                                                                   | In code                                    | On screen                         | Unit  |
| ---------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------- | ----- |
| fix                          | —                       | How the board helps with an issue. A change states the field that it sets and how it calculates the value. An ask names a figure that only the user knows | `Fix`, `ChangeFix`, `AskFix`, `valueFrom`  | "Preview fix", "Set network time" | —     |
| scale-out search             | —                       | The kind of fix that searches for the replicas or the shards at which a node meets its condition                                                          | `scaleOutSearch`                           | —                                 | —     |
| replicas for utilisation     | —                       | The kind of fix that gives the replicas at which a node meets its target utilisation                                                                      | `replicasForUtilisation`                   | —                                 | count |
| replicas that refuse nothing | —                       | The kind of fix that gives the replicas at which the target of an edge refuses no request, for its rate or for its threads                                | `replicasThatRefuseNothing`                | —                                 | count |
| retry budget first           | —                       | The key of a fix that offers a retry budget on the calls before it changes the field that it names                                                        | the key `retryBudgetFirst`                 | —                                 | —     |
| caller wait (fix)            | —                       | The kind of fix that sets a timeout from the caller wait on an edge at a higher traffic factor                                                            | `callerWait`                               | —                                 | —     |
| margin factor                | —                       | The number that a timeout fix multiplies the caller wait by                                                                                               | the key `marginFactor`                     | —                                 | ratio |
| ceiling                      | —                       | In the text of the registry, the pool ceiling, and nothing else                                                                                           | —                                          | —                                 | —     |
| limit                        | Same                    | In the text of the registry, each other bound                                                                                                             | —                                          | —                                 | —     |
| objective                    | service level objective | A limit that a scenario grades a design against                                                                                                           | `metric`, `op`, `value`, `unit`            | —                                 | —     |
| error rate objective         | —                       | An objective on the error rate, as a share from 0 to 1, as each other error rate is                                                                       | the metric `errorRate`, the unit `"share"` | a percent                         | share |
| trust zone                   | —                       | A group with the tag `trust-zone`, which marks a network boundary or a security boundary                                                                  | the tag `trust-zone`                       | —                                 | —     |

### Names that change

The column "Step" gives the step of Phase 61 that makes each rename. Step 6 changes what a user
or a design file sees: a screen word, a key or a rule id. Step 4 changes a name that only the code
sees.

| Today                                                                                                                                      | Becomes                                                                                                                                                    | Step |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| "name", the key of a component                                                                                                             | `title`                                                                                                                                                    | 6    |
| "meta.title", in a component, a rule or a scenario file                                                                                    | nothing: no file sets it, and the key goes                                                                                                                 | 6    |
| the titles of the components, in title case, as "SQL Store" and "Message Queue"                                                            | sentence case, as "SQL store" and "Message queue"                                                                                                          | 6    |
| the stored values of a category, as "Traffic & Edge"                                                                                       | the ids `"external"`, `"networking"`, `"compute"`, `"storage"`, `"messaging"`, with the labels "External", "Networking", "Compute", "Storage", "Messaging" | 6    |
| the labels of one key, as "Connections per replica" and "Concurrency per replica"                                                          | the term of the key, then the word of the component, as "Concurrency per replica (connections)"                                                            | 6    |
| "ceiling", in the text of the registry, for each other bound                                                                               | "limit"                                                                                                                                                    | 6    |
| "Ceiling", in the text of a rule, for the max replicas                                                                                     | "Max replicas"                                                                                                                                             | 6    |
| "threads", "slots" and "tickets", in the text of the registry, for the concurrency                                                         | "concurrency"                                                                                                                                              | 6    |
| "pool", alone, in the text of the registry                                                                                                 | "connection pool", "thread pool" or "backend pool"                                                                                                         | 6    |
| "Upstream" and "Downstream calls", the labels of a port                                                                                    | "Callers" for an input, "Calls" for an output                                                                                                              | 6    |
| "upstream" and "downstream", in the text of the registry                                                                                   | "callers" and "dependencies"                                                                                                                               | 6    |
| "latency budget", for the sum of the hops on a path                                                                                        | "path latency"                                                                                                                                             | 6    |
| a confidence note with a history, the name of an internal document, a teaching aim, a key of the code or a claim that the product reversed | a note that says only what the figure rests on                                                                                                             | 6    |
| "fanout", in a rule id and in prose                                                                                                        | "fan-out"                                                                                                                                                  | 6    |
| the component ids, as "net.api_gateway"                                                                                                    | the name of the file in kebab case, as "api-gateway"                                                                                                       | 6    |
| the strategy `"round_robin"`                                                                                                               | `"round-robin"`                                                                                                                                            | 6    |
| the unit "usd_month"                                                                                                                       | `"usd-per-month"`                                                                                                                                          | 6    |
| the group tag "trust_zone"                                                                                                                 | "trust-zone"                                                                                                                                               | 6    |
| the error rate objective of a scenario, in `"percent"`                                                                                     | a share, with a new unit `"share"`                                                                                                                         | 6    |
| the file of a rule or a scenario, as `breaker-would-trip.yaml`                                                                             | its id with each dot written as a dash, as `circuit-breaker-would-be-tripping.yaml`                                                                        | 4    |
| `onCallerBudget`, the key of a rule's edge condition                                                                                       | `awaited`                                                                                                                                                  | 4    |
| `margin`, the key of a timeout fix                                                                                                         | `marginFactor`                                                                                                                                             | 4    |
| `capacitySearch`, the kind of fix                                                                                                          | `scaleOutSearch`                                                                                                                                           | 4    |
| `CITED_CAPACITY_FIELDS`, `statedCapacityFields`                                                                                            | `CITED_BASELINE_FIELDS`, `statedBaselineFields`                                                                                                            | 4    |
| `validateComponent`, `validateRule`, `validateScenario`, `validateAgainst`                                                                 | `parseComponent`, `parseRule`, `parseScenario`, `parseWithSchema`                                                                                          | 4    |
| `checkStarters`, `checkSupersession`                                                                                                       | `assertStarterIntegrity`, `assertNoSupersessionCycle`                                                                                                      | 4    |
| `loadComponentRegistry`, `loadRuleRegistry`, `loadScenarioRegistry`                                                                        | `buildComponentRegistry`, `buildRuleRegistry`, `buildScenarioRegistry`                                                                                     | 4    |

The component ids that step 6 renames. They change in the format `kzkt/design@1`, and `kzkt fmt`
converts each file one time.

| Today                | Becomes           |
| -------------------- | ----------------- |
| "net.api_gateway"    | "api-gateway"     |
| "compute.app_server" | "app-server"      |
| "cache.redis"        | "cache"           |
| "cache.cdn"          | "cdn"             |
| "traffic.client"     | "client"          |
| "storage.archive"    | "cold-storage"    |
| "stream.log"         | "event-stream"    |
| "storage.keyvalue"   | "keyvalue-store"  |
| "net.load_balancer"  | "load-balancer"   |
| "storage.nosql"      | "nosql-store"     |
| "storage.object"     | "object-store"    |
| "stream.topic"       | "pubsub-topic"    |
| "queue.broker"       | "queue"           |
| "compute.realtime"   | "realtime-server" |
| "storage.search"     | "search-index"    |
| "net.sidecar"        | "sidecar"         |
| "storage.sql"        | "sql-store"       |
| "storage.vector"     | "vector-store"    |
| "compute.worker"     | "worker"          |

### What the glossary found

- **A scenario wrote its error rate objective in percent.** Each other error rate is a share from
  0 to 1. The objective becomes a share, and the panel still shows a percent.
- **The `capacity:` block of a component held more than capacity.** It held service time, errors,
  cost and sharding. The block became `baseline:`, and capacity means only a request rate.
- **"Ceiling" had six meanings in the registry.** The text used it for a rate, a concurrency, a
  shard count and a quota. Only the pool ceiling keeps the word. The max replicas shows as "Max
  replicas".
- **A registry item had three keys for its name.** A component used `name`, a rule and a scenario
  used `title`, and each file could also set `meta.title`, which no file set. `title` is the one
  key now.
- **One fact had three names.** A design file says `awaited`, a rule said `onCallerBudget`, and
  the solver said `isWaitEligible`. Each one follows the design file.

## Git provider

Three tables, one for each subject. A term is in one table, and the other tables use it. The
product owner decided the names of this section in an interview on 2026-12-11.

### Connections and credentials

| Term              | Standard term        | Meaning                                                                                                                                                                                       | In code                                                                                                             | On screen                            | Unit |
| ----------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ---- |
| Git provider      | —                    | GitHub or GitLab. The screen says "Git provider", never a bare "provider", and each name keeps the casing of the company                                                                      | `GitProvider`, `gitProvider`, `GIT_PROVIDER_NAME`, `gitProviderName`                                                | "GitHub", "GitLab"                   | —    |
| host              | Same                 | The address of one server of a Git provider, for example a GitLab server that a team runs. The screen and the code say "host", never "hostname"                                               | `GitProviderHost`, `host`                                                                                           | "host"                               | —    |
| connection        | account (Auth.js)    | The record for one host that the user signed in with or connected to                                                                                                                          | `GitProviderConnection`, `GitProviderConnections`, `buildConnectionKey`, `connectionKey`, the JWT key `connections` | "Connections"                        | —    |
| public connection | —                    | A connection with no credential, which the browser can see                                                                                                                                    | `PublicConnection`, `buildPublicConnections`                                                                        | —                                    | —    |
| credential        | access token (OAuth) | The token part of a connection: an access token, a refresh token and the time when it expires                                                                                                 | `GitProviderCredential`, `toCredential`, `withCredential`                                                           | —                                    | —    |
| credential status | —                    | The state of a credential: `active`, `refresh-due`, `expired` (its time ran out), `revoked` (the Git provider refused it) or `unavailable` (not configured, or the network failed: try again) | `credentialStatus`, the tag `kind`                                                                                  | —                                    | —    |
| refresh           | Same (OAuth)         | To get a new access token with the refresh token of a credential. Never "renew"                                                                                                               | `shouldRefresh`, `refreshCredential`                                                                                | —                                    | —    |
| state nonce       | state (OAuth)        | The random value that ties the answer of a Git provider to the connect request that started it                                                                                                | `stateNonce`                                                                                                        | —                                    | —    |
| installation      | Same (GitHub App)    | The GitHub App on an account, which grants the repositories that the app can list                                                                                                             | `buildInstallUrl`, `installUrl`                                                                                     | "install"                            | —    |
| signed-in account | account (Auth.js)    | The shape that Auth.js gives at sign-in, which the app changes into a connection                                                                                                              | `SignedInAccount`                                                                                                   | —                                    | —    |
| connection source | —                    | How a connection started: at sign-in, or through the connect flow                                                                                                                             | `ConnectionSource`, `"sign-in"`, `"connect"`                                                                        | —                                    | —    |
| capability        | scope (OAuth)        | What a connection lets the app do: identify the user only, or also list and push repositories                                                                                                 | `GitProviderCapability`, `"identity"`, `"repositories"`, `GRANTED_CAPABILITY`                                       | "Connected, with repository access." | —    |
| scope             | Same (OAuth)         | The grant that a connection asks the Git provider for, from which the app gets its capability                                                                                                 | `CONNECT_SCOPES`                                                                                                    | —                                    | —    |
| token response    | Same (OAuth)         | The answer of the token endpoint to an authorization code or to a refresh token                                                                                                               | `TokenResponse`                                                                                                     | —                                    | —    |
| HTTP status code  | status code (HTTP)   | The number that a Git provider gives with a failed answer, for example 401. Its variable is `httpStatusCode`, and never `status`                                                              | `httpStatusCode`                                                                                                    | —                                    | —    |
| JWT session       | Same (Auth.js)       | The signed cookie that holds the session and the connections of the user                                                                                                                      | the JWT key `connections`                                                                                           | —                                    | —    |
| expiry            | —                    | The time when a credential stops working, in milliseconds after the epoch                                                                                                                     | `expiresAtMs`, `REFRESH_WINDOW_MS`                                                                                  | —                                    | ms   |
| now               | —                    | The current time, in milliseconds after the epoch, which a function gets as an argument                                                                                                       | `nowMs`                                                                                                             | —                                    | ms   |
| wire time         | —                    | A time that OAuth, Auth.js or a cookie gives in seconds, which keeps its name from the wire                                                                                                   | `expires_in`, `expires_at`, `CONNECT_STATE_MAX_AGE_SECONDS`                                                         | —                                    | s    |

### Repositories and designs

| Term                 | Standard term               | Meaning                                                                                           | In code                                                  | On screen                       | Unit  |
| -------------------- | --------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------- | ----- |
| repository           | Same                        | One repository on a host, named by its Git provider, its host and its project path                | `Repository`, `buildRepositoryKey`, `buildRepositoryUrl` | —                               | —     |
| provider repository  | —                           | A repository as its Git provider lists it                                                         | `ProviderRepository`                                     | —                               | —     |
| snapshot             | —                           | A local state at one moment, and nothing else                                                     | `LocalRepositorySnapshot`                                | —                               | —     |
| origin               | Same (git)                  | The remote of a repository, and nothing else                                                      | `origin`                                                 | —                               | —     |
| commits ahead        | ahead (git)                 | The commits on a local branch that its remote does not have                                       | `commitsAhead`                                           | —                               | count |
| design path          | —                           | The path of a design file in a repository, with its extension                                     | `designPath`                                             | —                               | —     |
| design name          | —                           | The path of a design file with no extension                                                       | `designName`                                             | —                               | —     |
| slug                 | Same                        | A design name that the app makes from a title, which never ends in "-"                            | `MAX_SLUG_LENGTH`                                        | —                               | count |
| design address       | —                           | The segments of a URL that name a host, a repository or a design                                  | `DesignAddress`, `ADDRESS_SEPARATOR`                     | —                               | —     |
| proposal             | pull request, merge request | A change from a branch that the user asks the owners of a repository to merge                     | `Proposal`, `PROPOSAL_NOUN`                              | "pull request", "merge request" | —     |
| base branch          | Same (git)                  | The branch that a proposal asks to merge into                                                     | `baseBranch`                                             | —                               | —     |
| draft commit message | —                           | The commit message that the app suggests, which the user can change                               | `DraftCommitMessage`, `buildDraftCommitMessage`          | —                               | —     |
| port                 | port (ports and adapters)   | The one interface that each Git provider implements, which lists the repositories of a connection | `GitProviderPort`, `createGitProviderPort`               | —                               | —     |

### Rate limits

| Term               | Standard term           | Meaning                                                                                                                           | In code                                                       | On screen | Unit  |
| ------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------- | ----- |
| rate budget        | rate limit              | What a Git provider says is left of its request quota                                                                             | `RateBudget`, `toBudget`                                      | —         | —     |
| request limit      | `X-RateLimit-Limit`     | The requests that a Git provider permits in one window                                                                            | `requestLimit`                                                | —         | count |
| requests remaining | `X-RateLimit-Remaining` | The requests that are left in the current window                                                                                  | `requestsRemaining`                                           | —         | count |
| reset time         | `X-RateLimit-Reset`     | The time when a new window starts, in milliseconds after the epoch                                                                | `resetAtMs`                                                   | —         | ms    |
| rate limiter       | Same                    | The limit that the app puts on the requests through its own git proxy. `tryAcquire` takes one request from the window, or refuses | `RateLimiter`, `tryAcquire`, `requestLimit`, `windowEndsAtMs` | —         | —     |
| too many requests  | Same (HTTP 429)         | The refusal at HTTP 429, from a Git provider or from the git proxy                                                                | `"too-many-requests"`                                         | —         | —     |
| API path           | —                       | The path of one request to the API of a Git provider                                                                              | `apiPath`                                                     | —         | —     |

### Project terms, and why

| Term       | The term of the field | Why the glossary keeps its own term                                                                                              |
| ---------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| connection | account               | Auth.js gives an account at sign-in. A connection is one for each host, and the user can have a connection that is not a sign-in |
| capability | scope                 | The scopes are different strings for each Git provider. A capability is one of two values that the app acts on                   |

### Names that change

The column "Step" has the meaning that it has in the Registry section.

| Today                                                                              | Becomes                                                               | Step |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---- |
| "outcome", the tag of a client result                                              | `kind`                                                                | 4    |
| "status", the tag of a credential                                                  | `kind`                                                                | 4    |
| "stale", for a credential in its refresh window                                    | `isRefreshDue`, `refreshDueKeys`, and "due for a refresh" in comments | 4    |
| "expired", for a refusal or a network error                                        | `"revoked"` or `"unavailable"`                                        | 4    |
| `isStale`, `findStaleKeys`                                                         | `isRefreshDue`, `findRefreshDueKeys`                                  | 4    |
| `needsRefresh`                                                                     | `shouldRefresh`                                                       | 4    |
| "renew", in prose                                                                  | "refresh"                                                             | 4    |
| "allow", the method of a rate limiter                                              | `tryAcquire`                                                          | 4    |
| "limit" and "until", in the rate limiter of the git proxy                          | `requestLimit`, `windowEndsAtMs`                                      | 4    |
| the outcome `"rate-limited"`                                                       | `"too-many-requests"`                                                 | 4    |
| the refusal `"not-connected"` of the git proxy, for a request with no session      | `"not-signed-in"`                                                     | 6    |
| `RepositorySnapshot`                                                               | `ProviderRepository`                                                  | 4    |
| `GitProviderConnectionSnapshot`, `summariseConnections`                            | `PublicConnection`, `buildPublicConnections`                          | 4    |
| `createGithubPort`, `createGitlabPort`                                             | `createGitHubPort`, `createGitLabPort`                                | 4    |
| "hostname", on the screen, and the aria-label "GitProvider hostname"               | "host", and "Git provider host"                                       | 6    |
| a bare "provider", on the screen                                                   | "Git provider"                                                        | 6    |
| `getAll`, and its argument "path"                                                  | `fetchAllPages`, `apiPath`                                            | 4    |
| `readConnectionRepositories`                                                       | `fetchConnectionRepositories`                                         | 4    |
| `readConnections`, which parses a value                                            | `parseConnections`                                                    | 4    |
| `getConnectionByHost`, `getConnectionByKey`                                        | `findConnectionByHost`, `findConnectionByKey`                         | 4    |
| "state", in the connect flow                                                       | `stateNonce`                                                          | 4    |
| "key", for the key of a connection                                                 | `connectionKey`                                                       | 4    |
| "status", for an HTTP status code                                                  | `httpStatusCode`                                                      | 4    |
| "status", the field of a public connection that holds the status of its credential | `credentialStatus`                                                    | 4    |
| "base", in a proposed change                                                       | `baseBranch`                                                          | 4    |
| `DraftMessage`                                                                     | `DraftCommitMessage`                                                  | 4    |
| the slug length `60`                                                               | `MAX_SLUG_LENGTH`                                                     | 4    |
| the file `storage/session.ts`                                                      | `storage/credential-exchange.ts`                                      | 4    |
| `now`, for the current time                                                        | `nowMs`                                                               | 4    |
| `unpushed`                                                                         | `commitsAhead`                                                        | 4    |
| the name of a found design, and the design of a design address                     | `designName`                                                          | 4    |

### What the glossary found

- **`RefreshResponse` also parsed the first token.** The token endpoint gives the same answer to an
  authorization code and to a refresh token. The name said refresh only, so it becomes
  `TokenResponse`.
- **Two types held one repository.** Workspace had a copy of `Repository` with the Git provider as
  a string. The Zod type of the Git provider context replaces it.
- **"Expired" had three meanings.** A credential whose time ran out, a credential that the Git
  provider refused, and a network error all read as "expired". Five states replace the one word.
- **"Snapshot" had three meanings.** What a Git provider lists, a connection with no credential,
  and a local state. Only the local state keeps the word.

## Board

Six tables, one for each subject. A term is in one table, and the other tables use it. The
product owner decided the names of this section in interviews on 2026-12-11.

A length on the board is in world units, and its name has no suffix for the unit. A number whose
name ends in a word of the row "world unit" is a length in world units. A length on the screen
is in pixels, and its name ends in `Px`. "Card" is a word of the code only. The screen says
"node".

### Nodes and cards

| Term      | Standard term | Meaning                                                                                                                             | In code                                                                                                                                                   | On screen                                             | Unit  |
| --------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----- |
| node      | Same          | One component in the design, with its id and its params                                                                             | `NodeInstance`, `nodeId`                                                                                                                                  | "node", in the menu, the undo labels and the refusals | —     |
| label     | —             | The text that a user gives a node or an edge, which the board shows beside it. It is never "name", and it does not identify an edge | the key `label`, `getLabelPoint`, `LABEL_WIDTH`, `LABEL_HEIGHT`, `labelHeight`, `labelPadTop`, `labelPadBottom`, `waitedOnLabel`                          | the text above a node                                 | —     |
| card      | —             | The square that the board draws for a node, 192 by 192 world units, with its centre at the position of the node                     | `CARD_SIZE`, `getCardBounds`, `isOnCard`                                                                                                                  | "node"                                                | world |
| stack     | —             | The copies of a card that the board draws behind it, one for each replica after the first, to a limit                               | `getStackCount`, `getStackedCardBounds`                                                                                                                   | —                                                     | count |
| extent    | —             | The area that a node fills on the board: its card, the rise of its crest above the card and its footer below the card               | `extentByNode`, `getExtentBounds`, `getExtentSize`, `nearExtents`, `buildExtentsAround`, `extents`, `getDesignExtentBounds`                               | —                                                     | world |
| bounds    | bounding box  | The last word of a name that holds a rectangle, as in `getCardBounds`. It is not a term of its own                                  | `WorldRect`, the suffix `Bounds`                                                                                                                          | —                                                     | world |
| badge     | Same          | A small disc that shows a state: the status of a node, or an issue or an asynchronous call on an edge. It is never a "mark"         | `StatusBadge`, `EdgeBadgeKind`, `BadgeLevel`, `getBadgeLevel`, `EDGE_BADGE_RADIUS`, `findEdgeBadgeAt`, `getEdgeBadgeCentre`, `FAULT_BADGES`, `edgeBadges` | a tooltip, with no word                               | —     |
| badge row | —             | The row of status badges in the footer of a card, in groups                                                                         | `BADGE_ROW`, `StatusBadgeRow`, `badgeGroupCounts`, `toBadgeGroupCounts`, `BADGE_GAP`, `BADGE_PITCH`, the hit kind `"badgeGroup"`                          | —                                                     | world |
| footer    | —             | The band below a card that holds its badge row. The card grows over it only while it has a badge, and the extent always includes it | `getFooterDrop`, `getOpenFooterDrop`, `getDrawnCardBounds`, `toDrawnPort`, `toDrawnAttachment`, `createFooterHold`, `createFooterEase`                    | —                                                     | world |

### Ports and ends

| Term           | Standard term      | Meaning                                                                                                            | In code                                                                                                                   | On screen                                     | Unit  |
| -------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ----- |
| side           | port side (ELK)    | One of the four sides of a card: top, right, bottom or left                                                        | `EdgeSide`, `getFacingSide`, `getNearestSide`, `getPortsPerSide`                                                          | —                                             | —     |
| side tests     | —                  | The two tests of a side: top or bottom, and left or right                                                          | `isTopOrBottom`, `isLeftOrRight`                                                                                          | —                                             | —     |
| panel side     | —                  | The side of a mark where its hover panel opens. It is not a side of a card                                         | `PanelSide`, `panelSide`                                                                                                  | —                                             | —     |
| port           | Same (ELK)         | A fixed place on a side of a card where an edge end can attach. The next port is one grid step away                | `PORT_PITCH`, `PORT_INSET`, the hit kind `"port"`, `findApproachedPort`                                                   | "ports", in the edge panel                    | —     |
| slot           | —                  | The index of a port on its side, in reading order, as a design file writes it                                      | the key `slot`, `EdgeSlot`                                                                                                | —                                             | count |
| offset         | —                  | A world coordinate along a side of a card, and nothing else                                                        | `getPortOffset`, `getPointAtOffset`, `buildOffsetsAlong`, `buildAlignedOffsets`, `offsets`                                | —                                             | world |
| lattice index  | —                  | The place of a port on its side, as a count of port pitches from the middle of the side                            | `getLatticeIndex`, `MAX_LATTICE_INDEX`, `latticeIndex`                                                                    | —                                             | count |
| port key       | —                  | The string that names one port of a card by its side and its slot, for example "top:2"                             | the strings that `collectFixedPorts` returns                                                                              | —                                             | —     |
| port name      | —                  | The name of a port that a component declares in the registry. An edge end can name it                              | `portName`, `fromPortName`, `getOutPortName`, the key `port`                                                              | —                                             | —     |
| dot            | —                  | The disc that Render draws for a port that a card offers                                                           | `DOT_RADIUS`, `canOfferPorts`                                                                                             | —                                             | world |
| end            | source and target  | One of the two ends of an edge, from or to, and nothing else                                                       | `"from"`, `"to"`, the key `nodeId` of an end, the hit kind `"edgeEnd"`, `findEdgeEndAt`, `releaseEdgeEnd`                 | —                                             | —     |
| end node       | —                  | The node at one end of an edge, as the board needs it: its position and its component                              | `EdgeEndNode`                                                                                                             | —                                             | —     |
| end point      | —                  | The point where an end touches its card                                                                            | the fields `from` and `to` of `EdgeAttachment`                                                                            | —                                             | world |
| pinned end     | —                  | The end that stays in its place while the user moves the other end                                                 | `pinnedEnd`, `pinnedEndNodeId`, `pinnedEndSide`, `pinnedEndPoint`                                                         | —                                             | —     |
| candidate port | —                  | A port that a card offers while an edge end is in the air                                                          | `buildCandidatePorts`, `buildCandidatePortPoints`, `candidatePort`, `findNearestCandidatePort`, `CANDIDATE_HIT_RADIUS_PX` | —                                             | —     |
| landing port   | —                  | The port that a released edge end lands on                                                                         | `landingPort`                                                                                                             | —                                             | —     |
| chosen port    | Same (draw.io)     | An end whose port the user chose, the opposite of floating. The board does not choose it again                     | `isChosen`, `collectChosenPorts`, `getChosenPort`, `chosenSide`, `chosenPorts`, `edgeChosen`                              | "ports: yours", and "automatic" if not chosen | —     |
| stub           | —                  | The straight piece of an edge from its port to its first bend                                                      | `ORTHOGONAL_STUB`, `fromStub`, `toStub`, `STUB_PITCH`, `stubLengthByEnd`, `buildStubEnds`                                 | —                                             | world |
| along          | —                  | A world coordinate along a side or a path                                                                          | `along`, `getAlongCoordinate`, `alongSpan`                                                                                | —                                             | world |
| along share    | —                  | A position along a side or a segment, from 0 at its start to 1 at its end                                          | `alongShare`                                                                                                              | —                                             | share |
| attachment     | edge section (ELK) | The shape that the board finds for one edge: its two end points, its two sides, its bends and its two stub lengths | `EdgeAttachment`, `buildEdgeAttachments`, `resolveEdgeAttachments`, `getEdgeAttachment`, `attachments`                    | —                                             | —     |

### The path of an edge

| Term           | Standard term    | Meaning                                                                                                     | In code                                                                                                                                         | On screen                     | Unit  |
| -------------- | ---------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ----- |
| route          | —                | The record in a design file that says how the board draws an edge: its two ends and its waypoints           | `EdgeRoute`, the key `routes`, `planResetEdgeRoute`, `getRouteAfterRelease`                                                                     | "Reset route"                 | —     |
| path           | Same             | The line of points that an edge follows from its from end to its to end                                     | `buildEdgePath`, `getPointAlongPath`, `getPreviewPath`                                                                                          | —                             | world |
| waypoint       | Same (draw.io)   | A point in the route of an edge that the path must go through. It stays until the user straightens the edge | the key `waypoints`, `waypoint`, `waypoints`, `hasWaypoints`, `findKeptWaypoints`, `findBendingWaypoints`, `waypointIndices`                    | "waypoints", with their count | world |
| bend           | bend point (ELK) | A point where the drawn path of an edge turns. A waypoint gives one, or the board calculates one            | `bends`, `getDrawnBends`, `isBendBetween`, `buildBendCandidates`, `getClearBends`, `BendEnd`                                                    | —                             | world |
| segment        | —                | A straight piece of the path of an edge, and nothing else                                                   | `getSegmentHandles`, `releaseSegment`, `getDistanceToSegment`, `segmentIndex`, `axis`                                                           | —                             | world |
| segment handle | handle           | The bar in the middle of a segment that the user drags to move the segment                                  | `SegmentHandle`, `SEGMENT_HANDLE_RADIUS_PX`, `HANDLE_CLEARANCE_PX`, the hit kind `"edgeSegment"`, `findSegmentHandleAt`, `grabbedSegmentHandle` | —                             | px    |
| end handle     | handle           | The disc or the square at an end of a selected edge that the user drags to move the end                     | `END_HANDLE_HIT_RADIUS_PX`, the hit kind `"edgeEnd"`, `edgeIdsWithHandles`                                                                      | —                             | px    |
| corner         | —                | The rounded point that Render draws where a path bends, or a corner of a card or a group                    | `CORNER_RADIUS`, `GROUP_CORNER_RADIUS`, `buildBendEndAt`                                                                                        | —                             | world |
| line           | line segment     | Two points as one value: the straight line from the first point to the second                               | `Line`, `toLine`, `line`                                                                                                                        | —                             | world |
| lane           | —                | A coordinate that one segment of an edge holds, so that the next parallel segment stays one lane pitch away | `Lanes`, `toLane`, `claimLane`, `findLanesNear`, `LANE_PITCH`                                                                                   | —                             | world |
| span           | interval         | An interval on one axis, from a minimum to a maximum, and nothing else                                      | `acrossSpan`, `alongSpan`, `buildSideSpan`, `min`, `max`                                                                                        | —                             | world |
| call           | Same             | The kind of an edge in the edge panel: a sync call or an async call, as the Simulation section says         | the key `mode`                                                                                                                                  | "call"                        | —     |

### The auto layout

| Term         | Standard term         | Meaning                                                                                                 | In code                                                                                                           | On screen                        | Unit  |
| ------------ | --------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------- | ----- |
| swimlane     | Same                  | One of the two horizontal strips that the auto layout puts each node in                                 | `buildSwimlaneByNode`, `swimlaneByKey`, `swimlanes`, `swimlaneOffset`, `hasSecondSwimlane`, `getSwimlaneBoundary` | —                                | —     |
| request path | —                     | The swimlane of each node that nothing calls, and of each node that a node on the request path waits on | `REQUEST_PATH`, `isOnRequestPath`                                                                                 | —                                | —     |
| background   | —                     | The swimlane of each other node                                                                         | `BACKGROUND`                                                                                                      | —                                | —     |
| rank         | Same                  | The number of edges on the longest path to a node from a node that nothing calls                        | `buildRankByNode`, `rankByNode`, `getRankOf`, `rankByKey`                                                         | —                                | count |
| column       | layer (Sugiyama, ELK) | The items at one rank in one swimlane                                                                   | `columns`, `columnByKey`, `inColumn`, `buildColumnKey`, `COLUMN_GAP`, `columnPitch`                               | —                                | —     |
| dummy node   | long edge dummy (ELK) | An item that keeps a place for a long edge in each column that the edge goes through                    | `"dummyNode"`, `isDummyNode`, `getInnerUpperDummyNode`                                                            | —                                | —     |
| pitch        | —                     | The distance from the centre of one column, row, port, lane or badge to the centre of the next          | `getPitchAt`, `PORT_PITCH`, `LANE_PITCH`, `columnPitch`, `BADGE_PITCH`, `FALLBACK_PITCH`                          | —                                | world |
| gap          | Same                  | The distance from the edge of one thing to the edge of the next                                         | `COLUMN_GAP`, `ROW_GAP`, `BADGE_GAP`, `gap`                                                                       | —                                | world |
| clearance    | —                     | The smallest gap that the board keeps between two extents                                               | `MIN_CLEARANCE`, `findCrowdings`                                                                                  | —                                | world |
| padding      | Same (CSS)            | The space inside a box, between its edge and what it holds                                              | `GROUP_PADDING`, `SELECTION_BOUNDS_PADDING`                                                                       | —                                | world |
| layer        | paint order           | The drawing order: of a node in a design file, and of the passes that Render draws                      | the key `layer`, `getLayer`, `planBringToFront`, `planSendToBack`, `planRestack`                                  | "Bring to Front", "Send to Back" | count |

### The camera and the pointer

| Term                      | Standard term  | Meaning                                                                                                                                           | In code                                                                                                                                                     | On screen                 | Unit      |
| ------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------- |
| world                     | world space    | A position on the plane of the board, in world units                                                                                              | `WorldRect`, `Point`, `getSnappedWorldPoint`, `getWorldPointUnder`, `buildWorldQuad`, `unproject`, `fromWorldPoint`, `toWorldPoint`                         | —                         | world     |
| world unit                | —              | The unit of a length on the board. A number whose name ends in one of these words is a length in world units, and its name has no suffix          | `X`, `Y`, `Width`, `Height`, `Gap`, `Radius`, `Rise`                                                                                                        | "units", in the snap step | world     |
| screen                    | screen space   | A position on the canvas of the board, in pixels                                                                                                  | `ScreenRect`, `ScreenSize`, `screenSize`                                                                                                                    | —                         | px        |
| pixel                     | Same           | The unit of a length on the screen. A name writes it as the suffix `Px`                                                                           | the suffix `Px`                                                                                                                                             | —                         | px        |
| projector                 | —              | The pair of functions between world and screen for one camera and one screen size                                                                 | `Projector`, `buildProjector`                                                                                                                               | —                         | —         |
| camera                    | viewport       | The view of the board: its zoom, and the world point in its centre                                                                                | `Camera`, `focusX`, `focusY`                                                                                                                                | —                         | —         |
| zoom                      | Same           | The screen pixels for each world unit                                                                                                             | `zoom`, `zoomCamera`                                                                                                                                        | —                         | —         |
| zoom factor               | Same           | The number that multiplies the zoom in one step                                                                                                   | `ZOOM_STEP_FACTOR`, `getWheelZoomFactor`, `factor`                                                                                                          | —                         | ratio     |
| zoom range                | —              | A range of zoom values, from a minimum to a maximum                                                                                               | `ZOOM_RANGE`, `SHAPE_TIER_ZOOM_RANGE`                                                                                                                       | —                         | —         |
| wheel input               | —              | What the wheel of the mouse or a pinch on a trackpad says: a zoom or a pan                                                                        | `WheelInput`, `kind`                                                                                                                                        | —                         | px        |
| snap step                 | grid step      | The grid step that a moved node lands on                                                                                                          | `SNAP_STEPS`, `SnapStep`, `snapStep`, `GRID_STEP`, `FINEST_STEP`                                                                                            | "Snap to grid"            | world     |
| hit radius                | —              | The distance from a target inside which the pointer picks it. A constant gives it in screen pixels. A function gives it in world units at a point | `PORT_HIT_RADIUS_PX`, `CANDIDATE_HIT_RADIUS_PX`, `END_HANDLE_HIT_RADIUS_PX`, `EDGE_HIT_RADIUS_PX`, `getCandidateHitRadius`, `getEdgeHitRadius`, `hitRadius` | —                         | px, world |
| reveal distance           | —              | The pointer distance at which the board starts to show the ports of a card                                                                        | `REVEAL_DISTANCE_PX`, `isWithinRevealDistance`                                                                                                              | —                         | px        |
| release distance          | —              | The pointer distance at which the board stops showing the ports of a card                                                                         | `RELEASE_DISTANCE_PX`                                                                                                                                       | —                         | px        |
| move threshold            | drag threshold | The pointer distance under which a press and a release are a click and not a move                                                                 | `MOVE_THRESHOLD_PX`                                                                                                                                         | —                         | px        |
| search limit              | —              | The largest count that a search tries. Its name starts with `MAX`                                                                                 | `MAX_LATTICE_INDEX`, `MAX_CROSS_LANE_STEPS`                                                                                                                 | —                         | count     |
| hover                     | Same           | What the pointer is on: a node, an edge, a badge, a port or an edge badge                                                                         | `Hovered`, `hovered`, `getHoveredNodeId`, `hoveredNodeId`, `isSameHovered`, `setHovered`                                                                    | —                         | —         |
| pick                      | hit testing    | To find the item under a screen point, in world space                                                                                             | `pickAt`, `pickInNode`, `Hit`                                                                                                                               | —                         | —         |
| start and current point   | —              | The screen point where a drag started, and the screen point of the pointer now                                                                    | `startScreenPoint`, `currentScreenPoint`, `lastScreenPoint`                                                                                                 | —                         | px        |
| pinned and held end point | —              | The world points of the pinned end and of the held end of the line that a gesture draws                                                           | `pinnedEndPoint`, `heldEndPoint`, `grabbedPoint`                                                                                                            | —                         | world     |

### Gestures and selection

| Term             | Standard term     | Meaning                                                                                   | In code                                                                                     | On screen                       | Unit  |
| ---------------- | ----------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------- | ----- |
| board mode       | —                 | **Retired on 2026-12-13.** What the board let the user change: its layout, or its numbers | —                                                                                           | —                               | —     |
| gesture          | —                 | The action of the pointer that is in progress, as a pan, a move, a new edge or a marquee  | `Gesture`, `MoveGesture`                                                                    | —                               | —     |
| move             | Same              | The gesture that moves the selected nodes as one                                          | the kind `"move"`, `MoveGesture`, `moveNodes`, `releaseMove`, `planNodeMove`, `MoveDesign`  | "moved node", in the undo label | —     |
| placement        | —                 | The gesture that holds a new component from the palette until the user puts it down       | the kind `"placement"`, `PlacementSource`, `sourceComponent`, `sourcePoint`, `palettePoint` | —                               | —     |
| release          | —                 | To let go of the pointer, which ends a gesture                                            | `releaseNewEdge`, `releaseEdgeEnd`, `releaseMove`, `releaseSegment`                         | —                               | —     |
| landing          | —                 | Where a release puts a thing: a node, an edge end or a new component                      | `Landing`, `buildLandingPositions`, `findLandingUnder`, `landsAt`, `getLandingSpot`         | —                               | world |
| held             | —                 | A node or an edge end that the user has in hand, which moves with the pointer             | `heldEdgeId`, `heldEndPoint`, `isHoldingSomething`                                          | "in your hand"                  | —     |
| pending          | rubber band       | The line from the pinned end to the pointer while a new edge or a moved end is in the air | `PendingConnection`, `PendingEnd`, `withPendingEnd`                                         | —                               | —     |
| provisional      | —                 | The design that the board draws during a drag, as the release will make it                | `provisional`, `withProvisionalRoute`                                                       | —                               | —     |
| phantom          | —                 | The place of a held end over open board, where no port is near                            | `phantom`                                                                                   | —                               | —     |
| candidate node   | —                 | The one node that offers its ports while an edge end is in the air                        | `candidateNodeId`, `findCandidateNodeAt`, `getCandidateNode`                                | —                               | —     |
| target           | —                 | What a click or a hit picks, and the component at the to end of a new edge                | `getTargetScale`, `ClickTarget`, `targetComponent`                                          | —                               | —     |
| selection        | Same              | The selected nodes, edges and groups, as one record                                       | `Selection`, `selectedNodeIds`, `selectedEdgeIds`, `selectedGroupIds`, `shouldToggle`       | "Select all"                    | —     |
| selection bounds | bounding box      | The rectangle around a selection of more than one node                                    | `getSelectionBounds`, `isInsideSelectionBounds`, `SELECTION_BOUNDS_PADDING`                 | —                               | world |
| marquee          | marquee selection | The rectangle that the user drags on open board to select the nodes in it                 | `marquee`, `findNodesInScreenRect`                                                          | —                               | px    |
| traffic sweep    | —                 | A run of the traffic factor from one value to another, at the steps of the slider         | `TrafficSweepOptions`, `fromTrafficFactor`, `toTrafficFactor`, `trafficFactorStep`          | "sweep"                         | ratio |
| flow animation   | —                 | The dashes that move along each edge. They do not start or stop a solve                   | `isAnimating`, `setAnimating`                                                               | "flow animation"                | —     |

### Project terms, and why

| Term         | The term of the field | Why the glossary keeps its own term                                                                                                                            |
| ------------ | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| card         | node                  | The node is a part of the design. The card is what the board draws, and its extent and its badges are not part of the node. Only the code says "card"          |
| column       | layer                 | On the board, a layer is the drawing order. The column of the auto layout is the layer of a layered graph                                                      |
| request path | —                     | Diagramming has no standard name for a main swimlane. The request path is each node that a caller waits on, which is more than the critical path of the solver |
| line         | line segment          | A segment is only a straight piece of the path of an edge                                                                                                      |

### Names that change

The column "Step" has the meaning that it has in the Registry section.

| Today                                                                                       | Becomes                                                               | Step |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---- |
| the key `via`, of a route                                                                   | the key `waypoints`, in `kzkt/design@1`                               | 6    |
| "node", the key of an edge end                                                              | the key `nodeId`, in `kzkt/design@1`                                  | 6    |
| "bends", the edge panel row                                                                 | "waypoints"                                                           | 6    |
| "mode", the edge panel row                                                                  | "call"                                                                | 6    |
| "retry", the edge panel row                                                                 | "attempts"                                                            | 6    |
| "card", in the refusals and in "still in your hand"                                         | "node", as "No room there — that node would sit on another"           | 6    |
| "fixed the edge", the undo label                                                            | "moved an edge end"                                                   | 6    |
| "dissolved", the undo label                                                                 | "ungrouped"                                                           | 6    |
| "shedAbove", in the text of the status "shedding"                                           | "shed threshold"                                                      | 6    |
| `findApproachedDot`, `findNearestCandidate`                                                 | `findApproachedPort`, `findNearestCandidatePort`                      | 4    |
| "band", a field in `Coverage`, and "bands"                                                  | `extent`, `extents`                                                   | 4    |
| "reach", for a hit radius in `picking.ts`                                                   | `hitRadius`                                                           | 4    |
| "slot", for the place of a badge in `picking.ts`                                            | `badgeIndex`                                                          | 4    |
| "slots", for world coordinates in `edge-attachments.ts`                                     | `offsets`                                                             | 4    |
| "offset", for the shift of a point                                                          | `delta`                                                               | 4    |
| "offset", for a lattice index in `buildAlignedOffsets`                                      | `latticeIndex`                                                        | 4    |
| `Side`, the alias in `side-geometry.ts`                                                     | `EdgeSide`                                                            | 4    |
| "side", for the side of a hover panel in `Hovered`                                          | `panelSide`                                                           | 4    |
| "side", an argument in `getSwimlaneBoundary`                                                | `boundary`                                                            | 4    |
| `AlignEdge`, and "edge", its argument in `arrange.ts`                                       | `Alignment`, `alignment`                                              | 4    |
| `toExtent`, in `arrange.ts` and in `auto-layout.ts`                                         | `getCardSizeAlong`, `getItemHeight`                                   | 4    |
| `getPreviewRoute`                                                                           | `getPreviewPath`                                                      | 4    |
| `corridors`                                                                                 | `routes`                                                              | 4    |
| "corridor", in comments, for the coordinate that one segment of an edge holds               | "lane"                                                                | 4    |
| "corridor", in comments, for the path that a layout writes for an edge                      | "route"                                                               | 4    |
| `grabbedWorld`, `lastScreen`                                                                | `grabbedPoint`, `lastScreenPoint`                                     | 4    |
| `groundUnderPointer`, `snappedGround`                                                       | `getWorldPointUnder`, `getSnappedWorldPoint`                          | 4    |
| `finishNewEdge`, `finishEdgeEnd`                                                            | `releaseNewEdge`, `releaseEdgeEnd`                                    | 4    |
| "step", for the direction of a nudge in `keyboard-controls.ts`                              | `direction`                                                           | 4    |
| "from", "to" and "step", fields in `TrafficSweepOptions`                                    | `fromTrafficFactor`, `toTrafficFactor`, `trafficFactorStep`           | 4    |
| `BADGE_STEP`, `FALLBACK_SPACING`, `BADGE_SPACING`                                           | `BADGE_PITCH`, `FALLBACK_PITCH`, `BADGE_GAP`                          | 4    |
| "spacing", the overlap of the badge row in `BADGE_ROW`                                      | `overlap`                                                             | 4    |
| `MARGIN`, `FIT_MARGIN`                                                                      | `MIN_CLEARANCE`, `FIT_SHARE`                                          | 4    |
| "gaps", for runs of free lattice indices in `side-geometry.ts`                              | `freeRuns`                                                            | 4    |
| `getDesignBounds`                                                                           | `getDesignExtentBounds`                                               | 4    |
| `groupSizes`, `badgeGroupSizes`                                                             | `badgeGroupCounts`                                                    | 4    |
| "size", for the screen size in `wheel-camera.ts`                                            | `screenSize`                                                          | 4    |
| "name", the key of the label of an edge in `edge-badges.ts`                                 | `"label"`                                                             | 4    |
| "mark", an argument in `getBadgeLevel`, and a field of an edge badge hit                    | `badge`                                                               | 4    |
| `edgeMarks`                                                                                 | `edgeBadges`                                                          | 4    |
| "badge", the hit kind for a group of badges                                                 | `"badgeGroup"`                                                        | 4    |
| `USAGE`, `HELD`, `WAITING`, the figures in `node-figures.ts`                                | `UTILISATION`, `IN_FLIGHT`, `CALL_WAIT`                               | 4    |
| `fromNode`, `candidateNode`, `hoveredNode`                                                  | `fromNodeId`, `candidateNodeId`, `hoveredNodeId`                      | 4    |
| "id", for the node of a hovered node in `Hovered`, and "node", a field in `PlacementSource` | `nodeId`                                                              | 4    |
| `heldEdge`                                                                                  | `heldEdgeId`                                                          | 4    |
| `isHolding`                                                                                 | `isHoldingSomething`                                                  | 4    |
| "held", for a local that holds a gesture, the waypoints of a gesture or a start point       | a name for what it holds: `gesture`, `heldWaypoints`, `heldOrigin`    | 4    |
| `placingEdges`, and "placing" and "selected", for the edges that draw handles               | `edgeIdsWithHandles`                                                  | 4    |
| "node", the kind of the gesture that holds a new component                                  | `"placement"`                                                         | 4    |
| `CarryGesture`, `dragNodes`, `releaseCarry`, `planNodeDrag`                                 | `MoveGesture`, `moveNodes`, `releaseMove`, `planNodeMove`             | 4    |
| `DragTarget`, `buildDragTarget`                                                             | `MoveDesign`, `buildMoveDesign`                                       | 4    |
| the files `carry-nodes.ts`, `drag-nodes.ts` and `node-carrying.ts`                          | `move-landing.ts`, `move-nodes.ts` and `move-controls.ts`             | 4    |
| `Carry`, `withCarriedNodes`, `createNodeCarrying`, `Crowding.carried`                       | `MoveGrab`, `withMovedNodes`, `createMoveControls`, `moving`          | 4    |
| "carry", for a card from the palette, and `carry-escape.test.tsx`                           | "placement", and `placement-escape.test.tsx`                          | 4    |
| "target" and "source", for a component at an end of a new edge                              | `targetComponent`, `sourceComponent`                                  | 4    |
| `paletteTarget`, `sourceAt`                                                                 | `palettePoint`, `sourcePoint`                                         | 4    |
| `EdgeEndpoint`                                                                              | `EdgeEndNode`                                                         | 4    |
| `writeSegmentIds`                                                                           | `writeRequestClassIds`                                                | 4    |
| "segment", the index of a segment in `picking.ts` and in `store.ts`                         | `segmentIndex`                                                        | 4    |
| `depths`                                                                                    | `rankByNode`                                                          | 4    |
| "band", in comments, for a swimlane                                                         | "swimlane"                                                            | 4    |
| `toFront`, a flag in `planRestack`                                                          | `end`, of the type `StackEnd`, with the values `"front"` and `"back"` | 4    |
| "low" and "high", "floor" and "ceiling", and "from" and "to", for the ends of an interval   | `min`, `max`                                                          | 4    |
| `costRate`, `setCostRate`                                                                   | `usdPerCostUnit`, `setUsdPerCostUnit`                                 | 4    |
| `losing`, `amplifying`                                                                      | `timeoutRate`, `amplification`                                        | 4    |
| `isZoom`                                                                                    | `kind`, with the values `"zoom"` and `"pan"`, in one function         | 4    |
| "vertical", `isHorizontal`                                                                  | `Axis`, and `AXIS_OF_ALIGNMENT` for an alignment                      | 4    |
| `shiftKey`                                                                                  | `shouldToggle`                                                        | 4    |
| `drawsFigures`                                                                              | `showsFigures`                                                        | 4    |
| `offersPorts`, a field in `BoardShowing`                                                    | `canOfferPorts`                                                       | 4    |
| `offersPorts`, the function in `edge-slots.ts`                                              | `isWithinRevealDistance`                                              | 4    |
| `arrangesGeometry`                                                                          | `isLayoutMode`                                                        | 4    |
| `isRunning`, `setRunning`                                                                   | `isAnimating`, `setAnimating`                                         | 4    |
| "times", an argument in `setTargetScale`                                                    | `scale`                                                               | 4    |
| "ramp", in comments                                                                         | "sweep"                                                               | 4    |
| `insideSelectionBounds`                                                                     | `isInsideSelectionBounds`                                             | 4    |
| "span", for a plain length                                                                  | `length`                                                              | 4    |
| "span", for a line or an edge attachment                                                    | `line`, `attachment`                                                  | 4    |
| "along", for a position from 0 to 1 on a side or a segment                                  | `alongShare`                                                          | 4    |

A name in backticks in the column "Today" goes from each name in `src/board`. A word in quotes
goes only where its row says, because the same word is right in other names. "Anchor" stays for
the point that a hover panel opens at, because Base UI uses that word.

### What the glossary found

- **The size of a card was stale in two places.** `CLAUDE.md` says 192 by 120, and a comment in
  `grid.ts` says 192 by 144. `CARD_SIZE` is 192 by 192 world units.
- **A user read "card" and "node" for one thing.** The refusals said "card", and the undo labels
  said "node". The screen says "node" now, and "card" is a word of the code.
- **One point had four names.** The file said `via`, the code said "declared bend" and
  "waypoint", and the edge panel said "bends". Each one says "waypoint" now.
- **`anchor` named five things.** The code used it for the attachments of each edge and for the
  pinned end of a drag. It also used it for a candidate port, the port that a release lands on,
  and the point of a hover panel. Only the last keeps the word.
- **One gesture had three names.** Its kind said "move", its type said "carry", and its functions
  said "drag". Each one says "move" now.
- **Three values changed their names at the boundary with Render.** Board said `placingEdges`,
  `heldEdge` and `hoveredNode`. Render said `edgeIdsWithHandles`, `heldEdgeId` and
  `hoveredNodeId` for the same values. The Render names win.
- **`depthAt` returned a constant.** The camera looks square-on, so each point on the board has
  the same depth. Commit `e6cfcdb3` deletes it.
- **A field name was on the screen.** The text of the status "shedding" said "shedAbove".
- **A Render commit chose "name" for the text of a node.** Commit `608c1840` renamed
  `RenderableNode.label` to `name`. Item 87 decided that the text of a node is its label, never
  its name, so item 87 reverses that rename. The Render section has the row that reverses it.

## Render

Three tables, one for each subject. A term is in one table, and the other tables use it. Render
draws the terms of the Board section, and this section gives only the terms of Render. The names
follow the decisions of 2026-12-11 for the Board section, and items 87 and 90.

Render draws on the screen. A length on the screen is in pixels, and its name ends in `Px`. A
length on the board is in world units and has no suffix, as in the Board section. This section
has no row "world unit", because most lengths in `src/render` are on the screen. A world length
in Render is in the row "world length".

"Colour" is the word in a name. `color` stays only as
the key of a Pixi option.

### Units and kinds

| Term              | Standard term | Meaning                                                                             | In code                                                                                                                                               | On screen | Unit      |
| ----------------- | ------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------- |
| screen length     | —             | A length on the screen. A name writes it with the suffix `Px`                       | `PLATE_PADDING_PX`, `CORNER_RADIUS_PX`, `LABEL_GAP_PX`, `END_HANDLE_RADIUS_PX`, `radiusPx`, `widthPx`, `trimEndPx`, `coveredBottomPx`, `coveredTopPx` | —         | px        |
| screen speed      | —             | The screen pixels that a drawing moves in one second. A name ends in `PX_PER_S`     | `FLOW_SPEED_PX_PER_S`, `MAX_DASH_SPEED_PX_PER_S`                                                                                                      | —         | px/s      |
| world length      | —             | A length on the board that Render draws. A name writes it with no suffix            | `CORNER_RADIUS`, `GROUP_CORNER_RADIUS`, `ARROWHEAD_SIZE`                                                                                              | —         | world     |
| stroke width      | Same (SVG)    | The width of the lines of an icon, in the units of the 24-unit grid of the icon     | `strokeWidth`, `DEFAULT_STROKE_WIDTH`, `BADGE_STROKE_WIDTH`, `GROW_STROKE_WIDTH`                                                                      | —         | icon grid |
| size ratio        | —             | A correction to the shared size of an icon, for a glyph that does not fill its grid | `sizeRatio`, `FIGURE_ICON_SIZE_RATIO`                                                                                                                 | —         | ratio     |
| elapsed time      | —             | The time since the animation started                                                | `elapsedSeconds`                                                                                                                                      | —         | s         |
| frame time        | Same          | The time between two frames                                                         | `deltaMs`, `hoverDeltaMs`, `MAX_FRAME_MS`                                                                                                             | —         | ms        |
| duration          | Same          | The time that one animation takes                                                   | `FOCUS_MS`, `APPEAR_MS`, `PORT_APPEAR_MS`                                                                                                             | —         | ms        |
| share             | —             | A value from 0 to 1 that is not an alpha. A name writes it with the suffix `Share`  | `centreShare`, `boundaryShare`, `minorShare`, `appearanceShare`                                                                                       | —         | share     |
| alpha             | Same (Pixi)   | The opacity of a drawing, from 0 to 1. A name keeps the word `ALPHA`                | `IDLE_ALPHA`, `PENDING_ALPHA`, `HELD_ALPHA`, `EDGE_BADGE_ALPHA`, `DOT_DIMMED_ALPHA`, `DOT_FOCUSED_ALPHA`, `GRID_ALPHA`                                | —         | share     |
| colour            | Same          | A colour as Pixi takes it, as a number, or a theme token as a string                | `colour`, `PALETTE`, `getThemeColour`, `TRACK_COLOUR`                                                                                                 | —         | —         |
| frames per second | Same          | The frames in one second that the limit on the dash speed must permit               | `FRAMES_PER_SECOND`                                                                                                                                   | —         | count     |
| arrowhead spread  | —             | The angle between the shaft of an arrowhead and each of its two sides               | `ARROWHEAD_SPREAD_RADIANS`                                                                                                                            | —         | radians   |
| dash phase        | Same (PDF)    | How far the pattern of a flow moved along the path, as a share of its period        | `phaseShare`                                                                                                                                          | —         | share     |

### Dots, figures and edges

| Term            | Standard term | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                    | In code                                                                                                               | On screen                                     | Unit  |
| --------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ----- |
| port dots       | —             | The dots of one card, how far each one came forward, and how far they faded in                                                                                                                                                                                                                                                                                                                                                                             | `PortDots`, `renderPortDots`                                                                                          | —                                             | —     |
| dot focus       | —             | How far a dot has come forward, from 0 to 1, eased                                                                                                                                                                                                                                                                                                                                                                                                         | `dotFocus`, `dotFocusEase`, `buildDotFocus`, `createDotFocus`, `DotFocusFrame`, `EMPTY_DOT_FOCUS`, `MAX_FOCUSED_DOTS` | —                                             | share |
| hovered port    | —             | The dot under the pointer while the user holds nothing                                                                                                                                                                                                                                                                                                                                                                                                     | `HoveredPort`, `hoveredPort`                                                                                          | —                                             | —     |
| focused dot     | —             | The dot that comes forward on its card because the pointer is on it. It grows by `DOT_HOVER_GROWTH` and shows a plus                                                                                                                                                                                                                                                                                                                                       | `focusedDot`, `focusedNodeId`, `DOT_HOVER_GROWTH`, `buildGrowIcon`                                                    | —                                             | —     |
| outline         | Same          | The line around a card                                                                                                                                                                                                                                                                                                                                                                                                                                     | `traceCardOutline`                                                                                                    | —                                             | world |
| display name    | —             | What a node or an edge is called on screen. A node: its label, else the title of its component, else its id. An edge: its ends, "A → B". When another edge joins the same ends in the same direction, it adds what the edge carries, as "A → B · Orders". Where two carry the same, it adds the kind, and where that is the same too, the place in document order, as "1 of 2". The label never identifies an edge. It is derived, and no design stores it | `getNodeDisplayName`, `getEdgeDisplayName`, `buildEdgeDisplayName`, `EdgeDisplayName`, `getNodeLabel`, `NodeLabels`   | the text above a node                         | —     |
| figure row      | —             | One row of figures on the face of a node: a word, a value and an icon                                                                                                                                                                                                                                                                                                                                                                                      | `rows`, `getRowIcon`                                                                                                  | "replicas", "utilisation", "p99", "in flight" | —     |
| figure icon     | —             | The icon for a figure row, found by the word that the face shows. A face word and its key change in one commit                                                                                                                                                                                                                                                                                                                                             | `FIGURE_ICON`, `getStatusBadgeIcon`, `ResolvedIcon`, `IconPlacement`, `renderIcons`, `getIconScale`                   | —                                             | —     |
| stepper         | —             | The control that changes the replicas of a fixed fleet. It shows while its card has the pointer or is selected                                                                                                                                                                                                                                                                                                                                             | `isStepperShown`                                                                                                      | —                                             | —     |
| falloff         | —             | The brightness of the grid, as a share of its brightness at the camera focus                                                                                                                                                                                                                                                                                                                                                                               | `FALLOFF`                                                                                                             | —                                             | share |
| handles         | handle        | The end handles and the segment handles that Render draws on a selected edge                                                                                                                                                                                                                                                                                                                                                                               | `renderSegmentHandles`, `renderEndHandles`                                                                            | —                                             | —     |
| edge annotation | —             | One line of text on an edge: its label, or its network time. Render draws each one as a text on a plate, from a pool                                                                                                                                                                                                                                                                                                                                       | `EdgeAnnotation`, `buildEdgeAnnotations`, `EdgeAnnotationView`, `renderEdgeAnnotations`, `annotationPool`             | "+70ms"                                       | —     |
| edge status     | —             | What the calls on an edge do: healthy, retrying or failing. Its reads and its writes each have one too                                                                                                                                                                                                                                                                                                                                                     | `EdgeStatus`, `getEdgeStatus`, `TRACK_COLOUR`, `buildDrawnTracks`                                                     | "Retrying", "Failing"                         | —     |
| flow dashes     | —             | The dashes that move along an edge, from the source to the target                                                                                                                                                                                                                                                                                                                                                                                          | `DashStyle`, `strokeFlowDashes`, `FLOW_DASH`, `FLOW_DASH_ALPHA`                                                       | —                                             | px    |
| arrowhead       | Same          | The mark at the target end of an edge, which states its direction                                                                                                                                                                                                                                                                                                                                                                                          | `ARROWHEAD_SIZE`, `ARROWHEAD_SPREAD_RADIANS`                                                                          | —                                             | world |

### What Render draws in hand

| Term              | Standard term | Meaning                                                                                             | In code                                                             | On screen | Unit |
| ----------------- | ------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------- | ---- |
| held card         | drag preview  | The card that Render draws for a component from the palette until the user puts it down             | `Held`, `heldCard`, `HELD_CARD_ID`, `toHeldCard`, `markHeld`        | —         | —    |
| moved nodes       | —             | The nodes of a move that Render draws at the pointer, and whether the place under them refuses them | `move`                                                              | —         | —    |
| selection outline | —             | The dashed line that Render draws around the selection bounds                                       | `SELECTION_BOUNDS_DASH`, `renderSelectionBounds`, `selectionBounds` | —         | —    |

### Project terms, and why

| Term      | The term of the field | Why the glossary keeps its own term                                                              |
| --------- | --------------------- | ------------------------------------------------------------------------------------------------ |
| held card | drag preview, ghost   | The board says "held" for each thing in hand: a node and an edge end. One word keeps one meaning |

### Names that change

The column "Step" has the meaning that it has in the Registry section.

| Today                                                                                                | Becomes                                                                                               | Step |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---- |
| the keys "usage", "held", "waiting" and "skew" in `FIGURE_ICON`, and "held" in `FIGURE_ICON_SCALE`   | "utilisation", "in flight", "call wait" and "skew penalty", in the commit that renames the face words | 6    |
| "name", in `RenderableNode`, in `NodeLabels`, in `toHeldCard`, and in the stub of the pending target | `label`                                                                                               | 4    |
| `getNodeName`, `nodeName`                                                                            | `getNodeLabel`, `getNodeDisplayName`                                                                  | 4    |
| "scale", in `ResolvedIcon`, and `FIGURE_ICON_SCALE`                                                  | `sizeRatio`, `FIGURE_ICON_SIZE_RATIO`                                                                 | 4    |
| `fromNode`, `candidateNode`, `hoveredNode`, `hoveredCard`, `focusedNode`                             | `fromNodeId`, `candidateNodeId`, `hoveredNodeId`, `focusedNodeId`                                     | 4    |
| `heldEdge`                                                                                           | `heldEdgeId`                                                                                          | 4    |
| `grownDot`                                                                                           | `focusedDot`                                                                                          | 4    |
| `selection`, for the node ids in `renderNodes` and for the rectangle in `renderOverlay`              | `selectedNodeIds`, `selectionBounds`                                                                  | 4    |
| "span", for a plain length                                                                           | `length`                                                                                              | 4    |
| `isChosen`                                                                                           | `isFixed`                                                                                             | 4    |
| `END_HANDLE_RADIUS`                                                                                  | `END_HANDLE_RADIUS_PX`                                                                                | 4    |
| "radius", in `IconPlacement`                                                                         | `radiusPx`                                                                                            | 4    |
| `carry`, in `BoardViewState`                                                                         | `move`                                                                                                | 4    |
| `appearance`                                                                                         | `appearanceShare`, `getAppearanceShare`                                                               | 4    |
| "color", "width" and `trimEnd`, in `DashStyle`                                                       | `colour`, `widthPx`, `trimEndPx`                                                                      | 4    |
| "pattern" and "alpha", in `DashStyle`                                                                | nothing: no caller sets them. The alpha of the dashes is `FLOW_DASH_ALPHA`                            | 4    |
| `losingShare`, and "amplifying", in `TRACK`                                                          | `timeoutRate`, `amplification`                                                                        | 4    |
| "anchor", for the centre of a badge in `EdgeBadge`                                                   | `centre`                                                                                              | 4    |
| "anchor", for a point in `edge-labels.ts` and in `node-labels.ts`                                    | `apexPoint`, `point`                                                                                  | 4    |
| `startAnchor`, `endAnchor`, `bowPoint`                                                               | `start`, `end`, `apexPoint`                                                                           | 4    |
| `EdgeLabel`, `renderEdgeLabels`, `destroyEdgeLabel`, `edgeLabelPool`                                 | `EdgeAnnotationView`, `renderEdgeAnnotations`, `destroyEdgeAnnotationView`, `annotationPool`          | 4    |

A name in backticks in the column "Today" goes from each name in `src/render`. A word in quotes
goes only where its row says. "Anchor" stays for the anchor of a Pixi `Text`, because Pixi uses
that word. The rename of `nodeName` also changes `src/stories/design-system/Typography.stories.tsx`.
The Board renames reach `src/render` where it imports from `src/board`: `getNamePoint`,
`SEGMENT_HANDLE_RADIUS`, `drawsFigures`, `EdgeEndpoint`, `isHorizontal` and the key `via`.

### What the glossary found

- **A Render commit chose "name" for the text of a node.** Commit `608c1840` renamed
  `RenderableNode.label` to `name`. Item 87 decided that the text of a node is its label, so
  the first two "name" rows above reverse it.
- **The icons are found by the words on the face.** `FIGURE_ICON` and `FIGURE_ICON_SCALE` use
  "usage", "held", "waiting" and "skew" as keys. Item 90 changes those words, so the keys, the
  words in `node-figures.ts` and the tests in `tests/board/node-figures.test.ts` change in one commit.
  A test finds a row with no icon, so a missed key fails the suite and does not fail silently.
- **Two constants named `CORNER_RADIUS` had one value in two units.** Both are 10. The one in
  `graph-layer.ts` was in screen pixels, and it is `CORNER_RADIUS_PX` now. The one in
  `edge-layer.ts` is in world units.
- **The held card has one name and two values.** `held-card.ts` declares `HELD_CARD_ID` as
  `"__placing"`. `board.tsx` declares its own `HELD_CARD_ID` as `"__placing__"`.
- **A filter removed nothing.** `buildRenderableNodes` kept a node whose depth is more than
  zero, and `toHeldCard` did the same check. The camera looks square-on, so the depth was the
  same for each node. Commit `e6cfcdb3` deletes the field and the filter.
- **`DashStyle` had two fields that no caller sets.** No caller sets `pattern` or `alpha`, and
  the comment on `pattern` names a `WRITE_DASH` that does not exist.

## Design

Three tables, one for each subject. A term is in one table, and the other tables use it. The
product owner decided the names of this section in an interview on 2026-12-11. ADR-048 records
the decision on owners.

The Board section gives node, label, port, end, route, waypoint and layer. The Simulation section
gives workload, request class and fallback. This section does not give them again.

### The document

| Term              | Standard term | Meaning                                                                                                                                                                | In code                                                                               | On screen                                                        | Unit |
| ----------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---- |
| design            | —             | The document that a user authors: its nodes, edges and groups, with their params and a layout. The workload is not part of it                                          | `Design`                                                                              | "design"                                                         | —    |
| design title      | —             | The name of a design. A node, an edge and a group have a label, and nothing in a design has a "name"                                                                   | the key `title`                                                                       | —                                                                | —    |
| edge              | Same          | A call from one node to another, with its mode, fan-out, timeout, retry and fallback                                                                                   | `Edge`, `edgeId`, `EdgePatch`                                                         | "edge"                                                           | —    |
| group             | —             | A box that holds nodes and other groups. It has a label, tags and owners                                                                                               | `Group`, `groupId`, the keys `childIds` and `parentId`                                | "group"                                                          | —    |
| group tag         | —             | A word on a group that a rule can read. The board suggests four: `deployment`, `trust-zone`, `external` and `logical`                                                  | the key `tags`, `SUGGESTED_GROUP_TAGS`                                                | —                                                                | —    |
| notes             | —             | Free text on a node or an edge, for the people who read the design: for example, where a figure came from. The solver does not read it, and the board does not show it | the key `notes`                                                                       | "Notes"                                                          | —    |
| owners            | —             | The teams that own a node or a group. A node with no owners takes the owners of the nearest group that holds it and states them                                        | the key `owners`                                                                      | —                                                                | —    |
| scenario id       | —             | The id of the scenario that a design is an attempt at. A design with a scenario id holds back its issues until the user submits                                        | the key `scenarioId`                                                                  | —                                                                | —    |
| observed figures  | —             | The figures that a dashboard shows for a node in production: the latency of a whole request, the rate and the request count. The solver does not read them             | `ObservedFigures`, the key `observed`, `latencyP50Ms`, `latencyP99Ms`, `requestCount` | "Dashboard p50", "Dashboard p99", "Dashboard rate"               | —    |
| observed interval | —             | The 90% interval of the observed p50: its low bound and its high bound                                                                                                 | `latencyP50LowMs`, `latencyP50HighMs`                                                 | —                                                                | ms   |
| provenance        | —             | What a figure rests on: measured, derived or assumed. Each key names the field or the param that it describes                                                          | `Provenance`, `ProvenanceSource`, the key `provenance`                                | "Measured", "Derived", "Inferred" (`assumed`), "Assumed" (typed) | —    |
| layout            | —             | The part of a design file that gives the place of each node: its x, its y and its layer. A design with no layout is valid                                              | the key `layout`, `LayoutHint`                                                        | —                                                                | —    |

### Edits and history

| Term              | Standard term   | Meaning                                                                                                              | In code                                                    | On screen                                 | Unit |
| ----------------- | --------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------- | ---- |
| command           | command pattern | One edit of a design, which the app can store. Undo, the diff and the history use the same commands                  | `Command`, `applyCommand`, `applyCommands`, the field `op` | —                                         | —    |
| op name           | —               | The name of a kind of command, for example `addNode` or `move`. The history stores it, so an op name does not change | `"addNode"`, `"removeNode"`, `"move"`, `"batch"`           | —                                         | —    |
| inverse           | Same            | The command that undoes a command. A command makes its inverse before it changes the design                          | `inverse`                                                  | —                                         | —    |
| dirty set         | —               | The nodes, the edges and the groups that a command changed. The board draws them again                               | `DirtySet`, `mergeDirty`                                   | —                                         | —    |
| history entry     | —               | One line of the edit log of a design, with its label and its position in the log                                     | `HistoryEntry`, `logPosition`                              | "History", the tab                        | —    |
| changeset         | —               | The commands of one change, each with the label that says what it did                                                | `toChangeset`, `LabelledCommand`                           | —                                         | —    |
| diff              | Same            | What changed from one design to another. Each entry gives the value before and the value after                       | `DesignDiff`, `diffDesigns`, `before`, `after`             | —                                         | —    |
| merge sides       | three-way merge | The three designs of a merge: the base, mine and theirs                                                              | `isDisjoint`, `base`, `mine`, `theirs`                     | —                                         | —    |
| canonical form    | —               | The form in which two designs compare: the keys in order, and the layout left out                                    | `toCanonicalDesignForm`                                    | —                                         | —    |
| integrity problem | —               | A reference in a design that names nothing, for example an edge to a node that is not there. It is not an issue      | `IntegrityProblem`, `findIntegrityProblems`                | the reason of "rejected", in `kzkt check` | —    |

### The file and the imports

| Term                  | Standard term        | Meaning                                                                                                                       | In code                                                                               | On screen                                                | Unit  |
| --------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----- |
| design file           | —                    | A design as one YAML file, with its workload and its layout. Its name ends in `.design.yaml`                                  | `DesignDocument`, `DESIGN_EXTENSION`                                                  | —                                                        | —     |
| schema line           | —                    | The key `schema` of a design file, for example "kzkt/design@1". It gives the kind of the file and its format version          | the key `schema`, `DESIGN_SCHEMA_LINE`                                                | —                                                        | —     |
| migration             | Same                 | A step that changes a design file from one format version to the next. A migrated file loses its source positions             | `Migration`, `migrateToLatest`, `VersionedSchema`, `latestSchemaVersion`              | "Migrated from v{n}", only when a load migrates the file | —     |
| source position       | —                    | The line and the column of a value in the text of a design file. `kzkt check` gives them with each issue                      | `SourcePosition`, `line`, `column`, `PositionMap`                                     | the line number of an annotation                         | —     |
| format error          | —                    | The refusal of a design file that does not parse. It names the key path of the value that it refuses                          | `FormatError`, `UnsupportedVersionError`                                              | —                                                        | —     |
| import                | —                    | A design that the app makes from Kubernetes manifests or from a trace export. It marks each figure that it guesses as assumed | `ImportResult`, `importManifests`, `importTraces`                                     | "Import"                                                 | —     |
| Kubernetes            | Same                 | The platform whose manifests an import reads. Prose, folders and the screen say "Kubernetes", and the code says "K8s"         | `K8sResource`, `isK8sWorkload`                                                        | "Kubernetes"                                             | —     |
| trace export          | Same (OTLP)          | One file of OpenTelemetry spans, which an import reads                                                                        | `OtelTraceExport`, `traceJsonText`                                                    | "trace export"                                           | —     |
| span                  | Same (OpenTelemetry) | One timed operation of one service. A function that returns spans says "spans" in its name                                    | `OtelSpan`, `parseSpans`                                                              | "spans"                                                  | —     |
| assumed summary       | —                    | The counts of the figures that an import guessed: the components, the modes and the directions                                | `AssumedSummary`, `summariseAssumed`, `componentCount`, `modeCount`, `directionCount` | —                                                        | count |
| measured rate         | —                    | The rate of the system in a trace export: the requests at the entry service divided by the time that the spans cover          | `MeasuredRate`, `getMeasuredRate`, `windowMs`                                         | —                                                        | rps   |
| measured service time | —                    | The own work of a service in a trace export, with the call wait taken off. The import writes it in the params of the node     | `MeasuredServiceTime`, `serviceTimeP50Ms`, `serviceTimeP99Ms`                         | —                                                        | ms    |
| schema version        | Same                 | The format version that a design file stated, when the file was older than this build                                         | `migratedFromSchemaVersion`                                                           | —                                                        | —     |

### Project terms, and why

| Term              | The term of the field | Why the glossary keeps its own term                                                                                                       |
| ----------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| integrity problem | validation error      | A validation error stops a step. An integrity problem never stops a solve, because each design can always run (invariant 6)               |
| observed figures  | metrics               | The solver also gives metrics. "Observed" says that the figures come from the system in production. The screen calls them "In production" |

### Names that change

The column "Step" has the meaning that it has in the Registry section. The Simulation table "Keys
and rule ids that step 6 renames" gives the keys of a design file that the solver reads.

| Today                                                                                                                   | Becomes                                                                                                   | Step |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---- |
| "component", the key of a node and a key of its provenance                                                              | `componentId`                                                                                             | 6    |
| the keys "p50Ms", "p99Ms" and "requests" of the observed figures                                                        | `latencyP50Ms`, `latencyP99Ms`, `requestCount`                                                            | 6    |
| the keys `p50LowMs` and `p50HighMs` of the observed figures                                                             | `latencyP50LowMs`, `latencyP50HighMs`                                                                     | 6    |
| "children" and "parent", the keys of a group                                                                            | `childIds`, `parentId`                                                                                    | 6    |
| the fallback "shed" of an edge                                                                                          | `"fail"`                                                                                                  | 6    |
| the fallbacks "stale_cache" and "default_value" of an edge                                                              | "stale-cache" and "default-value"                                                                         | 6    |
| the group tag "ownership"                                                                                               | the key `owners` of the group, which `kzkt fmt` fills with the label of the group                         | 6    |
| "sdc/design@N", the schema line of a design file                                                                        | "kzkt/design@1", with the new keys. `kzkt fmt` converts a file one time, and then a reader refuses "sdc/" | 6    |
| "sdc/component@1", "sdc/rule@1" and "sdc/scenario@1", the schema lines of the registry files                            | "kzkt/component@1", "kzkt/rule@1" and "kzkt/scenario@1"                                                   | 6    |
| "positions", in `FORMAT.md`, for the places of the nodes                                                                | "layout"                                                                                                  | 6    |
| "positions", in `FORMAT.md`, for a line and a column                                                                    | "source positions"                                                                                        | 6    |
| the field "schema" of the in-memory design, "sdc/design@1"                                                              | nothing: it goes                                                                                          | 4    |
| `createStarterDesign`                                                                                                   | `buildStarterDesign`                                                                                      | 4    |
| `buildScenarioSeedDesign`                                                                                               | `buildScenarioStarterDesign`                                                                              | 4    |
| "previous" and "current", in a pair of a diff, and "from" and "to", in an entry of a diff                               | `before`, `after`                                                                                         | 4    |
| `NodeName`, and its argument "nodeName"                                                                                 | `NodeLabelLookup`, `nodeLabel`                                                                            | 4    |
| "name", the field of a skipped item of an import                                                                        | `label`                                                                                                   | 4    |
| `parseTraces`                                                                                                           | `parseSpans`                                                                                              | 4    |
| the counts "components", "modes" and "directions" of an assumed summary                                                 | `componentCount`, `modeCount`, `directionCount`                                                           | 4    |
| "samples" and "requests", the requests behind a measured figure                                                         | `requestCount`                                                                                            | 4    |
| "seconds", the time that the spans cover, and `getCoveredSeconds`                                                       | `windowMs`, `getSpanWindowMs`, in milliseconds                                                            | 4    |
| "p50Ms" and "p99Ms", the own work in a measured service time and in the pair of an import                               | `serviceTimeP50Ms`, `serviceTimeP99Ms`                                                                    | 4    |
| `ObservedServiceTime`, `buildObservedServiceTimes`, `ObservedNodeTiming`, and "observed", the field of an import result | `MeasuredServiceTime`, `buildMeasuredServiceTimes`, `NodeServiceTimeComparison`, `serviceTimes`           | 4    |
| `TAIL_SAMPLE_FLOOR`                                                                                                     | `MIN_TAIL_REQUEST_COUNT`                                                                                  | 4    |
| "latest", the newest version of a schema chain                                                                          | `latestSchemaVersion`                                                                                     | 4    |

### What the glossary found

- **Two fields said who owns a thing.** A node had `owners`, and a group had the tag `ownership`.
  A rule read the tag and not the node. ADR-048 keeps `owners` only.
- **"Shed" had two meanings.** A node sheds load above its shed threshold. The fallback "shed"
  failed the final attempt at once. That fallback is "fail" now.
- **One key held two quantities.** `p50Ms` was the latency of a whole request on a node, and own
  work in an import. The two are `latencyP50Ms` and `serviceTimeP50Ms` now.
- **The in-memory design had a schema tag that nothing read.** It said `sdc/design@1`, and the
  files said `@2` to `@7`. The tag goes, and the format starts again at `kzkt/design@1`.
- **Only one key that holds an id said so.** `scenarioId` had the suffix. `component`, `parent`,
  `children` and the node of an edge end did not. Each key that holds an id ends in `Id` now.

## Scenario

Two tables, one for each subject. A term is in one table, and the other tables use it. The
product owner decided the names of this section in an interview on 2026-12-11. The Registry
section gives scenario, objective and error rate objective, and this section does not give them
again.

### The brief and the attempt

| Term             | Standard term | Meaning                                                                                                                                        | In code                                                                                        | On screen               | Unit |
| ---------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------- | ---- |
| brief            | —             | The text of a scenario that gives the problem to the user                                                                                      | the key `brief`                                                                                | "Brief"                 | —    |
| requirement      | —             | A sentence in the brief of a scenario. No check grades it, unlike an objective                                                                 | the key `requirements`                                                                         | —                       | —    |
| starter          | —             | The system that a scenario gives a user, which runs and has a problem. With none, the board opens on the entry node alone                      | `ScenarioDesignStarter`, the key `starter`, `buildStarterDesign`, `buildScenarioStarterDesign` | "Open as a design"      | —    |
| entry node       | —             | The node where the traffic of a request class enters the design. A scenario with no starter opens on one, with the id "client"                 | the key `entryNodeId`, `SCENARIO_ENTRY_NODE_ID`                                                | —                       | —    |
| attempt          | —             | The work in progress on a scenario: a design and its workload, which this browser keeps                                                        | `Attempt`, `writeAttempt`, `readAttempt`                                                       | "Start a fresh attempt" | —    |
| submission       | —             | An attempt that the user submits, frozen with its traffic factor and the time. It holds no result, because a solve gives the same result again | `Submission`, `submittedAtMs`                                                                  | "Submit"                | —    |
| issues gate      | —             | The rule that holds back the issues of a design with a scenario id until the user submits                                                      | `shouldWithholdIssues`                                                                         | —                       | —    |
| Objectives panel | —             | The panel of a scenario on the board: the brief, the objectives and the verdict                                                                | `ScenarioLog`                                                                                  | "Objectives"            | —    |

### Grades

| Term                | Standard term | Meaning                                                                                                                     | In code                                                              | On screen                | Unit                                 |
| ------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------ | ------------------------------------ |
| metric              | —             | What an objective measures: the p95 or the p99 latency, the error rate, the availability or the cost for each month         | the key `metric`                                                     | —                        | —                                    |
| comparison          | —             | How an objective compares a value with its threshold: at most or at least                                                   | the key `comparison`                                                 | —                        | —                                    |
| threshold           | —             | The number that an objective compares a value with, in the unit of the objective                                            | the key `threshold`                                                  | —                        | the unit of the objective            |
| objective reading   | —             | The grade of one objective against one solve: pass or fail with its value, or not modelled                                  | `ObjectiveReading`, `gradeObjective`, `gradeObjectives`, `value`     | the rows of "Objectives" | —                                    |
| not modelled        | —             | A reading with no value, because the solve cannot give the metric. A cost objective with no price for each cost unit is one | `"not-modelled"`                                                     | "not modelled"           | —                                    |
| price per cost unit | —             | The dollars that one cost unit costs for each month, which the user types                                                   | `usdPerCostUnit`                                                     | "Price per cost unit"    | US dollars per cost unit, each month |
| submission verdict  | —             | The grade of one submission: its position, its readings, and how many objectives it met of those that a solve can grade     | `SubmissionVerdict`, `submissionNumber`, `metCount`, `gradableCount` | —                        | —                                    |
| verdict             | —             | The grades of the last two submissions. A solve makes it again each time, and nothing stores it                             | `Verdict`, `buildVerdict`                                            | —                        | —                                    |

### Project terms, and why

| Term    | The term of the field | Why the glossary keeps its own term                                                                  |
| ------- | --------------------- | ---------------------------------------------------------------------------------------------------- |
| starter | template, example     | A template is a design to copy. A starter runs, and it has a problem that the user must find and fix |

### Names that change

The column "Step" has the meaning that it has in the Registry section.

| Today                                                                          | Becomes                                                                                                     | Step |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ---- |
| the key `slos` of a scenario file                                              | the key `objectives`                                                                                        | 6    |
| the keys "op" and "value" of an objective                                      | `comparison`, `threshold`                                                                                   | 6    |
| the metrics "p95", "p99" and "costMonthly" of an objective                     | "latencyP95Ms", "latencyP99Ms" and "costUsdPerMonth"                                                        | 6    |
| the availability objective of a scenario, in "percent"                         | a share, with the unit `"share"`                                                                            | 6    |
| the keys "beats" and "rubric" of a scenario file                               | nothing: no file set them, and the keys went                                                                | 6    |
| "An SLO on", in the error for a scenario file                                  | "An objective on"                                                                                           | 6    |
| "example" and "problem", for a scenario on the screen                          | "scenario"                                                                                                  | 6    |
| "Attempt 2", the heading of a submission in the Objectives panel               | "Submission 2"                                                                                              | 6    |
| `Slo`, `SloReading`, `gradeSlo`, `gradeSlos`, `getSloDelta`, `SLO_UNIT`        | `Objective`, `ObjectiveReading`, `gradeObjective`, `gradeObjectives`, `getObjectiveDelta`, `OBJECTIVE_UNIT` | 4    |
| the file `slo.ts`                                                              | `objective.ts`                                                                                              | 4    |
| `costRate`, in the grade of an objective                                       | `usdPerCostUnit`                                                                                            | 4    |
| `Attempt`, the type of the package for a submission, and its file `attempt.ts` | `Submission`, and the file `submission.ts`                                                                  | 4    |
| `AttemptVerdict`                                                               | `SubmissionVerdict`                                                                                         | 4    |
| `submittedAt`, `ordinal`                                                       | `submittedAtMs`, `submissionNumber`                                                                         | 4    |
| "met" and "gradable", the counts of a submission verdict                       | `metCount`, `gradableCount`                                                                                 | 4    |
| "actual", the value of an objective reading                                    | `value`                                                                                                     | 4    |
| `slo` and `slos`, in the grade of an objective                                 | `objective` and `objectives`                                                                                | 4    |
| `toVerdict`                                                                    | `buildVerdict`                                                                                              | 4    |
| "attempts", a list of submissions                                              | `submissions`                                                                                               | 4    |
| "quest log", in prose                                                          | "Objectives panel"                                                                                          | 4    |

### What the glossary found

- **Two types had the name `Attempt`.** The package used it for a submission, and the app for the
  work in progress. "Attempt" means the work now, and "submission" means what the user submits.
- **The availability objective was in percent.** Each other share is from 0 to 1. It becomes a
  share, as the error rate objective does.
- **The screen called a scenario by three names.** It said "scenario", "problem" and "example".
  It says "scenario" now.
- **The comments called the Objectives panel a "quest log".** The words of a game do not suit a
  tool for a team that runs a system.

## Workspace

Three tables, one for each subject. A term is in one table, and the other tables use it. Git's
own word names each git thing. The product owner decided the words on the screen of this section
in an interview on 2026-12-11. A row with the mark "after Phase 72a" waits for the names that
Phase 72a gives, because that work still changes its file.

### Stores and repositories

| Term               | Standard term          | Meaning                                                                                                  | In code                                                     | On screen                                    | Unit |
| ------------------ | ---------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------- | ---- |
| local store        | —                      | One of the two places in this browser that keep designs: the shared store, or the store of one account   | `LocalStore`, `SHARED_STORE`, `toAccountStore`              | "Shared in this browser", "My local designs" | —    |
| shared store       | —                      | The local store that each person on this browser profile can open, with no account                       | `SHARED_STORE`, `SHARED_WORKSPACE_ID`, the segment `public` | "Shared in this browser"                     | —    |
| account store      | —                      | The local store of one signed-in account. Its files are encrypted                                        | `toAccountStore`, `toAccountWorkspaceId`                    | "My local designs"                           | —    |
| home               | —                      | Where a design lives: its repository. A clone and its remote are one home, not two (invariant 12)        | `RepositoryHome`                                            | —                                            | —    |
| local design       | —                      | A design in this browser, in either local store, with a remote or with none                              | `LocalDesign`                                               | "local design", "My local designs"           | —    |
| workspace          | —                      | The repositories of one local store, in one browser filesystem, with one folder for each repository      | `Workspace`, `workspaceId`                                  | —                                            | —    |
| repository         | Same (git)             | One git repository in a workspace, with a remote or with none                                            | `Repository` → `LocalRepository`, `RepositoryId`            | "repository"                                 | —    |
| remote             | Same (git)             | The repository that a local repository fetches from and pushes to. KZKT uses one, with the name `origin` | `origin`, `readOrigin`                                      | "remote", "No remote"                        | —    |
| remote URL         | Same (git)             | The address of the remote, which git keeps as `remote.origin.url`                                        | `originUrl` → `toRemoteUrl`                                 | —                                            | —    |
| clone              | Same (git)             | A local repository that the app made from a remote                                                       | `cloneRepository`, `openWorkingCopy` → `ensureClone`        | "clone"                                      | —    |
| working tree       | Same (git)             | The files of a repository as they are on the disk. Never "tree", which is a git object, or "workdir"     | `working-tree.ts`, `listWorkingPaths`                       | "working tree"                               | —    |
| repository root    | `dir` (isomorphic-git) | The folder of the working tree of a repository, in the filesystem of its workspace                       | `repositoryRoot` → `toRepositoryRoot`                       | —                                            | —    |
| persistent storage | Same (Storage API)     | The promise of the browser that it does not clear the storage of the site                                | `PersistentStorage`, `requestPersistentStorage`             | —                                            | —    |
| recent design      | —                      | A design that this browser opened, in the order of the last opening                                      | `rememberOpen`, `recallRecent`                              | "Continue"                                   | —    |
| remembered branch  | —                      | The branch that a link into a design opens, kept in `localStorage`                                       | `rememberBranch`, `recallBranch`                            | —                                            | —    |
| bundle             | Same (git bundle)      | One file that holds the branches of a repository and their history, as `git bundle` writes it            | `createBundle` → `buildBundle`                              | "bundle"                                     | —    |
| publish            | —                      | To put a repository with no remote on a remote for the first time. The local repository then goes        | `publishTo`                                                 | "Publish"                                    | —    |

### Branches, commits and changes

| Term                   | Standard term        | Meaning                                                                                                                                     | In code                                               | On screen                                      | Unit  |
| ---------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------- | ----- |
| branch                 | Same (git)           | A local branch                                                                                                                              | `listBranches`, `createBranch`, `checkoutBranch`      | "branch"                                       | —     |
| current branch         | HEAD (git)           | The branch that HEAD is on                                                                                                                  | `readCurrentBranch`                                   | —                                              | —     |
| remote-tracking branch | Same (git)           | The local copy of a branch of the remote, `refs/remotes/origin/<branch>`. Never "base" or "theirs"                                          | `readRemoteBase` → `readRemoteTrackingOid`            | —                                              | —     |
| oid                    | object name (git)    | The hash that names a git object. Never "sha"                                                                                               | `oid`                                                 | —                                              | —     |
| commit                 | Same (git)           | One commit, with its oid, message, author and author time                                                                                   | `Commit`, `commit`                                    | "commit"                                       | —     |
| author time            | author date (git)    | When a commit was written. Git keeps it in seconds, and the read converts it                                                                | `Commit.timestamp` → `authoredAtMs`                   | "3 minutes ago"                                | ms    |
| log                    | Same (git log)       | The commits of the current branch, newest first                                                                                             | `commits` → `readLog`                                 | —                                              | —     |
| merge base             | Same (git)           | The best common ancestor of two commits                                                                                                     | `mergeBase`                                           | —                                              | —     |
| change                 | —                    | One path that is different in the working tree and in the last commit: added, modified or deleted. Never "diff", which compares two designs | `FileChange`, `ChangeKind`, `changes` → `readChanges` | —                                              | —     |
| uncommitted            | dirty (git)          | The working tree has a change. Never "dirty" or "pending"                                                                                   | `hasUncommittedChanges`, `"uncommitted"`              | "Uncommitted work"                             | —     |
| commits ahead          | ahead (git)          | The Git provider section has the row. This context makes the count                                                                          | `countUnpushed` → `countCommitsAhead`                 | an arrow and a count                           | count |
| commits behind         | behind (git)         | The commits of the remote-tracking branch that the local branch does not have                                                               | `countIncoming` → `countCommitsBehind`                | —                                              | count |
| fetch                  | Same (git)           | To get the new commits of the remote, and move only the remote-tracking branches                                                            | `fetchRemote`                                         | —                                              | —     |
| pull                   | `git pull --ff-only` | A fetch, then the current branch moves to the remote-tracking branch when nothing local goes                                                | `updateFromRemote` → `pullBranch`                     | —                                              | —     |
| push                   | Same (git)           | To send the commits of a branch to the remote                                                                                               | `pushBranch`, `PushStatus`                            | "pushed"                                       | —     |
| branch arrival         | —                    | What happened when a link asked for a branch: moved, already on it, missing, or refused because of uncommitted work                         | `BranchArrival`                                       | "No branch {branch}", "Staying on this branch" | —     |
| local repository state | —                    | One word for the repository of a design on the board: saved, uncommitted, ahead, pushing, behind, conflicted, unreachable or absent         | `LocalRepositoryState`                                | the words in `components/canvas`               | —     |

### Encryption and files

| Term           | Standard term      | Meaning                                                                                 | In code                                                   | On screen          | Unit |
| -------------- | ------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------ | ---- |
| encrypted file | —                  | A file of an account store on the disk: a header, an IV and the AES-GCM text            | `toEncryptedFile`, `fromEncryptedFile`, `isEncryptedFile` | —                  | —    |
| workspace key  | data key           | The AES-GCM key of one account store, which only a signed-in session gets               | `readWorkspaceKey`                                        | —                  | —    |
| seal           | —                  | The record that says that each file of a store is encrypted, so a plain file is refused | `SEAL_RECORD`, `isSealed`, `writeSeal`                    | never: "encrypted" | —    |
| backup         | —                  | One tar file of each file of a store, which the app offers before it encrypts the store | `createLocalDesignsBackup`, `toTarArchive`                | "backup"           | —    |
| backend        | Same (LightningFS) | The object that keeps the files of a LightningFS filesystem in IndexedDB                | `EncryptedStore` → `EncryptedBackend`                     | —                  | —    |
| database name  | Same (IndexedDB)   | The name of the IndexedDB database of a workspace                                       | `workspaceStoreName` → `getWorkspaceDatabaseName`         | —                  | —    |

### Project terms, and why

| Term                   | The term of the field | Why the glossary keeps its own term                                                                  |
| ---------------------- | --------------------- | ---------------------------------------------------------------------------------------------------- |
| local store            | —                     | ADR-047 makes two places in one browser, and git has no word for a set of repositories               |
| workspace              | —                     | isomorphic-git has no word for many repositories in one filesystem                                   |
| publish                | push                  | A first push also writes the remote and deletes the local repository. "Push" alone does not say that |
| seal                   | —                     | Encryption at rest has no word for "this store refuses a plain file from now on"                     |
| local repository state | —                     | `git status` gives many facts. The board needs one word, chosen by precedence                        |

### Names that change

The column "Step" has the meaning that it has in the Registry section.

| Today                                                                                                 | Becomes                                                                                                       | Step |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---- |
| `sha`, and `headSha` for the tip of the remote-tracking branch, in `repository-design.tsx`            | `oid`, `remoteTrackingOid`                                                                                    | 4    |
| `readRemoteBase`, and the locals that hold its answer                                                 | `readRemoteTrackingOid`, `remoteTrackingOid`                                                                  | 4    |
| `remoteBranches`                                                                                      | `listRemoteTrackingBranches`                                                                                  | 4    |
| `remoteHeldOids`                                                                                      | `readRemoteReachableOids`                                                                                     | 4    |
| `countUnpushed`, `unpushed`, `hasUnpushedCommits`, and the state `"unpushed"`                         | `countCommitsAhead`, `commitsAhead`, `hasCommitsAhead`, `"ahead"`                                             | 4    |
| `countIncoming`                                                                                       | `countCommitsBehind`                                                                                          | 4    |
| `uncommitted`, a count of changed files in `WorkspaceRepository`                                      | `changedFileCount`                                                                                            | 4    |
| `"dirty"` in `BranchArrival`, and the local in `history.ts` that holds the changes                    | `"uncommitted"`, `changes`                                                                                    | 4    |
| `commits()`, `head()`                                                                                 | `readLog`, `readHeadOid`                                                                                      | 4    |
| `Commit.timestamp`, in seconds                                                                        | `authoredAtMs`, converted when the log is read                                                                | 4    |
| `Opened.at`, and the argument in `rememberOpen`                                                       | `openedAtMs`                                                                                                  | 4    |
| `KEPT`, and the count argument in `recallRecent`                                                      | `MAX_RECENT_DESIGNS`, `maxCount`                                                                              | 4    |
| `rememberOpen`, `recallRecent`, `forgetRecent`                                                        | `writeRecentDesign`, `readRecentDesigns`, `removeRecentDesigns`                                               | 4    |
| `rememberBranch`, `recallBranch`, `forgetBranch`                                                      | `writeRememberedBranch`, `readRememberedBranch`, `removeRememberedBranch`                                     | 4    |
| `key()`, in `last-branch.ts` and in `recent.ts`                                                       | `toBranchStorageKey`, `toRecentStorageKey`                                                                    | 4    |
| `Repository`, the workspace type                                                                      | `LocalRepository`                                                                                             | 4    |
| `RepositoryOrigin`                                                                                    | `Repository`                                                                                                  | 4    |
| `Repository.remote`, a URL string beside `Repository.origin`                                          | nothing: `origin` is the one field, and "no remote" is one test                                               | 4    |
| `recordOrigin`                                                                                        | `writeOrigin`                                                                                                 | 4    |
| `repositoryRoot`, `pathIn`, `originUrl`, `repositoriesIn`                                             | `toRepositoryRoot`, `toWorkspacePath`, `toRemoteUrl`, `listRepositories`                                      | 4    |
| `branchesHolding`, `blobsAt`, `workingPaths`, `filesUnder`, `workingBlobs`, `changes()`               | `findBranchesHolding`, `readBlobsAt`, `listWorkingPaths`, `listFilesUnder`, `readWorkingBlobs`, `readChanges` | 4    |
| `git()`, `webHttp()`, the lazy imports                                                                | `loadGit`, `loadWebHttp`                                                                                      | 4    |
| `reachableObjects`, `createBundle`                                                                    | `findReachableOids`, `buildBundle`                                                                            | 4    |
| `keepBranchAt`                                                                                        | `ensureBranchAt`                                                                                              | 4    |
| `ScratchDesign.id` and `ScratchDocument.id`, the fields that hold a function                          | `createId`                                                                                                    | 4    |
| `toDesignName` in `scratch.ts`, which makes a slug from a title, and its bare `60`                    | `toSlug`, `MAX_SLUG_LENGTH`                                                                                   | 4    |
| `PREFIX_BYTES` and `FORMAT_VERSION` in `encrypted-file.ts`                                            | `ENCRYPTED_PREFIX_BYTES`, `ENCRYPTED_FILE_VERSION`                                                            | 4    |
| the bare offsets of a ustar header in `tar-archive.ts`                                                | one named constant for each field                                                                             | 4    |
| `toCommitAuthor`, which returns its own shape                                                         | the same name, which returns `CommitAuthor`                                                                   | 4    |
| `fastForwardBranch`, `revertCommit`, `hasChanges`, `ENCRYPTION_OVERHEAD_BYTES`: only tests use them   | nothing: they go, with their tests. `toAuthoredMessage` is not exported                                       | 4    |
| `updateFromRemote`, `RemoteUpdate`, after Phase 72a                                                   | `pullBranch`, `PullResult`                                                                                    | 4    |
| `openWorkingCopy`, `OpenedWorkingCopy.created`, after Phase 72a                                       | `ensureClone`, `isCloned`                                                                                     | 4    |
| `forgetRepository`, after Phase 72a                                                                   | `removeRepository`                                                                                            | 4    |
| `findLocalDesign`, which returns a repository id, after Phase 72a                                     | `findDesignRepository`                                                                                        | 4    |
| `createLocalDesignsBackup`, after Phase 72a                                                           | `buildLocalDesignsBackup`                                                                                     | 4    |
| `EncryptedStore`, `createEncryptedStore`, `findEncryptedStore`, `encrypted-store.ts`, after Phase 72a | `EncryptedBackend`, and the same change in each                                                               | 4    |
| `workspaceStoreName`, `workspaceFilesystem`, after Phase 72a                                          | `getWorkspaceDatabaseName`, `getWorkspaceFilesystem`                                                          | 4    |
| `forgetWorkspaceKeys`, after Phase 72a                                                                | `clearWorkspaceKeys`                                                                                          | 4    |
| `scratch.ts`, `createScratchDesign`, `ScratchDesign`, after Phase 72a                                 | `createDesignWithoutRemote`, `DesignWithoutRemote`                                                            | 4    |
| "Fetch", the button that pulls                                                                        | "Pull"                                                                                                        | 6    |
| "copy", for a clone, in "this copy", "the local copy", "a fresh copy"                                 | "clone"                                                                                                       | 6    |
| "local design", for a design with no remote                                                           | "design with no remote"                                                                                       | 6    |
| the id `local-<uuid>`, as the name of a repository with no remote and as the phrase to remove it      | the name of the design that it holds                                                                          | 6    |
| "copy" and "tar archive", for the backup before encryption, after Phase 72a                           | "backup"                                                                                                      | 6    |

### What the glossary found

- **A branch change could overwrite uncommitted work.** `ensureOnBranch` asked `statusMatrix`
  whether the working tree was clean, and then did a checkout with `force: true`. `statusMatrix`
  misses an edit in the same second that keeps the length of the file. A test reproduced the loss
  on 2026-12-11, and `ensureOnBranch` asks `changes()` now.
- **"Fetch" pulls.** The button runs a fetch and then moves the branch. In git, a fetch never
  moves a local branch.
- **One repository had three spellings of its remote.** `Repository.remote` (a URL),
  `origin` (a host and a path), and the remote that git calls `origin`. The screen tests one and
  the storage tests the other.
- **"Store" had three meanings.** The two local stores, the IndexedDB backend, and the database
  name. Only the local stores keep the word.
- **"Local" had two meanings.** A design in this browser, and a design with no remote. The
  account store is "My local designs", and its repositories can have a remote.
- **Two slug functions disagree.** `design-without-remote.ts` trims and then cuts at 60, so its
  slug can end in "-". `git-provider/design-path.ts` cuts and then trims. The fence keeps two
  copies, so they must agree by a test.
- **The publish dialog describes the old replay.** "Every commit here is sent, in order" was true
  before Phase 39.5. A push is one packfile now. Step 6 of Phase 72 replaces the dialog.
- **An error names a file by its inode.** Two errors of the encryption reach the screen with an
  inode number. A path tells the user more. Phase 72a owns the file.
- **Four exports are used only by tests:** `fastForwardBranch`, `revertCommit`, `hasChanges`,
  `ENCRYPTION_OVERHEAD_BYTES`.
- **`Workspace` was also a React component**, in `components/canvas/workspace.tsx`. The App frame
  section renames it `Canvas`.

## App frame

The frame is everything around the board: the pages, the bars, the inspector, the panels and the
dialogs. It owns few nouns of its own. Most of its words come from the other sections, and a row
here names only what no other section owns. The product owner decided the words on the screen
of this section in an interview on 2026-12-11.

### Scenes and pages

| Term        | Standard term | Meaning                                                                                  | In code                                  | On screen                                    | Step |
| ----------- | ------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------- | ---- |
| scene       | —             | The screen that a user is on: the menu, a scenario or a design. It is never the document | `Scene`, `CanvasScene`, `sceneHref`      | —                                            | —    |
| menu        | —             | The first page, at `/`, with no board                                                    | the scene `"menu"`, `MenuPage`           | "Home"                                       | 6    |
| design list | —             | The page at `/designs`: the recent designs, the designs in this browser, and each host   | `src/app/designs/page.tsx`               | "Designs"                                    | —    |
| store page  | —             | The page of one local store                                                              | `src/app/designs/local/[store]/page.tsx` | "Shared in this browser", "My local designs" | —    |
| connections | —             | The page that lists the Git provider connections of an account                           | `src/app/connections/page.tsx`           | "Connections"                                | —    |

### Surfaces

One row for each surface. The word on the screen is the name that a screen reader hears.

| Term            | Standard term | Meaning                                                                                                                              | In code                                                    | On screen                         | Step |
| --------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | --------------------------------- | ---- |
| canvas          | —             | The whole page of a scene with a board: the header, the bars, the board and the panels                                               | `Workspace` → `Canvas`                                     | —                                 | 4    |
| header          | —             | The bar at the top of each page. On a board it holds the design title                                                                | `AppHeader`, `WorkspaceHeader` → `CanvasHeader`            | "Title", the title field          | 4, 6 |
| traffic bar     | —             | The bar above the board: the flow, the palette, arrange, traffic and headroom                                                        | `TrafficBar`                                               | —                                 | —    |
| inspector       | —             | The panel at the side that shows the selection. It closes when nothing is selected                                                   | `Inspector`, `SelectionDrivenSidebar` → `InspectorSidebar` | "inspector"                       | 4    |
| palette         | —             | The dialog that lists the components, to add one or to change one                                                                    | `ComponentPalette`, `isPaletteOpen`                        | "Components", "Add a component"   | —    |
| Frequently used | —             | The first group of the palette: the three components added most often in this browser. It shows once three different ones were added | `getFrequentlyUsedSnapshot`, `recordAddition`              | "Frequently used"                 | —    |
| search term     | —             | A short name or a general word that finds a component in the palette, beside its name and its products: "pg", "database"             | `searchTerms`                                              | —                                 | —    |
| Help            | —             | The popover that says what the marks mean, and lists the shortcuts                                                                   | `LegendPopover`                                            | "Help"                            | —    |
| bottom panel    | —             | The panel below the board, with the tabs Issues and History                                                                          | `BottomPanel`                                              | "Issues and history"              | 6    |
| status bar      | —             | The bar at the bottom: the counts of issues, and the git item                                                                        | `StatusBar`                                                | "Status"                          | —    |
| git item        | —             | The item of the status bar that shows the local repository state and opens the git panel                                             | `GitControls`                                              | the state, then the branch        | —    |
| git panel       | —             | The popover that the git item opens: branch, commit, push, pull and publish                                                          | `GitSummary` → `GitPanel`                                  | "Repository", or the project path | 4    |
| fix preview     | —             | The dialog that shows what a fix changes, before the user applies it                                                                 | `FixPreview`                                               | "Preview fix", "Apply fix"        | 6    |
| scenario panel  | —             | The panel at the top left of a scenario: the brief, the objectives and Submit                                                        | `ScenarioLog` → `ScenarioPanel`                            | the scenario title                | 4    |
| hover panel     | tooltip       | The one HTML panel over the board. It shows at the pointer, on a mark                                                                | `HoverPanel`, `MarkTooltip`                                | —                                 | —    |

### Project terms, and why

| Term      | Instead of | Why                                                                                                      |
| --------- | ---------- | -------------------------------------------------------------------------------------------------------- |
| inspector | sidebar    | shadcn calls the part a sidebar. The user sees one panel with one job, and the screen says "inspector"   |
| palette   | menu       | It finds and shows components. The context menu is a different thing                                     |
| git item  | git button | It shows a state first. A click is its second job                                                        |
| canvas    | workspace  | "Workspace" is the context of the repositories in this browser. The React shell keeps none of their data |

### Names that change

The column "Step" has the meaning that it has in the Registry section.

| Today                                                                                     | Becomes                                                                                                 | Step |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---- |
| the React component `Workspace`, `WorkspaceHeader`, and the CSS class `.workspace`        | `Canvas`, `CanvasHeader`, `.canvas`                                                                     | 4    |
| `SelectionDrivenSidebar`, the inspector's wrapper around the shadcn sidebar               | `InspectorSidebar`                                                                                      | 4    |
| `GitSummary`                                                                              | `GitPanel`                                                                                              | 4    |
| `ScenarioLog`                                                                             | `ScenarioPanel`                                                                                         | 4    |
| `starredSnapshot`, `subscribeToStarred`                                                   | `getFavouritesSnapshot`, `subscribeToFavourites`. The stored key stays                                  | 4    |
| `readDesignFile()`, `readTheirs()`, `readBase()`, which parse text                        | `parseDesignFile`, `parseTheirs`, `parseBase`                                                           | 4    |
| `writeDesignFile()`, `readDesignText()`, which make text                                  | `buildDesignFile`, `buildDesignText`                                                                    | 4    |
| `listPublishTargets()`, which calls the Git provider                                      | `fetchPublishTargets`                                                                                   | 4    |
| `RenameOutcome`, `HomeMoveOutcome`                                                        | `RenameResult`, `StoreMoveResult`                                                                       | 4    |
| `moveHome()`                                                                              | `moveToStore`                                                                                           | 4    |
| `SessionHome`, `requireSessionHome()`, `requireAccountHome()`                             | `SessionStore`, `requireSessionStore`, `requireAccountStore`                                            | 4    |
| `layOut()`, `AutoLayoutControl`, `auto-layout-control.tsx`                                | `arrangeByFlow`, `ArrangeControl`, `arrange-control.tsx`                                                | 4    |
| `TrafficSegment`, and the local that holds one in the workload panel                      | `RequestClass`, `requestClass`                                                                          | 4    |
| `requestTypeLatencies()`, `request-type-latency.tsx`                                      | `requestClassLatencies`, `request-class-latency.tsx`                                                    | 4    |
| `StarterOffer`, `git-provider/starter.ts`, for the template repository                    | `TemplateOffer`, `template.ts`                                                                          | 4    |
| the comments that say Timeline, Problems, Changes or Commits for the bottom panel         | Issues, History                                                                                         | 4    |
| "Home", "the menu", "KZKT home"                                                           | "Home"                                                                                                  | 6    |
| "Segment name", "Remove this segment?", "Unnamed segment", "Latency by request type"      | "Request class name", "Remove this request class?", "Unnamed request class", "Latency by request class" | 6    |
| "Only on this device", "Remove this from your browser?"                                   | "Only in this browser", "Remove this from this browser?"                                                | 6    |
| "Pushed", for a repository with no remote                                                 | "Saved". A repository with a remote keeps "Pushed"                                                      | 6    |
| "Servers", "A server you host", "hostname", "GitProvider hostname"                        | "Hosts", "A host you run", "host", "Git provider host"                                                  | 6    |
| "Continue with GitHub", on the sign-in page                                               | "Sign in with GitHub"                                                                                   | 6    |
| "Or start from an example", "New design from this example"                                | "starter"                                                                                               | 6    |
| "the KZKT starter", for the template repository                                           | "the KZKT template"                                                                                     | 6    |
| "Fix <finding>", the button of a row; "Apply", in the dialog                              | "Preview fix"; "Apply fix"                                                                              | 6    |
| `startOver()`, `StartOverDialog`, which put the starter of the scenario back on the board | `resetToStarter`, `ResetToStarterDialog`                                                                | 4    |
| `startFresh()`, which only hides the issues again                                         | `hideIssues`                                                                                            | 4    |
| "Start over", "Start over?", "Starting over…"                                             | "Reset to the starter", "Reset to the starter?", "Resetting…"                                           | 6    |
| "Start a fresh attempt"                                                                   | "Hide the issues"                                                                                       | 6    |
| "Lay the design out by flow"                                                              | "Arrange by flow"                                                                                       | 6    |
| "Issues, changes and commits", the name of the bottom panel                               | "Issues and history"                                                                                    | 6    |
| "Design name", the field that changes the title                                           | "Title"                                                                                                 | 6    |
| `NameAndLocationDialog`, `name-and-location-dialog.tsx`                                   | `TitleAndLocationDialog`, `title-and-location-dialog.tsx`                                               | 4    |
| "Name and location", the dialog that holds the title and the location of a design         | "Title and location"                                                                                    | 6    |

### What the glossary found

- **"Segment" has two meanings.** The Board section gives it to a straight piece of an edge
  path, and to nothing else. The workload panel used it for a request class, on the screen too.
- **A repository with no remote showed "Pushed".** The state `saved` had one word for two cases.
- **"Home" had four meanings in the code.** They were the store of a session, the repository of a
  design, the home of an attempt, and a move between stores. On the screen it is the menu. The Workspace
  section keeps "home" for the repository of a design.
- **"Starter" named two things**: the design of a scenario, and the GitHub template repository.
- **The bottom panel has no Timeline tab now.** Comments and its name on the screen still said so.
- **`STE-TERMS.md` approves two words that the glossary changed.** It approves "carry", but the
  Board section calls the gesture "move". It gives "yours" to an edge end that the user chose,
  but the conflict dialog uses "yours" for this clone against the remote.
- **`src/app/scenes.ts` still describes Postgres.** It says that each document lives in Postgres,
  and it calls the design id a row id. No scene sets `OpenDesignDocument.history` after Phase 36.
- **`/designs/unsaved` only redirects.** No screen uses the word "unsaved" now.

## The other contexts

Each context in `docs/reference/strategic-ddd.md` has a section above. The tables below hold
words that more than one context uses.

### Words to avoid across contexts

| Concept                        | Use                   | Do not use                                                      |
| ------------------------------ | --------------------- | --------------------------------------------------------------- |
| The document the user authors  | `Design`              | `Scene` (a screen), `Document` (it means nothing in particular) |
| A scenario's starting topology | `starter`             | `seed` (a fresh empty design)                                   |
| A repository, in Workspace     | `Repository`          | `Repo` (an abbreviation that the code does not use)             |
| How something ended, as a word | `Status`              | `Outcome` (a synonym of `Result`)                               |
| What an action answered        | `Result`              | `Outcome`, and `.outcome` as its discriminant: use `kind`       |
| A contributed block definition | `ComponentDefinition` | `ComponentDef`                                                  |
| A repository's files on disk   | `working tree`        | `tree` (a git object type), `workdir` (the isomorphic-git word) |
| Shared, non-context code       | `shared/`             | `lib/` (it was a grab-bag, and the name asks for another)       |

Two rows of the table in strategic-ddd.md did not move. `share-link.ts` went with sharing at
Phase 27. "Avoid `WorkloadInput`" is false: the code uses it, and the Simulation section says why.
Four terms did not move, because a section above has a newer row: design path, confidence tier,
SLO and traffic segment. "Draft" went, because the `/draft` route went at Phase 9.

`src/components/canvas/fix-preview.tsx` declares a local type `Outcome`, which this table rules
out.

The rows design, starter, attempt and requirement moved into the sections above. The six rename
rows moved too: two into Design, four into Scenario. "the fallbacks stale_cache and default_value"
is in Design only.

### Words to avoid in prose

`pnpm check:ste` reads this table. It reports each phrase of the `Do not use` column that it
finds in the prose of a tracked Markdown file. It ignores code, quotations and the records of
`docs/adr`, `docs/roadmaps` and `docs/evidence`. A word that is wrong in one place only does not
go here, because the check cannot see the place.

| Use            | Do not use            | Where the pair comes from                   |
| -------------- | --------------------- | ------------------------------------------- |
| traffic factor | `traffic multiplier`  | The Simulation section, "Names that change" |
| spare capacity | `throughput headroom` | The Simulation section, "Names that change" |
| capacity       | `throughput ceiling`  | The Simulation section, "Names that change" |
| shed threshold | `operating ceiling`   | The Simulation section, "Names that change" |
| stretch factor | `queueing factor`     | The Simulation section, "Names that change" |
