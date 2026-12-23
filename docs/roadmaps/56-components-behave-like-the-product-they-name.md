# Phase 56 — components behave like the product they name

**Status:** closed 2026-12-09. It started on 2026-12-06, and the product owner took decisions 1
to 3 below on the same day. The first pass closed on 2026-12-07.

The candidate of the second pass landed on 2026-12-09, in `41a9fc58`. On the same day the product
owner cut the phase to two things. They are the repair of item 26 of `MODEL.md` §8 and the help
of three settings. Each other row of the second pass moved to Phase 68. "The phase is cut before
the repository opens" has the decisions.

Each line of "Done when, for the second pass" held on 2026-12-09. `8da50e6f` repairs item 26 for
a call with one attempt, with the sign-off of the product owner. The help of the three
settings changed in `0a87a49b` and `37d576b9`. The rest of item 26 is Phase 68. It is a chain of
three nodes, a retried call, and 34 solves of the one-edit sweep that stopped settling.

**Goal:** a setting on a component does in the model what its help says, and what the product of
that name does. The first pass makes a full thread pool a limit on what a node serves. The second
pass moves the numbers of the corpus one time.

## Why now

The product audit found settings that say more than the model does
(`docs/evidence/scope-product-audit.md`, A1 to A10, A13, A21 and A62). The review of 2026-09-14
made six solver changes of them, in two passes. On 2026-12-06 the product owner added the
observations of `docs/evidence/scope-model-trust.md` to the phase.

Phase 57.5 closed on the same day. It gave each sign-off its instrument: the event simulation, and
the error table in `MODEL.md` §9. So this phase is the next one in `ROADMAP.md`.

## What the phase holds

| Pass | Work                                                                               | Observations     | Solver numbers move |
| ---- | ---------------------------------------------------------------------------------- | ---------------- | ------------------- |
| 1    | A full thread pool limits what a node serves                                       | A2, A3, A4, T9   | Yes                 |
| 1    | Throughput and error rate are settings on each component                           | A1               | No                  |
| 1    | The service-time field accepts the range of the solver                             | A62              | No                  |
| 1    | The edge inspector offers `awaited`, the circuit breaker and the fallback          | A13              | No                  |
| 1    | The board reports up to which rate a design recovers by itself                     | T7               | No, a new figure    |
| 2    | Stream partitions limit the consumers, and the partitioning strategy sets the skew | A5, A9           | Yes                 |
| 2    | A full queue refuses the overflow and adds its wait                                | A8               | Yes                 |
| 2    | Each component names its own unit for a replica                                    | A6, A7, A10, A21 | Yes                 |
| 2    | A call that a share of the requests makes is a share, and calls in sequence add    | T1, T4, T5       | Yes                 |
| 2    | Calls in parallel wait for the longest call of each request                        | §8, item 20      | Yes                 |
| 2    | The stop rule holds a slow loop until it settles                                   | T8               | Yes                 |
| 2    | The hold counts a wait one time, and a node with no queue shows congestion         | §8, items 24–26  | Yes                 |
| 2    | A thread pool adds its wait below its ceiling                                      | §8, item 28      | Yes                 |
| 2    | A timeout behind a cache fires for each miss that is late                          | §8, item 27      | Yes                 |
| 2    | The depth of a queue and the cost of a write are settings                          | A8               | No                  |
| 2    | The rule of the circuit breaker reads each call that fails                         | —                | No                  |
| 2    | The text of the meter names the cause when the fill is above its ratio             | —                | No                  |

**From 2026-12-09, pass 2 of this phase has two rows.** They are the hold of items 24 to 26, and the wait for a thread of item 28. Each other row of pass 2 is Phase 68.

A chain keeps adding the quantiles of its nodes (T6). `MODEL.md` §7 already states it, from Phase
57.5.

Item 20 of `MODEL.md` §8 came from step 2. The board reads the wait on parallel calls as the wait
on the slowest call. A full thread pool then answers 26% more than the event simulation.

This record plans the first pass. The second pass gets its own investigation and its own decisions
in this file, when it starts.

## Four words that this record uses

- **Thread pool.** The `concurrency` of a node, times its replicas. It is the threads of a
  service, or the connections of a store or of a proxy.
- **Queue.** The queue in front of the thread pool: `queueDepth`, times the replicas.
- **Hold.** The time that a request has a thread: the wait for a server, its own work, and the
  wait on its calls.
- **Places.** The threads and the queue together.

## What the investigation found, before the first change

The probe is `docs/evidence/testbeds/concurrency-ceiling/census.ts`. It reads the unchanged
solver, and it runs the event simulation beside three closed forms. It asserts nothing.

**The model already counts the requests that a node holds.** `inFlightAcrossSegments` in
`node-state.ts` multiplies the served rate by the mean latency, which is Little's law (`MODEL.md`
§1.6). The solver compares the count with the thread pool. Today the result is the `queueing`
status and the backlog figure, and nothing else (§1.3). The ceiling makes the same count a limit.

**In one round, the solver computes the served rates before the latencies.** `advanceRound` in
`graph.ts` calls `servedRates` first. So a ceiling that reads a latency reads the latency of the
round before, as a loop already does for its wait.

**On registry figures, the own work of a component does not fill its thread pool.** The registry
refuses a component whose concurrency is below its rate times its p50 (`MODEL.md` §1.1). The table
gives how many times its own work a request can hold a thread before the thread pool is full at
the full rate. The other ten components that state a rate have 22 times or more.

| Component    | Rate for each replica | Mean own work | Concurrency | A thread pool fills at a hold of |
| ------------ | --------------------- | ------------- | ----------- | -------------------------------- |
| Worker       | 500 rps               | 61.2 ms       | 64          | 128 ms, 2.1 times its own work   |
| App Server   | 3,000 rps             | 14.1 ms       | 128         | 42.7 ms, 3.0 times               |
| Search Index | 2,000 rps             | 20.2 ms       | 128         | 64.0 ms, 3.2 times               |
| Vector Store | 1,500 rps             | 13.5 ms       | 64          | 42.7 ms, 3.2 times               |
| SQL Store    | 4,000 rps             | 7.77 ms       | 128         | 32.0 ms, 4.1 times               |
| NoSQL Store  | 12,000 rps            | 4.04 ms       | 256         | 21.3 ms, 5.3 times               |

So the ceiling binds in two cases only. In the first, a request waits on a call. In the second, a
user states a longer service time, which is A2. For an App Server with a stated own work of 120
ms, 128 threads over 120 ms is approximately 1,070 rps for each replica.

**In the corpus, no thread pool is full at 1×.** The probe solved the ten designs that the product
ships, at the nine rungs. That is 540 solved nodes that state a rate and a concurrency. In 88 of
them, the node holds more requests in its threads than it has threads. The ratio goes from 1.01 to
10.53.

| Design                      | First rung with a full thread pool |
| --------------------------- | ---------------------------------- |
| `filler`                    | 2×                                 |
| `ingest.write-path`         | 3×                                 |
| `region.split`              | 3×                                 |
| `checkout-sync`             | 3×                                 |
| `checkout-queued`           | 3×                                 |
| `home-feed-fan-out-on-read` | 4×                                 |
| `checkout.fan-out`          | 6×                                 |
| `feed.read-path`            | 8×                                 |
| `collab.live-room`          | none                               |
| `timeline.fan-out`          | none                               |

- 63 of the 88 are an App Server and 18 are a Worker. 3 are a Load Balancer, 2 are an API Gateway
  and 2 are a mesh sidecar. None is a store.
- In 60 of the 88, the board says today that the node serves each request.
- The count reads the state of today. After the change, a caller that refuses sends less to the
  nodes behind it. So the count says where the ceiling starts to bind, and it does not give the
  result.

**Today's count includes the wait in the queue, and a request in the queue has no thread.** In 58
more solved nodes, the count is above the thread pool only because the latency holds the wait of a
full queue. Each of the 58 is a node above its own rate. The registry note of the App Server says
that its queue is the socket accept queue: a request waits there before a worker takes it. The
event simulation has the queue in front of the thread pool too. So the hold of the ceiling does
not include the wait in the queue.

**A full thread pool behind a slow call: a closed form agrees with the event simulation.**
`held-slots` is an App Server with 128 threads that calls a service that takes 1 s, at 500 rps.
The closed form is the thread pool over the mean hold, and a full queue in front that drains at
that rate.

| Figure   | Event simulation | Board today | Closed form |
| -------- | ---------------- | ----------- | ----------- |
| Answered | 113.8 rps        | 499.5 rps   | 120.7 rps   |
| Errors   | 76.80%           | 0.10%       | 75.86%      |
| p50      | 5,241 ms         | 1,012 ms    | 5,249 ms    |
| p99      | 6,233 ms         | 2,045 ms    | 6,282 ms    |

The closed form is 6% above the event simulation on the answered rate, and the event simulation
causes most of that difference. The event simulation counts an answer only when the request
arrives in the measured 90 s and its answer comes before the run ends. At the end of the run, the
640 places of the App Server are full. Those 640 requests are 5.9% of the 10,242 answers and the
640 together.

**A caller in front of a store at its rate: the caller refuses, and the store refuses nothing.**
One App Server calls one Search Index, which serves 2,000 rps. The call has no timeout and no
retry. The table is for 2,400 rps at the entry. The probe also ran 2,100 rps and 2,800 rps, and
the differences are the same size.

| Figure                 | Event simulation | Board today | Closed form |
| ---------------------- | ---------------- | ----------- | ----------- |
| The App Server answers | 1,963 rps        | 1,799 rps   | 2,000 rps   |
| Errors at the entry    | 18.0%            | 25.1%       | 16.7%       |
| p50 at the entry       | 318 ms           | 539 ms      | 320 ms      |
| The store is offered   | 1,979 rps        | 2,400 rps   | 2,000 rps   |
| The store refuses      | 0.0%             | 25.0%       | 0.0%        |

- In the event simulation, the 128 threads of the App Server all wait on the store. A new request
  waits in the queue of the App Server, and the App Server refuses it when that queue is full. The
  store gets only what 128 threads can send, so the queue of the store does not fill.
- The board of today sends each request to the store. The store refuses 25.0%, and its full queue
  adds 512 ms. The p50 at the entry is then 70% above the event simulation.
- The closed form holds the store at its rate. The thread pool of the App Server is full, so the
  App Server answers at that rate. A request is in the App Server for its 640 places over that
  rate.

**The two closed forms are one law.** A full thread pool holds as many requests as it has threads.
So the threads are equal to the served rate times the hold, which is Little's law again. Behind
the slow call, the hold is known, and the law gives the rate. In front of the store at its rate,
the rate is known, and the law gives the hold.

**A node above its own rate: its thread pool fills too, and the board does not count that wait.**
The probe offered one component 120% of its rate, with no calls.

| Component    | Event simulation: answered | Event simulation: p50 | Board: answered | Board: p50 | Places over the rate |
| ------------ | -------------------------- | --------------------- | --------------- | ---------- | -------------------- |
| App Server   | 2,957 rps                  | 212 ms                | 2,849 rps       | 183 ms     | 213 ms               |
| SQL Store    | 3,970 rps                  | 159 ms                | 3,600 rps       | 134 ms     | 160 ms               |
| Search Index | 1,946 rps                  | 578 ms                | 1,800 rps       | 527 ms     | 576 ms               |
| NoSQL Store  | 11,856 rps                 | 107 ms                | 10,799 rps      | 88 ms      | 107 ms               |

- The p50 of the board is 9% to 18% below the event simulation. That is the direction that is not
  safe. The board adds the wait of the queue to the own work. In the event simulation, the
  requests that wait for a server also fill the thread pool.
- `MODEL.md` §7 has this limitation as "`queueDepth` is read as two different queues", and nothing
  measured it until now.
- The places over the rate agree with the event simulation within 1%.
- The answered rate of the board is 4% to 9% below the event simulation. That difference is the
  shed threshold (`MODEL.md` §2.4): the board refuses above 90% to 95% of the rate, and the event
  simulation has no shed threshold.

**The ceiling does not remove the second steady state of T7.** In the storm of the `stall` design,
each request of the App Server makes 3 attempts of 40 ms and does 14 ms of own work. So a request
holds a thread for approximately 134 ms. At 2,000 rps that is 268 threads of 512. The thread pool
fills at approximately 3,800 rps, and T7 found the second state from 1,400 rps to 3,400 rps. This
is arithmetic on the stated design, and not a run. The figure of T7 stays necessary.

**The fixed point gets a step, and the damping of today cannot settle there.** Take the App Server
in front of the Search Index. When the store is above its rate, its full queue takes the hold of
the App Server to approximately 550 ms in total. The ceiling of the App Server is then
approximately 230 rps. At 230 rps the store has room, the wait goes, and the ceiling goes above
the offered rate. The answer is on the step between the two, where the store is exactly at its
rate.

The damping in `graph.ts` halves its step down to one eighth and no further. The stop rule wants a
change below 0.01%. So a ceiling that reads the latency of the round before moves between the two
sides of the step and does not stop. The change needs a search that closes on the step, and
Little's law for the hold there.

The investigation did not build the ceiling. So this paragraph is a reading of the code and of one
design, and not a measurement. The review of 2026-09-14 named the risk: "the solve must still
converge".

**The event simulation has three defects, and one of them moves a row of today.**

- `error-rows.ts` computes the answered rate of the board as the served rate times the share with
  no error. The error share already holds each refusal, so the formula counts an entry that
  refuses two times. For the App Server at 3,600 rps it gives 2,255 rps, and the board answers
  2,849 rps. No entry in the table refuses today. With the ceiling, the entry of `held-slots`
  does.
- The event simulation gives a fleet one queue of `queueDepth` places. The board gives a fleet
  `queueDepth` places for each replica. Three designs in the table have a fleet, and step 1 checks
  that none of them fills its queue.
- The event simulation counts an answer by the arrival of its request, as the `held-slots`
  paragraph above shows. A count by the time of the answer gives 120.9 rps. The row of
  `held-slots` then moves from +339% to approximately +313% on the answered rate, and by
  approximately 1.1 points on the errors. No other design in the table has a latency that is long
  against its run.

## Decisions

The review of 2026-09-14 already decided that concurrency over latency becomes a ceiling for each
component. The three decisions below say how. Each one changes numbers, so each one is for the
product owner.

**Decided on 2026-12-06: option A of each decision.** The product owner also named the two new
designs of the event simulation: `back-pressure` and `over-rate`.

### Decision 1: one law for each node that refuses

**The law.** When a node refuses requests, each of its places is full. The node serves at the
lower of two rates: its own rate, and its thread pool over the hold. A request that the node
answers is in the node for its places over that rate.

- **Option A, recommended: the law applies to each node that refuses, for either limit.** It
  repairs the three cases that the investigation measured. Behind a slow call, the p50 moves from
  81% low to within 1%. In front of a store at its rate, the p50 moves from 70% high to within 3%.
  Above its own rate, the p50 moves from 9% to 18% low to within 1%.
- **Option B: the law applies only where the thread pool fills before the rate.** Fewer numbers
  move. A node above its own rate keeps a p50 that is 9% to 18% low. The latency also steps where
  one limit replaces the other. For an App Server the step is 29 ms: 128 threads over 3,000 rps,
  less 14 ms of own work.

Two results come from either option, and the product owner sees them before the sign-off:

- **The loss moves from a store to its caller.** When a store is at its rate and its caller has
  fewer places than the store, the caller refuses and the store does not. The board shows the
  errors on the caller. So the card of the caller must name the node that it waits on, or a user
  adds replicas to the wrong node.
- **A stated service time lowers the ceiling as a thread pool does (A2).** It does not lower the
  ceiling as a CPU does. No setting states a count of cores, so that case stays a limitation in
  `MODEL.md` §7.

### Decision 2: the shed threshold stays on the rate

- **Option A, recommended: a thread pool is full at 100% of its threads.** `shedAbove` keeps its
  one meaning: the share of its rate where a component starts to refuse. For `held-slots`, the
  closed form at 100% gives 120.7 rps. The event simulation gives 120.9 rps when the 640 requests
  in its places count.
- **Option B: `shedAbove` also applies to the thread pool.** One rule covers the two limits. An
  App Server then answers 5% less from a full thread pool, which is 114.7 rps for `held-slots`.

With either option, the board answers 4% to 9% less than the event simulation at a node above its
rate. That is the stated choice of `MODEL.md` §2.4, and it stays. `MODEL.md` §9.1 gets it as an
assumption of the event simulation, so each sign-off reads the answered rate with it.

### Decision 3: `queueing` keeps its one cause

Today `queueing` means that the thread pool is full and that the node still serves each request.
The legend word is "Waiting". With the ceiling, a full thread pool refuses, so that state no
longer exists.

- **Option A, recommended: `queueing` stays the status of a full thread pool.** The three statuses
  keep one cause each: `saturated` and `shedding` for the rate, `queueing` for the thread pool. A
  user repairs the two causes in different ways, and the status tells them apart from a distance.
  The legend word and the level of the badge change, because the status now comes with loss. Step
  3 offers the words. No rule changes its match.
- **Option B: a full thread pool reads `saturated`.** The status says the result, and the words on
  the card say which limit. `queueing` then has no condition and leaves the status list. The rules
  that match it change, and the legend loses a row.

Where the rate and the thread pool are full together, the status of the rate wins, as it does
today.

### The order, and the decisions of steps 4 and 5

**Decided on 2026-12-06, on the recommendation of each.**

**Steps 4 and 5 come before step 2, and step 6 comes after it.** The search of step 2 does not
settle with an edge that retries, and four of the ten shipped designs have one. Steps 4 and 5 move
no number. Step 6 uses the rounds that step 2 changes.

| Decision                         | Taken                                                                                                                       |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| The label of the throughput      | "Throughput per replica"                                                                                                    |
| The label of the error rate      | "Own error rate", as a fraction, as the hit rate is                                                                         |
| A service time on each store     | "Service time (p50)", the label of a service. On the SQL Store it moves the reads only, and the help says so                |
| The circuit breaker              | `errorThreshold` and `openMs` become optional, in version 7 of the format                                                   |
| `awaited`                        | A third option of Mode: "Asynchronous — the caller waits for a reply"                                                       |
| The field of the circuit breaker | "Circuit breaker, open share", as a fraction                                                                                |
| The fallback                     | The label "Fallback". The options are None, Stale cache, Default value and Fail fast. "Fail fast" is the `shed` of the file |

### The decisions of step 2

**Decided on 2026-12-06, on the recommendation of each.**

| Decision                      | Taken                                                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| When a queue is full          | At the full rate of the node, as today. From the shed threshold, the p50 of `back-pressure` is 9% high. At the full rate it is 2% low         |
| Two callers of one full store | One shared wait at the store. Each caller serves its threads over its own work and that wait. For one caller, this is the search of the round |
| The search                    | The round solves each ceiling inside itself, from the offered rates of that round                                                             |

### The decisions of step 6

**Decided on 2026-12-07, on the recommendation of each.** Step 6 ships with step 2, with no
release between them, because step 2 makes the rule `solve.retry-storm` quieter.

| Decision                 | Taken                                                                                                                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What the figure measures | Each rung is solved a second time, from a storm: each node starts at 20 times its load of the calm start. The figure is the highest traffic where that solve settles on the calm answer |
| How fine the figure is   | The search between two rungs goes to one slider step, as for the first break                                                                                                            |
| The name                 | "Recovers up to 3×"                                                                                                                                                                     |
| The place                | The headroom panel: "Holds to 4×, gives way at 4.25×. Recovers from a storm up to 3×." A mark on the traffic slider, beside the marks of the breaks                                     |
| When it shows            | Only below the first break. The figure states that it assumes clients that do not wait for an answer                                                                                    |
| The rule of the storm    | No change in step 6. The figure shows the storm                                                                                                                                         |

### The decisions of step 3

**Decided on 2026-12-07, on the recommendation of each.**

| Decision         | Taken                                                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| The word         | "pool exhausted" on the card and the legend, "Pool exhausted" in the inspector. The status in the code stays `queueing` until Phase 61    |
| The badge        | Orange, the level of `shedding`. Its figure is the share refused. The backlog stays in the inspector                                      |
| The card         | A row "waits on" takes the place of "waiting", with the name of the node that holds the most threads. A long name ends in an ellipsis     |
| The solve output | `NodeState.waitedOnEdgeId`, the call that holds the most threads of a full pool. The card and the pool-wait row of the derivation read it |

### The decisions of the second pass

**Decided on 2026-12-07.** The product owner took each recommendation but one. The values of
`callOrder` keep the words of the event simulation, where the recommendation was `sequential`.

