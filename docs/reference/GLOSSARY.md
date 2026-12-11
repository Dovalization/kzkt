# Glossary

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
| A key and a rule id change once                | Step 6 of Phase 61 renames the keys of a design file in one format version, with a migration. A renamed rule id stays readable in a user's `kzkt.config.yaml`, and the reader says that it changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A function starts with a verb                  | `code-style.md`, "Lead With A Verb", gives each verb and its meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## Simulation

Six tables, one for each subject. A term is in one table, and the other tables use it.

### The solve

| Term           | Standard term         | Meaning                                                                                                           | In code                                                        | On screen                   | Unit  |
| -------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------- | ----- |
| iteration      | fixed-point iteration | One pass that carries the load from each source through each edge, and then updates failures and retries          | `IterationState`, `MAX_ITERATIONS`, `iterations`               | "iteration"                 | count |
| converge       | convergence           | The solve converges when no request class at any node changes by 0.01% of its load or more in one iteration       | `"converged"`, `isConverged`, `hasConverged`                   | "converges"                 | —     |
| fixed point    | Same                  | The loads at which the solve converges                                                                            | —                                                              | —                           | —     |
| solve status   | —                     | How a solve ended. The table below gives the four values                                                          | `SolveStatus`, the field `status`                              | —                           | —     |
| last iteration | —                     | The state after the final iteration of a solve, whatever its status                                               | `LastIteration`, `LastIterationNode`                           | "the last iteration"        | —     |
| calm start     | —                     | A solve that starts from the loads of each first attempt, with no retries                                         | `"calm"`, `SolveStart`                                         | —                           | —     |
| storm start    | —                     | A solve that starts from 20 times the loads of the calm start                                                     | `"storm"`, `STORM_FACTOR`                                      | "a storm"                   | —     |
| cycle          | Same                  | A path of edges that returns to the node where it starts                                                          | `cycleNodeIds`, `waitCycleNodeIds`                             | "cycle"                     | —     |
| trial          | —                     | One pass of a search, which tries one rate, the trial rate                                                        | `trialRps`, `getTrial`, `MAX_CEILING_TRIALS`, `STALLED_TRIALS` | —                           | count |
| derivation     | —                     | The record that says how the solver got one number: the equation, its terms and the edges that added to it        | `Derivation`, `derivation`, `ceilingDerivation`                | "Why", "Why it serves less" | —     |
| model limit    | —                     | Something that the solver ignores on each design                                                                  | —                                                              | —                           | —     |
| finding        | —                     | What a rule says about a design. The list ranks the findings, and a scenario holds them back until a user submits | `Finding`                                                      | "Issues", the tab           | —     |

| Solve status  | Meaning                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| `converged`   | The solve converged. Only this status makes the figures a fixed point                                          |
| `diverging`   | The iterations ran out, and in the last iteration the load still moved by more than 1% of the total            |
| `oscillating` | The iterations ran out, and the change of a load turned back in one iteration or more. This status comes first |
| `unfinished`  | The iterations ran out, and in the last iteration the load moved by 1% of the total or less                    |

A solve stops after 64 iterations. A load below 0.001 rps counts as 0.001 rps in the test of
convergence.

### Traffic and load

