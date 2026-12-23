# The trust in the model: nine observations, each with a reproduction

_Dated 2026-12-06, the day that Phase 57 closed._

## Status

The product owner asked for a critique of the model on 2026-12-06. This note is the record of
the measurements behind that critique. It holds nine observations, T1 to T9. Eight are new, and
T9 is observation A3 of the product audit.

Nothing in the product changed. This note holds no decision. Four observations need a change
to solver numbers: T4, T5, T6 and T8. The product owner signs off each of those before it lands.

The product owner agreed where each observation goes on 2026-12-06. The section "Where each
observation goes" records each decision, and `ROADMAP.md` holds the sequence.

## Why now

Phase 57 put the observed figure of each node beside the figure of the board. On the trace of
the OpenTelemetry demo, the two medians differ by 30% to 107% at four services
(`docs/roadmaps/57-the-operators-first-picture.md`).

That result has three possible causes: the model, the import, or a sample that is too small.
This note measures each one. Each of the three is a cause.

## The method: three instruments in one folder

Each instrument is a script in `docs/evidence/testbeds/model-trust/`. Each prints its figures,
and none asserts. Each draw comes from a seeded generator, so a second run prints the same
figures.

| Script                | What it reads                                         | Command                                                                |
| --------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| `trace-probes.ts`     | The trace fixture of the demo, with times in ns       | `pnpm exec tsx docs/evidence/testbeds/model-trust/trace-probes.ts`     |
| `event-simulation.ts` | 16 small designs, each simulated and each solved      | `pnpm exec tsx docs/evidence/testbeds/model-trust/event-simulation.ts` |
| `steady-states.ts`    | The load map of the solver, from two different starts | `pnpm exec tsx docs/evidence/testbeds/model-trust/steady-states.ts`    |

**The trace fixture is one real system.** It is
`tests/journeys/fixtures/otel-demo-traces.jsonl.gz`. It covers 32 seconds at 1.72 rps.
`frontend-proxy` has 55 requests, and `frontend` has 48.

**The event simulation is a simulation with a clock.** It is a test instrument, and it is not a
part of the product. ADR-010 rules a simulation out as the solver.
`tests/simulation/queueing-closed-form.test.ts` already uses a simulation of one node as its instrument, and
the event simulation does the same for a small design.

The event simulation models a service as follows:

- A service has parallel servers for its own work, and a thread pool for the requests that it
  holds.
- A request takes a thread, waits for a server, does its own work, and frees the server. Then
  it makes its calls, and then it frees the thread.
- A service time is log-normal through the p50 and the p99 that the solver resolves.
- A caller that times out stops its wait. The target still does the work.
- A retry starts at once, because the model has no backoff (`MODEL.md` §7).

The event simulation takes its capacity figures from `resolveCapacity`, the function that the
solver uses. So the two answers start from the same inputs.

## The control: the event simulation agrees with the part that has a check

The congestion formula of one node already has a check (`MODEL.md` §2). The event simulation must
agree with the solver there before its other figures mean anything. The table gives the difference
of the board from the event simulation, for one App Server.

| Load, as a share of the rate | p50 | p99  |
| ---------------------------- | --- | ---- |
| 50%                          | 0%  | −1%  |
| 80%                          | 0%  | +1%  |
| 90%                          | +2% | +10% |

These figures are inside the error that `MODEL.md` §2.3 states. Four seeds move the p50 of the
event simulation by 0.3% at most, and its p99 by 1.3% at most.

## Three observations about the import

**T1. The import writes a call that few requests make as a fan-out below 1.**

- Reproduction: `trace-probes.ts`, P6. In the fixture, 4 of the 48 requests of `frontend` call
  `recommendation`. That is 8.3%. The probe makes `recommendation` fail each request.
- Expected: 8.3% of the requests of `frontend` fail.
- Saw: 100% of the requests of `frontend` fail, and 100% of the requests of `frontend-proxy`.
- Cause: the import writes the call as a fan-out of 0.0833 that each request makes. The model
  computes the failure of a fan-out as `1 − (1 − r)^N`, and that is 1 when `r` is 1.