| Decision                        | Taken                                                                                                                                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The defects of the ceiling      | The pass repairs items 24, 25, 26 and 28 of `MODEL.md` §8 as one repair of the hold. Item 27 goes with item 16, in the step of the mixture                                                                                                |
| The stop rule                   | The solve estimates how far a loop still has to go, from the ratio of its last two changes. It stops when that distance is below the tolerance                                                                                            |
| A full queue                    | The Message Queue and the Pub/Sub Topic fill. The drain rate is the rate that the consumers serve. The queue refuses the overflow, and a message waits for the depth over the drain rate                                                  |
| The Event Stream                | It is a log, so it refuses nothing. Its consumers fall behind, and the loss stays on them, as today                                                                                                                                       |
| The depth of a queue            | "Max depth" becomes a setting on each component that has a queue. No default changes                                                                                                                                                      |
| How a design states a sequence  | One field on the caller: `callOrder`, with the values `sequence` and `parallel`. Absent means parallel, as today                                                                                                                          |
| The unit of a replica           | Each component names its unit in the registry, and the card shows it. A write is charged to each replica only where a replica is a copy. A quota does not grow with its replicas. The single-instance rules do not fire on a managed unit |
| The cost of a write             | It becomes a setting on each store. It lands with the unit of a replica                                                                                                                                                                   |
| The rule of the circuit breaker | `breaker.would-be-tripping` reads each call that fails: a timeout, a refusal or an error. It compares that share with the threshold of the edge, or with 20% when the edge has none                                                       |
| The text of the meter           | Where the fill is above the ratio of the text, the text names the cause: "· writes" or "· hot shard"                                                                                                                                      |
| A hard limit                    | A node can state a rate limit. Phase 66 builds it, and the recommendation of no setting goes                                                                                                                                              |

**No option of the stop rule has a measurement.** The pass measures the new rule on the 90 solves
of the ladder before the sign-off.

**The model gets no lock for writes.** A write is already charged to each copy of its partition,
and a component can give a write its own service time. A model of writes that slow each other
needs a figure that few teams measure. `MODEL.md` §7 states the limit. The trigger for such a
model is a team with measured figures that shows an incorrect write latency near the ceiling.

**Two changes wait for a repair.** The text of the meter depends on the write charge, so it lands
with the unit of a replica. The share of failed calls on an edge is low until item 26 is
repaired. So the rule of the circuit breaker lands after the hold.

**A rate limit is not a node at its rate.** A node at its rate holds its places, and each request
waits for its places over the rate. A real limit refuses the excess at once and adds no wait. So
a node with a stated throughput does not stand for a limit.

### Decisions that wait for their step

- The names of three settings: the unit of a replica and its values, the cost of a write, and the
  rate limit. Each gets an interview, and a row in `docs/reference/GLOSSARY.md` with its code.
  `callOrder` gets its row when the field lands.
- The drain rate of a topic that has two or more consumers.
- A short form of the cause on the meter, if "· hot shard" does not fit the face.

## Steps of the first pass

0. ~~**This record.**~~ Done on 2026-12-06, when the product owner took decisions 1 to 3.
1. ~~**The event simulation, before the solver.**~~ Done on 2026-12-06. The three defects go, and
   the row of `held-slots` moves with the third. Two designs join the table, each with its errors
   of today. They are `back-pressure`, the caller in front of a store at its rate, and
   `over-rate`, one App Server above its rate. `MODEL.md` §7 names the second design as the
   measurement of the two queues, and §9.1 gets the shed threshold as an assumption. The solver
   does not change.
2. ~~**The ceiling, in the solver.**~~ Done on 2026-12-07. The law of decision 1, the derivation
   terms of the ceiling, the search that closes on a step, and the shared wait. The product owner
   signed off each number that moved. "What step 2 found" has the detail.
3. ~~**The card and the rule.**~~ Done on 2026-12-07. The words of decision 3. The card of a node
   with a full thread pool names the node that it waits on. `service.blocked-not-busy` is read
   against the new numbers. Its wrong sentence (A4) left the rule in `fc22e8c1`. "What step 3
   found" has the detail.
4. ~~**The settings.**~~ Done on 2026-12-06. Throughput and error rate on each component, and a
   service time on each store (A1). The service-time field accepts the range of the solver (A62).
   No number moves.
5. ~~**The edge inspector.**~~ Done on 2026-12-06. `awaited`, the circuit breaker and the fallback
   (A13).
6. ~~**The recovery figure.**~~ Done on 2026-12-07, in the same landing as step 2. The solve also
   starts from a storm, and the board reports up to which rate the design recovers by itself (T7).
7. ~~**The first pass closes.**~~ Done on 2026-12-07. Each item of "Done when" holds. The look at
   the running app moved seven stories and found one defect, which the step repaired. Two new
   defects of the ceiling are open, for the second pass. "What step 7 found" has the detail.

## What the sign-off of step 2 gets

One report, from a script in `docs/evidence/testbeds/concurrency-ceiling/`:

- For each design at each rung, each node that moves: its answered rate, errors, p50, p99 and
  status, before and after.
- The error table of the event simulation, before and after.
- For each scenario: the first node that breaks and its rung, before and after.
- The count of rounds for each solve, and the time of `pnpm bench`, before and after.
- Each solve that does not settle, by name. A solve that settles today must settle after the
  change.

## What step 1 found

**Two of the three repairs moved no row.** The event simulation now gives a fleet a queue for each
replica, and `error-rows.ts` computes the answered rate of the board from the offered rate. Each
of the 17 other rows stayed inside its tolerance.

**The count by the time of the result moved one row.** `held-slots` went from +339% to +313% on
the answered rate, and from −76.70 to −75.61 on the errors. Its p50 and its p99 did not move.

**The two new rows hold the errors of today.**

| Design          | Answered | Errors | p50  | p99  |
| --------------- | -------- | ------ | ---- | ---- |
| `back-pressure` | −9%      | +7.63  | +70% | +63% |
| `over-rate`     | −4%      | +3.52  | −14% | −13% |

**Five seeds keep the three rows inside the tolerance of the table.**

| Figure   | Largest spread over five seeds | Tolerance |
| -------- | ------------------------------ | --------- |
| Answered | 2.1 points                     | 4         |
| Errors   | 0.46 points                    | 0.5       |
| p50      | 0.8 points                     | 2         |
| p99      | 0.4 points                     | 5         |

**`MODEL.md` has the changes.** §9.1 has the shed threshold as the fifth assumption of the event
simulation, and says how the event simulation counts a result. §7 names `over-rate` as the
measurement of the two queues.

**The 20 rows run in 12.7 s in one run.** Before the two new designs they ran in 8.7 s.

## What step 2 found

**The ceiling repaired three rows of the error table.** `held-slots` answered 313% more than the
event simulation, and now it answers the same. The p50 of `back-pressure` went from 70% high to 2%
low, and the p50 of `over-rate` went from 14% low to 1% low. `MODEL.md` §1.7 gives the law.

**Calls in parallel are the largest error that it leaves.** In `held-slots-parallel`, a full pool
with three calls in parallel answers 26% more than the event simulation. The board reads the wait
on the calls as the wait on the slowest call. That is item 20 of `MODEL.md` §8, for the number
pass.

**Two callers of one store needed the shared wait.** The search took the callers one at a time,
so the first caller took the step. With one shared wait at the store, two full pools serve 0.07%
below the exact closed-network rates. Five designs with two callers joined the error table.
`MODEL.md` §4 and §9 give the detail.

**The first limit on the shared wait was too low.** It stopped the wait at the drain time of the
full queue. At 512 and 128 threads, the callers then served 13% too much. The limit now also
holds the wait for a free thread, and the callers serve the exact rates. With no limit,
`checkout.fan-out` oscillates at 16×.

**A ceiling closed on the wrong step.** On `checkout.fan-out` at 16×, the precision of the search
decided whether the shared wait ran, and a storm start took 39 rounds. Now a step closes on a
queue within 0.2% of filling, or else on the fullest full queue. The storm start takes 16 rounds.
`MODEL.md` §1.7.

**The event simulation got two checks of its own.** Each run checks its counts against the
operational laws. An exact answer for two full pools that share a store checks its rates, and it
agrees within 0.2%. Three defects put into its counts on purpose each failed a run. Forty-four
relations that hold with no right answer check the shared wait. `MODEL.md` §9.4.

These checks are stage 1 of a method to validate the model, which the product owner agreed on
2026-12-07. Stage 2 is its own phase, before the number pass of this phase. `ROADMAP.md` has it.

**Each number that moved has the sign-off of the product owner.** The header of
`tests/simulation/solver-parity.test.ts` has three entries for step 2.

**Three defects stay open.** They are items 21 to 23 of `MODEL.md` §8:

- A mean hold jumps through a retried call.
- The shared wait counts calls in parallel as calls in sequence.
- A caller gets the mean of the wait on both of its quantiles.

## What step 3 found

**The pool-wait row named the wrong call.** It took the first call in the file that holds the
pool. In `checkout.fan-out` at 12×, `orders-history` holds the pool at p99 only, with a wait of 1
ms at p50 and 300 ms at p99. `orders-ledger` holds it at p50 and p99, with 297 ms and 884 ms. The
row named the history. Now the solve takes the call with the most threads held: its attempted rate
times its mean wait, by Little's law.

A test on the starter fails on the old choice. A story had the wrong name as its expected value.

**A full pool always refuses on the shipped starters.** From 1× to 16×, each `queueing` node
has a ceiling and refuses 1.8% to 67% of its requests. So the status always comes with loss, and
the badge of `shedding` fits it.

**The question to the product owner had a wrong premise.** It said that the backlog counts
refused requests. `queueDepth` counts the requests in the queue that wait for a free thread. The
decision for the share refused does not change.

**The rule fires on 17 of the 18 full pools.** Their utilisation is 0.19 to 0.70. The one that it
misses is the gateway of `region.split` at 8×, at 0.80, which is busy as well as blocked. Its
match does not change. Its text now says threads, not workers. It says that the node refuses
requests, and that the card names the node that it waits on.

**The look at the running app found what no test asked.** A name of 12 characters ran into the
label of the row. Ten characters fit, measured on the board. A space before the ellipsis goes.

**Amber left the status ramp.** `--status-queueing` was amber, and it was also the amber of a
warn finding, a degraded track, a branch ahead or behind, and a changed file. Those now read
`--warning`. A full pool paints with `--status-shedding`.

**Two small repairs came with the step.** The traffic dialog had the type name "WorkloadInput"
as its accessible name, and now it has "Traffic". A comment said that utilisation is the offered
rate over the rate of the fleet. It is the charged rate over the capacity.

**No figure moved.** The parity test passes with no change.

## What step 4 found

**No number moved.** Each of the 2,893 tests and the 237 stories passed with the new settings.

**The settings are registry files only, with one exception.** The confidence mark beside a figure
of the WHY panel went when any setting could state the figure. It now goes only when the node
states a value. With a throughput setting on each component, the old test removed the mark of the
throughput everywhere.

**Each default was already the capacity that it affects.** The schema now refuses a component
where the two differ, because an empty field shows the default.

**Three components get fewer settings.** The Client gets none. The Realtime Server and Cold
Storage get no throughput, because a stated rate stops the rate that comes from their concurrency.

**The service time of Cold Storage starts at 1 ms, and the others start at 0.** At 0 ms, Cold
Storage would have no rate, and the solver reads no rate as no limit. Each service time goes up to
24 hours.

**The setting keys are the names of the solver fields.** They are `rpsPerReplica` and `errorRate`,
as `serviceTimeP50Ms` and `concurrency` are. `FORMAT.md` already gives `rpsPerReplica` as its
example of a setting.

**A look at the running app, after step 5, changed four rows of `JOURNEYS.md`.**

| Story | Before  | After   | What the look saw                                                                                                |
| ----- | ------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| D1.6  | fails   | partial | A provider states its rate and its error rate. Replicas can still raise its rate.                                |
| O4.2  | fails   | partial | A node states its error rate, and an edge states its fallback. No figure shows the share that a fallback serves. |
| O8.1  | partial | partial | A p99 of 5,000 ms stays 5,000 ms. The other parts of the story did not get a look.                               |
| O8.2  | fails   | fails   | A62 is repaired. The board still does not help to find why an incident does not show.                            |

**The look found two errors in the copy, and step 5 repaired them.** The help of the fallback said
"is is". The text under "Not modelled" showed the name `openMs` in raw backticks, and it called
the open share "an asserted open fraction".

**A number field follows the language of the browser.** In a Portuguese browser, the error rate
shows "0,0001". The hit rate does the same.

## What step 5 found

**The circuit breaker needed version 7 of the format.** Through `@6`, a breaker must state
`errorThreshold` and `openMs`. A user who states only the open share states no timing, and
invariant 3 forbids a written default. So both fields became optional, and a document that leaves
out either one takes `@7`. Each other document keeps its version.

**The step added no command.** `patchEdge` sets each of the three fields, and a field sent as
`undefined` goes from the design. So undo works with no new code.

**Each control keeps the design sparse.**

| Control                     | When it writes nothing                                                    |
| --------------------------- | ------------------------------------------------------------------------- |
| Mode                        | "Synchronous" and the first "Asynchronous" remove `awaited`               |
| Circuit breaker, open share | An empty field removes the breaker, if the file declares no timing for it |
| Fallback                    | "None" removes `fallback`                                                 |

**The hover on an edge said "opens at 50%".** That is the threshold of a breaker that the model
cannot trip. The hover now names the open share where a design states one.

**An existing test chose the mode by the start of its label.** Two options now start with
"Asynchronous", so the test names the option in full.

**Backoff and jitter stay in the file only**, as the review decided. They add no delay in the
model.

## What step 6 found

**Each shipped design recovers at each level below its first break.** So no starter shows the
figure. The design of T7, with 3 attempts and no retry budget, recovers up to 1.25×. With a retry
budget of 0.1 it recovers at each level. `tests/simulation/traffic-sweep.test.ts` holds both.

**The two starts agree on each rung of the corpus, within 1%.** That holds once the step rule of
step 2 changed. Before it, `checkout.fan-out` at 16× gave a different answer from each start.

## What step 7 found

**Each item of "Done when" holds.**

| Item                                          | What step 7 measured                                                                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `held-slots`                                  | 0% on the answered rate, +0.15 points on the errors, 0% on the p50 and +1% on the p99. Each is inside the tolerance    |
| `back-pressure` and `over-rate`, on the p50   | −2% and −1%, inside the tolerance of 2 points                                                                          |
| The same, on the answered rate and the errors | −9.2% and −4.2%, and +7.63 and +3.52 points. The shed thresholds alone, 0.9 and 0.95 of the rate, give each difference |
| The solves of the corpus                      | Before step 2, 88 of the 90 settled, and `filler` oscillated at 12× and 16×. Now all 90 settle, in 284 rounds of 583   |
| `tests/simulation/solver-scaling.test.ts`     | It did not change after step 2, and it passes                                                                          |
| The sign-off                                  | The header of `tests/simulation/solver-parity.test.ts` has three entries for step 2                                    |
| `JOURNEYS.md` §6                              | Each story that waits on A1, A3, A13 or A62 has a new result, below                                                    |
| `MODEL.md` §8                                 | Item 18 is the one item that the first pass repaired, and it is marked as fixed                                        |

**An exact answer agrees on `held-slots`.** The pool of `a` is full for the whole run. So it
serves its threads over the mean time that a request holds one. That time is 14.1 ms of its own
work and 1,045.4 ms of its call. That gives 128 ÷ 1.0595 s = 120.8 rps, which is the rate that the
board serves.

**The look at the running app moved seven rows of `JOURNEYS.md` §6.** Each one stays partial, and
the table says which part of each story now holds.

| Story | Before  | After   | What the look saw                                                                                                                                       |
| ----- | ------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1.4  | partial | partial | The mode of an edge is one control, so a synchronous edge becomes asynchronous in one step. The timeout and the attempts are on the edge                |
| D3.2  | partial | partial | At 16×, the Checkout API reads "Pool exhausted", names Payments as the node that it waits on, and refuses 69%                                           |
| D3.5  | partial | partial | A slower Payments service lowers what the design answers, through the pool of its caller: at 2×, 600 rps at the default, 381 at 300 ms, 182 at 1,000 ms |
| D5.1  | partial | partial | `service.blocked-not-busy` speaks of threads and names the node that they wait on (A4)                                                                  |
| D5.4  | partial | partial | The edge states its breaker as an open share, and its fallback. No figure shows the share that a fallback serves                                        |
| O2.1  | partial | partial | Each figure of the story is a setting with its own source. A source has no place and no date                                                            |
| O4.4  | partial | partial | A full pool shows its backlog beside its wait: 2.0k requests and 987 ms at 16×. A node still does not say what the model leaves out                     |

The row of D3.5 is A2 in part. A stated service time now lowers what a design answers where a
thread pool holds the requests. The meter does not move, because it shows the rate.

**The look found one defect, and the step repaired it.** A node that stated its capacity per
replica kept the figure of the registry on its meter. Payments at 500 per replica read "300 / 6.0k
rps" beside a fill of 30%. The meter now reads the nominal capacity of the node, "300 / 1.0k rps".
The defect came with step 4, which gave each component the setting. A test fails on the old code.

**The error of `MODEL.md` §2.3 was larger than the document said.** It gave the p50 at wide
parallelism as 2% to 8% low, from a simulation at c = 36. The exact M/M/c values give up to 14% at
ρ ≥ 0.9 and 15 to 200 servers. At c = 36 and ρ = 0.95 they give 13%. §2.3 now has the exact
values. The model does not change, and no figure of the board moves.

**Two new defects of the ceiling are items 24 and 25 of `MODEL.md` §8.** With no more threads than
servers, the hold includes the wait for a server, so the pool refuses below its rate. A node with
no queue shows no congestion. No shipped design reaches either one. On 2026-12-07 the product
owner decided to close the first pass with both open. The second pass repairs them, with the unit
of a replica.

## What the investigations found for the first pass

Seven investigations ran on 2026-12-06, before step 2. Each one read the code and ran scripts that
only print. No file changed. Each figure below is from those scripts, and the build must measure
it again.

**A plain ceiling does not settle.** In a model of `back-pressure`, the ceiling moved between 219
and 3,731 rps for 64 rounds.

**The stop rule can stop on an old ceiling.** It tests the offered rates only. It must also test
each ceiling.

**A search between two limits settles the simple cases.**

| Case                                                | Rounds                         |
| --------------------------------------------------- | ------------------------------ |
| `back-pressure`                                     | 6                              |
| `held-slots`                                        | 4                              |
| A node below its thread pool                        | 2, as today                    |
| Two App Servers in a chain, each at its thread pool | 9                              |
| Three App Servers in a chain                        | 28, and the result is in doubt |

**Two cases did not settle in 64 rounds.** One is a large gateway in front of a node at its thread
pool. The other is an edge with 3 attempts. Step 2 builds no ceiling before a search settles the
two cases.

**The model gives these errors against the event simulation.**

| Design          | Answered | Errors | p50   | p99   |
| --------------- | -------- | ------ | ----- | ----- |
| `held-slots`    | −0.1%    | +0.14  | +0.2% | +0.5% |
| `back-pressure` | −9.2%    | +7.61  | −1.7% | +8.9% |
| `over-rate`     | −4.2%    | +3.52  | −0.6% | −1.0% |

**The law of decision 1 needs one more decision.** The solver reads a queue as full at the full
rate of the node. The law fills each place when the node refuses, and a node refuses from its shed
threshold. With the queue full from the shed threshold, the p50 of `back-pressure` is about 9%
high.

**A throughput and an error rate need registry YAML only.** The solver has the two fields. With no
value in a design, no number moves.

**Three parts of step 4 need TypeScript.**

| Part                                 | Why                                                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| The confidence mark of a figure      | The panel hides the mark when a setting can state the figure. It must hide the mark only when the node states a value. |
| The write time of the SQL Store      | No setting moves it.                                                                                                   |
| The Realtime Server and Cold Storage | Their rate comes from concurrency, and a stated throughput stops that. They get no throughput setting.                 |

**Five components have no numeric setting, and A1 says four.** They are the Client, Cold Storage,
the Object Store, Pub/Sub and the SQL Store.

**The edge inspector needs no new command.** `patchEdge` sets `awaited`, the circuit breaker and
the fallback.

**The schema of a circuit breaker stops a sparse write.** It refuses a circuit breaker with no
`errorThreshold` or no `openMs`. The solver reads `openFraction` only.

**The storm start of the recovery figure needs no factor.** Each node starts above each capacity,
and the rounds have no damping. With the damping of the solve, a storm start does not settle on 8
of the 10 designs.

**The event simulation agrees with the two starts.** In the stall design, the starts differ from
1,350 rps. The event simulation recovers at 1,300 rps, and it does not recover at 1,350 rps.

**The figure must tell a slow loop from a second steady state.** In `checkout.fan-out` at 6×, the
two starts differ at the stop. They meet at 22,649 rps after 2,000 rounds. So the figure needs a
state of "not decided" until the second pass repairs T8.

**The recovery figure adds 8% to the ladder request.** No shipped design shows the figure below
its top rung.

## What the second investigation of the search found

A read-only investigation on 2026-12-06 tried two more searches in a model of one round. Each
figure is from a script that only prints.

**A ceiling solved inside the round settles each case.** For each node at its thread pool, the
round finds the served rate where the rate equals the threads over the hold. The round then uses
that rate. Each case settled in 2 to 4 rounds, and each one stopped below the step of a full
queue.