| Term               | Standard term                | Meaning                                                                                                                                      | In code                                                                      | On screen                                                                | Unit  |
| ------------------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----- |
| workload           | Same                         | The load pinned to a solve. It is not part of the design                                                                                     | `WorkloadInput`                                                              | "Traffic"                                                                | —     |
| request class      | Same                         | One kind of request in a workload, with its own share of the traffic or its own fixed rate                                                   | `requestClass`, `requestClassId`, `byRequestClass`, the key `requestClasses` | "request class"                                                          | —     |
| traffic factor     | —                            | The number that multiplies each request class that has a share                                                                               | `trafficFactor`                                                              | "Traffic, 3×"                                                            | ratio |
| headroom           | Same                         | The traffic factor up to which no node saturates                                                                                             | `Headroom`, `useHeadroom`                                                    | the status as a verb: "saturates at ×2.4", "sheds at ×3", "holds to ×16" | ratio |
| recovery           | —                            | The highest traffic factor at which a solve from the storm start converges on the answer of the calm start                                   | `recoversUpTo`                                                               | "Recovers from a storm up to 4×"                                         | ratio |
| metastable failure | Same                         | A failure that continues after its trigger stops. In the solve, a storm start that converges on a worse answer                               | —                                                                            | Step 6 chooses the words                                                 | —     |
| vulnerable         | vulnerable state             | A design is vulnerable at a traffic factor above its recovery, because a storm there can start a metastable failure                          | —                                                                            | Step 6 chooses the words                                                 | —     |
| rate               | Same                         | Requests per second                                                                                                                          | the suffix `Rps`                                                             | "rps"                                                                    | rps   |
| offered rate       | offered load, arrival rate λ | The rate that arrives at a node                                                                                                              | `offeredRps`, `offered`                                                      | —                                                                        | rps   |
| demand             | Same                         | The rate that the ceiling search of a node must meet: the rate that its callers send, held to their ceilings                                 | `demandRps`                                                                  | —                                                                        | rps   |
| admitted rate      | Same                         | The rate that a node takes in: its capacity times its shed threshold. It refuses the rest                                                    | `admittedRps`                                                                | —                                                                        | rps   |
| throughput         | Same, carried load           | The rate that a node serves                                                                                                                  | `throughputRps`                                                              | "throughput"                                                             | rps   |
| charged rate       | —                            | The offered rate, with each write counted at what it costs against a read                                                                    | `chargedLoad`                                                                | —                                                                        | rps   |
| sync call          | synchronous call             | A call on which the caller waits                                                                                                             | `mode: "sync"`                                                               | —                                                                        | —     |
| async call         | asynchronous call            | A call on which the caller does not wait. An awaited async call is a sync call for latency and failure                                       | `mode: "async"`, `awaited`                                                   | "Asynchronous"                                                           | —     |
| fan-out            | Same                         | The calls that an edge makes to its target for each request that reaches its source. Ids and prose say "fan-out", and the key stays `fanout` | the key `fanout`                                                             | "Fan-out"                                                                | ratio |

### Capacity and threads

| Term               | Standard term           | Meaning                                                                                                                                                  | In code                                            | On screen                                      | Unit  |
| ------------------ | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------- | ----- |
| capacity           | Same, c·μ               | The most requests per second that a node can serve: its rate per replica times its replicas, and for a store no more than its hottest shard lets through | `capacityAt`, `effectiveRps`, `Capacity`           | —                                              | rps   |
| nominal capacity   | Same                    | The most requests per second that the replicas of a node serve at their stated rate, before a hot shard limits a store                                   | `nominalRps`                                       | the meter, for example "300 / 1.0k rps"        | rps   |
| replica            | Same                    | One copy of a node that serves requests. The text says "replica", never "instance". The inspector heading "Fleet" stays                                  | the key `replicas`                                 | "Replicas"                                     | count |
| replica capacity   | Same                    | The most requests per second that one replica can serve                                                                                                  | the key `replicaCapacityRps`                       | "Capacity per replica"                         | rps   |
| max replicas       | Same                    | The most replicas that an autoscaled fleet can reach                                                                                                     | the key `maxReplicas`                              | "Max replicas"                                 | count |
| utilisation        | Same, ρ                 | The charged rate of a node divided by its capacity. The text says "utilisation", never "busy" or "usage"                                                 | `utilisation`                                      | "utilisation"                                  | ratio |
| traffic intensity  | Same                    | The offered rate of a node divided by its capacity. It differs from utilisation where a write costs more than a read                                     | `trafficIntensity`                                 | "its own capacity"                             | ratio |
| spare capacity     | headroom                | The capacity of a node less its throughput                                                                                                               | —                                                  | the meter                                      | rps   |
| shed threshold     | load-shedding threshold | The utilisation above which a node refuses work and does not queue it                                                                                    | the key `shedAbove`                                | —                                              | ratio |
| shed share         | loss probability        | The share of the offered rate that a node does not serve                                                                                                 | `getShedShare`                                     | "Shed"                                         | share |
| target utilisation | Same                    | The utilisation that an autoscaled fleet scales its replicas to keep                                                                                     | the key `targetUtilisation`                        | "Holds at"                                     | share |
| concurrency        | concurrency limit       | The threads, the slots, the tickets or the connections of one replica. The text of the registry says "concurrency" for each of them                      | the key `concurrency`                              | "Concurrency per replica (connections)"        | count |
| threads            | population, N           | The threads of the whole fleet: concurrency times replicas                                                                                               | `threads`                                          | the term `threads`                             | count |
| servers            | Same, c                 | The requests that one replica works on at one time. Absent a declaration, its rate times its mean service time                                           | `servers`, the key `parallelServers`               | —                                              | count |
| in flight          | Same, L                 | The requests that a node holds at one time, against its limit                                                                                            | `inFlight`, `inFlightRatio`                        | "in flight"                                    | count |
| backlog            | queue length, Lq        | The requests in flight beyond the limit, which wait in the queue                                                                                         | `backlog`                                          | "backlog"                                      | count |
| queue capacity     | buffer size, K          | The most requests that the queue of one replica holds                                                                                                    | the key `queueCapacity`                            | "Queue capacity"                               | count |
| shallow buffer     | finite buffer, M/M/c/K  | The places above the servers of a replica, when its threads and its queue leave 64 or fewer. Bursts fill them, so the node drops requests below its rate | `ShallowBuffer`, `bufferCount`, `getShallowBuffer` | —                                              | count |
| burst drop         | blocking probability    | The share of the requests that a shallow buffer drops below the rate of its node                                                                         | `getBurstDropShare`                                | —                                              | share |
| stretch factor     | Same                    | The factor by which queueing stretches the service time of a node that is not full                                                                       | `stretchFactor`                                    | —                                              | ratio |
| service rate       | Same, c·μ               | The rate at which a full node works: the rate of its fleet, or its ceiling where that is lower                                                           | `serviceRps`                                       | —                                              | rps   |
| closed network     | closed queueing network | The thread pool of one replica as a model: each thread holds one request, which works on a server and then waits on its calls                            | `ClosedNetwork`, `getClosedNetworkRps`             | —                                              | —     |
| ceiling            | —                       | In the text of the registry, the pool ceiling, and nothing else. The connections that a realtime server holds are its concurrency limit                  | `getPoolCeiling`, `derivePoolCeiling`, `ceilings`  | "Why it serves less"                           | rps   |
| waited-on call     | —                       | The call that holds the most threads of a full node: the largest attempted rate times mean wait among the calls that hold its pool                       | `waitedOnEdgeId`                                   | "waits on", with the name of the node it calls | —     |
| step               | knee                    | A rate at which the time of a request at a node jumps, because a queue that it waits on fills                                                            | `isOnStep`, `STEP_MARGIN`                          | —                                              | rps   |
| node status        | —                       | What a node does now. The table below gives the six values                                                                                               | `NodeStatus`, the field `status`                   | the word on the node face                      | —     |
| cost units         | —                       | The cost of the design, the sum over its nodes, with no currency                                                                                         | `costUnits`                                        | —                                              | count |