- With the call as a share of 0.0833 and a fan-out of 1, the board gives 8.40% and 7.39%.
- The event simulation agrees (`rare-call-dead`). It measures 10.0% where 1 request in 10 makes
  the call. The board gives 100.0% for the fan-out, and 10.0% for the share.

**T2. The import takes the service time of each span, and not of each request.**

- Reproduction: `trace-probes.ts`, P5.
- A request can have more than one span in one service. Its own work is the sum of them. The
  import takes each span as one sample, so its median is too low.

| Service          | Import, p50 (samples) | Own work of a request, p50 (requests) |
| ---------------- | --------------------- | ------------------------------------- |
| `recommendation` | 0.588 ms (8)          | 2.00 ms (4)                           |
| `frontend`       | 2.04 ms (90)          | 4.27 ms (48)                          |
| `flagd`          | 0.0239 ms (73)        | 0.0933 ms (27)                        |

- The four other services have one span for each request, and the two figures agree there.
- Phase 57 recorded a difference of −7% at `recommendation` as a good result. That result came
  from errors that cancel. The own time is too low. A store below it has its default service
  time (A1). The model does not add calls in sequence (T5).

**T3. An observed figure rests on few spans, and the inspector shows no interval.**

- Reproduction: `trace-probes.ts`, P4. The probe resamples the requests of each service 4,000
  times, and gives the 90% interval of the median.

| Service           | Requests | Observed median | 90% interval     |
| ----------------- | -------- | --------------- | ---------------- |
| `frontend-proxy`  | 55       | 7.29 ms         | 6.00 to 9.04 ms  |
| `frontend`        | 48       | 6.72 ms         | 4.95 to 7.97 ms  |
| `product-catalog` | 18       | 6.06 ms         | 4.82 to 11.96 ms |
| `cart`            | 4        | 5.30 ms         | 1.91 to 32.07 ms |
| `recommendation`  | 4        | 12.67 ms        | 2.57 to 14.64 ms |

- The inspector shows "−30%" for `cart`. The interval of the observed median of `cart` is −64%
  to +505%, so the difference says nothing.
- With 4 requests, the low end of the interval is one of two values, and a different seed can
  give the other value.
- The import holds a p99 back below 100 spans. The median and the rate have no such limit. No
  node of the fixture has 100 spans, so the fixture tests no p99.

## Three observations about how a caller waits

**T4. For a call that a share of the requests makes, the model reads the wrong quantile.**

- `MODEL.md` §3.4: a call adds its wait to a quantile `q` only when its reach is above `1 − q`.
  When it does, the model adds the same quantile `q` of the target.
- Reproduction: `event-simulation.ts`, `rare-call`. 1 request in 10 calls a slow service.

| Figure | Event simulation | Board, the call as a fan-out | Board, the call as a share |
| ------ | ---------------- | ---------------------------- | -------------------------- |
| p50    | 13.0 ms          | 52.0 ms (+301%)              | 12.0 ms (−8%)              |
| p99    | 90.0 ms          | 165 ms (+83%)                | 165 ms (+83%)              |

- The p99 of all the requests is the p90 of the requests that make the call. The model adds the
  p99 of the target.
- `event-simulation.ts`, `cache`: an App Server, a cache that answers 85% itself, and an SQL
  Store. The board gives a p99 of 81.0 ms, and the event simulation measures 49.3 ms (+64%). The
  p50 differs by −9%.
- The model already moves a quantile in this way for a circuit breaker: `(q − f)/(1 − f)`
  (`MODEL.md` §3.4). `retry-wait.ts` already inverts a mixture.
- §3.4 records that the reach gate is a step. It records no error for it.

**T5. The model takes the slowest call, and a real caller often calls in sequence.**

- `MODEL.md` §3.4: "The slowest synchronous child sets the wait, per quantile". The reason that
  it gives is "parallel calls". No field of an edge can say that calls run in sequence.
- Reproduction: `trace-probes.ts`, P1 and P2. The probe divides the time that the calls of a
  request cover by the sum of the times of the calls. The result is 1.00 for calls in sequence.

| Service          | Result | What the spans show                                           |
| ---------------- | ------ | ------------------------------------------------------------- |
| `recommendation` | 1.00   | Its calls run in sequence                                     |
| `frontend`       | 0.54   | Some calls overlap. One route calls `product-catalog` 4 times |