| Case                         | Rounds      | Result                        |
| ---------------------------- | ----------- | ----------------------------- |
| `back-pressure`              | 2           | The caller serves 2,000 rps   |
| `held-slots`                 | 2           | The caller serves 120.8 rps   |
| A node below its thread pool | 2, as today | No change                     |
| Two App Servers in a chain   | 3           | 2,000 rps                     |
| Three App Servers in a chain | 4           | 1,948.5 rps                   |
| An edge with 3 attempts      | 2           | The caller serves 1,801.5 rps |
| An API gateway in front      | 3           | The gateway gets no ceiling   |

**The search keeps `solve()` pure.** Each ceiling comes from the offered rates of the round, so
the stop rule needs no ceiling test.

**A search across settled rounds did not settle.** With an edge that retries, it stopped above the
step.

**Two callers that share a full store need one rule.** If the round solves one caller after the
other, the split depends on the order. One shared wait at the store gives each caller its threads
over its own hold. For one caller, that rule is the search above.

**The choice about a full queue does not change the rounds.** It changes where each case settles.
With a queue full from the shed threshold, the caller of `back-pressure` serves 1,800 rps.

## What the investigations found for the second pass

**The stop rule is far from the long-run load in three of 90 solves.** `checkout.fan-out` at 6× is
4.42% low on its store. The two others are `filler` at 12× and 16×. Each had `solve.oscillates`
before step 2, and each settles after it, so the second pass measures the two again.

**A full queue is the law of decision 1 with a third rate.** That rate is the rate at which the
consumers drain the queue. By arithmetic, numbers move in `timeline.fan-out` from 3× and in
`filler` from 6×. The Event Stream has no setting for its depth.

**The mixture repairs the p50 of a sequence.**

| Design                  | Board today, p50 and p99 | Mixture, p50 and p99 |
| ----------------------- | ------------------------ | -------------------- |
| `sequence-3`            | −48%, −13%               | −2%, +17%            |
| `sequence-x10`          | −74%, −51%               | −1%, +12%            |
| `rare-call`, as a share | −8%, +83%                | −8%, +31%            |
| `cache`                 | −9%, +64%                | −9%, +35%            |
| `chain`                 | −10%, +51%               | No change            |

**A fan-out below 1 stays incorrect with the mixture.** Only a share repairs it, so the import
must write the share.

**A consumer can read the partitions of its stream one time.** The solve reads them when it builds
its index, so the round gets no new loop. With that limit, no shipped design moves on the ladder.

**Item 20 has an exact target.** In `held-slots-parallel` the pool of `a` is full, so it serves
its threads over the mean hold. With the mean of the longest of the three calls, 1,319.7 ms, that
is 128 ÷ 1.3338 s = 96.0 rps. The event simulation answers 95.8 rps. The board serves 120.8 rps,
because its hold has the mean of one call, 1,045.4 ms.

**The product owner took the decisions of the second pass on 2026-12-07.** "The decisions of the
second pass" has each one. They were the stop rule, the drain rate of a queue, how a design states
a sequence, and the unit of a replica.

**Three more defects came after the first pass closed.** They are items 26 to 28 of `MODEL.md` §8.
A full target makes its caller refuse, a timeout behind a cache fires too little, and a thread
pool adds no wait below its ceiling. Items 26 and 28 are in the ceiling of step 2, as items 24 and
25 are. The second pass repairs those four as one repair of the hold, and item 27 with item 16.

**Item 26 shows in the shipped designs.** `item-26-reach.ts` estimates its reach. It alone makes a
caller refuse in four of the six starters and in all four designs of the product audit. The
estimate finds no case below 3× traffic.

## What the investigation of the hold found

**The four items have one cause, and the repair has no settled form.** The decision of the second
pass assumed one repair of the hold for items 24, 25, 26 and 28. Two prototypes show the cause.
Each one fails in a part of the range.

**Two checks, both on 2026-12-08.** The first check read only the testbeds of the four items, which
are at the two ends of the range. It said that one repair covers the items, with one condition. The
second check measured the range between the ends, in `thread-sweep.ts` and `held-threads.ts`. It
found that the first prototype fails there, and that the condition is not one. This section has the
result of the second check.

**The cause.** A request holds a thread while it waits for a server, and while it waits for its
calls. The board puts the full wait for a server in the hold. It counts a refused call at the wait
of a served call. It gives a request no wait for a thread below a full pool.

Each prototype is a patch in `docs/evidence/testbeds/concurrency-ceiling/`, and each applies to the
solver of 2026-12-08.

| Term                           | Today                                              | `hold-prototype.patch`                                             | `hold-variant.patch`                                       |
| ------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------- |
| The hold that fills a pool     | Own work with the wait for a server, and the calls | The same, with that wait only where the threads exceed the servers | Own work and the calls, with no wait for a server          |
| A call that the target refuses | Counts at the wait of a served call                | Returns at once                                                    | Returns at once                                            |
| The wait for a server          | That of §2, capped by the drain of the queue       | That of §2, capped by the drain of the threads above the servers   | That of §2, capped by the drain of the queue and of those  |
| The wait for a thread          | Only in a full node                                | Below full too: the form of §2 on the threads, on top of the hold  | The same form. The latency takes the longer of the 2 waits |

### One node with no calls

An App Server with 4 servers and a queue of 512, at 0.9 of its rate. The event simulation gives a
p50 of 57 ms at each count of threads, and refuses nothing. The node is one queue for 4 servers, so
the count of threads changes nothing. Each cell is the p50.

| Threads | Board today             | First prototype | Second prototype | Second, servers from the mean |
| ------- | ----------------------- | --------------- | ---------------- | ----------------------------- |
| 4       | refuses 24.7%, 5,707 ms | 76 ms           | 96 ms            | 76 ms                         |
| 8       | refuses 7.4%, 4,677 ms  | 96 ms           | 96 ms            | 76 ms                         |
| 12      | refuses 1.3%, 4,420 ms  | 122 ms          | 96 ms            | 76 ms                         |
| 36      | 96 ms                   | 96 ms           | 96 ms            | 76 ms                         |

- **Item 24 reaches further than its text.** The board refuses with 12 threads for 4 servers. The
  item says "no more threads than servers". No shipped component reaches it alone: each one serves
  all of its traffic up to its shed threshold.
- **The first prototype counts one wait two times.** On one node, the wait for a thread and the
  wait for a server are the same queue. Between the ends of the range, the prototype adds both.
- **The second prototype gives one answer at each count,** as the real node does.

**The count of servers is not a condition.** The first prototype compares the threads with the
servers, so it needs the real count. The second prototype does not compare them. For it, the count
changes only the accuracy.

The p50 is 96 ms with the median count of `MODEL.md` §7, and 76 ms with the mean count. It is 60 ms
where the service time is a measured one. With the mean count in §2, two rows of the error table
move, and both improve.

### A node with busy servers and a call

The same node with 10 threads. Each request then calls a wide target, which takes 52 ms. "Threads
held" is the rate times the hold with no wait, over the threads. Each cell is the share that the
node refuses, and the p50.

| Load | Threads held | Event simulation | Board today     | First prototype | Second, servers from the mean |
| ---- | ------------ | ---------------- | --------------- | --------------- | ----------------------------- |
| 0.70 | 77%          | 0.1%, 92 ms      | 0%, 90 ms       | 0%, 166 ms      | 0%, 87 ms                     |
| 0.80 | 88%          | 0.1%, 125 ms     | 8.4%, 5,337 ms  | 7.7%, 5,297 ms  | 0%, 112 ms                    |
| 0.84 | 92%          | 0.1%, 265 ms     | 12.8%, 5,337 ms | 12.1%, 5,297 ms | 0%, 145 ms                    |
| 0.87 | 95%          | 1.7%, 4,257 ms   | 15.8%, 5,337 ms | 15.1%, 5,297 ms | 0%, 210 ms                    |
| 0.90 | 99%          | 4.8%, 4,481 ms   | 18.6%, 5,337 ms | 18.0%, 5,297 ms | 0%, 553 ms                    |

- **The board today and the first prototype refuse too early.** They refuse from 88% of the
  threads. The real node still serves its traffic at 92%.
- **The first prototype does not repair item 24 for a node that makes calls.** With 12 and 16
  threads at 0.9 of the rate, it refuses 10.8% and 2.7%, with a p50 near 5 s. The real node refuses
  0.1%, with a p50 of 131 ms and 110 ms.
- **The second prototype never refuses, which is not safe.** Its p50 is 45% low at 92% of the
  threads. At 95% it shows 210 ms, where the real node refuses and has a p50 of 4,257 ms.
- **The real pool fills before threads ÷ hold.** The threads that wait for a call leave too few for
  the servers. A closed network of 10 requests gives the limit of the pool: 0.838 of the rate. The
  real node goes past its limit between 0.84 and 0.87.
- **The same formula covers the other cases.** For one node with no calls, it gives the rate at
  each count of threads. Where the servers are wide, it gives threads ÷ hold. It is exact for
  exponential service times. `held-threads.ts` computes it, and no prototype has it.

### A node with no queue

**Such a node refuses, and no version of the board shows it.** Item 25 says that it shows no
congestion. With 36 threads, the real node has a p50 of 56 ms at 0.9 of its rate. For that node,
the board today shows a p50 of 26 ms, and the second prototype one of 76 ms at the same load.

With fewer threads, the real node refuses in place of the wait: 7.4% at 8 threads, and 27.2% at 4
threads. The board today and both prototypes refuse nothing there. The Object Store is the one
shipped component with no queue. It has 16,384 threads for 495 servers, so no shipped design
reaches the loss.

### The status

**`queueing` gets a second cause.** The status reads the requests in flight from the latency. With
a wait for a thread in the latency, the status shows below a full pool. A pool of 4 threads at 0.75
of its rate shows `queueing`, and it refuses nothing. Decision 3 keeps `queueing` for a full pool.

In the snapshot, 128 of the 138 status changes go from `healthy` to `queueing`, all in the bench
trees. No count says how many of those pools are full. The other 10 are in `ingest.write-path`,
where the gateway no longer refuses and its targets get more traffic. The `Queued` figure has the
same source.

### The four items

| Item | Case                             | Board today                 | First prototype | Second, servers from the mean | Event simulation   |
| ---- | -------------------------------- | --------------------------- | --------------- | ----------------------------- | ------------------ |
| 24   | 4 threads, 0.75 of the rate      | refuses 9.6%, p50 5,707 ms  | p50 39, p99 141 | p50 39, p99 141               | p50 34, p99 127    |
| 24   | 4 threads, 0.9 of the rate       | refuses 24.7%, p50 5,707 ms | p50 76, p99 277 | p50 76, p99 277               | p50 56, p99 255    |
| 25   | 36 threads, no queue, 0.9        | p50 26 ms                   | p50 96, p99 333 | p50 76, p99 277               | p50 56, p99 233    |
| 26   | full target, 300 rps             | refuses 26.5%, p50 576 ms   | p50 311 ms      | p50 311 ms                    | p50 285 ms         |
| 28   | 95% of the threads held on calls | p50 42% low                 | p50 20% high    | p50 20% high                  | p50 65 ms, p99 179 |

No prototype refuses in these cases, and the event simulation refuses 0.1% or less. For item 28,
each prototype has a p99 that is 58% high.

**One short run does not give a p99 near the rate.** The figures for items 24 and 25 are the mean
of five seeds of 900 seconds. The first check used one seed of 120 seconds. That run gave 351 ms as
the p99 of item 24 at 0.9 of the rate. The five seeds give 255 ms for it. The figures for items 26
and 28 are still one such run.

### What else the prototypes show

- **The error table of `MODEL.md` §9 does not test the repair.** With each prototype, 1 of its 31
  rows moves by more than the tolerance, and no figure gets worse. The row is `b` of
  `shared-store-narrow`, where the p50 goes from 14% low to 9.5% low. That is item 23. The table
  has no row with a narrow pool, with no queue, or with busy servers and a call. It has them since
  2026-12-08.
- **The form of the wait for a thread.** Each prototype multiplies both quantiles by a mean ratio,
  as §2 does. Near a full pool that is too high: the p99 of item 28 is 58% high. With the first
  prototype, the p50 of a node in the tree of full pools goes from 60 ms to 234 ms, at 7% of its
  servers.
- **One solve stops settling.** With each prototype, `checkout-queued` at 16× oscillates. 18 of the
  108 solves of the sign-off harness take more rounds. The stop rule of the second pass is the
  planned remedy, and it must show that it settles this solve.
- **The ring has more requests than threads.** The ring of `tests/simulation/solve.test.ts` goes from 435 ms
  to 921 ms with each prototype. Its node `a` holds about 14,900 requests on 5,120 threads. The
  board today shows `queueing` there, refuses nothing and adds no wait. Each prototype adds the
  wait, capped by the drain of the queue. With 400 replicas, each version gives 435 ms. The event
  simulation has no ring.
- **Retries and the breakdown.** Each prototype applies item 26 only to an edge with one attempt.
  Neither one puts the wait for a thread in the latency breakdown.
- **Five tests pin the defects themselves.** Three relations of item 24 in
  `tests/simulation/solver-relations.test.ts`, and two tests of `tests/simulation/solve.test.ts` where a pool fills only
  because each refused call holds a thread. They change with the repair.
- **The reach.** In the snapshot of `scripts/same-figures/snapshot.ts`, 73,417 values move by more
  than 1% with the first prototype, and 81,164 with the second. The mean count of servers brings
  that to 88,644. Most are in the bench trees. In the corpus, `ingest.write-path` moves 790 values,
  `checkout.fan-out` 383, `region.split` 172 and `feed.read-path` 136.

### What the step needs before it starts

- **Rows for the event simulation,** each with five seeds. They cover one node at each count of
  threads, and a node with no queue. They also cover a node with busy servers and a call, and items
  26 and 28.
- **The limit of a pool.** Threads ÷ hold with no wait for a server is too high near a full pool.
  The closed network is the candidate, and no prototype tests it.
- **The count of servers in §2:** the median, as today, or the mean. A component that declares its
  count keeps it.
- **The status and the `Queued` figure** read the hold, or decision 3 changes.
- **The loss of a node with no queue:** a limit in `MODEL.md` §7, or a part of the repair.

### What the product owner decided on 2026-12-08

- **The count of servers comes from the mean, in this pass.** The change is its own commit, with
  its own line in the header of `tests/simulation/solver-parity.test.ts`. A component that declares its count
  keeps it.
- **The loss of a short queue is a part of the repair.** "Max depth" becomes a setting in this
  phase, so a user can then make a queue short.
- **The limit of a pool has no form yet.** More rows and more candidates come first. They are
  below.
- **The status has no decision yet.** The two answers are below.

### The new rows

`MODEL.md` §9.2 has six more rows: `narrow-pool`, `narrow-pool-12`, `short-queue`, `held-threads`,
`held-threads-over` and `pool-wait`. They show items 24, 25 and 28 before the repair. Each row is
one seed of 900 seconds, because the table checks one seed. The testbeds print the mean of five
seeds. Item 26 had no row then, because its testbed uses two components of its own. Its row came
later, from a `shared-store` design.

### The count of servers, from the mean

`server-count.ts` prints the count for each shipped component. 14 of the 16 components with a rate
declare no count. For those, the servers that the solver counts can serve 74% to 87% of the
declared rate. The App Server counts 36 servers, and its rate needs 42. Cold Storage and the
Realtime Server declare no rate, so the solver derives one from their threads. They keep their
threads as their count.

A trial of the change is `mean-server-count.patch`, beside the testbeds. It is not on `main`. It
moves these figures:

- **The error table.** 17 of the 37 rows change, and 6 of them by more than the tolerance. No
  figure moves away from the event simulation by more than 0.7 of a percentage point. In
  `control-2700` the p50 goes from 2.4% high to 0.1% high, and the p99 from 9.6% high to 7.1% high.
- **The rows of item 24.** `narrow-pool-12` no longer refuses. Its p50 goes from 4,419 ms to 76 ms,
  where the event simulation gives 60. `narrow-pool` and the two `held-threads` rows refuse 3 to 5
  points less, and they still refuse. This change does not repair item 24.
- **The snapshot.** 7,358 of its 520,527 values move by more than 1%. The second prototype moves
  81,164. No status changes. 5,304 of the values are the wait in the latency breakdown, and each
  one falls.
- **The latencies of the snapshot.** Each latency that moves falls, by 1.1% to 6.3%. In the corpus
  the largest fall is 5.4%. In the retried trees, 18 error rates rise by 2% or less, and 3 solves
  take more rounds.
- **Seventeen tests pin a figure that moves.** Five are the rows above. Six are in
  `tests/simulation/solver-parity.test.ts`: the chain at four traffic factors moves by 0.11 ms or less, and
  the two retried trees by 0.3% or less. Three are in the saturation tests of
  `tests/simulation/solve.test.ts`, where the largest move is a latency that goes from 127.2 ms to 112.7. One
  is the starter of the ingest scenario, where one figure goes from 85.2 to 84.4.
- **Two of the seventeen are not a latency.** In `tests/components/headroom-worker.test.tsx` the
  headroom of `orders` goes from 6.25× to 7×. In `tests/cli/diff.test.ts` a change from 4 replicas
  to 2 no longer moves a figure that the diff prints, so that test needs a larger change.

### The loss of a short queue

`short-queue.ts` has 4 and 16 servers, at 0.75, 0.9 and 0.95 of the rate. Each node has 0 to 32
places above its servers, and no queue. The candidate is the loss of an M/M/c/K queue.

| 4 servers at 0.9 of the rate | 0 places | 4 places | 8 places | 16 places | 32 places |
| ---------------------------- | -------- | -------- | -------- | --------- | --------- |
| M/M/c/K                      | 27.1%    | 9.7%     | 4.9%     | 1.7%      | 0.3%      |
| Event simulation             | 27.3%    | 7.5%     | 3.1%     | 0.8%      | 0.1%      |
| Board today                  | 0%       | 0%       | 0%       | 0%        | 0%        |

In the 42 cells, the formula is between 0.2 of a point low and 2.3 points high. With no place above
the servers it is within 0.2 of a point. The loss there does not change with the spread of the
service time. The board refuses nothing in each cell.

### The limit of a pool: three candidates

`pool-limit.ts` offers each design 1.5 times its lower limit. The rate that the node then answers
is the most that it can serve. Part 1 has 51 designs with 2 to 16 servers. Part 3 has 12 designs
with 32 to 64 servers, which is as wide as the shipped components. The table gives the lowest and
the highest error against the event simulation.

| Candidate                              | 51 designs, CV 0.6 | Exponential     | 12 wide designs, CV 0.6 | Exponential    |
| -------------------------------------- | ------------------ | --------------- | ----------------------- | -------------- |
| The lower of the rate and threads/hold | −0.5% to +12.0%    | −0.7% to +14.9% | 0.0% to +3.4%           | −0.1% to +4.3% |
| The closed network                     | −4.3% to +0.2%     | −0.7% to +0.6%  | −0.8% to 0.0%           | −0.1% to +0.1% |
| A smooth minimum of the two limits     | −4.5% to +0.6%     | −1.6% to +1.7%  | −0.6% to 0.0%           | −0.1% to +0.3% |

- **The lower of the two limits is what the second prototype has.** It is high by up to 15%, so it
  gives a rate that the node cannot serve. It is most wrong where the two limits are equal.
- **The closed network is a finite-source queue.** Its notation is M/M/c//N, and each thread is one
  request. The request takes its turn at the servers and then at the call. It is exact for
  exponential own work, with a call of any distribution. With a CV of 0.6 it is low by up to 4.3%.
- **The closed network costs little.** It is a sum of one term for each thread, with no logarithm.
  Part 4 of `pool-limit.ts` times one pass: 0.2 µs at 10 threads, and 2 µs to 16 µs at 16,384
  threads.
- **The smooth minimum is one line.** Its exponent is 3.15 × √servers. The constant is a fit to
  the closed network on the 51 designs, and it has no derivation.

### The wait below the limit

Part 2 of `pool-limit.ts` has 9 designs with 4 servers, at a share of the limit of the closed
network. It gives the error of the mean latency. Each form takes the service time as exponential,
as the solver does for a service time that is not measured.

| Form of the wait                             | At 0.85, CV 0.6 | At 0.95, CV 0.6  | At 0.85, exponential | At 0.95, exponential |
| -------------------------------------------- | --------------- | ---------------- | -------------------- | -------------------- |
| The longer of two waits, on threads/hold     | −5.0% to +22.8% | −25.6% to +62.4% | −20.7% to +8.2%      | −49.7% to +13.2%     |
| The longer of two waits, on the closed limit | +6.8% to +22.9% | +26.3% to +70.0% | +0.5% to +10.9%      | −8.6% to +25.4%      |
| One chain for the node                       | +7.8% to +23.7% | +28.3% to +72.0% | +0.5% to +11.1%      | −6.8% to +25.5%      |

- **The first form is the second prototype.** It is up to 50% low near the limit, because its pool
  can serve more than the node can.
- **The other two forms are near together.** With exponential service times, each one is between
  9% low and 26% high at 0.95 of the limit. With a CV of 0.6, each one is 26% to 72% high there. A
  part of that excess is the exponential service time that the solver assumes.
- **At 0.5 and 0.7 of the limit** the three forms are within 8% of the event simulation.

### The status: two answers