| Node status | On screen        | When                                        |
| ----------- | ---------------- | ------------------------------------------- |
| `down`      | "down"           | The node has capacity and no replica runs   |
| `idle`      | "no traffic"     | No request arrives                          |
| `saturated` | "saturated"      | The utilisation is 1 or more                |
| `shedding`  | "shedding"       | The utilisation is above the shed threshold |
| `queueing`  | "pool exhausted" | The requests in flight reach the limit      |
| `healthy`   | "healthy"        | None of the above                           |

The solver tests the values in the order of the table. The word "failing" on the node face is not
a status. The face shows it in place of "healthy" or "no traffic" when the error rate is 1% or
more.

### Time

| Term                   | Standard term                    | Meaning                                                                                                                                                                                                                | In code                                                                                        | On screen                          | Unit |
| ---------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------- | ---- |
| latency                | Same, response time              | The time from when a request arrives at a node to when the node answers it                                                                                                                                             | `latencyP50Ms`, `latencyP99Ms`                                                                 | "p99"                              | ms   |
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

| Term            | Standard term       | Meaning                                                                                 | In code                                                                 | On screen                  | Unit  |
| --------------- | ------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------- | ----- |
| error rate      | Same                | The share of the requests that fail                                                     | `errorRate`, `nodeErrorRate`, `inheritedErrorRate`, the key `errorRate` | "errors"                   | share |
| timeout rate    | Same                | The share of the attempts on an edge that reach their timeout                           | `timeoutRate`                                                           | —                          | share |
| availability    | Same                | The share of the requests of the system that succeed: 1 less the error rate             | `availability`                                                          | —                          | share |
| attempts        | max attempts        | The most times that a caller sends one request, the first try included                  | `attempts`, the key `attempts`                                          | "Attempts"                 | count |
| retry budget    | Same                | The most extra load that retries can add, as a share of the load with no retries        | `retryBudgetShare`, the key `budgetShare`                               | "Retry budget (% of base)" | share |
| amplification   | retry amplification | The attempted calls on an edge divided by its base calls. 1 is a call tried once        | `amplification`                                                         | "amplification"            | ratio |
| circuit breaker | Same                | A switch on an edge that stops the calls to a target that fails, for a time             | the key `circuitBreaker`, with `openShare` and `halfOpenProbes`         | —                          | —     |
| fallback        | Same                | What a caller answers when its call fails: nothing, a stale cache, a default, or a shed | the key `fallback`                                                      | —                          | —     |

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
| "round" and "pass", in the text of a finding                                                                         | "iteration"                                                                   | 6    |
| `"settled"`, `isSettled`                                                                                             | `"converged"`, `isConverged`                                                  | 6    |
| `"growing"`                                                                                                          | `"diverging"`                                                                 | 6    |
| `"growth-per-round"`, `growthPerRound`                                                                               | `"growth-per-iteration"`, `growthPerIteration`                                | 6    |
| `Settled`, `SettledNode`                                                                                             | `LastIteration`, `LastIterationNode`                                          | 5    |
| the field `outcome`                                                                                                  | `status`                                                                      | 6    |
| `STORM_RATIO`                                                                                                        | `STORM_FACTOR`                                                                | 4    |
| "loop", in the text of a finding                                                                                     | "cycle"                                                                       | 6    |
| the key `segments`, and `segment`, `segmentId`, `bySegment`                                                          | `requestClasses`, `requestClass`, `requestClassId`, `byRequestClass`          | 6    |
| "segment", in the workload panel                                                                                     | "request class"                                                               | 6    |
| "traffic multiplier", in the documents                                                                               | "traffic factor"                                                              | 6    |
| `acceptedRps`                                                                                                        | `admittedRps`                                                                 | 4    |
| `servedRps`, `served`, and "served rate" in prose                                                                    | `throughputRps`, and "throughput" in prose                                    | 4, 6 |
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
| "request type", on the screen and in the text of the rules                                                           | "request class"                                                               | 6    |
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
| `failureBySegment`                                                                                                   | `errorRateByRequestClass`                                                     | 4    |
| `nodeRate`, `inheritedRate`, in `ErrorBreakdown`                                                                     | `nodeErrorRate`, `inheritedErrorRate`                                         | 6    |
| `attemptBudget`                                                                                                      | `attempts`                                                                    | 5    |
| `retryBudget`                                                                                                        | `retryBudgetShare`                                                            | 4    |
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
| `rateState`                                                                                                          | a name that says what it holds                                                | 5    |
| `MAX_CEILING_STEPS`, `STALLED_STEPS`                                                                                 | `MAX_CEILING_TRIALS`, `STALLED_TRIALS`                                        | 5    |
| `nextRps`, `tryRps`, `Point.rps`, for the rate that a trial tries                                                    | `trialRps`                                                                    | 4    |
| `askRps`, and the rate argument of the bracket functions, for the rate that a search must meet                       | `demandRps`                                                                   | 4    |
| `PoolSearch.excess`, `computeTrial`, and the arguments at and trial that hold it, for the function that tests a rate | `getTrial`                                                                    | 4    |
| "the caller's budget", for what reaches a caller                                                                     | words that say what the caller waits on                                       | 6    |
| "latency budget", for the sum of the hops on a path                                                                  | "path latency"                                                                | 6    |
| a value that changes its name on the way into a function                                                             | the name that it has where it is made                                         | 4    |