- For `recommendation`, own work plus the longest call gives 9.59 ms. The spans show 12.67 ms.
- Reproduction: `event-simulation.ts`. The table gives the difference of the board from the event
  simulation.

| Design                                | p50  | p99  |
| ------------------------------------- | ---- | ---- |
| 3 different calls, at the same time   | −12% | +22% |
| 3 different calls, in sequence        | −48% | −13% |
| 1 target called 10 times, at one time | −5%  | +27% |
| 1 target called 10 times, in sequence | −74% | −51% |

- For calls in sequence, the board is too low at the two quantiles. That is the direction that
  is not safe.
- `trace-probes.ts`, P3, draws 20,000 requests of `frontend` from three inputs. The inputs are
  the own work, the share of the requests that make each call, and the time of each call. With the calls
  added, the draws give 6.72 ms and 45.74 ms for the p50 and the p90. The spans show the same
  two figures. With the longest call, the p90 is 33.80 ms. The draws use the same 48 requests,
  so P3 tests the structure and not a prediction.

**T6. A node adds its own quantile to the quantile of its wait.**

- Reproduction: `event-simulation.ts`, `chain`. Three App Servers in a chain, with one call each.

| Design                                             | p50  | p99  |
| -------------------------------------------------- | ---- | ---- |
| The work of a request is independent at each node  | −10% | +51% |
| A request that is slow at one node is slow at each | −2%  | +7%  |

- The sum of three p99 figures is the p99 of the sum only when the three agree. The second row
  sets that agreement to 0.8, and each node keeps its own p50 and p99.
- The p99 is too high, which is the safe direction. The p50 is too low.
- The error moves a failure figure. In `timeout-chain`, the first node stops its wait after
  70 ms. The event simulation measures 1.06% of errors, and the board gives 3.12%.
- No part of a design says how much the work of a request agrees between nodes. A trace can
  measure it.

## Two observations about steady states

**T7. The load map has a second steady state, and the solve reports only the first.**

- `MODEL.md` §4: the solve starts each node at its entry rate and iterates to the least fixed
  point. It also says that nothing rules out a second fixed point.
- Reproduction: `steady-states.ts`, part 1. An App Server with 4 replicas calls an SQL Store
  with 1 replica. The call has 3 attempts and a timeout of 40 ms.
- The probe starts the iteration two times. The calm start is the entry rates. The storm start
  is 20 times the entry rate, on each node.
- The table gives the load that the SQL Store is offered, in rps.

| Entry rate | No retry budget, calm start | No retry budget, storm start | Retry budget 0.1, each start |
| ---------- | --------------------------- | ---------------------------- | ---------------------------- |
| 1,300      | 1,306                       | 1,306                        | 1,306                        |
| 1,400      | 1,406                       | 4,200                        | 1,406                        |
| 2,000      | 2,009                       | 6,000                        | 2,009                        |
| 3,400      | 3,422                       | 10,200                       | 3,422                        |
| 3,600      | 10,800                      | 10,800                       | 3,960                        |

- From 1,400 rps to 3,400 rps, the map has two steady states. In the second one, each call uses
  its 3 attempts, and the SQL Store stays above its limit.
- A retry budget of 0.1 removes the second state. In that range, the board shows the same
  figures for the two designs.
- The second state is real in a system with a clock. In `event-simulation.ts`, `stall`, the same
  design runs at 2,000 rps, and the SQL Store starts no work from second 20 to second 22.

| Seconds  | No retry budget: answered | SQL Store offered | Retry budget 0.1: answered |
| -------- | ------------------------- | ----------------- | -------------------------- |
| 0 to 20  | 99.6% to 100.0%           | 2,000 rps         | 99.6% to 100.0%            |
| 20 to 25 | 0.00%                     | 6,036 rps         | 53.7%                      |
| 25 to 60 | 0.00%                     | 6,000 rps         | 99.4% to 100.0%            |

- With no retry budget, the design does not recover in the 38 seconds after the stall ends. The
  result is the same on four seeds. The board gives 0.05% of errors for this design.
- `steady-states.ts`, part 2, does the same for the ten designs that the product ships, at each
  rung. Four of the ten have an edge that retries. None has a second steady state on the
  ladder.
- The literature calls this a metastable failure (see the references).