The table of the node with busy servers and a call gives the facts. The limit of that pool is 0.84
of the rate. Below the limit the real node refuses 0.1%, which is its own error rate. At 1.04 of
the limit it refuses 1.7%. The hold is 83 ms long. The p50 is 92 ms at 0.84 of the limit, 125 ms
at 0.96 and 265 ms at 1.00.

- **`queueing` only at the limit of the pool.** The status then has one cause, and it comes with
  loss, as decision 3 says. Between 0.85 and 1.00 of the limit the node reads `healthy`, and only
  its latency shows the wait.
- **`queueing` where requests wait for a thread.** The status then shows before the loss. It needs
  a threshold that no measurement gives, and it has two causes.

### What the product owner decided later on 2026-12-08

- **The product owner signed off the count of servers from the mean, and it is on `main`.** It is
  the trial patch, with two more changes. The two Little's Law checks of the registry read the
  mean too, so a component can declare the count that it gets by default. The diff test plants a
  lower rate on the ledger. `orders` autoscales, so no change to its replicas moves a printed
  figure.
- **`queueing` shows only at the limit of the pool.** The meter reads the load against the lower of
  the rate and the limit of the pool. So the face shows a node near that limit. _(The half about the
  meter is replaced. See "What the product owner decided on the meter and the seeds".)_
- **The third prototype uses the closed network for the limit of a pool.**

### What the count of servers changed

On `main` the error table changes in 11 rows. Six move by more than the tolerance, and no figure
moves away from the event simulation by more than 0.73 of a point. The figures of the snapshot are
those of the trial.

The board now counts its servers as the event simulation does. In `MODEL.md` §9.5 its figures are
those of the formula at 4 servers, and within 3 points of them at 16 and 64 servers. So the board
now shows the error of the formula alone. At 4 servers its p50 is 4% to 10% low, which is the
direction that is not safe. The median count hid that error, because it overstated congestion.

At 90% of the rate, the board refuses with 8 threads for 4 servers, where it refused with 12. With
a call, it still refuses with 16 threads.

### The third prototype

The third prototype is `docs/evidence/testbeds/concurrency-ceiling/closed-network-prototype.patch`.
It applies to `main` at `7514df3f`, and nothing in it is on `main`. It has four parts:

1. **The limit of a pool is a closed network.** A replica has `threads` requests, `servers` for
   their own work, and a delay for their calls. The ceiling search reads `threads ÷` the limit of
   that network as the hold. The split of a shared store between its callers reads the same limit.
2. **A short room refuses as an M/M/c/K queue.** The room is the threads and the queue. The loss
   and the wait apply only where the places above the servers are 64 or fewer.
3. **A pool below its limit has a wait for a thread.** A flow-equivalent server gives it. With `k`
   requests in the pool, it serves at the limit of a closed network of `k` threads. The board adds
   only the part of that wait that the congestion factor does not already charge.
4. **`queueing` shows only where the pool is at its limit.**

The meter is not in the prototype. The face reads `utilisation`, and `saturated` and `shedding`
read it too. So the meter needs a new field, or a new meaning for `utilisation`.

The prototype does not compute the wait for a thread in two cases. One is a pool far from full. The other is a pool of more than 1,024 threads. In a pool that wide, the spread of the busy threads is a small part of
it. So no request waits for a thread below the limit. Without that cut, one design took 15 s to
solve, because it holds a realtime server with 50,000 threads.

### What the third prototype measured

The error table, as each figure stands on `main` and with the prototype:

| Design              | Answered       | Errors         | p50               | p99              |
| ------------------- | -------------- | -------------- | ----------------- | ---------------- |
| `narrow-pool`       | −5.11 → −0.54  | +4.58 → 0.00   | +15,348% → +10.9% | +4,171% → +10.2% |
| `short-queue`       | +7.86 → −2.56  | −7.30 → +2.36  | −28.0% → −4.1%    | −13.5% → +14.2%  |
| `held-threads`      | −5.06 → −0.14  | +4.92 → 0.00   | +4,027% → +90.2%  | +825% → −28.7%   |
| `held-threads-over` | −11.10 → −1.92 | +10.61 → +1.90 | +14.8% → +4.0%    | +11.5% → +1.3%   |
| `pool-wait`         | −0.22 → −0.22  | +0.01 → +0.01  | −24.6% → +10.4%   | −1.1% → +11.5%   |

`control-2700` moves its p50 from +0.14% to +1.64%, which is inside the tolerance. No other row
moves. The shared-store rows needed part 1 in the split between callers. Without it, the p50 of
`shared-store-wide, a` was 202% high.

The `held-threads` row is near the limit of its pool: 0.8 of the rate, where the limit is 0.838.
The board adds the mean wait for a thread to the p50 and to the p99. Most requests wait less than
the mean, so the p50 is high. The p99 of the event simulation varies much near a limit. In
`held-threads.ts` the board gives 238 ms and 407 ms, and the event simulation gives 125 ms and
436 ms.

`thread-sweep.ts` with no queue, at 0.9 of the rate, for 4, 5, 6, 8, 12 and 36 threads:

| Figure      | Board                           | Event simulation                |
| ----------- | ------------------------------- | ------------------------------- |
| Refused (%) | 27.1, 19.6, 15.0, 9.7, 4.9, 0.3 | 27.2, 18.6, 13.1, 7.4, 3.1, 0.1 |
| p50 (ms)    | 26, 27, 30, 34, 43, 70          | 26, 28, 30, 36, 44, 56          |

With the queue of 512, 4 threads at 0.75 of the rate refuse nothing. The p50 is 39 ms on the board and 34 ms in the event simulation. The floor on the variability of the service time gives that difference.

In the suite, 17 tests fail. Each one fails where the prototype changes a figure. Five are
rows of the error table. Three are relations of item 24, and six are pins of the parity test.
Away from a limit the moves are small. The chain at 1× moves by 0.0005 ms, and a node that sheds moves by 0.06 ms, not more. In the headroom test
`orders` breaks at 6.25× and no longer at 7×.

The sign-off harness solves 108 designs and rungs. Each one settles. Two first breaks move:

- `home-feed-fan-out-on-read` breaks at 1.25×, as before, but at the Timeline API, `queueing`. On
  `main` the first break was Recent posts, `shedding`. At 1.5× the Timeline API now refuses 40%,
  where `main` refused all of it. No row of the event simulation tells which is correct.
- The retried tree of 51 nodes breaks at 1.75×, where it broke at 2×.

The prototype costs time. The 108 solves take 12.6 s, against 1.8 s on `main`, and the rounds go
from 363 to 535. Most of the cost is in the retried tree of 251 nodes. Each solve of it takes 19
rounds, where it took 5, and each round costs twice as much. The wait for a thread gives almost
all of the increase: without it, the 108 solves take 1.9 s. `pnpm bench` did not run.

### The rounds of the third prototype

A trace of the 251-node retried tree at 4× shows two causes for its 19 rounds. The first is the
damping. α is one value for the whole solve, so a flip at one node slows each node. In the approach
the next value of most nodes does not depend on their current value. There a damped step closes only
the share α of the gap. The second cause is a tail at the write segments of the leaves. Each round
there moves by about 0.44 of the round before, and the answer moves by 0.17% in 8 rounds.

A floor on the flip test does not help. With a floor of 3 and 10 times the stop threshold, the
prototype takes 533 and 527 rounds, against 535. The rounds of the retried trees do not change,
because the flips at the leaves move by 1% to 9% in each round. No outcome changes.

### Damping for each node

`per-node-damping.patch` gives each node its own α, with the flip rule of today. A node at α = 1
takes the next value with no damping. On the 108 solves of the sign-off harness:

| Solver    | One α for the solve | One α for each node |
| --------- | ------------------- | ------------------- |
| Prototype | 535 rounds, 12.2 s  | 462 rounds, 8.8 s   |
| `main`    | 363 rounds, 1.8 s   | 358 rounds, 1.7 s   |

The 251-node retried tree takes 102 rounds in place of 149, and the 51-node tree 65 in place of 84. Figures move by 3.7 × 10⁻⁵ of their value or less, which is inside the stop rule. _(Wrong for a
solve outside the sign-off harness. See "What damping for each node moves".)_ No status
and no outcome changes. The first breaks, the recovery figures and the two steady states of T7 do
not change. Two shapes that autoscale give the same rounds and figures on 1,552 solves. The
classifier reads `hasOscillated` and not α, so it does not change.

One of those shapes found item 30 of `MODEL.md` §8. It is on `main` too, so it is not a cost of the prototype. The product owner chose the larger fleet, and the repair landed on `main` on 2026-12-08. Only a solve that does not settle can change, so the figures above stay valid.

### What damping for each node moves

The figure of 3.7 × 10⁻⁵ above came from the sign-off harness only. The same-figures snapshot has
180 solves, and 7 of them do not settle. On those 180 solves:

- **A solve that settles** moves by 7.5 × 10⁻⁴ of a value or less with the prototype. On `main` the
  largest move is 5.3 × 10⁻⁴ of a value. No status changes.
- **A solve that does not settle** stops on other figures. The 13-node retried tree oscillates
  from 4× with each damping, and its error rates differ by as much as 38% between the two.
  `scope-solver-performance.md` already records that the retried tree oscillates at 4× and at 8×.
- **A segment that does not reach a node** has no row there, on a node that never damps. One α for
  the solve gave each node a row of zeros for it when the damping was on.
- **On `main`, a storm start of a retried tree takes more rounds.** The 251-node tree takes 12 in
  place of 8. The sign-off harness has no such solve, and its rounds go from 363 to 358.
- **One test of the headroom moves.** It reads the break of `orders` from a solve that does not
  settle, which is item 31 of `MODEL.md` §8. The break goes from 7× to 6.75×.

A second run of the sign-off harness gave the prototype 535 rounds in 12.6 s, and 462 rounds in
10.2 s with an α for each node. The prototype keeps the α for each node, and
`per-node-damping.patch` is now the diff of `graph.ts` in the prototype. It does not close the
cost. The prototype still takes about six times the 1.8 s of `main`.

### The larger fleet takes one more pass

The repair of item 30 solved again for each new floor. In the design of item 31, a floor does not
settle the solve, and that took 192 rounds. On 2026-12-08 the product owner signed off one more
pass and no more. A floor stays only where that pass settles the solve. The 32 solves of that
design give the figures that they gave before the repair, in 128 rounds or less.

### The cause of item 31

The scaler is not the cause of item 31. A shortcut of the ceiling search clears a pool that waits
on a store that sheds. That pool then serves more than its threads let through. `MODEL.md` §8
item 31 has the mechanism. With no scaler on `orders`, the solve settles on that answer. With the
scaler, the shortcut clears `orders` and the search holds the edge, and the solve does not
settle.

`one-edit-sweep.ts` solves 189 designs at 96 traffic levels, and each design is one edit of a
starter. That is 18,144 solves. Two repairs give the answer of the full search on each of them:

| Solver                                                     | Bench trees |
| ---------------------------------------------------------- | ----------- |
| The shortcut of today                                      | 1,375 ms    |
| The shortcut, with each node at the rate that it can serve | 1,524 ms    |
| No shortcut                                                | 1,214 ms    |

Each repair moves no figure of the same-figures snapshot, of the sign-off harness or of the 1,552
adversarial solves. Each one moves the same 125 solves of the sweep, all in `checkout.fan-out`:

- 96 solves settle before and after, on other figures.
- 27 solves settle that did not.
- 1 solve does not settle that did, and 1 does not settle before or after.

The product owner chose no shortcut on 2026-12-08, and it landed on `main` that day. The solver
has 196 lines less. One test of the headroom changed: `orders` breaks at 6.25× in place of 7×. The
test of the cap took another design, because its design now settles.

The prototype then took its figures again with no shortcut. No figure of its sign-off harness or
of its same-figures snapshot moves. Its 108 solves take 462 rounds as before, in 8.9 s in place of
10.1 s. In the sweep, 3 of its 18,144 solves differ. One settles on other figures, and two do not
settle before or after.

### The solves that still do not settle

With no shortcut, 69 of the 18,144 solves of the sweep do not settle. All of them are in
`checkout.fan-out`, where `orders` and `history` call the ledger. A pass after the ceiling search
shares a full store between its callers. Each of the 69 settles where one of the two does not call
the ledger. `MODEL.md` §8 item 32 has the mechanism, and `shared-store-step.ts` shows it. The
section on the two repairs has what was measured.

### The prototype in the sweep

The sign-off harness solves 12 designs at 9 traffic levels, and each of those solves settles on
the prototype. The sweep is wider, and on the prototype 250 of its 18,144 solves do not settle.
`main` has 69 of them, and 181 are only on the prototype. The shortcut did not make them, because
the prototype with the shortcut has 250 too. The α for each node did not make them, because the
prototype with the damping of `main` has the same 250. So the wait for a thread is the cause.

| Starter             | Solves | Where                                                                                                |
| ------------------- | ------ | ---------------------------------------------------------------------------------------------------- |
| `feed.read-path`    | 111    | `posts` at 16 or 32 replicas has 60, from 10.75× to 24×. Of the other 51, 45 are at 10× or at 12.25× |
| `ingest.write-path` | 48     | `events` at 2 to 16 replicas has 47, from 4.25× to 12.25×                                            |
| `checkout.fan-out`  | 22     | `orders` at 16 replicas, with its scaler and with none, from 7× to 9.5×                              |

One starter as shipped is in them: `feed.read-path` at 10× and at 12.25×. A walk of its rounds at
10× with no damping shows a cycle of two rounds. In the round where the edge gets 17,200 rps, the
search gives `cdn` a ceiling of 37,176 rps. That ceiling sends the edge 16,870 rps, and at that
load the search gives `cdn` no ceiling. At 9.75× and at 10.25× the search gives `cdn` no ceiling,
and the solve settles in 2 rounds. The next section has the cause.

The harness did not show these solves, because it solves the 9 rungs of the headroom ladder. The
traffic slider takes 64 positions, from 0.25× to 16×. `starter-levels.ts` solves each starter at
2,400 levels, from 0.01× to 24×. On the prototype, `feed.read-path` does not settle in five bands
from 8.87× to 13.43×. Each band is 0.02× to 0.12× wide, and the slider takes two of those levels.
On `main`, each starter settles at each of the 2,400 levels.

A test in `tests/scenario/scenario-solve.test.ts` now solves each starter at each position of the slider.
It passes on `main`, and it fails on the prototype at 10× and at 12.25×.

### The wait above the limit of a pool

One defect of the prototype gives all 181. `poolWaitBelowLimitMs` gives the wait in a pool below
its limit. A trial of the ceiling search can ask it for a pool above its limit. That occurs where
a node that the trial waits on has no ceiling yet. For a pool with a queue, the formula then
summed a weight for each place in the queue. The sums went past the largest number that the
machine holds. The wait was 0 in most of that range, and infinite in narrow bands of the arrival
rate.

Between the limit and that range, the wait was long. The search reads a trial where a node has no ceiling yet as the shortest hold of its caller. A
long wait or an infinite wait breaks that rule. With an infinite wait, the pool of the caller
serves nothing in the trial, and the search gives the caller a ceiling. The next round starts at
that ceiling, where the exact trial gives none. That is the cycle of `feed.read-path` at 10×.

The repair is in the prototype. At the limit of the pool and above it, the formula gives 0, for a
pool with a queue as for a pool with none. The full branch of the walk answers there, which is
what the comment of the formula said.

| Check                                            | Before the repair | With the repair                    |
| ------------------------------------------------ | ----------------- | ---------------------------------- |
| Solves of the sweep that do not settle           | 250               | 69, which are the 69 of `main`     |
| Rounds of the sweep                              | 115,392           | 97,691, where `main` takes 101,788 |
| Levels of `starter-levels.ts` that do not settle | 48                | 0                                  |
| Rounds and time of the sign-off harness          | 462 and 8.9 s     | 443 and 6.9 s                      |
| Tests of the suite that fail                     | 16                | 15                                 |

The five rows of the error table do not move, and the two first breaks stay. In the sign-off
harness, `ingest.write-path` at 3× and at 4× moves back to the figures of `main`. At 3× the gateway
serves 17,446 rps, where the prototype gave 14,044. Each other figure of the harness moves by
0.02% or less. In the sweep, 730 solves that settled before the repair settle on other figures.

The patch of the prototype now has a test of the formula, `tests/simulation/pool-wait.test.ts`. It takes 288
pools, with a queue and with none. At the limit of each pool and above it, the wait is 0. Below the
limit the wait is finite and not negative, and it does not fall while the arrivals rise. The first
check fails on the formula as it was before the repair.

### Two repairs of the pass at a full store

A trace of item 32 gave the cause in two parts. The pass finds one wait at the node that the
callers share. That wait has a limit, which is the wait of the full queue. At the limit the pass
has no wait to find. It gives each caller its threads over its hold and the limit. The search
answers the same question, with a hold that it reads at the loads that the rate of the caller
sends.

Take the edge at 4 replicas at 22×, with no retry and no scaler on the mailer. `orders` has 1,664
threads. The search closes at 8,886 rps, where the hold is 187 ms. The pass reads the hold at the
loads of the round. With the limit, it gets 116 ms in one round and 214 ms in the next. So it
gives 14,389 rps and 7,791 rps in turn.

This step measured three changes to `main`. In the first, the pass reads
each hold at the loads that the rates of the search send. Each of the 69 solves still does not
settle.

In the second, the wide form, a caller that a full node holds back keeps the ceiling of its
search. In the third, the narrow form, that rule applies in a last pass and not before. A solve
that ends `oscillating` solves again from its start with the rule, after the pass of item 30 where
a scaler rose and fell. The pass stays only if it settles.

| Check                                                       | The wide form                  | The narrow form |
| ----------------------------------------------------------- | ------------------------------ | --------------- |
| Solves of the sweep that do not settle, where `main` has 69 | 11, and 10 settle on `main`    | 1               |
| Solves that settle on `main` and get other figures          | 2,914, and 295 change a status | 0               |
| Node-rungs of the sign-off harness that move                | 37                             | 0               |
| Rounds of the sweep, where `main` takes 101,788             | 83,824                         | 102,814         |
| Tests of the suite that fail                                | 2                              | 1               |

The wide form moves `checkout.fan-out` as shipped at 68 of the 96 levels of the sweep, from 7.25×.
At 8× the p99 of the client falls from 1,399 ms to 974 ms, and the ledger changes from
`saturated` to `shedding`. At 12× `orders` serves 5,640 rps, where `main` gives 5,277. No measurement
says which figures are right. Five designs of the `shared-store` regime, with pools that fill the
queue of the store, ran in the event simulation for one seed each. `main` and the wide form agree
within 1% on each figure there.

One of the five has pools of 2,048 and 512 threads, and each caller asks 3,000 rps. On `main` the
board answers 1,193 rps and 660 rps. The narrow form and the prototype of the pool limit answer the
same, and the wide form answers 1,189 rps and 664 rps. The event simulation answers 1,027 rps and
1,030 rps. That is item 26: the hold of the narrow pool counts each refused call at the wait of the
full queue.

With the narrow form, 68 of the 69 settle, in 78 rounds or in 142 to 145. Each has the figures
that the wide form gives it. With the edge at 8 replicas, `orders` serves 6,994 rps at 21×, 7,050
rps from 21.25× to 22.75×, and 7,206 rps at 23×. With `orders` at 8 replicas it serves 5,649 rps at
4.75×, which is 1.3% above its rate at 5×. The solve that stays has the ledger at 16 replicas at
4.25×. It ends `unfinished`, so it gets no pass more, and its cause is not known.

The test that failed with the narrow form was `solves once more and no more where a floor does
not settle the solve`. Its design is the edge at 4 replicas at 22×, which settles in 142 rounds
with the narrow form. On the prototype of the pool limit, the narrow form gave the same result:
68 solves settle, and no settled solve moves.

**The product owner decided on the narrow form on 2026-12-08, and it is on `main`.** The landed
form has one part more. The same-figures snapshot has six solves of the retried tree of 13 that
oscillate for a different cause. With the narrow form each took the last pass for no change, in
128 rounds where `main` took 64. So each round now reports if a full node that callers share held
one of them back. The last pass runs only where a round of the first pass did.

With that part, the snapshot gives the figures and the rounds of `main` to the last bit. The sweep
gives the dump of the narrow form, byte for byte. The sign-off harness does not move, and the
suite passes. The test above now checks the last pass on its design. A second test checks `orders`
at 8 replicas at 4.75×, where no fleet moves. No design of the suite oscillates after each pass,
so no test checks the limit of three passes.

### What the shape of the service time does to the limit

`service-shape.ts` runs the node of `held-threads` with 10 threads past the limit of its pool. The
answered rate above the limit is the limit:

| Service time       | Cs²  | Limit in the event simulation | Limit of the closed network |
| ------------------ | ---- | ----------------------------- | --------------------------- |
| Exponential        | 1    | 0.837 to 0.838                | 0.838                       |
| Log-normal, CV 0.6 | 0.36 | 0.854 to 0.856                | 0.838                       |

So the closed network is exact for exponential work. The difference of 2% comes from the shape of
the service time only.

The `held-threads` row of the error table runs one seed. On the six seeds below, its p50 is high
by 89% to 95% on each one. Its p99 goes from −28.7% to +5.3%, and the seed of the table gives the
lowest value. So the p99 of that row is noise near a limit, and the p50 is a real error.