Phase 56 closed on 2026-12-09, so each row of this table can change now. The names
that this table leaves open come from an interview at their step.

**This table does not hold each number that has no unit, term or kind.** CS017 finds each exported constant and
each field of an exported type that has none, and the interview of step 4 names each one. The table holds the numbers of the rows above.

### Keys and rule ids that step 6 renames

The product owner decided each one on 2026-12-07. On 2026-12-10, a key that is a term of the field kept its name, and `shardCount` became `shards`, as `partitions` and `replicas` are. One format version renames the keys, and its
migration reads the old keys. A key that only the registry uses changes with the code, and needs
no migration, for example `shedAbove` and `baseErrorRate`.

The interview of 2026-12-11 added the last three rows. A renamed rule id stays readable, and
the reader says that it changed. The rule id `spof.single-instance-store` keeps its name.

| Today                            | Becomes                               | Where                     |
| -------------------------------- | ------------------------------------- | ------------------------- |
| `segments`                       | `requestClasses`                      | The workload and profiles |
| `rpsPerReplica`                  | `replicaCapacityRps`                  | A node's params           |
| `queueDepth`                     | `queueCapacity`                       | A node's params           |
| `budget`                         | `budgetShare`                         | The retry of an edge      |
| `openFraction`                   | `openShare`                           | A circuit breaker         |
| `shardCount`                     | `shards`                              | A node's params           |
| `datastore.hot-partition`        | `datastore.hot-shard`                 | A rule id                 |
| `breaker.` and each id after it  | `circuit-breaker.` and the same id    | Rule ids                  |
| `rate:`                          | `traffic:`                            | A request class           |
| `sync.no-timeout-into-saturated` | `sync.without-timeout-into-saturated` | A rule id                 |
| `fanout.into-loaded-dependency`  | `fan-out.into-loaded-dependency`      | A rule id                 |