**T8. The solve stops a slow loop before the loop ends.**

- Reproduction: `steady-states.ts`, part 2, `checkout.fan-out` at 6×.
- The loop of that design moves a little each round. From the calm start, the probe stops at
  21,624 rps for "Order records", by the stop rule of the solve. From the storm start, the load
  is at 22,967 rps after 600 rounds, and it still decreases.
- The two starts close on one state between those figures. The solve reports 21,648 rps, at
  the low end of a range that is 6% wide.
- The stop rule tests the change of one round. Near its limit, a loop has a small change in each
  round and a large distance to go.

## One observation that the audit already has

**T9. A full thread pool changes only the status. This is A3.**

- `scope-product-audit.md` records it as A3, and Phase 56 holds its repair in its first pass.
- The event simulation adds a measurement with a clock (`held-slots`). An App Server with 128
  threads calls a service that takes 1 s, at 500 rps.

| Figure   | Event simulation | Board    |
| -------- | ---------------- | -------- |
| Answered | 114 rps          | 500 rps  |
| Errors   | 76.8%            | 0.10%    |
| p50      | 5,241 ms         | 1,012 ms |

- The repair makes the capacity of a node depend on the latency of the nodes that it calls.
  That is a new loop in the load map, and T7 is about such loops.
- A1 of the audit is also in the result of Phase 57. No setting states the service time of a
  store, so `astronomy-db` differs by +426% and the inspector has no field to correct it.

## The size of each error, in one table

The control gives the scale: the part of the model that has a check is within 10%.

| Observation | Subject                        | Largest error that this note measured | Direction      |
| ----------- | ------------------------------ | ------------------------------------- | -------------- |
| T1          | Failure through a rare call    | 100% for 8.3%                         | safe           |
| T2          | Service time from an import    | 3.9 times too low                     | not safe       |
| T3          | Observed figure of 4 requests  | An interval from −64% to +505%        | no direction   |
| T4          | p99 behind a cache             | +64%                                  | safe           |
| T5          | Calls in sequence              | −74% at the p50, −51% at the p99      | not safe       |
| T6          | A chain of three               | +51% at the p99, −10% at the p50      | safe, then not |
| T7          | A design that does not recover | 0.05% of errors for 100%              | not safe       |
| T8          | A slow loop                    | A range of 6%                         | not safe       |
| T9          | A full thread pool             | 500 rps for 114 rps                   | not safe       |

## A second source: the production call graphs of Alibaba

The product owner chose this source on 2026-12-06. It answers how common three of the
observations are in a production fleet. It cannot test a prediction of latency.

- Data: `CallGraph_0` of `cluster-trace-microservices-v2022`, the release that
  `scope-alibaba-traces.md` §1 describes. It covers 3 minutes, with 2,141,174 traces and
  11,325,616 calls. The script left out 1,816,910 duplicate rows.
- Reproduction: `alibaba-call-graphs.ts`. Its header gives the download and the sort.
- Check: the data does not say which end of a call its timestamp records. The script tested
  each end on 200,000 traces. If it is the start, a child call lies inside its parent in 94.5% of
  cases. If it is the end, 43.3%. So the script reads it as the start.

**A1. Most calls happen on only a share of the requests (T1, T4).** The table counts 28,165
pairs of a caller and a target. Each caller has 30 requests or more.

| The target is called on      | Share of the pairs | Share of the calls |
| ---------------------------- | ------------------ | ------------------ |
| 99% of the requests, or more | 18.4%              | 46.7%              |
| 50% to 99%                   | 27.3%              | 38.2%              |
| 10% to 50%                   | 31.4%              | 12.6%              |
| Less than 10%                | 22.9%              | 2.4%               |

- The import would write a fan-out below 1 on 71.4% of the pairs. That is the encoding of T1.
- A request that calls the target calls it more than one time on 38.7% of the pairs.

**A2. Most requests make their calls in sequence (T5).** The table counts requests that make
two calls or more. Each call must be as long as the cut-off, because the data has steps of 1 ms.
Two calls overlap when they share more than 1 ms.