### What the product owner decided on the limit

- **The limit of a pool follows the floor on the variability of the service time.** A component
  with no measured service time has a Cs² of at least 1 in `MODEL.md` §2.1. The closed network then
  treats its work as exponential, as the congestion factor does. So the two figures agree about each
  node.
- **The cost is stated.** On a component with a tight service time, the board reaches the limit of
  its pool about 2% of the rate before the real node. The headroom, the break and the status move
  earlier by the same amount. When the prototype lands, `MODEL.md` §1.7 gets a note and §7 gets a
  row, from `service-shape.ts`.
- **The error of the p50 is measured against the exponential event simulation.** At 0.8 of the
  rate the board gives 238 ms. With log-normal work the event simulation gives 125 ms, which is
  +90%. With exponential work it gives 171 ms, which is +39%. Only the +39% is an error of the model.
  It comes from the mean wait added to the median. The quantile form of the wait would give about
  196 ms, which is +15%.

### What the product owner decided on the meter and the seeds

- **The meter keeps the load against the rate, and the face shows the held threads.** This replaces
  the half of the earlier decision about the meter. A node at the limit of its pool shows the
  figure "held", as a component with a limit of connections does. For example, it shows "held 10/10"
  beside a meter at 86%. The meter shows the servers, and "held" shows the threads, so the face says
  which of the two is full.
- **Why the earlier half went.** A meter against the lower of the two limits needs a new meaning
  for `utilisation`. A node at the limit of its pool then reads about 103%, which is `saturated` by
  the threshold of today. That contradicts `queueing` at the limit of the pool, and each rule that
  reads `utilisation` changes its meaning too. Two marks that can disagree also say more than one
  mark that joins them.
- **The cost.** At the limit of a pool the meter does not fill. The status shows the limit, in
  colour and in words. The face at each zoom tier is checked before the step is done.
- **One change to the face comes with it.** Today `occupancy` is also how the face finds a component
  with a limit of connections, and there "held" replaces the p99. A node at the limit of its pool
  keeps its p99. So the face reads the limit of the component, not the presence of `occupancy`.
- **A row near a limit gives the mean of five seeds.** The tolerance of the table is the largest
  spread over five seeds. Near the limit of a pool, one seed does not keep inside it. The p99 of `held-threads` goes from −28.7% to +5.3% over six seeds. A flag on the design marks these rows,
  and `MODEL.md` §9 names them. Each other row keeps one seed and its figures.

### Four forms of the wait in the p50 and the p99

`wait-form.ts` measures how the quantiles read the wait for a thread below the limit of a pool. It
needs `wait-form.patch`, which applies to the prototype and puts four forms behind a switch. The
form `mean` is the prototype. The testbed runs `held-threads` and `pool-wait` at shares of a rate,
against the exponential event simulation, with five seeds of 900 s.

The board reads the declared log-normal for a service time, and the exponential event simulation
draws exponential work. So the p50 of the board is 5% to 11% high with no wait at all. The table
gives the rise of each quantile above its value at a tenth of the rate, which leaves that out.

| Form                  | What the p50 gets                       | The p50     | Rise of the p50 | Rise of the p99 |
| --------------------- | --------------------------------------- | ----------- | --------------- | --------------- |
| `mean`, the prototype | The mean wait                           | +5% to +37% | +7% to +54%     | −63% to +92%    |
| `ln2`                 | ln 2 of the mean wait                   | −1% to +12% | −23% to +12%    | As `mean`       |
| `median`              | The median of the wait                  | −14% to +5% | −100% to 0%     | As `mean`       |
| `mixture`             | A quantile of the latency with the wait | +5% to +14% | +2% to +17%     | +1% to +150%    |

- **`median` is the quantile form of the decision above, and it does not hold.** The wait is 0 for
  a request that finds a free thread. Where fewer than half of the requests wait, the median of
  the wait is 0, but the wait still moves the median of the latency. The estimate of 196 ms at 0.8
  of the rate was wrong. The form gives 181 ms there, which is +5%. At 0.7 it gives 85 ms, where
  the event simulation gives 92 ms.
- **`ln2` is one constant.** It is the median of an exponential wait with the mean of the
  prototype. The rise is 23% low at the most, which is 2.2 ms or less in these designs.
- **`mixture` gives no figure below the event simulation in these eight designs.** It reads each
  quantile from the sum of two parts. One part is a log-normal through the p50 and the p99 with no
  wait. The other part is the wait: 0 with the chance of a free thread, and else exponential. The
  patch finds a quantile by halving, over 400 parts of the log-normal. That is too slow for the
  solver, and a form that the solver can afford is not written.
- **The p99 of the prototype is low near a limit.** The prototype adds the mean wait to the p99.
  In `held-threads` the rise is then 34% to 63% low from 0.75 of the rate. In `pool-wait` it is
  22% to 54% low. With
  log-normal work the p99 of the prototype was 7% low at 0.8 of the rate. The limit of the pool is
  2% higher with that work, so the wait is shorter.
- **`narrow-pool-12` has no call, and no form changes it.** Its rows show the congestion factor
  alone. The rise of its p50 is between 6% low and 24% high.

### A secant step for each node

`secant-step.patch` applies to the prototype. With `KZKT_DAMPING=secant`, a node that flips takes
the α of a secant step. That α is `1 ÷ (1 − slope)`, and the slope comes from the last two
residuals of the node and the step between them. α stays between 0.125 and 1. A node that does not
flip keeps an α of 1, so its loads are those of the prototype to the last bit. `KZKT_SECANT_CAP`
permits an α above 1, and then each node takes the step.

| Check                                  | `main`  | The prototype | The secant step | A cap of 2 |
| -------------------------------------- | ------- | ------------- | --------------- | ---------- |
| Rounds of the sign-off harness         | 363     | 443           | 399             | 411        |
| Rounds of the retried tree of 251      | 39      | 100           | 94              | 92         |
| Rounds of the retried tree of 51       | 45      | 57            | 51              | 51         |
| Rounds of the sweep                    | 102,814 | 98,643        | 88,043          | Not run    |
| Solves of the sweep that do not settle | 1       | 1             | 1               | Not run    |

- **The step saves 10% of the rounds of the harness and 11% of the rounds of the sweep.** No status
  moves. In the harness no figure moves by more than 0.009%.
- **Two solves of the sweep settle on other figures.** They are `checkout.fan-out` with the ledger
  at 16 times its replicas, at 17.25× and at 17.5×. One figure moves by 11% there, and the cause is
  not known. No other figure of the sweep moves by more than 0.08%.
- **The retried tree of 251 nodes keeps its cost.** It takes 94 rounds, where `main` takes 39. A
  cap above 1 does not shorten it. So a step for each node does not remove the cost of the wait
  for a thread.

### The row for item 26

A `shared-store` design of stock components shows item 26: pools of 2,048 and 512 threads on one
full store. Two forms were measured, on five seeds each.

- **Each caller asks 3,000 rps.** The board answers 16% more at `a` and 36% less at `b`. But each
  caller is then at its own rate, and its own queue is in the latency of the row. In a run of
  330 s the p50 changes by 1.9 points from seed to seed. The tolerance of the table for the p50
  is 2 points, and it must hold the largest spread and half a point more. So the row does not
  fit. A run of 960 s brings the spread to 1.3 points. One run then takes 22 s on the machine
  of this record, where the test permits 30 s.
- **Each caller asks 2,000 rps.** A run of 330 s takes 5 s, and no figure changes by more than
  1.1 points from seed to seed.

**The product owner decided on the second form on 2026-12-08.** It is `shared-store-unequal` in
`tests/event-simulation/regimes.ts`, with two rows in `MODEL.md` §9.2. No figure of the solver
moves.

The store refuses half of the calls, and a refused call returns at once. The board counts each
call at the wait of the full queue, and the hold is then 325 ms long. At that hold, 2,000 rps need
650 threads. The pool of `a` has them, and the pool of `b` does not. So the board serves 1,576 rps
at `b`. There `b` answers 817 rps, and its p50 is 649 ms long. In the event simulation `b` answers
1,032 rps, and its p50 is 322 ms long, as at `a`.

The row of `b` has two errors. The shed threshold takes 10% of the answered rate, as in each row
with a full store. Item 26 takes the remaining 11 points, and it gives the p50 of two times the
measured value. At `a` the latency agrees. Its answered rate agrees too, at 1,036 rps against
1,033 rps, but only because two errors cancel. The shed threshold takes 10%, and `a` gets the part
of the store that `b` does not ask for.

### Three closed forms of the wait in the p99

`wait-form.patch` has three forms more: `tail`, `larger` and `spread`. Each gives the p50 what
`ln2` gives it. Each reads the p99 from the p99 of the wait. That wait is 0 with the chance of a
free thread, and else exponential. So its p99 is the mean wait, divided by the chance of a wait,
times the logarithm of 100 times that chance.

- `tail` adds the p99 of the wait to the p99 of the latency.
- `larger` takes the larger of two sums. Each sum is the p99 of one part and the mean of the other
  part.
- `spread` adds the two means. It then adds the root of the sum of two squares, of what each p99
  has above its mean.

The rise of the p99 against the exponential event simulation, as in the section on the four forms:

| Design                 | `mean` | `tail`  | `larger` | `spread` | `mixture` |
| ---------------------- | ------ | ------- | -------- | -------- | --------- |
| `held-threads` at 0.60 | +92%   | +654%   | +92%     | +227%    | +150%     |
| `held-threads` at 0.70 | −1%    | +264%   | +9%      | +112%    | +79%      |
| `held-threads` at 0.75 | −34%   | +143%   | +38%     | +67%     | +53%      |
| `held-threads` at 0.80 | −63%   | +44%    | +17%     | +20%     | +18%      |
| `pool-wait` at 0.70    | −34%   | +1,134% | −34%     | +114%    | +1%       |
| `pool-wait` at 0.80    | −22%   | +747%   | −22%     | +155%    | +48%      |
| `pool-wait` at 0.90    | −42%   | +293%   | −17%     | +104%    | +65%      |
| `pool-wait` at 0.95    | −54%   | +157%   | +61%     | +82%     | +69%      |

- **`tail` is out.** It is 44% to 1,134% high.
- **`larger` is the nearest of the closed forms.** Where `mean` is 34% to 63% low near a limit,
  `larger` is 17% to 61% high. It is low in three designs of `pool-wait`, by 5.3 ms or less. The
  p99 of the wait is small there, and the form gives the figure of `mean`.
- **`larger` and `spread` are on the two sides of `mixture` in each design.** `mixture` reads the
  sum with no shorter form, and it is 1% to 150% high. So a part of the error is in the wait that
  the board finds, and not in the form.

`wait-form.ts` now also prints the two rows of the error table with such a wait. Those rows have
the declared service times, and one seed:

| Row and figure      | `mean` | `ln2` | `larger` | `spread` | `mixture` |
| ------------------- | ------ | ----- | -------- | -------- | --------- |
| `held-threads`, p50 | +90%   | +55%  | +55%     | +55%     | +58%      |
| `held-threads`, p99 | −29%   | −29%  | +52%     | +56%     | +54%      |
| `pool-wait`, p50    | +10%   | 0%    | 0%       | 0%       | +5%       |
| `pool-wait`, p99    | +11%   | +11%  | +17%     | +43%     | +35%      |

The work of those rows is log-normal, and the limit of the pool is 2% higher with that work. So
the wait of the board is too long there before a form reads it. With `mean`, that error and the
low p99 cancel in part.

**A larger p99 stops the retried tree of 251 nodes.** The sign-off harness solves that tree at
nine rungs. With `larger` and with `spread`, eight of the nine end `oscillating` after 64 rounds.
With the prototype each one settles, in 10 to 13 rounds. With `ln2` each of the 108 solves
settles, and the rounds go from 443 to 474. So the form of the p99 is not decided apart from the
cost of the wait for a thread.

The product owner agreed on 2026-12-08 that the p50 takes `ln2`. The patch of the prototype gets
it with the form of the p99, which stays open.

### A cap on the p99 of the wait

A trace of the retried tree of 251 nodes at 3× gave the cause. With `larger`, the load of a node
goes through the same values again and again. One more rule was tried: in a round that
oscillates, each node that flips takes a lower α. The steps became smaller, and the solve did not
settle.

The figure that changes is the p99 of a node near the limit of its pool. The form reads the p99
of the wait from an exponential tail, which has no upper limit. A queue has one: no request waits
longer than a full queue takes. In `held-threads` the limit of the pool is at 0.838 of the rate:

| Share of the rate | Status     | p99 with `mean` | p99 with `larger` | p99 with `larger` and the cap |
| ----------------- | ---------- | --------------- | ----------------- | ----------------------------- |
| 0.83              | `healthy`  | 1,034 ms        | 3,691 ms          | 3,691 ms                      |
| 0.835             | `healthy`  | 1,659 ms        | 6,536 ms          | 4,689 ms                      |
| 0.8375            | `healthy`  | 2,170 ms        | 8,856 ms          | 4,689 ms                      |
| 0.84              | `queueing` | 4,777 ms        | 4,777 ms          | 4,777 ms                      |

So with `larger` the p99 fell when the pool became full. A caller with a timeout then fails fewer
calls and sends fewer retries. The pool goes below its limit, and the p99 rises again. Such a
design has no steady state.

`KZKT_WAIT_CAP=1` puts a cap on the p99 of the wait. The cap is the wait of a full queue: its
places, divided by the limit of the pool. It does not bind in the eight designs of `wait-form.ts`,
so the errors in the table above stay.

| Check                                             | The prototype | `larger` with the cap | `spread` with the cap |
| ------------------------------------------------- | ------------- | --------------------- | --------------------- |
| Solves of the sign-off harness that do not settle | 0             | 0                     | 0                     |
| Rounds of the sign-off harness                    | 443           | 451                   | 490                   |
| Rounds of the retried tree of 251                 | 100           | 108                   | 140                   |
| First breaks of the sign-off harness that move    | Not one       | Not one               | Not one               |
| Solves of the sweep that do not settle            | 1             | 1                     | Not run               |
| Rounds of the sweep                               | 98,643        | 98,666                | Not run               |

In the sweep, `larger` with the cap changes no status, and no served rate moves by more than
0.14%. A p99 goes up by as much as 119%. No p99 falls by more than 0.005%.

The prototype has a step at the limit too, in the safe direction. Its p50 goes from 1,982 ms at
0.8375 of the rate to 4,659 ms at 0.84. Just below the limit, the formula gives less than half of
the wait of the full queue.

### The cost of the prototype in time

The sign-off harness gives the time of each solve, on the machine of this record:

| Solves                                              | `main`   | The prototype |
| --------------------------------------------------- | -------- | ------------- |
| The 90 solves of the starters and the audit designs | 199 ms   | 297 ms        |
| The 9 solves of the retried tree of 51              | 245 ms   | 685 ms        |
| The 9 solves of the retried tree of 251             | 1,080 ms | 5,893 ms      |

One solve of a starter takes 3.3 ms on the prototype and 2.2 ms on `main`. One solve of the
largest tree takes 655 ms on the prototype and 120 ms on `main`. The figures of that tree at 3×:

| Figure              | `main` | The prototype |
| ------------------- | ------ | ------------- |
| Rounds              | 5      | 13            |
| Walks of the design | 92     | 237           |
| Time of one walk    | 1.3 ms | 2.7 ms        |

- **A round has the same count of walks on each side.** It is 18 where a ceiling binds, because
  the search for a ceiling walks the design again for each trial.
- **A walk costs two times as much.** A profile gives 15% of the time of the prototype to
  `poolWaitBelowLimit`. One solve calls it 45,851 times, which is 14 times for each node in each
  round. Of those calls, 26,833 do the sums, with 5,771 different sets of arguments. The
  correctly rounded `exp` and `log` take more time too, for the mean of each hold. No memo was
  tried.
- **The rounds have no one cause.** The earlier guess was that a change in a wait moves one node
  in each round. That is wrong. Nodes at each depth of the tree move in each of the first 7
  rounds. The largest residual of those rounds goes from 2.0 of a load down to 0.042, and two of
  the rounds have flips. In the next 5 rounds, half of the tree follows a ceiling above it, and
  the search closes on that ceiling. A different order of the walk does not repair that.

### The prototype takes the two forms

The product owner decided on 2026-12-08 that the p99 takes `larger` with the cap. The patch of
the prototype now has that form and `ln2`, with no switch. `wait-form.patch` puts the switch back
on top of it, so each figure of the sections above has a command.

Two parts of the patch are not the code of the experiment. The logarithm is the correctly rounded
one of the solver, so a figure does not change with the engine that runs it. A node that a cycle
enters again reads the wait in its p99, which the experiment left out.

The prototype with the two forms agrees with the experiment. In the sign-off harness no figure
moves by more than 0.000003%. In the sweep no solve differs.

Against `main`:

| Check                                             | `main`   | The prototype |
| ------------------------------------------------- | -------- | ------------- |
| Solves of the sign-off harness that do not settle | 0        | 0             |
| Rounds of the sign-off harness                    | 363      | 451           |
| Time of the sign-off harness                      | 1,524 ms | 7,826 ms      |
| A solve of a starter or an audit design           | 2.2 ms   | 3.5 ms        |
| A solve of the retried tree of 51                 | 27 ms    | 70 ms         |
| A solve of the retried tree of 251                | 120 ms   | 764 ms        |
| Levels of `starter-levels.ts` that do not settle  | 0        | 0             |
| Solves of the sweep that do not settle            | 1        | 1             |
| Rounds of the sweep                               | 102,814  | 98,666        |

In the harness, 2,659 node-rungs move and 16 change status, each of the 16 in
`home-feed-fan-out-on-read`. Two first breaks move, as before the two forms. In that audit design
the Timeline API is `queueing` at 1.25×, where `main` has the store of recent posts `shedding`.
The root of the retried tree of 51 is `queueing` at 1.75×, where `main` has it at 2×.

In the sweep, the one solve that does not settle is the same on each side. Of the 18,144 solves,
7,002 have a figure that moves. In 54 of them a node changes status: 50 are edits of
`timeline.fan-out`, and 4 are edits of `checkout.fan-out`. The largest move of a served rate is
16%.

Five designs of the error table leave the tolerance of their rows. Each figure is the row in
`MODEL.md` §9 and then the row on the prototype:

| Design              | Answered   | Errors         | p50             | p99            |
| ------------------- | ---------- | -------------- | --------------- | -------------- |
| `narrow-pool`       | −5% → −1%  | +4.58 → 0.00   | +15,348% → +11% | +4,171% → +10% |
| `short-queue`       | +8% → −3%  | −7.30 → +2.36  | −28% → −4%      | −14% → +14%    |
| `held-threads`      | −5% → 0%   | +4.92 → 0.00   | +4,027% → +55%  | +825% → +52%   |
| `held-threads-over` | −11% → −2% | +10.61 → +1.90 | +15% → +4%      | +12% → +1%     |
| `pool-wait`         | 0% → 0%    | +0.01 → +0.01  | −25% → 0%       | −1% → +17%     |

The two forms change two of those rows, against the table of the third prototype. `held-threads`
had +90% on the p50 and −29% on the p99. `pool-wait` had +10% on the p50 and +11% on the p99.

Fifteen tests of the suite fail on the prototype, and each of them holds a figure that moves:

- Five tests of `tests/event-simulation/limits.test.ts` hold the five rows above.
- Five tests of `tests/simulation/solver-parity.test.ts` hold the chain at 1.5×, 4× and 8×, and the two
  retried trees.
- Three tests of `tests/simulation/solver-relations.test.ts` hold item 24 of `MODEL.md` §8. They fail
  because each relation of item 24 now holds.
- One test of `tests/scenario/scenario-solve.test.ts` holds the p99 of the ingest starter at 2×. It goes
  from 84.4 ms to 84.5 ms.
- One test of `tests/simulation/solve.test.ts` holds a p99 of 19.40 ms, which goes to 19.46 ms.

### The loops of the prototype, and its widest pool

**The four loops of the prototype have the form that the lint accepts.** Each one keeps its sums
in one object, as the Erlang-B recursion on `main` does. The sums are in the same order, so no
figure of the sign-off harness moves, not in its last bit. The harness takes 8.1 s after the
change, where it took 7.8 s. A solve of the retried tree of 251 takes 787 ms, where it took
764 ms.

**A pool of more than 1,024 threads gets no wait for a thread below its limit.** `wide-pool.ts`
has the wait that this leaves out, as a share of the hold. The first figure of each cell is the
mean wait, and the second is the p99 of the wait:

| Threads | At 0.95 of the limit | At 0.98     | At 0.99     |
| ------- | -------------------- | ----------- | ----------- |
| 512     | 0.67%, 11%           | 5.3%, 39%   | 15%, 84%    |
| 1,025   | 0.13%, 3.7%          | 2.0%, 18%   | 6.4%, 41%   |
| 2,048   | 0.01%, 0.2%          | 0.64%, 8.0% | 2.7%, 19%   |
| 4,096   | 0.00%, 0.0%          | 0.16%, 3.1% | 0.99%, 9.1% |