These keys follow the rules already: `replicas`, `concurrency`, `errorRate`, `hitRate`, `keySkew`,
`partitions`, `fanout`, `attempts`, `halfOpenProbes`, `timeoutMs`, `networkMs`, `serviceTimeP50Ms`,
`serviceTimeP99Ms`, `openMs` and `payloadBytes`. The rule id
`solve.did-not-converge` agrees with the glossary now.

### What the glossary found

- **`strategic-ddd.md` says to avoid `WorkloadInput`, and the code uses it.** Commit `60651db1`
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

| Term             | Standard term | Meaning                                                                                                                      | In code                                       | On screen                                  | Unit |
| ---------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------ | ---- |
| component        | —             | One kind of node that the registry defines in one YAML file, for example the SQL store                                       | `ComponentDefinition`, `COMPONENT_REGISTRY`   | "Components", in the palette               | —    |
| rule             | —             | A check in the registry that reports a finding when its condition is true                                                    | `Rule`, `RULES`                               | —                                          | —    |
| scenario         | —             | A problem that a user can load: a brief, a starter design, a workload and objectives                                         | `Scenario`, `SCENARIOS`                       | —                                          | —    |
| id               | —             | The name of the file of a component, a rule or a scenario, with no extension. A design file and `kzkt.config.yaml` use it    | the field `id`, the key `component` of a node | the rule id, in the output of `kzkt check` | —    |
| title            | —             | The name of a component, a rule or a scenario on the screen, in sentence case                                                | the key `title`                               | "SQL store", in the palette                | —    |
| archetype        | —             | One of the seven behaviours that a component takes its formulas from                                                         | `Archetype`                                   | —                                          | —    |
| category         | —             | The group of a component in the palette. The file holds a kebab-case id, and the screen shows its label. No formula reads it | `category`                                    | "Storage"                                  | —    |
| registry version | FNV-1a hash   | A hash of the component files, which changes when one of the files changes                                                   | `REGISTRY_VERSION`, `RULES_VERSION`, `fnv1a`  | —                                          | —    |
| index by id      | —             | A map from each id to its item, which stops with an error on a duplicate id                                                  | `buildIndexById`                              | —                                          | —    |

### Declared figures and params

| Term            | Standard term | Meaning                                                                                                                                                                                                                             | In code                                                                              | On screen                                     | Unit |
| --------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------- | ---- |
| baseline        | —             | The figures that a component declares for its own work: service time, concurrency, errors, cost and sharding. Their names say "baseline", never "capacity"                                                                          | `Baseline`, the key `baseline`, `baselineReadersByField`, `CITED_BASELINE_FIELDS`    | —                                             | —    |
| capacity        | Same, c·μ     | A request rate, and nothing else, in the text and the labels of the registry                                                                                                                                                        | the key `replicaCapacityRps`                                                         | "Capacity per replica"                        | rps  |
| pool            | Same          | A word that always takes its noun: a connection pool, a thread pool or a backend pool                                                                                                                                               | —                                                                                    | —                                             | —    |
| solver field    | —             | A figure of a component that the solver reads and that a param can change                                                                                                                                                           | `SolverField`, `CONFIDENCE_KEY`, `SOLVER_FIELD_DOMAIN`                               | —                                             | —    |
| confidence tier | —             | How the registry knows a default figure: from a benchmark, a vendor claim, a rule of thumb or an estimate                                                                                                                           | `ConfidenceTier`, `"benchmarked"`, `"vendor-claim"`, `"rule-of-thumb"`, `"estimate"` | —                                             | —    |
| citation        | —             | The source of a figure: its confidence tier, a link and the date when someone read the link. Its note says only what the figure rests on: the source, the assumption, and when the figure is wrong                                  | `Cited`, `url`, `readOn`                                                             | —                                             | —    |
| param           | parameter     | A setting of a node that a user can change in the inspector                                                                                                                                                                         | `Param`                                                                              | the label of the param                        | —    |
| label           | —             | The words of a param: the term of the key, then the word of the component in parentheses. A label that names a time in the word of its component, as "Added latency (p50)", keeps that word, and its help text starts with the term | `label`                                                                              | "Concurrency per replica (connections)"       | —    |
| unit            | Same          | The unit of a number param or of an objective                                                                                                                                                                                       | `Unit`, `"share"`, `"usd-per-month"`                                                 | —                                             | —    |
| port            | Same          | An input or an output that a component declares by name, which an edge end can name                                                                                                                                                 | `Port`, the key `ports`                                                              | "Callers" for an input, "Calls" for an output | —    |
| kind            | discriminant  | The key that says which variant of a union a record is. Each union uses it                                                                                                                                                          | `kind`                                                                               | —                                             | —    |