| Cut-off | Requests | In sequence | At the same time | Some of each | Calls to one target, in sequence |
| ------- | -------- | ----------- | ---------------- | ------------ | -------------------------------- |
| 2 ms    | 38,790   | 79.0%       | 17.3%            | 3.7%         | 73.0%                            |
| 5 ms    | 11,015   | 68.0%       | 30.1%            | 2.0%         | 71.5%                            |
| 10 ms   | 5,113    | 69.9%       | 29.2%            | 0.9%         | 73.7%                            |

**A3. The work of one request at two services is close to independent (T6).**

- The script gives the own work of each call a normal score in its own service and interface.
- Two leaf calls of one request, to one target: 0.04, from 2,052,583 pairs. To two targets:
  −0.01, from 1,801,763 pairs. The same scores in a random order give 0.00.
- A caller and the service that it calls give −0.09, from 5,434,715 pairs. That figure leans
  negative by construction. The own work of the caller is its time less the time of its calls.
  So an error in the time of a call moves the two apart.
- The event simulation measured the chain of T6 at +51% at the p99 when the work is independent.
  So on most real chains, the kept assumption of T6 errs high. That is the safe direction, and the
  decision stays. If the decision opens again, a trace can measure the agreement.

**What this source cannot show.** The release keeps 0.5% of the traces, and some traces lose
calls. A lost call lowers the share in A1. Steps of 1 ms put many short calls at one value, and
equal values make the figures of A3 smaller. The interface field is a hash. The data covers 3
minutes of one fleet.

## A second capture of the demo, tried and stopped

On 2026-12-06 the demo ran again, on a second machine, for a second capture at a different load.
The machine has 6 cores and 32 GB of memory. The demo was version 3.1.0, under Podman. The
product owner stopped the capture after its second measured phase.

| Phase    | Minutes | Requests | CPU of all containers | Busiest container             |
| -------- | ------- | -------- | --------------------- | ----------------------------- |
| 5 users  | 10      | 638      | 0.20 cores            | `payment`, 0.07 cores         |
| 50 users | 10      | 6,120    | 0.39 cores            | `product-catalog`, 0.09 cores |

**Why it stopped.** At the load that this machine can carry, no service comes near its limit.
So a phase at a higher load shows no congestion, and it tests nothing that the model computes.
A phase with congestion needs a CPU limit on each service, and a straight line from two loads to
a third. That is a distortion, and a decision must not rest on a distortion. The product owner
said that a run at this scale cannot stand in for a real system, so a different method must
validate the model.

**The failure flags test less than their names say.** The plan had four more phases, each with a
failure flag of the demo. The code of the demo shows what each flag does:

- `cartFailure` makes `EmptyCart` fail. `checkout` discards that error, so the request of the
  user succeeds.
- `paymentUnreachable` sends each payment call to an address that does not exist. Each call
  fails, so the phase tests no share of calls past a timeout.
- `productCatalogLockContention` locks the table of products for 30 seconds, and locks it again
  10 seconds later or less. That is an outage that repeats, and not a full pool in a steady
  state. So it is not a check of T9.
- `kafkaQueueProblems` sends each order message 101 times, and `fraud-detection` sleeps for 1
  second on each message. The consumer gets many times its rate. The drain after it is a
  transient, and the model does not compute a transient.

**What this shows about the instruments.** A check of the model needs one of two instruments:

- A controlled instrument, where each input is known. The event simulation is one. The server with
  a known count of slots in `scope-queueing-discipline.md` is another.
- Production data at scale, where the structure is real. The call graphs of Alibaba are one.

A demo on one machine is neither. It is too small to be real. Nobody knows its inputs, so it
is not a controlled instrument.

**What is kept.** The traces of the two phases are 120 MB, and they are not in the repository.
No result in this note rests on them. This capture is not the second capture that step 9 below
and the backtest in `ROADMAP.md` wait for, for the reason above.

## What this note does not show

- **One real system.** The fixture is 32 seconds of one demo. A second capture of the demo
  stopped early, and the section above gives the reason.
- **No p99 from a real system.** No node of the fixture has 100 spans.
- **The event simulation is also a model.** It has three assumptions. A target continues work that
  the caller abandoned. A retry starts at once. A queue serves in order of arrival.
- **Low load in the designs of T4 to T6.** Each target is at a third of its rate or less. So
  those errors come from how the model composes calls, and not from congestion.