At 0.9 of the limit, each figure of a pool above the cap is 0.00%. So the cap leaves out 0.13%
of the hold or less in the mean, at 0.95 of the limit and below it. Nearer to the limit, the
board is low for such a pool, and most in the p99. The figures step at the cap by the row of
1,025 threads, because a pool of 1,024 threads has the wait. The pools of the table have as many
servers as they need, and a pool with fewer servers is not measured.

### A served rate that falls on the prototype

The sweep goes up in steps of 0.25×. On `main`, 168 of those steps lower the served rate of a node
by more than 1%, and the largest fall is 9.1%. The prototype has the same 168 and 12 more, in
three edits. The prototype before the two forms had the same 12.

| Edit                                         | Step            | Node         | Served on the prototype   | On `main` after the step |
| -------------------------------------------- | --------------- | ------------ | ------------------------- | ------------------------ |
| `timeline.fan-out`, API at 8 times its fleet | 12.5× to 12.75× | Timeline API | 100,000 rps → 84,493 rps  | 100,909 rps              |
| `timeline.fan-out`, API at 16 times          | 18.5× to 18.75× | Timeline API | 148,000 rps → 134,627 rps | 150,000 rps              |
| `checkout.fan-out`, ledger at 16 times       | 17× to 17.25×   | edge         | 16,617 rps → 14,805 rps   | 16,617 rps               |

In the first edit, the API calls one store, and the store has a rate of 100,000 rps. On `main`,
the ceiling of the API sends the store 99,900 rps, which is the step of the store. On the
prototype, the ceiling is 8,192 threads ÷ (15.56 ms + 81.39 ms). The 81.39 ms is the wait of the
full queue of the store. At that ceiling the store gets 83,648 rps, and the board shows it
`healthy` at 84% of its rate. So the API waits for a queue that is not full, and it refuses 17%
of its requests at 12.75×.

Of the 54 solves of the sweep where a status changes, 46 are that store: `shedding` on `main`,
and `healthy` on the prototype. The cause is not traced. The second and the third edit are not
examined. The sign-off waits for the cause.

### The cause of the served rate that falls

Two of the three edits have one cause, and it was a defect of the prototype. The Redis cache and
the key-value store declare one server for each replica. `contendedShare` gives the share of a
request that is on that server, and it divides by the median service time. The prototype
multiplied the mean service time by that share. The two stores have a median of 1 ms and a mean
of 1.194 ms for their service time. With that product, the server of a replica served 41,866 rps,
and the store declares 50,000 rps for it.

The store of timelines has two replicas, so its pool had a limit of 83,731 rps, below its rate of
100,000 rps. Above its rate, a trial of the ceiling search read the store as full from 83,731 rps.
The search then put the ceiling of the API where the store gets that load.

The repair is in the prototype. `contendedShareOfMean` divides by the mean service time, and the
closed network takes it. The server then takes 20 µs for each request, which is what the schema
of the registry says. `contendedShare` does not change. A test in `tests/simulation/pool-wait.test.ts` holds
the first edit, and it fails on the share of the median.

| Check, against `main`                                              | Before the repair | With the repair           |
| ------------------------------------------------------------------ | ----------------- | ------------------------- |
| Node-rungs of the sign-off harness that change status              | 16                | 0                         |
| First breaks of the harness that move                              | 2                 | 1                         |
| Rounds of the harness                                              | 451               | 445                       |
| Solves of the sweep that differ                                    | 7,002             | 6,938                     |
| Solves of the sweep where a node changes status                    | 54                | 4                         |
| Steps of the sweep where a served rate falls only on the prototype | 12                | 6                         |
| Solves of the sweep that do not settle                             | 1                 | 1                         |
| Tests of the suite that fail                                       | 15                | 15, with the same figures |

The repair moves 68 solves of the sweep, and each is an edit of `timeline.fan-out`. In the
harness it moves `home-feed-fan-out-on-read` only. That audit design now has the statuses and the
first break of `main`. So its 16 status changes came from the defect.

The four status changes that stay are at the gateway of two edits of `checkout.fan-out`. `main`
shows `queueing` at two levels below the ceiling of the gateway, where the gateway serves each
request. The prototype shows `queueing` from the level where the ceiling binds.

The third edit has another cause, and it stays. From 17.2× to 17.5× the prototype settles on a
second state, at 7 of 121 levels in steps of 0.05×. `main` does not give that state. In it the
scaler of `orders` has one more replica. `orders` then serves 6,254 rps and not 5,926 rps, and
`edge` serves 14,805 rps and not 16,617 rps. No row of the event simulation tells which state is
correct.

The repair does not move the ceiling of the root of a retried tree. One node below the root gives
that move. On the prototype `n1` has a wait of 104 ms in its p99 in the tree of 51, and of 134 ms
in the tree of 251. The same component beside it has 0.1 ms, and `main` gives `n1` none. No row
of the event simulation has a retried tree.

### The second state comes from an early round of the pass

The third edit has its cause in item 30 of `MODEL.md` §8, which is on `main`. A solve that ends
`oscillating` solves once more, with a floor on each scaler that rose and then fell. The floor is
the most replicas of that scaler from its first rise.

In the third edit, the fleet of `orders` goes between 8 and 9 replicas for the full first pass.
The table gives its replicas in each round of that pass on the prototype.

| Level  | Replicas of `orders`, round by round            | Floor |
| ------ | ----------------------------------------------- | ----- |
| 17×    | 10, 7, 8, 9, 9, 9, 9, 8, 8, 9, and then 8 or 9  | 9     |
| 17.25× | 10, 7, 9, 10, 9, 8, 8, 9, 9, 9, and then 8 or 9 | 10    |

At 17.25×, round 4 has 10 replicas, one time. The rule reads that round as the step, and the
second pass keeps 10 replicas. That is the second state, and it occurs from 17.2× to 17.5×. On
`main` the first pass has 9 replicas at most at those levels, so `main` gives a floor of 9.

So the second state does not come from the limit of a pool. The early rounds of a pass are the
solve on its way to the step. A change to the solver changes those rounds, and the rule of
item 30 can then give a different floor.

A variant of the rule reads the floor from the last half of the first pass.
`docs/evidence/testbeds/model-trust/scale-floor-last-half.patch` holds it, and it applies to
`main` and to the prototype. `scaler-chain-sweep.ts` in that folder solves the chain of item 30
from 0.3× to 4× in steps of 0.001, at three timeouts.

| Check of the variant                                | `main`        | The prototype                      |
| --------------------------------------------------- | ------------- | ---------------------------------- |
| Solves of the sweep that move                       | 160 of 18,144 | 28 of 18,144                       |
| Largest move of a figure in those solves            | 0.37%         | 12% in 2 solves, 0.03% in the rest |
| Solves of the sweep where a status or outcome moves | 0             | 0                                  |
| Steps of the sweep where a served rate falls        | 169 to 169    | 175 to 169                         |
| Figures of the sign-off harness that move           | 0             | 0                                  |
| Values of the same-figures snapshot that differ     | 0             | not run                            |
| Output of `autoscale-step.ts`                       | the same      | not run                            |
| Solves of `scaler-chain-sweep.ts` that differ       | 0 of 11,103   | 0 of 11,103                        |
| Tests of the suite that fail                        | 0             | 15, which are the same 15          |

On `main` the 160 solves are four edits of `checkout.fan-out`, from 14.25×. In each of them the
p99 of the mailer is 220.8 ms, where it was 220.0 ms or 220.1 ms before. On the prototype, 2 of
the 28 solves are the second state, and they go back to the state of the levels around them. The
other 26 move the p99 of the mailer by 0.03%.

With the variant, each step where a served rate falls on the prototype is a step where it falls
on `main`. The product owner signed off the rule of item 30 on 2026-12-08. The variant changes
that rule, so it is not in the patch of the prototype. The product owner decides.

### The floor of the last half is on `main`

The product owner signed off the variant on 2026-12-08, and it landed that day. The floor of a
scaler is the most replicas that it has in the last half of the pass that oscillates. A scaler
that does not rise and fall in that half gets no floor.

On `main` the change is the mailer of `checkout.fan-out`, with the ledger at 2, 4, 8 or 16 times
its replicas. With the ledger at 4 replicas at 15×, the fleet of the mailer goes 18, 3, 5, 7, 8,
7, 7 and then stays on 6. Its load asks for 6. The floor of the first rounds gave it 7 or 8
replicas, and the count changed with the level. It now has 6 replicas in each of the 160 solves.
A test in `tests/simulation/solve.test.ts` holds that solve, and it fails on the rule as it landed.

`scale-floor-last-half.patch` stays beside the testbeds as the record of the change. The patches
of the prototype are diffs against `main` with the floor.

### A wait that falls on a node with no ceiling

Two kinds of node can have no ceiling, on `main` and on the prototype. One is a node whose rate
comes from its threads, which is Cold Storage or the Realtime Server. The other is a node in a
cycle of waits. `ceiling.ts` does not search for a ceiling on them.

The prototype gave such a node a wait for a thread below the limit of its pool, and no wait above
that limit. Above the limit, the full branch of the walk gives the wait, and that branch needs a
ceiling. So the latency of the node rose and then fell as traffic rose. The status rule of the
prototype reads the ceiling too, so the node was `healthy` where `main` shows `queueing`.

No starter has such a node, so the sweep and the harness did not show this. Two probes show it.
The first is Cold Storage with a measured pair of 2 s and 30 s, behind an App Server. The second
is a cycle of two App Servers, with a timeout of 400 ms on the call back to the first one. Each
solve of the two probes settles.

| Probe and level       | p50 on `main` | p50 on the prototype | Status on `main` | Status on the prototype |
| --------------------- | ------------- | -------------------- | ---------------- | ----------------------- |
| Cold Storage at 1.25× | 2,000 ms      | 2,005 ms             | `healthy`        | `healthy`               |
| Cold Storage at 1.5×  | 2,000 ms      | 2,234 ms             | `healthy`        | `healthy`               |
| Cold Storage at 1.75× | 2,000 ms      | 2,000 ms             | `queueing`       | `healthy`               |
| First server at 1.5×  | 424 ms        | 425 ms               | `healthy`        | `healthy`               |
| First server at 1.75× | 424 ms        | 461 ms               | `healthy`        | `healthy`               |
| First server at 2×    | 424 ms        | 424 ms               | `queueing`       | `healthy`               |

The repair is in the prototype. `canCeilingBind` in `design-index.ts` tells if a ceiling can
limit a node. A node that no ceiling can limit gets no wait for a thread. It also keeps the
status rule of `main`: it is `queueing` when the work that it holds reaches its threads.
`solve.ts` gives the answer to the node state, so the prototype now changes seven files of the
solver.

Four tests in `tests/simulation/pool-wait.test.ts` hold the two probes, and each one fails without its part
of the repair. With the repair, the two probes and a cycle with no timeout give the same lines
on `main` and on the prototype.

| Check, against the prototype before the repair | Result                             |
| ---------------------------------------------- | ---------------------------------- |
| Figures of the sign-off harness that move      | 0                                  |
| Solves of the sweep that differ                | 0 of 18,144                        |
| Tests of the suite that fail                   | 15, which are the same 15          |
| `wait-form.patch` on the new patch             | The prototype again, to 2.1 × 10⁻⁸ |

At the figures of the registry, the wait was small and it did not fall. Cold Storage at 89% of
its rate had a p50 of 190.3 s, and it has 186.9 s on `main` and with the repair. The Realtime
Server has 50,000 threads, which is above the cap of 1,024, so it had no such wait.

`ceiling.ts` keeps its own copy of the condition, in `hasThreadPool` and in its check of the
cycles. The landing pass makes it read `canCeilingBind`.

The share of the mean differs from the share of the median for three components. For the Redis
cache and the key-value store it is 0.0167 and not 0.0200. For Cold Storage it is 0.976 and
not 1. Cold Storage has no ceiling, so the prototype does not read its share for a wait.

### A derived rate divides by the median

This is on `main`, and the prototype does not change it. A rate that comes from the threads is
the threads divided by the median service time. The work that a node holds is its served rate
multiplied by the mean. So the threads of such a node fill below its rate.

In the first probe, the store has 64 threads, a median of 2 s and a mean of 3.94 s. Its rate is
32 rps, and 16.2 rps fill its threads. From 17.5 rps to 27.5 rps the store is `queueing` on
`main`, at 55% to 86% of its rate. Its p50 goes from 2,000 ms to 2,072 ms in that range.

At the pair of the registry, the threads of Cold Storage fill at 97.6% of its rate. It sheds
from 90%, so the status does not show for its own work. The Realtime Server has a p99 equal to
its p50, so its threads fill at its rate. The audits and `MODEL.md` §8 do not have this
observation. The product owner decides if a derived rate takes the mean.

### The root of a retried tree moves with a retry loop at a full pool

A trace of the two retried trees found no load that the prototype counts two times. The move has
one cause, and `main` cannot have it. `n1` is the first App Server below the root, and it has 512
threads. Each call of the root has a timeout of 200 ms and 3 attempts. In the tree of 51, the p99
of `n1` is 179 ms, and its pool has a limit near 9,000 rps.

On the prototype, a wait for a thread starts below that limit. With the wait, more calls go past
the timeout. The root then tries again, so `n1` gets more load, and the wait grows. On `main`, a
node below its limit has no wait for a thread, so the loop does not start.

| Figure                                  | Tree of 51, `main` | Prototype | Tree of 251, `main` | Prototype |
| --------------------------------------- | ------------------ | --------- | ------------------- | --------- |
| Last level where the root is `healthy`  | 1.77×              | 1.73×     | 1.39×               | 1.34×     |
| Rate that the root serves at that level | 8,927 rps          | 8,757 rps | 7,086 rps           | 6,869 rps |
| Rate that the root serves above it      | 8,957 rps          | 8,425 rps | 7,125 rps           | 5,883 rps |
| Attempts on the call to `n1`, above it  | 1.006              | 1.068     | 1.016               | 1.230     |
| p50 of `n1`, above it                   | 48.4 ms            | 102.9 ms  | 60.6 ms             | 142.4 ms  |

So three things differ. The first is the level where the tree stops being `healthy`, which is
0.04× and 0.05× lower on the prototype. The second is the rate above that level. On `main` the
root keeps the rate of its ceiling. On the prototype the root serves 3.8% and 14% less than at
its last `healthy` level, so a served rate falls as traffic rises. The third is in the tree of
251, where `n1` and `n2` are the same component with the same calls. Above the level, `n1` has
the wait and the retries, and `n2` has none.

That last state is a fixed point of the prototype. The pool of the root has 1,024 threads. With
the wait of `n1`, a request holds a thread of the root for 174 ms, so the root serves 5,883 rps.
That rate with 1.230 attempts fills `n1`, and it leaves `n2` at 82% of its limit.

No row of the event simulation has a call with retries into a pool at its limit. So no figure
tells which rate above the level is correct, or how far below `main` the level is.

### A retried call into a pool near its limit, in the event simulation

`retried-pool.ts` in `docs/evidence/testbeds/concurrency-ceiling/` has the shape of the root of a
retried tree and its first App Server, at one eighth of the threads. `front` calls `mid` with 3
attempts and a timeout of 57 ms, and `mid` calls `leaf`. `mid` has 64 threads and holds one for
26.1 ms, so its pool has a limit of 2,452 rps. The timeout is the p99 of `mid` in an empty pool.
`leaf` takes 12 ms each time, so the board and the event simulation give `mid` the same p50 and
the same p99 in an empty pool.

The table gives the rate that `front` answers, in rps. The event simulation ran five seeds of
300 s at each level, with open arrivals. A second run of each seed stops the work of `mid` for 2
seconds.

| Share of the limit | `main` | Prototype            | Event simulation     | After the stall |
| ------------------ | ------ | -------------------- | -------------------- | --------------- |
| 85%                | 2,084  | 2,084                | 2,083                | 0               |
| 90%                | 2,207  | 2,207                | 967, from 0 to 2,207 | 0               |
| 94%                | 2,305  | 2,305                | 0                    | 0               |
| 97%                | 2,378  | 651, `oscillating`   | 0                    | 0               |
| 100%               | 2,432  | 1,201, `oscillating` | 0                    | 0               |
| 103% to 115%       | 2,432  | 2,434, `oscillating` | 0                    | 0               |

**The healthy state ends below the limit, with no stall.** In the storm, each call uses its 3
attempts and `front` answers nothing. That is the second steady state of T7, and here the
traffic alone starts it. The next table gives the second where each of the five seeds leaves the
healthy state. A dash is a seed that stays healthy to the end of the run.

| Share of the limit | Seed 1 | Seed 2 | Seed 3 | Seed 4 | Seed 5 |
| ------------------ | ------ | ------ | ------ | ------ | ------ |
| 86%                | —      | —      | —      | —      | —      |
| 88%                | —      | 200    | —      | —      | —      |
| 90%                | 20     | 130    | 255    | 85     | —      |
| 92%                | 95     | 35     | 15     | 40     | 75     |

**Below that level, the prototype is the nearer of the two.** At 85%, `mid` has a p50 of 24.3 ms
and a p99 of 57.3 ms in the event simulation. The prototype gives 24.3 ms and 57.4 ms for the two
figures, and `main` gives 24.0 ms and 57.1 ms for them. The next section has the same chain with
1 attempt, where no storm hides the wait.

**`main` keeps a state that the event simulation does not have.** `main` is `healthy` up to 99%
of the limit. From 100%, `front` is `queueing` and answers 2,432 rps, and `mid` is `healthy`.
`MODEL.md` §1.7 chose that state. A node gets the load that its callers send under their own
ceilings, which takes the fixed point without the storm.

The ceiling of `front` is `threads ÷ (meanHold + poolWait)`, with a pool wait of 38.7 ms on the
call to `mid`. The call keeps a p50 of 24.4 ms and a timeout rate of 1.1%. So the wait that
holds `front` back is not in the wait of the call, and the timeout does not fire on it. With
that wait, the p50 of the call is 63 ms and the timeout is 57 ms, so most calls go past it. The
headroom panel does report the storm: this chain recovers from one up to 37% of the limit.

**The prototype has no steady state near the limit.** From 95% to 101%, each solve ends
`oscillating` after 64 rounds. Its figures are those of its last round.

On the prototype the wait for a thread of `mid` is in the wait of the call. Near the limit the
wait grows, the timeout fires, and the retries add load. At the limit the ceiling of `front`
holds the load back, as on `main`. The wait of the call then drops to its value in an empty pool.

So the load map jumps down across the diagonal. At 95%, a load of 2,481 rps on `mid` gives
5,623 rps in the next round, and a load of 2,492 rps gives 2,356 rps. The storm is a fixed point
of the map at 6,988 rps, and the solve does not reach it. From 102% the solve ends `oscillating`
too, with 2,434 rps where `main` has 2,432 rps.

The retried trees settle because the pool of the root fills first. In the tree of 51, the first
App Server then gets 9,000 rps, and its p50 is 102.9 ms there. At the last `healthy` level it
gets 8,835 rps, and its p50 is 58.1 ms at that level. So the state of the tree is on the steep
part of the wait.

### The same chain with 1 attempt, and with a retry budget

The first table gives the rate that `front` answers with 1 attempt, in rps, and the p50 and the
p99 of `mid`.

| Share of the limit | `main`                  | Prototype               | Event simulation        |
| ------------------ | ----------------------- | ----------------------- | ----------------------- |
| 90%                | 2,184, 24.0 and 57.2 ms | 2,182, 24.7 and 58.0 ms | 2,180, 24.8 and 57.9 ms |
| 97%                | 2,353, 24.1 and 57.5 ms | 2,326, 28.1 and 63.6 ms | 2,285, 29.5 and 70.4 ms |
| 103%               | 0, 232 and 265 ms       | 0, 230 and 263 ms       | 0, 227 and 261 ms       |
| 115%               | 0, 232 and 265 ms       | 0, 230 and 263 ms       | 0, 231 and 265 ms       |

With 1 attempt the three agree on each side of the limit, and the prototype is the nearer board
below it. The chain comes back after the stall at 90% and at 97%. Above the limit the queue of
`mid` is full. Its wait is 4 times the timeout, so each call goes past the timeout and `front`
answers nothing. At 103% the threads of `front` do not fill, so `front` gets no ceiling.

So on `main` the same chain answers 2,432 rps with 3 attempts and nothing with 1 attempt. In the
event simulation it answers nothing with 3 attempts or with 1.

The second table gives the rate that `front` answers with 3 attempts and a retry budget of 0.1.

| Share of the limit | `main` | Prototype          | Event simulation           | After the stall            |
| ------------------ | ------ | ------------------ | -------------------------- | -------------------------- |
| 90%                | 2,207  | 2,207              | 2,099, from 1,978 to 2,207 | 2,058, from 1,831 to 2,212 |
| 97%                | 2,378  | 300, `oscillating` | 0                          | 0                          |
| 103%               | 0      | 0                  | 0                          | 0                          |
| 115%               | 0      | 0                  | 0                          | 0                          |

The budget holds the retries to one tenth of the first attempts, so `mid` gets 1.1 times the rate
at most. At 97% that is above its limit. Its queue then fills, each call goes past the timeout,
and `front` answers nothing. At 90% that is 99% of the limit, and a part of the seeds stays in a
state with fewer answers. The prototype ends `oscillating` from 95% to 99% with the budget too.