### Rules and scenarios

| Term                     | Standard term           | Meaning                                                                                          | In code                                    | On screen | Unit  |
| ------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------ | --------- | ----- |
| fix                      | —                       | A change that a rule can apply: the field that it sets, and how it calculates the value          | `Fix`, `valueFrom`                         | —         | —     |
| scale-out search         | —                       | The kind of fix that searches for the replicas or the shards at which a node meets its condition | `scaleOutSearch`                           | —         | —     |
| replicas for utilisation | —                       | The kind of fix that gives the replicas at which a node meets its target utilisation             | `replicasForUtilisation`                   | —         | count |
| margin factor            | —                       | The number that a timeout fix multiplies the declared percentile by                              | the key `marginFactor`                     | —         | ratio |
| ceiling                  | —                       | In the text of the registry, the pool ceiling, and nothing else                                  | —                                          | —         | —     |
| limit                    | Same                    | In the text of the registry, each other bound                                                    | —                                          | —         | —     |
| objective                | service level objective | A limit that a scenario grades a design against                                                  | `metric`, `op`, `value`, `unit`            | —         | —     |
| error rate objective     | —                       | An objective on the error rate, as a share from 0 to 1, as each other error rate is              | the metric `errorRate`, the unit `"share"` | a percent | share |
| trust zone               | —                       | A group with the tag `trust-zone`, which marks a network boundary or a security boundary         | the tag `trust-zone`                       | —         | —     |

### Names that change

The column "Plan" gives the plan that makes each rename. Plan 7 changes what a user or a design
file sees: a screen word, a key or a rule id. Plan 8 changes a name that only the code sees.

| Today                                                                                                                                      | Becomes                                                                                         | Plan |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---- |
| "name", the key of a component                                                                                                             | `title`                                                                                         | 7    |
| "meta.title", in a component, a rule or a scenario file                                                                                    | nothing: no file sets it, and the key goes                                                      | 7    |
| the titles of the components, in title case, as "SQL Store" and "Message Queue"                                                            | sentence case, as "SQL store" and "Message queue"                                               | 7    |
| the stored values of a category, as "Traffic & Edge"                                                                                       | a kebab-case id, with a label for the screen                                                    | 7    |
| the labels of one key, as "Connections per replica" and "Concurrency per replica"                                                          | the term of the key, then the word of the component, as "Concurrency per replica (connections)" | 7    |
| "ceiling", in the text of the registry, for each other bound                                                                               | "limit"                                                                                         | 7    |
| "Ceiling", in the text of a rule, for the max replicas                                                                                     | "Max replicas"                                                                                  | 7    |
| "threads", "slots" and "tickets", in the text of the registry, for the concurrency                                                         | "concurrency"                                                                                   | 7    |
| "pool", alone, in the text of the registry                                                                                                 | "connection pool", "thread pool" or "backend pool"                                              | 7    |
| "Upstream" and "Downstream calls", the labels of a port                                                                                    | "Callers" for an input, "Calls" for an output                                                   | 7    |
| "upstream" and "downstream", in the text of the registry                                                                                   | words that say who calls whom                                                                   | 7    |
| "latency budget", for the sum of the hops on a path                                                                                        | "path latency"                                                                                  | 7    |
| a confidence note with a history, the name of an internal document, a teaching aim, a key of the code or a claim that the product reversed | a note that says only what the figure rests on                                                  | 7    |
| "fanout", in a rule id and in prose                                                                                                        | "fan-out"                                                                                       | 7    |
| the component ids, as "net.api_gateway"                                                                                                    | the name of the file in kebab case, as "api-gateway"                                            | 7    |
| the strategy `"round_robin"`                                                                                                               | `"round-robin"`                                                                                 | 7    |
| the unit "usd_month"                                                                                                                       | `"usd-per-month"`                                                                               | 7    |
| the group tag "trust_zone"                                                                                                                 | "trust-zone"                                                                                    | 7    |
| the error rate objective of a scenario, in `"percent"`                                                                                     | a share, with a new unit `"share"`                                                              | 7    |
| the file of a rule or a scenario, as `breaker-would-trip.yaml`                                                                             | its id, as `circuit-breaker.would-be-tripping.yaml`                                             | 8    |
| `onCallerBudget`, the key of a rule's edge condition                                                                                       | `awaited`                                                                                       | 8    |
| `margin`, the key of a timeout fix                                                                                                         | `marginFactor`                                                                                  | 8    |
| `capacitySearch`, the kind of fix                                                                                                          | `scaleOutSearch`                                                                                | 8    |
| `CITED_CAPACITY_FIELDS`, `statedCapacityFields`                                                                                            | `CITED_BASELINE_FIELDS`, `statedBaselineFields`                                                 | 8    |
| `validateComponent`, `validateRule`, `validateScenario`, `validateAgainst`                                                                 | `parseComponent`, `parseRule`, `parseScenario`, `parseWithSchema`                               | 8    |
| `checkStarters`, `checkSupersession`                                                                                                       | `assertStarterIntegrity`, `assertNoSupersessionCycle`                                           | 8    |
| `loadComponentRegistry`, `loadRuleRegistry`, `loadScenarioRegistry`                                                                        | `buildComponentRegistry`, `buildRuleRegistry`, `buildScenarioRegistry`                          | 8    |