- **Not tested:** clients that wait for an answer before the next request, bursts of arrivals,
  and consumers of a queue. `testbeds/bursty-arrivals.mjs` covers bursts for one node.
- **Production data for the structure only.** The call graphs of Alibaba show how common T1, T5
  and T6 are. They hold no design to solve, so they test no prediction of the board.

## The references, and what a search confirmed

The critique named two bodies of work from memory. A web search on 2026-12-06 confirmed that
each paper exists, and confirmed its authors and its venue. Nobody read the full text for this
note. `scope-literature-assessment.md` records why that matters: there, one of three challenged
citations credited a real paper with a result that it does not contain.

| Reference                                                                                                                                       | Confirmed                                  | What this note takes from it                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------- |
| Bronson, Aghayev, Charapko, Zhu. "Metastable Failures in Distributed Systems". HotOS 2021, pages 221 to 227                                     | Authors, venue, pages, abstract            | The name for T7: a state that a loop keeps after its cause is gone    |
| Huang and seven others. "Metastable Failures in the Wild". OSDI 2022, pages 73 to 90                                                            | Authors, venue, pages, abstract            | Such failures are common: 22 failures from 11 organisations           |
| Franks, Al-Omari, Woodside, Das, Derisavi. "Enhanced Modeling and Solution of Layered Queueing Networks". IEEE Trans. Software Eng. 35(2), 2009 | Authors, venue                             | The layered model: a server stays busy while it waits for a call (T9) |
| The LQNS software of Carleton University: `lqns`, an analytic solver, and `lqsim`, a simulator of the same model                                | The project page and its source repository | The precedent for an analytic solver that ships beside a simulator    |

The critique said that a layered queueing solver gives means and not tails. No source in this
search confirmed or denied that sentence. Do not take it as a fact before somebody reads the
manual.

## Where each observation goes, as agreed on 2026-12-06

The product owner agreed each row on 2026-12-06. `ROADMAP.md` holds the sequence.

| Step | Work                                                                                 | Observations | Solver numbers move | Agreed place                                        |
| ---- | ------------------------------------------------------------------------------------ | ------------ | ------------------- | --------------------------------------------------- |
| 1    | The event simulation becomes a test, with an error table in `MODEL.md`               | each         | No                  | Phase 57.5, before Phase 56                         |
| 2    | The import takes the own work of a request                                           | T2           | No                  | Phase 57.5                                          |
| 3    | The import writes the share and the fan-out of a call apart, and marks a sequence    | T1, T5       | No                  | The number pass of Phase 56, with step 5            |
| 4    | An observed figure holds its count of requests, and the inspector shows the interval | T3           | No                  | Phase 57.5. A format addition, in `@6`              |
| 5    | The wait is a mixture over the calls that a request makes, added or the longest      | T4, T5       | Yes                 | The number pass of Phase 56                         |
| 6    | The solve also starts from a storm, and reports where the design recovers            | T7           | No, a new figure    | The first pass of Phase 56, beside the thread pool  |
| 7    | The stop rule of a slow loop                                                         | T8           | Yes                 | The number pass of Phase 56                         |
| 8    | A range on each figure, from the count or the declared range of each input           | T3           | No, a new figure    | Not scheduled. Ready after the Phase 56 number pass |
| 9    | A second capture at a different load, and the error of a prediction                  | each         | No                  | Not scheduled. Ready when a second capture exists   |

**T6 keeps its assumption.** A chain keeps adding the quantiles of its nodes. The p99 then errs
high, which is the safe direction. `MODEL.md` §7 states the assumption and its measured error.

**Step 3 lands with step 5, and that was the decision.** With the call as a share, the failure
figure is correct. But until step 5 lands, the median of `frontend` then reads 70% low and no
longer 107% high. A median that is too low is the direction that is not safe.

**The rule of the corpus retune applies** (`ROADMAP.md`). A mechanism lands when it is ready,
and the numbers that move the corpus land in one pass. Steps 5 and 7 move numbers, so their
pass is the pass of Phase 56.

## Still open

- Steps 3, 5 and 7 need a sign-off on their numbers, as each solver change does.
- A second real system to solve. A capture of the demo on one machine does not serve, as the
  section on the second capture records. The production call graphs of Alibaba are in this
  note, and they test no prediction.