### What the chain says about the sign-off

- The level where the root of a retried tree stops being `healthy` moves on the prototype in the
  direction of the event simulation. In the chain the event simulation leaves the healthy state
  from 88% of the limit, the prototype from 95%, and `main` at the limit.
- The cause of the largest error is one for the three policies. The timeout is shorter than the
  wait of the full queue of `mid`. So above the limit of the pool, the event simulation answers
  nothing. `main` gives that answer with 1 attempt and with a budget, and not with 3 attempts.
- The prototype cannot land with solves that end `oscillating` where `main` settles. The
  one-edit sweep did not find them. There the prototype and `main` each settle on 18,143 of the
  18,144 solves.
- The figures hold for one chain with a pool of 64 threads, open arrivals and no backoff. A
  wider pool has less noise, so its healthy state probably ends nearer to its limit. No run
  measures that.

The product owner decides what the board reports above the level where the healthy state ends.
The next section has the decision. One answer is the state without the storm, which §1.7 chose.
Then the wait for a thread cannot fire the timeout of a call, and the level stays at the limit.
The other answer is the storm, as the event simulation gives. Then a ceiling cannot hold a
caller back with a wait that is longer than the timeout of its call.

### What the product owner decided on 2026-12-09

- **The board reports the storm above the level where the healthy state ends.** A ceiling does
  not hold a caller back with a wait that is longer than the timeout of its call. That reverses
  a choice of `MODEL.md` §1.7 for such a call. The repair is a prototype first, on the prototype
  of the pool limit. The sweep, the harness and the chain come before a sign-off.
- **`MODEL.md` §8 has the finding now**, as item 33.
- **A derived rate takes the mean.** The change comes after the prototype lands, as a number
  move with a sign-off of its own. Item 34 of §8 records the observation now.
- **The cap of 1,024 threads stays.** `MODEL.md` gets the bound when the prototype lands.
- **The retried chain gets a row in the error table after the repair.** Below the limit the
  result of a seed is not stable, so the row is above it.

### The wait of a full queue at a pool with no ceiling

The repair of the storm has two parts. The first is `full-pool-wait.patch` in
`docs/evidence/testbeds/concurrency-ceiling/`, and it applies on the prototype. It changes
`walk.ts`, and one line of `ceiling.ts`.

On the prototype, a pool below its limit has a wait for a thread. Where the arrivals reach the
limit, the full branch of the walk gives the wait, and that branch needs a ceiling. So a node at
its limit with no ceiling had no wait. With the patch, such a node has the wait of its full
queue. That wait is the depth of the queue divided by the limit of the pool. A state that the
ceiling search tries keeps the answer of the prototype, because the search examines that node
next.

The table gives the rate that `front` answers in `retried-pool.ts`, in rps.

| Policy and share of the limit | `main` | Prototype            | With the patch | Event simulation |
| ----------------------------- | ------ | -------------------- | -------------- | ---------------- |
| 3 attempts, 94%               | 2,305  | 2,305                | 2,305          | 0                |
| 3 attempts, 97%               | 2,378  | 651, `oscillating`   | 0              | 0                |
| 3 attempts, 103%              | 2,432  | 2,434, `oscillating` | 0              | 0                |
| Budget of 0.1, 97%            | 2,378  | 300, `oscillating`   | 0              | 0                |
| 1 attempt, 97%                | 2,353  | 2,326                | 2,326          | 2,285            |
| 1 attempt, 103%               | 0      | 0                    | 0              | 0                |

With the patch, the board gives the storm from 95% of the limit, with 3 attempts and with the
budget. The event simulation gives it from 94%, and from 88% in a part of the seeds. Each of the
41 levels from 80% to 120% settles for the three policies, in 15 rounds at most. The lines with
1 attempt do not change.

The next table gives the instruments, against the prototype with no patch.

| Check                                                | Result                       |
| ---------------------------------------------------- | ---------------------------- |
| Solves of the one-edit sweep that differ             | 4 of 18,144, in the p99 only |
| Largest move of a p99 in those 4 solves              | 3.3%                         |
| Solves of the sweep that do not settle               | 1, which is the same one     |
| Served rates of the sweep that fall as traffic rises | 169, before and after        |
| Largest move of a figure in the sign-off harness     | 0.0099%                      |
| Designs of the harness where the first break moves   | 0                            |
| Rounds of the 108 solves of the harness              | 449, and 445 before          |
| Levels of `starter-levels.ts` that do not settle     | 0 of 14,400                  |
| Solves of `scaler-chain-sweep.ts` that differ        | 0 of 11,103                  |
| Tests of the suite that fail                         | 16, which are the same 16    |

The 4 solves are the gateway of two edits of `checkout.fan-out`, at the two levels below its
ceiling. There the patch gives the gateway the wait of its full queue. The status rule of the
prototype shows `healthy` there, because no ceiling binds, and `main` shows `queueing`. So the
wait and the status of the gateway do not agree at those levels.

The patch does not change a node at its rate. With the word `rate`, `retried-pool.ts` gives the
same lines on the prototype and with the patch.

### A retried call into a node at its rate

`retried-pool.ts` takes a third word. With `rate`, `mid` has 512 threads, so its rate of 3,000
rps fills before its pool. The table gives the rate that `front` answers, in rps. The event
simulation ran five seeds of 300 s at each level.

| Policy and share of the rate | `main` | Prototype | Event simulation   |
| ---------------------------- | ------ | --------- | ------------------ |
| 3 attempts, 86%              | 2,580  | 2,580     | 2,580              |
| 3 attempts, 90%              | 2,700  | 2,700     | 232, from 0 to 788 |
| 3 attempts, 93%              | 2,743  | 2,733     | 0                  |
| 3 attempts, 96%              | 2,743  | 2,733     | 0                  |
| 3 attempts, 103%             | 0      | 0         | 0                  |
| Budget of 0.1, 93%           | 2,743  | 2,733     | 2,121              |
| Budget of 0.1, 96%           | 2,743  | 2,733     | 2,122              |
| 1 attempt, 93%               | 2,723  | 2,720     | 2,753              |
| 1 attempt, 96%               | 2,743  | 2,733     | 2,802              |
| 1 attempt, 103%              | 2,743  | 2,733     | 2,300              |

With 3 attempts, the event simulation is in the storm from 93% of the rate. After a stall of
`mid` for 2 seconds, it is in the storm at 86% too. `main` and the prototype keep a state
without the storm up to 99%, and they give the storm from 100%. With the budget, the two boards
answer 29% more than the event simulation. With 1 attempt, they answer 1% to 2.5% less below
the rate, and 19% more at 103%.

So the defect of item 33 of `MODEL.md` §8 has a second form, and `main` has it too. The first
patch does not repair it, because `mid` is at its rate and not at the limit of its pool.

The second part of the repair is for this form. A ceiling on a step holds a caller back, and the
wait that holds it is in the hold of the caller. The repair puts that wait on each call with a
timeout from the caller to the node at the step. Then the timeout can fire on it. Two patches do
this, and neither is ready. Each one applies on the prototype, and it has the change of the
first patch in it.

The table gives the rate that the entry answers, in rps. `retried-store.ts` is the chain of the
next section.

| Figure                                 | `step-wait-carried.patch`  | `step-wait-in-round.patch` | Event simulation |
| -------------------------------------- | -------------------------- | -------------------------- | ---------------- |
| Source of the wait                     | The round before           | A search in the same round |                  |
| 3 attempts at 93% of the rate          | 0                          | 878                        | 0                |
| Budget of 0.1 at 93% of the rate       | 1,984                      | 1,925                      | 2,121            |
| 1 attempt at 103% of the rate          | 2,040                      | 1,973                      | 2,300            |
| `retried-store.ts` at 3,900 rps        | `oscillating`              | 1,997                      | 3,416            |
| `retried-store.ts` at 4,200 rps        | `oscillating`              | 0                          | 3,444            |
| Solves of the scaler chain not settled | 96, and 5 on the prototype | Not run                    |                  |

The first patch takes the wait from the round before, so the wait is one round behind the count
of the attempts. `retried-store.ts` then does not settle from 3,650 rps. In
`scaler-chain-sweep.ts`, 91 more solves do not settle, and each one has a timeout of 60 ms.

The second patch finds the wait in the round. That wait is the least one where the pool of the
caller lets through no more than the step serves. Each solve of `retried-store.ts` then settles,
and the figures are wrong.

Two causes are known. The first is the shed threshold of the board, which the next section
shows. The second is that the two rates fall together as the wait grows. At waits of 38, 44 and
50 ms, the pool lets through 3,842, 3,416 and 3,024 rps. The step serves 3,292, 2,924 and 2,394
rps at those waits. So a small error in one rate moves the answer far.

### A store at its rate that its callers cannot keep full

`retried-store.ts` in `docs/evidence/testbeds/concurrency-ceiling/` is a chain with a fixed
fleet. Two App Servers call one SQL store, with a timeout of 60 ms and 3 attempts. The store
serves 4,000 rps, and the board sheds above 3,600 rps.

The event simulation ran three seeds of 300 s at each level. One run starts empty. A second run
of each seed stops the work of the store for 2 seconds, from second 100. The table reads the two
runs from second 200. It gives the mean of the seeds in rps, with the least and the most.

| Level     | Answered, from empty       | Offered to the store | Answered, after the stall  | Offered to the store |
| --------- | -------------------------- | -------------------- | -------------------------- | -------------------- |
| 3,700 rps | 3,694                      | 3,699                | 3,368, from 3,288 to 3,448 | 3,991                |
| 3,800 rps | 3,796                      | 3,802                | 3,385, from 3,313 to 3,460 | 3,986                |
| 3,900 rps | 3,416, from 3,392 to 3,454 | 3,986                | 3,345, from 3,242 to 3,398 | 3,983                |
| 4,000 rps | 3,118, from 2,691 to 3,387 | 3,986                | 3,267, from 2,950 to 3,462 | 3,987                |
| 4,200 rps | 3,444, from 3,435 to 3,456 | 3,986                | 3,277, from 3,020 to 3,440 | 3,983                |

**This chain has no storm above its healthy level.** The store stays at its rate. A part of the
calls goes past the timeout, and the App Servers answer the rates of the table. With each
attempt at its timeout, a request would hold a thread of an App Server for 194 ms in a storm.
The 256 threads would then send 3,957 attempts each second, which is 1% below the rate of the
store. So the callers cannot keep the store full, and the storm does not hold.

**That state is a second steady state below 3,900 rps.** After the stall, the chain keeps it at
3,700 rps and at 3,800 rps. A run from an empty start stays healthy at those two levels.

**The board gives that state already.** `main`, the prototype and the first patch give the same
lines from 3,650 rps. The App Servers are `queueing` and they answer 3,592 rps, with 3,996 rps
offered to the store. That answer is 4% to 15% above the event simulation. The p50 of the store
is 6.9 ms on the board and 51.6 ms in the event simulation. The store of the board refuses each
request above its shed threshold immediately, and the store of the event simulation has no shed
threshold.

At 3,600 rps, the solve ends `unfinished` on `main` and on the prototype. That level is the shed
threshold of the store. On the prototype, the solve settles in 2 rounds at 3,590 rps, and in 27
rounds at 3,610 rps.

### The floor of a fleet that follows its caller

`pnpm test` fails 16 tests on the prototype. The landing pass updates 15 of them. The other one
came with the floor of the last half, and it is
`gives no floor to a fleet that rose and fell only on the way to the step`. Its design is
`checkout.fan-out` with the ledger at 4 replicas, at 15×. `main` gives the mailer 6 replicas
there, and the prototype gives it 7.

The cause is in the floor rule, and not in the wait for a thread. On the prototype, the pass
that oscillates has a cycle of 8 rounds. The fleet of `orders` goes between 8 and 9 in it. The
load of the mailer follows that fleet, across the step of the mailer at 2,100 rps. So the
mailer rises and falls in the last half too, and the rule gives it a floor of 7. With `orders`
at 9 replicas in the design, the solve settles in 9 rounds and the mailer has 6 replicas.

The one-edit sweep does not record the replicas, so it did not show the floor. A copy of the
sweep that records them finds 160 such solves of 18,144. They are `checkout.fan-out` with 2, 4,
8 or 16 times the ledger, from 14.25×. In each one the mailer has 1 replica more than its load
asks for. On `main`, only `orders` has a floor in those solves.

`floor-callers-first.patch` is a repair, and it applies on the prototype with the first patch.
Where two fleets or more rose and fell, a first pass gives a floor only to the first callers.
Those are the fleets that no other such fleet sends load to. If that pass does not settle, the
pass with each floor follows, which is the rule of today.

| Check, against the prototype with the first patch | Result                                  |
| ------------------------------------------------- | --------------------------------------- |
| Solves of the sweep where a fleet differs         | 160, each one the mailer at 6 and not 7 |
| Largest move of a figure in those solves          | 0.33%, on the mailer                    |
| Solves of the sweep where a status moves          | 0                                       |
| Solves of the sweep that do not settle            | 1, which is the same one                |
| Rounds of the sweep                               | 98,660, before and after                |
| Node-rungs of the sign-off harness that move      | 0                                       |
| Solves of `scaler-chain-sweep.ts` that differ     | 0 of 11,103                             |
| Tests of the suite that fail                      | 15, which the landing pass updates      |

The patch applies on `main` too, and it moves no figure there. On `main` with the patch, 0 of
the 18,144 solves of the sweep differ, and 0 of the 11,103 solves of `scaler-chain-sweep.ts`
differ. No node-rung of the harness moves, and each test of the suite passes.

### The status of a pool at its limit with no ceiling

`full-pool-status.patch` makes the status agree with the wait of the first patch. The walk
records each node that reads the wait of its full queue, and the status rule shows `queueing`
for such a node. The patch applies on the prototype with the first patch, with
`floor-callers-first.patch` or with none.

| Check, against the prototype with the two other patches                 | Result                             |
| ----------------------------------------------------------------------- | ---------------------------------- |
| Solves of the sweep where a figure moves                                | 0 of 18,144                        |
| Node-levels of the sweep where a status moves                           | 4, from `healthy` to `queueing`    |
| Node-levels of the sweep with a status that is not the status of `main` | 0, and 4 before                    |
| Node-rungs of the sign-off harness that move                            | 0                                  |
| Solves of `scaler-chain-sweep.ts` that differ                           | 0 of 11,103                        |
| Levels of `starter-levels.ts` that do not settle                        | 0 of 14,400                        |
| Lines of `retried-pool.ts` that differ, for the three policies          | 0                                  |
| Tests of the suite that fail                                            | 15, which the landing pass updates |

So the candidate for the sign-off is the prototype with three patches. They are
`full-pool-wait.patch`, `floor-callers-first.patch` and `full-pool-status.patch`.

### A limit of the pool below the rate of the node

The prototype gives the pool of a node a whole number of servers. The number is the rate of the
node times the mean of its own work, and the prototype rounds it. A node with 1.37 servers then
has a pool of 1 server. The limit of that pool is 73% of the rate that the node states.

`low-rate-gateway.ts` shows the defect. A gateway calls an App Server. The mean of its own work
is 6.9 ms, and its 4,096 threads never fill. So only its rate limits it.

| Rate of the gateway | Servers | Limit of the pool on the candidate | Status on the candidate      | p50 there |
| ------------------- | ------- | ---------------------------------- | ---------------------------- | --------- |
| 100 rps             | 0.69    | 146 rps                            | `healthy` to 95% of the rate |           |
| 200 rps             | 1.37    | 146 rps                            | `queueing` from 75%          | 2,470 ms  |
| 350 rps             | 2.40    | 292 rps                            | `queueing` from 90%          | 1,261 ms  |
| 500 rps             | 3.43    | 437 rps                            | `queueing` from 90%          | 846 ms    |
| 1,000 rps           | 6.86    | 1,020 rps                          | `healthy` to 95% of the rate |           |

The probe has eight levels, from 30% to 95% of the rate. `main` is `healthy` at each level. Its
p50 of 36 ms at 75% of a rate of 200 rps shows no queue. The rounding came with
`closed-network-prototype.patch`, so the prototype has the defect with each of its patches.

No check of the prototype showed it. At its own rate, a component of the registry has 20 servers
or more, or it states 1 server. The rounding then moves a limit by 1.2% at most. A rate that a
user sets from a measurement can give a node 1 to 4 servers, and the defect is large there.

`fractional-servers.patch` gives the pool the servers of the node with no rounding. With threads
to spare, the limit of the pool is then the rate of the node. The patch applies on the prototype
with the three other patches. It adds a test of the gateway at four rates, and that test fails
at three of them with no patch.

| Check, against the prototype with the three other patches                | Result                             |
| ------------------------------------------------------------------------ | ---------------------------------- |
| Lines of `low-rate-gateway.ts` that differ from `main`                   | 0 of 40, and 8 before              |
| Figures of the sweep that move by more than 1%                           | 0 of 374,376                       |
| The largest move of a figure of the sweep                                | 0.83%, in a p99                    |
| Node-levels of the sweep where a status moves                            | 0                                  |
| Solves of the sweep that do not settle                                   | 1, the same solve                  |
| Served rates of the sweep that fall by more than 1% as the traffic rises | 168, the same                      |
| Levels of `starter-levels.ts` that do not settle                         | 0 of 14,400                        |
| Level where `retried-pool.ts` leaves the healthy state, with 3 attempts  | 95% of the limit, the same         |
| Board rows of the error table with the figures of `main`                 | 30 of 39, and 21 before            |
| The largest move of a figure of those rows                               | 1.0%, in the p50 of `control-2700` |
| Tests of the suite that fail                                             | 12, and 15 before                  |

The sweep has the offered rate, the served rate and the p99 of each node. Three of the 15 tests
failed only because of the rounding. They are a test of the `ingest` starter, a test of a node
that sheds, and the chain of the parity test at 1.5×. Each one holds a figure of `main`, and the
patch gives that figure again.

The event simulation rounds the servers in the same way. Its gateway serves 146 rps at a rate of
200 rps, and it measures a queue from 73% of that rate. So it cannot check a node that has a few
servers and a part of one. In the 31 designs of the error table, the rounding moves the rate of
a service by 0.9% at most.

So the candidate for the sign-off is the prototype with four patches. The fourth is
`fractional-servers.patch`.

### What the product owner decided on the candidate and its instruments

The product owner decided four things on 2026-12-09, after the section above.

- **The candidate lands after a row with a short queue.** The row is a caller in front of a store
  with little room, above the rate of the store. The next section has it.
- **The event simulation keeps a whole number of servers.** A new design with few servers takes a
  rate that gives it 1, 2 or 4 servers.
- **Four additions to the instruments.** The one-edit sweep gets the edits "rate ÷10" and "queue
  32", and its dump gets the replicas of each fleet. The error table gets two rows: a fleet whose
  threads equal its servers, and a node with 1 to 4 servers. The retried tree gets a testbed in
  the event simulation.
- **"Max depth" becomes a setting after the prototype lands.** It comes before the work on a
  retried call into a node at its rate.

### A caller of a full store with little room

`short-queue-store.ts` is the probe for that row. `a` is an App Server, and it calls `b`. `b` has
4 servers at a mean of 30 ms and no queue. Its threads above the servers are the places where a
request waits for a server. The room of `b` is less than the threads of `a`, so `b` fills first
and `a` has threads to spare.

Each cell has four figures, at `a`: the event simulation, `main`, the candidate, and the
candidate with the patch of this section. The event simulation is the mean of five seeds of
900 s. `b` has 32 places above its servers.

| Share of the rate of `b` | Errors, in percent        | p50, in ms              | p99, in ms              |
| ------------------------ | ------------------------- | ----------------------- | ----------------------- |
| 75%                      | 0.0 / 0.0 / 0.0 / 0.0     | 49 / 38 / 51 / 51       | 144 / 139 / 186 / 186   |
| 90%                      | 0.1 / 0.0 / 0.3 / 0.3     | 70 / 38 / 82 / 82       | 245 / 139 / 300 / 300   |
| 100%                     | 1.9 / 0.0 / 2.8 / 2.8     | 155 / 278 / 518 / 278   | 319 / 379 / 619 / 379   |
| 120%                     | 16.6 / 16.7 / 16.7 / 16.7 | 258 / 278 / 518 / 278   | 355 / 379 / 619 / 379   |
| 150%                     | 33.3 / 33.3 / 33.3 / 33.3 | 270 / 278 / 518 / 278   | 364 / 379 / 619 / 379   |
| 200%                     | 50.0 / 50.0 / 50.0 / 50.0 | 275 / 278 / 2,595 / 278 | 367 / 379 / 2,695 / 379 |

The same store with 4 places gives the same result at a smaller size. From the rate of `b`, the
p50 is 52 to 65 ms in the event simulation. It is 68 ms on `main` and 98 ms on the candidate.

- **From the rate of the store, the candidate gave two times the wait.** A full node with little
  room counted its threads above the servers two times. They were places that drain, and they
  were the wait for a thread too. `main` counts them one time.
- **At 200%, the candidate filled the threads of the caller.** The hold of `a` was two times too
  long on the board, so its pool came to its limit. In the event simulation `a` has threads to
  spare.