The component ids that Plan 7 renames. One format version renames them, and its migration reads
the old ids.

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
| schema version    | Same                 | The format version that a design file stated, when the file was older than this build                                                                                                         | `migratedFromSchemaVersion`                                                                                         | —                                    | —    |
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

The column "Plan" has the meaning that it has in the Registry section.

| Today                                                                              | Becomes                                       | Plan |
| ---------------------------------------------------------------------------------- | --------------------------------------------- | ---- |
| "outcome", the tag of a client result, and "status", the tag of a credential       | `kind`                                        | 8    |
| "stale", for a credential in its refresh window                                    | `"refresh-due"`                               | 8    |
| "expired", for a refusal or a network error                                        | `"revoked"` or `"unavailable"`                | 8    |
| `isStale`, `findStaleKeys`                                                         | `isRefreshDue`, `findRefreshDueKeys`          | 8    |
| `needsRefresh`                                                                     | `shouldRefresh`                               | 8    |
| "renew", in prose                                                                  | "refresh"                                     | 8    |
| "allow", the method of a rate limiter                                              | `tryAcquire`                                  | 8    |
| "limit" and "until", in the rate limiter of the git proxy                          | `requestLimit`, `windowEndsAtMs`              | 8    |
| the outcome `"rate-limited"`                                                       | `"too-many-requests"`                         | 8    |
| the refusal `"not-connected"` of the git proxy, for a request with no session      | `"not-signed-in"`                             | 7    |
| `RepositorySnapshot`                                                               | `ProviderRepository`                          | 8    |
| `GitProviderConnectionSnapshot`, `summariseConnections`                            | `PublicConnection`, `buildPublicConnections`  | 8    |
| `createGithubPort`, `createGitlabPort`                                             | `createGitHubPort`, `createGitLabPort`        | 8    |
| "hostname", on the screen, and the aria-label "GitProvider hostname"               | "host", and "Git provider host"               | 7    |
| a bare "provider", on the screen                                                   | "Git provider"                                | 7    |
| `getAll`, and its argument "path"                                                  | `fetchAllPages`, `apiPath`                    | 8    |
| `readConnectionRepositories`                                                       | `fetchConnectionRepositories`                 | 8    |
| `readConnections`, which parses a value                                            | `parseConnections`                            | 8    |
| `getConnectionByHost`, `getConnectionByKey`                                        | `findConnectionByHost`, `findConnectionByKey` | 8    |
| "state", in the connect flow                                                       | `stateNonce`                                  | 8    |
| "key", for the key of a connection                                                 | `connectionKey`                               | 8    |
| "status", for an HTTP status code                                                  | `httpStatusCode`                              | 8    |
| "status", the field of a public connection that holds the status of its credential | `credentialStatus`                            | 8    |
| "base", in a proposed change                                                       | `baseBranch`                                  | 8    |
| `DraftMessage`                                                                     | `DraftCommitMessage`                          | 8    |
| the slug length `60`                                                               | `MAX_SLUG_LENGTH`                             | 8    |
| the file `storage/session.ts`                                                      | `storage/credential-exchange.ts`              | 8    |
| `isHosted`, an argument that is always true                                        | nothing: it goes                              | 8    |
| the field `origin` of a connection                                                 | —                                             | 8    |
| `RepositoryOrigin`, in the Workspace context                                       | `Repository`                                  | 8    |
| `now`, for the current time                                                        | `nowMs`                                       | 8    |
| `unpushed`                                                                         | `commitsAhead`                                | 8    |
| the name of a found design, and the design of a design address                     | `designName`                                  | 8    |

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

## The other contexts

Design, Scenario, Board, Render and Workspace have no section yet. Each
section starts with a scout pass of its context, and a check of each claim in the code.

Until each context has a section, the terms of `docs/reference/strategic-ddd.md` are below. They
moved here on 2026-12-11. A term that a section above already gives is not here again.

### Design and Scenario

| Term        | Standard term | Meaning                                                                                                                                              | In code                                    | On screen | Unit |
| ----------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------- | ---- |
| design      | —             | The document that a user authors: nodes, edges, groups and params. It was `Scene` until 2026-08-05                                                   | `Design`                                   | "design"  | —    |
| scene       | —             | The screen that a user is on: the menu, a scenario or a design. It is never the document                                                             | `Scene`, `sceneHref`                       | —         | —    |
| starter     | —             | The system that a scenario gives a user, which runs and has a problem. With none, the board opens on the entry node alone                            | `ScenarioDesignStarter`, the key `starter` | —         | —    |
| attempt     | —             | One submission of a scenario: a design, its workload, its traffic factor and a time. It holds no result, because a solve gives the same result again | `Attempt`                                  | —         | —    |
| requirement | —             | A sentence in the brief of a scenario. No check grades it, unlike an objective                                                                       | the key `requirements`                     | —         | —    |

The names of Design and Scenario that the interview of 2026-12-11 changed. The column "Plan" has
the meaning that it has in the Registry section.

| Today                                                      | Becomes                                              | Plan |
| ---------------------------------------------------------- | ---------------------------------------------------- | ---- |
| `buildScenarioSeedDesign`                                  | `buildScenarioStarterDesign`                         | 8    |
| `costRate`, in the grade of an objective                   | `usdPerCostUnit`                                     | 8    |
| the key `slos` of a scenario file                          | the key `objectives`                                 | 7    |
| `Slo`, `SloReading`, `gradeSlo`                            | `Objective`, `ObjectiveReading`, `gradeObjective`    | 8    |
| the metrics "p95", "p99" and "costMonthly" of an objective | "latencyP95Ms", "latencyP99Ms" and "costUsdPerMonth" | 7    |
| the fallbacks "stale_cache" and "default_value" of an edge | "stale-cache" and "default-value"                    | 7    |

### Workspace

| Term         | Standard term | Meaning                                                                                                                                        | In code                    | On screen | Unit |
| ------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | --------- | ---- |
| workspace    | Same          | The repositories that a user works across, in one filesystem with one folder for each repository                                               | `workspaceId`              | —         | —    |
| working tree | Same          | The files of a repository as they are on the disk. It is never "tree", which is a git object                                                   | `working-tree.ts`          | —         | —    |
| working copy | Same          | A local repository that stands in for a remote one                                                                                             | —                          | —         | —    |
| change       | —             | One path that is different in the working tree and the last commit: added, modified or deleted. It is never "diff", which compares two designs | `FileChange`, `ChangeKind` | —         | —    |
| home         | —             | Where a design lives: its repository. A working copy and its remote are one home, not two (invariant 12)                                       | —                          | —         | —    |

### Words to avoid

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

**The rule of kinds reaches the geometry of the board.** A position, a width and a zoom are
numbers. The Board section decides the unit word for a world unit and for a pixel.

### Words to avoid in prose

`pnpm check:ste` reads this table. It reports each phrase of the `Do not use` column that it
finds in the prose of a tracked Markdown file. It ignores code, quotations and the records of
`docs/adr`, `docs/roadmaps` and `docs/evidence`. A word that is wrong in one place only does not
go here, because the check cannot see the place.

| Use               | Do not use            | Where the pair comes from                   |
| ----------------- | --------------------- | ------------------------------------------- |
| traffic factor    | `traffic multiplier`  | The Simulation section, "Names that change" |
| spare capacity    | `throughput headroom` | The Simulation section, "Names that change" |
| capacity          | `throughput ceiling`  | The Simulation section, "Names that change" |
| shed threshold    | `operating ceiling`   | The Simulation section, "Names that change" |
| stretch factor    | `queueing factor`     | The Simulation section, "Names that change" |
| latency objective | `latency budget`      | The Simulation section, "Names that change" |