- **Below the rate, the candidate is nearer than `main`.** With 4 places, the event simulation
  refuses 3.1% at 75% and 7.3% at 90%. `main` refuses nothing there, and the candidate refuses
  4.6% and 9.7%. With 32 places at 90%, the p99 of `main` is 43% low, and the p99 of the
  candidate is 22% high.
- **At the rate of the store, the two boards give a full room.** The event simulation has a p50
  of 155 ms there, because its room is half full.

`short-room-full-wait.patch` repairs the wait. At a full node, only the queue drains, and the
wait for a thread counts the threads. Below a full node, each place above the servers stays in
the cap of the wait, which item 25 of `MODEL.md` §8 needs. The patch applies on the prototype with
the four other patches. It adds two tests, and each test fails with no patch.

`full-target.ts`, the testbed of item 26, shows the same defect. At 225 rps the caller refuses
2.0% at its own door on `main`, 11.2% on the candidate, and 2.0% with the patch. The event
simulation refuses nothing there. The checks of the candidate did not run that testbed.

| Check, against the prototype with the four other patches       | Result                    |
| -------------------------------------------------------------- | ------------------------- |
| Solves of the sweep where a figure moves                       | 0 of 18,144               |
| Levels of `starter-levels.ts` that do not settle               | 0 of 14,400               |
| Board figures of the error table that move                     | 0                         |
| Lines of `retried-pool.ts` that differ, for the three policies | 0                         |
| Lines of `low-rate-gateway.ts` that differ from `main`         | 0 of 40                   |
| Tests of the suite that fail                                   | 12, the same tests        |
| p50 and p99 of the new row `short-queue-over`                  | +3% and +5%, as on `main` |

No design of those checks has a full node with little room, so only the probe and the new row
show the patch. `short-queue-over` is the probe at 150% with 32 places, and `MODEL.md` §9.2 has
its row. Without the patch, the candidate gives +92% and +71% on that row.

So the candidate for the sign-off is the prototype with five patches. The fifth is
`short-room-full-wait.patch`. Item 26 stays on `main` and on the candidate: in `full-target.ts`
the two boards give a p50 of 576 ms where the event simulation has 268 ms.

### The one-edit sweep with two more edits

`one-edit-sweep.ts` has two more edits, and its dump has the replicas of each node. One edit
gives a node a tenth of its rate, where its component has a setting for the rate. The other
gives a node a queue of 32 places, where its queue is longer. No component has a setting for the
queue, so that design takes a copy of the component. `compare` pairs the solves by design and by
level.

The sweep now has 245 designs and 23,520 solves. They are the 189 older designs, 28 designs with
a tenth of a rate, and 28 designs with a short queue. On the older designs, the dump of the
candidate has the figures of its dump before the change.

| Figure                                                               | `main` | Candidate |
| -------------------------------------------------------------------- | ------ | --------- |
| Solves that do not settle                                            | 49     | The same  |
| Of them, in the two new edits                                        | 48     | The same  |
| Steps where a served rate falls by more than 1% as the traffic rises | 202    | The same  |
| Node-levels where the status differs from `main`                     | —      | 106       |
| Node-levels where the replicas differ from `main`                    | —      | 86        |

- **48 solves of the new edits do not settle, on `main` and on the candidate.** They are in
  `feed.read-path`. With `feed` at a tenth of its rate, 25 levels from 18× end `oscillating`.
  With `authors` at a tenth of its rate, 23 levels from 18.5× do. In each one, `cdn` and `edge`
  are at the limit of their pools. The cause is not known.
- **On `main`, a CDN at the limit of its pool reads `healthy`.** Take `feed.read-path` with
  `posts` at a tenth of its rate, at 15.75×. `cdn` serves 27,326 of 59,850 rps, and its status
  is `healthy`. The candidate reads `queueing`, with the same figures. The 106 node-levels are
  68 in that design from 7.25×, and 38 with `authors` at a tenth of its rate. The cause on
  `main` is not traced.
- **The replicas differ at one step of a scaler.** With `orders` at 16 times its replicas, the
  mailer gets 5,600.03 rps on `main` and 5,580.26 rps on the candidate, from 13.5×. Its scaler
  steps at 5,600 rps, so it has 17 replicas on `main` and 16 on the candidate.
- **No served rate falls only on the candidate.** The two new edits have 34 of the 202 steps.

`thread-sweep.ts`, `held-threads.ts`, `narrow-pool.ts` and `short-queue.ts` print the refused
share of the board against the event simulation, in 84 rows. With the five patches, the
candidate is nearer than `main` in 53 rows and the same in 20. It is further in 11 rows, by 0.3
points at most. In each of those rows a node with little room refuses 1.3% or less.

`full-target.ts` has the figures of `main` on the candidate. Near the limit of a pool the p99
of the candidate is high, which the section on the cap has. In `pool-wait.ts` at 95% of the
threads, the event simulation has 179 ms. `main` has 139 ms, and the candidate has 301 ms.

### Two more rows of the error table

`MODEL.md` §9.2 has the two rows that the product owner approved. Each one passed a check
before it went in: the spread of its four figures over five seeds, and the time of one run.

| Row                 | Design                                                  | Run      | Time of one run |
| ------------------- | ------------------------------------------------------- | -------- | --------------- |
| `narrow-pool-fleet` | 4 replicas, each with 4 servers and 4 threads, at 75%   | 900 s    | 0.6 s           |
| `one-server`        | 1 server and 128 threads, at 75%, at a rate of 33.3 rps | 28,800 s | 1.1 s           |

| Row, and the board    | Answered | Errors | p50      | p99     | Largest spread over five seeds        |
| --------------------- | -------- | ------ | -------- | ------- | ------------------------------------- |
| Fleet, `main`         | −5%      | +4.58  | +20,055% | +5,681% | 68 points on the p50, 55 on the p99   |
| Fleet, candidate      | 0%       | 0.00   | +45%     | +49%    | 0.5 points on the p50, 1.4 on the p99 |
| One server, `main`    | 0%       | 0.00   | +55%     | −1%     | 0.6 points on the p50, 3.9 on the p99 |
| One server, candidate | 0%       | 0.00   | +55%     | −1%     | The same                              |

- **The fleet has the defect of item 24 on `main`.** The board reads 4 queues, and each one
  refuses 4.6%, as `narrow-pool` does. On the candidate the board refuses nothing.
- **The candidate is 45% high on the fleet, and most of that is a choice.** The event simulation
  shares one queue between the replicas. The board gives each replica a queue, which `MODEL.md`
  §2.2 chooses. With one replica, the candidate is 11% high. At 90% of the rate, the p50 of the
  candidate on the fleet is 134% high.
- **The spread of the fleet on `main` is larger than the tolerance.** The rows `narrow-pool` and
  `held-threads` have the same property. The test runs one seed, so it holds.
- **One server needs a long run.** In a run of 1 hour, its p99 changes by 18% from seed to seed.
  In 4 hours it changes by 8%, and in 8 hours by 3.9%.
- **The board is 55% high on the p50 of one server.** It takes the spread of an exponential
  service time for a figure that is not measured, which `MODEL.md` §2.1 chooses. The two boards
  agree there, because the node has threads to spare. With 2 servers at 75%, the p50 is 31% high.

### The retried tree in the event simulation

`retried-tree.ts` in `docs/evidence/testbeds/concurrency-ceiling/` is the retried bench tree of
13 nodes, at one eighth of the threads. Each call has a timeout of 200 ms and 3 attempts, and the
calls of a node go in parallel. No node fails by itself. `n1` and `n2` are the same App Server
with 64 threads, and their pools fill first. In the event simulation `n1` holds a thread for
32.8 ms at a quiet load, so its pool has a limit of 1,953 rps.

The table gives the rate that the root answers, in rps. The event simulation ran five seeds of
300 s at each level. A second run of each seed stops the work of `n1` for 2 seconds.

| Share of the limit | `main` | Candidate  | Event simulation | After the stall |
| ------------------ | ------ | ---------- | ---------------- | --------------- |
| 85%                | 1,660  | 1,660      | 1,661            | 0               |
| 90%                | 1,758  | 1,758      | 1,758            | 0               |
| 95%                | 1,855  | 1,855      | 1,853            | 0               |
| 100%               | 1,953  | 1,953      | 0                | 0               |
| 105%               | 2,050  | 2,050      | 0                | 0               |
| 110% to 116%       | All    | 0, a storm | Not run          | Not run         |
| 117% to 120%       | 2,267  | 0, a storm | Not run          | Not run         |

- **The event simulation leaves the healthy state between 95% and 100% of the limit.** At 100%,
  each call uses its 3 attempts and the root answers nothing, with no stall. Each seed of the
  five gives the same result. In the chain of `retried-pool.ts`, the healthy state ended from 88%.
- **The candidate reports the storm from 110%, and `main` does not report it.** `main` keeps the
  root `queueing` at 2,267 rps from 117%. The product owner decided on 2026-12-09 that the board
  reports the storm, so the candidate goes in that direction. The candidate with three patches
  has the storm at the same level, so the last two patches do not make it.
- **The two boards put the limit 16% too high.** They give `n1` a p50 of 24 ms against 31 ms in
  the event simulation, so their hold of `n1` is too short. That is item 20 of `MODEL.md` §8. The
  board waits on the slowest of three calls in parallel, and not on the longest. For that reason
  the candidate reports the storm 10 points or more above the event simulation.
- **After a stall of 2 seconds, the tree does not come back at 85%.** The board has no stall, so
  it cannot show that. It is the second steady state of T7.

### What the repair of the storm found

- **The first patch repairs a retried call into a pool at its limit.** It moves 4 solves of the
  sweep, in the p99 only, and each solve that settled settles. The product owner did not sign
  it off.
- **A retried call into a node at its rate is a second form of the defect.** `main` has it from
  93% to 99% of the rate. Two patches for it were built, and neither is ready.
- **The state above the healthy level is not the storm in each design.** Where the callers cannot
  keep a store full, the store stays at its rate and a part of the calls fails. The board gives
  that state already. No rule tells the board which of the two states a design has.
- **No instrument can tell a correct second part from a wrong one.** The store of the board
  sheds above 90% of its rate, and the store of the event simulation does not. A comparison
  needs the same store on the two sides.
- **The floor rule gives a floor to a fleet that follows its caller.** That is 1 replica too
  many for the mailer in 160 solves of the sweep. `floor-callers-first.patch` removes it.
- **The one-edit sweep does not record the replicas.** A move of a fleet with no move of a rate
  or of a p99 does not show in it.

### The candidate lands

The product owner signed off the candidate on 2026-12-09. The candidate is the prototype with five
patches, and it is on `main` now. Two decisions came with the sign-off.

- **The p99 near the limit of a pool lands with its error.** Item 35 of `MODEL.md` §8 gives the
  bound in the two directions. The error is measured again when item 20 is repaired.
- **A short pass on the time of a solve comes after the landing.** It keeps only a change that
  moves no figure, so it needs no sign-off. On the same day, the cut of the phase moved this pass
  to Phase 68.

The landing split two files, and the product owner chose each new name on 2026-12-09.
`GLOSSARY.md` has a row for each new term.

- `closed-network.ts` has the thread pool as a closed network: `ClosedNetwork`,
  `computeClosedNetworkRps` and `computePoolWait`. `poolWaitMs` moved there from `node.ts`.
- `finite-queue.ts` has the shallow buffer: `ShallowBuffer`, `computeShallowBuffer` and
  `computeBurstDropShare`. A network switch with a shallow buffer drops packets in a burst below
  its line rate, which is the same behaviour.
- `round-terms.ts` has `nodeRoundTerms`, which moved from `walk.ts`.
- "Pool wait" is now also the wait for a thread below the limit. "Servers" has its own row, and
  the standard term of "threads" is the population of a closed network.

A function that reads a pool takes the pool as one object, and then the load as a second object.
The one-edit sweep and the retried bench trees give the same bytes before and after the split.
The header of `tests/simulation/solver-parity.test.ts` has the figures that the landing moves.

### The phase is cut before the repository opens

On 2026-12-09 the product owner decided that the repository opens soon, with the board open to a
visitor. The second pass had no list that says when it closes, so the phase could not close. The
product owner cut it with one test: does a visitor see the defect on a shipped starter?

A scan answered for the figures. It solved each of the six starters, as shipped, at each of the
64 positions of the traffic slider, on `41a9fc58`. Each solve settles, each node is healthy at
1×, and no figure is absurd. The served rate of the ledger of `checkout.fan-out` falls by 1% at
five positions.

| Subject                               | Decision                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Item 26                               | The repair and its sign-off come before the repository opens. It is the largest known error on the starters      |
| The help of three settings            | Before the repository opens, the help says that the model does not read the setting yet                          |
| Each other row of pass 2              | Phase 68, which follows Phase 63                                                                                 |
| Items 33 (the second form), 34 and 35 | Phase 68                                                                                                         |
| The time of a solve                   | Phase 68, with Phase 55. This replaces the decision of the same day in "The candidate lands"                     |
| "Max depth" and the cost of a write   | Phase 68                                                                                                         |
| A new question about the solver       | It gets one short note, and then the product owner decides. No prototype and no testbed come before the decision |

**The three settings** are A5, A8 and A9. They are the partitions of a stream, the maximum depth of a queue, and the partitioning strategy of the NoSQL Store. The help of each gives an effect that the model
does not have. A visitor can change one on the board of Phase 62, and no figure moves. The repair
before the repository opens is text in the registry, so no solver number moves. Phase 68 builds
each mechanism, and then the help gives the effect again.

**The repair of item 26 starts with one note.** The note gives the form of the repair, its reach
on the starters, and the rows of the error table that it moves. The product owner decides from
the note. If the repair is large, the product owner can choose to open the repository with the
item in `MODEL.md` §8.

**The order of Phase 68** is in `ROADMAP.md`. A retried call into a node at its rate comes first,
because it errs in the direction that is not safe.

### What is still open

From 2026-12-09 each open item below is Phase 68. The wide form of item 32 comes back with the
repair of the rest of item 26, so it is Phase 68 too.

- **How the hold of a node maps onto the closed network.** The hold has parts that the two
  stations of the closed network do not name. They are a fan-out, calls in parallel, retries, and a
  share of the traffic for each segment. No candidate has a p99.
- ~~**The form of the wait in the p99.**~~ The product owner decided it on 2026-12-08. The p50
  takes `ln2`, and the p99 takes `larger` with the cap. The prototype has both.
- **The cost of the wait for a thread.** A solve of a starter takes 3.6 ms on the prototype and
  2.2 ms on `main`. For the retried tree of 251 nodes, the two figures are 787 ms and 120 ms a
  solve. The product owner agreed on 2026-12-08 that the prototype lands with the cost if a trace
  finds no cheap repair, and the trace found none. A memo of the wait is not tried.
- **The wide form of item 32.** The narrow form is on `main`. The wide form moves 2,914 settled
  solves, and a full shared node carries item 26 with it and with none. The question comes back
  when the hold of item 26 is repaired.
- **The solve of the sweep that ends `unfinished`.** It has the ledger at 16 replicas at 4.25×,
  and its cause is not known.
- ~~**The sign-off of the prototype.**~~ The product owner signed it off on 2026-12-09, and it
  landed. It takes the sweep and `starter-levels.ts` too, and not only
  the harness. The served rate that falls in two edits of the sweep is repaired. The second state
  of the third edit came from item 30 of `MODEL.md` §8, and the floor of the last half is on
  `main`. The root of a retried tree moves with a retry loop at a full pool, and
  `retried-pool.ts` measures that loop on a chain of three. There the prototype ends
  `oscillating` near the limit of the pool, and `full-pool-wait.patch` repairs that. The
  sign-off is for the prototype with that patch, and it is not asked yet.
- **A retried call into a node at its rate.** `main` has the defect, and no repair is ready. The
  work needs three things first. The first is the same store on the two sides of a comparison.
  The second is a stall on each testbed. The third is a rule for the state that the board shows
  where a design has two.
- ~~**The floor of a fleet that follows its caller.**~~ `floor-callers-first.patch` removes it,
  and it landed with the prototype.
- ~~**The replicas in the one-edit sweep.**~~ The dump of the sweep records them.
- ~~**The status of a pool at its limit with no ceiling.**~~ `full-pool-status.patch` shows
  `queueing` at the 4 node-levels, as `main` does. The product owner decides if it lands with
  the prototype.
- ~~**A limit of the pool below the rate of the node.**~~ `fractional-servers.patch` gives the
  pool the servers of the node with no rounding. The product owner decides if it lands with the
  prototype.
- ~~**The servers of the event simulation.**~~ It gives each service a whole number of servers.
  The product owner decided on 2026-12-09 that it stays, and a design with few servers takes a
  rate that gives a whole number.
- ~~**The wait of a full node with little room.**~~ `short-room-full-wait.patch` counts each place
  above the servers one time. The product owner decides if it lands with the prototype.
- ~~**The instruments that are approved and not built.**~~ They are built. The one-edit sweep has
  the two edits and the replicas, and the error table has the two rows. `retried-tree.ts` is the
  testbed of the retried tree.
- **The 48 solves of `feed.read-path` that do not settle.** They are on `main` and on the
  candidate, with `feed` or `authors` at a tenth of its rate, from 18×. The cause is not known.
- **A CDN at the limit of its pool that reads `healthy` on `main`.** The candidate reads
  `queueing`. The cause on `main` is not traced.
- ~~**A derived rate divides by the median.**~~ The rate takes the mean after the prototype
  lands. Item 34 of `MODEL.md` §8.
- ~~**The cap of 1,024 threads.**~~ It stays. The wait that it leaves out is measured, and
  `MODEL.md` gets the figures when the prototype lands.
- ~~**The loops of the prototype.**~~ They have the form that the lint accepts.
- ~~**The split of two files.**~~ The section "The candidate lands" has the split and the names.

## Done when

- The row of `held-slots` in `MODEL.md` §9.2 is inside the tolerance of the table on each figure.
- The two new rows are inside the tolerance of the table on the p50. On the answered rate and on
  the errors, they differ by the shed threshold and no more.
- Each solve of the corpus that settles today settles after the change, and
  `tests/simulation/solver-scaling.test.ts` passes with its bound unchanged.
- The product owner signed off the numbers of step 2, and the header of
  `tests/simulation/solver-parity.test.ts` records the sign-off.
- Each story of `JOURNEYS.md` §6 that waits on A1, A3, A13 or A62 has a new result.
- `MODEL.md` §8 has no item that this pass repaired.

## Done when, for the second pass

The list above is the list of the first pass. From 2026-12-09 the second pass closes when each
line below holds.

- The repair of item 26 has the sign-off of the product owner, and the header of
  `tests/simulation/solver-parity.test.ts` records it. **Signed off on 2026-12-09**, for a call with one
  attempt.
- The rows of `shared-store-unequal` in `MODEL.md` §9.2 are inside the tolerance of the table. So
  is the gateway of `ingest.write-path` at 3×. If one is not, §8 gives the error that stays, and
  the product owner accepts it. The rows now state the figures of the repair, and the product
  owner accepted them on 2026-12-09. Each caller answers 10% less than the event simulation, which
  is the shed threshold. The gateway refuses nothing.
- No starter as shipped loses its fixed point. _(This line replaced "each solve of the one-edit
  sweep that settles today settles after the change" on 2026-12-09.)_ Each of the 576 solves of
  the starters as shipped settles. Of the one-edit sweep, 34 solves stop settling, and `MODEL.md`
  §8 item 26 gives them.
- The help of the three settings says that the model does not read them yet.

  A solve at several values of each setting checked this on 2026-12-09. The partitioning strategy
  of the NoSQL Store changes no figure, and its help now says so. The maximum depth of the Message
  Queue changes the latency of a full queue, but not its loss. The partitions of the Event Stream
  change the rate of the hottest partition when the key skew is above zero. They do not limit the
  consumers. On the same day the product owner decided that the help of these two settings
  says only what each one moves. Now it does.

- `MODEL.md` §8 has no open item that this pass repaired.

## What this record does not settle

- ~~**How the search closes on a step with many full thread pools.**~~ Step 2 settled it. Each
  solve of the corpus settles, in 16 rounds at most.
- **Whether the new rows of the event simulation need a fleet.** A design with a fleet above its
  rate tests the queue for each replica, which no row tests today.
- ~~**The second pass.**~~ The product owner took its decisions on 2026-12-07.
- **The form of the repair of the hold.** Items 24, 25, 26 and 28 have one cause. Two prototypes
  each fail in a part of the range. "What the investigation of the hold found" has the
  measurements, and what the step needs before it starts.
- **The rest of item 26.** The repair of 2026-12-09 reads a call with one attempt into its own
  target. A wider form reads the hold over the calls that each callee admits. It was built as a
  prototype and is kept outside the repository. It repairs the chain of three nodes, and it
  settles each of the 49 solves of the one-edit sweep that did not settle. It also stops 377
  solves from settling. Among them is `checkout.fan-out` as shipped, where `orders` has 13
  replicas, from 21.01× to 22.75×. There the retried call from `orders` into `records` is at the
  rate of `records`, which is the second form of item 33. `region.split` with `sessions` at a
  tenth of its rate does not settle at 73 levels, and that cause is not traced. Phase 68 has the
  wider form, beside the second form of item 33.
