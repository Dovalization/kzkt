# The patterns of real systems, and which ones the model shows

**Date:** 2026-12-08. **Phase 56.5, step 7.** A list, not a decision.

A model that shows many patterns from independent sources, at different scales, is more
credible than one that matches one figure. Grimm and others called this pattern-oriented
modelling, in 2005. No real system is available here. So this list checks the behaviour of the
model, and not the size of its figures. `docs/reference/MODEL.md` §10.5 has the summary.

## 1. The sources

| Source                                                                         | What it shows                                | What it cannot show                                    |
| ------------------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------ |
| Alibaba `cluster-trace-microservices-v2022`, one chunk of 2.1 million traces   | The shape of call graphs, and own time       | Overload. The fleet runs below 25% CPU nearly always   |
| Meta, Huye, Shkuro and Sambasivan, USENIX ATC '23, and its summary data        | The shape of call graphs and of the topology | Any time. The paper and its data have no latency field |
| Incident reports, the study of metastable failures (OSDI '22) and the SRE book | What fails under load, and why               | The size of a figure. Few reports give one             |

**The sources.**

- Alibaba: `scope-alibaba-traces.md` §1 fetches the data. `testbeds/alibaba/graph-patterns.py`
  and `testbeds/alibaba/own-time.py` read it.
- Meta: <https://www.usenix.org/conference/atc23/presentation/huye>. The summary data is
  <https://github.com/facebookresearch/distributed_traces>, folder `summary_data_atc23`, under
  CC BY-NC 4.0. This note uses figures that the paper states, and no file of the data.
- Bronson and others, "Metastable Failures in Distributed Systems", HotOS 2021.
- Huang and others, "Metastable Failures in the Wild", OSDI 2022.
- Gunawi and others, "Why Does the Cloud Stop Computing?", SoCC 2016.
- Google, _Site Reliability Engineering_, the chapters "Addressing Cascading Failures" and
  "Handling Overload".
- Dean and Barroso, "The Tail at Scale", CACM 2013.
- The public reports of AWS (2011, 2015, 2020, 2021, 2025), Slack (2021, 2022), Roblox (2021),
  Discord (2017, 2023), GitHub (2022, 2026) and Google Cloud (2025).

**How often load is the cause.** Gunawi and others read 597 outages. Of those with a known cause,
9% were load, and load also made many outages of other causes worse. Huang and others read 22
metastable failures. A load spike started about 35% of them, and retries kept more than half of
them going.

## 2. The verdicts

Each pattern gets one of three verdicts.

- **Yes.** The model shows the pattern, and the column "Evidence" names what shows it.
- **Partly.** The model shows the steady state of the pattern, and not its course in time, or it
  shows one half of it.
- **No.** The model cannot show the pattern.

The model has no clock (§7 of `MODEL.md`). So any pattern that turns on time, order or duration
gets "partly" at best.

## 3. The shape of a call graph

| #   | Pattern                                             | Figures                                                                                         | Model  | Evidence                                                                                             |
| --- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------- |
| S1  | Graphs are shallow                                  | Depth p99: 7 at Alibaba, 5 to 6 at Meta                                                         | Yes    | A design of any depth solves. The starters have 3 to 4 levels                                        |
| S2  | The size of a graph has a heavy tail                | Calls in a trace at Alibaba: median 2, mean 5.3, p99 56. Meta: the mean is far above the median | Partly | `fanout` is a mean. The spread across requests is not in the model                                   |
| S3  | One entry takes many graphs                         | Alibaba: a median of 24 shapes for each service. The most common holds 44%, and five hold 89%   | Partly | `share` and `carries` state a mix of paths. A path that one request takes with another is not stated |
| S4  | One parent calls one callee more than once          | Alibaba: 27.6% of traces. 38% of caller and callee pairs fan out past one                       | Yes    | `fanout` above 1. 86% of the edges of the corpus have a `fanout` of 1                                |
| S5  | A service calls back into a service on its own path | Alibaba: 5.8% of traces. Meta: a service appears at more than one depth                         | Partly | A sync cycle solves (`walk.ts`). No design of the event simulation has a cycle                       |
| S6  | Most callees are stores and caches                  | Alibaba: 43% of calls go to a cache and 7% to a database. Meta: 53 to 73% of callees are stores | Yes    | The datastore and cache archetypes                                                                   |
| S7  | Calls in parallel and in sequence mix               | Meta: the mix changes with the children that a request calls                                    | No     | Item 17 of §8: each call is read as parallel                                                         |
| S8  | Own time grows with the count of calls              | Alibaba: a second call adds a median of 0.5 ms to 2 ms                                          | No     | §7, from `scope-alibaba-traces.md` §9                                                                |
| S9  | The shape of a service time is broad                | Alibaba: p99/p50 from 3 to 20 across the middle half of services                                | Partly | Any pair can be stated. The registry ships 3.3 to 6                                                  |
| S10 | Fleets run far from their rate                      | Alibaba: 90% of instance-minutes below 25% CPU                                                  | —      | An input, and not a behaviour. It is why this data cannot check overload                             |

**What the shape patterns say about the model.** The model states a design by averages: a mean
fan-out, a share of requests for each path. Real graphs vary from one request to the next (S2,
S3), and a request that takes one branch often takes another. A mean carries the load correctly.
It does not carry the tail. A request that calls 56 things waits for the slowest of 56, and an
average of 5.3 calls gives the wait of 5.3. S7 and S8 are the two places where the model is wrong
in direction, and both are already items.

## 4. Behaviour under load

| #   | Pattern                                                                | Model  | Evidence                                                                                                                                                    |
| --- | ---------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | A retry storm keeps a system overloaded after its trigger is gone      | Yes    | `testbeds/patterns/retry-storm.ts`, §5. The rule `retry-storm`                                                                                              |
| P2  | Retries multiply down a chain                                          | Yes    | Each edge retries its own calls (§3 of `MODEL.md`)                                                                                                          |
| P3  | A retry budget limits the storm, and can remove the stuck state        | Yes    | `testbeds/patterns/retry-storm.ts`, §5. The row `stall-with-budget` of §9.2                                                                                 |
| P4  | A cache that empties sends the full read load to its store             | Partly | A lower hit rate does it, and the rule `cache-single-instance` warns of it. The hit rate is an input, so a cache that cannot fill again is not in the model |
| P5  | A slow dependency holds the threads of its caller, which fails for all | Yes    | The row `held-slots` of §9.2: 75.9% errors. The rule `service-blocked-not-busy`                                                                             |
| P6  | Work done after the caller stops waiting is waste                      | Yes    | The storm rows of §5 send twice the load, and none of it answers. §10.3 of `MODEL.md`                                                                       |
| P7  | The timeout sets how easily a system tips                              | Partly | The rules on timeouts. How fast the storm grows is a matter of time                                                                                         |
| P8  | A loss of capacity overloads the nodes that stay                       | Partly | Fewer replicas, solved again. The order in which nodes fail is not in the model                                                                             |
| P9  | A health check removes nodes that are busy, and makes it worse         | No     | No term removes capacity as load grows                                                                                                                      |
| P10 | Overload makes each request cost more                                  | No     | Own time does not change with load, with the queue or with errors                                                                                           |
| P11 | A herd of clients returns at once after a recovery                     | Partly | The storm start of the recovery figure. The timing of the herd is not in the model                                                                          |
| P12 | A recovery must let the load back in steps                             | Partly | The recovery figure gives the highest load that recovers. The steps are a matter of time                                                                    |
| P13 | A system recovers only at a load far below the one where it collapsed  | Yes    | §5: it collapses at 272 rps, and it recovers only below 150                                                                                                 |
| P14 | Where a request is refused matters, because a late refusal wastes work | Partly | Each node sheds at its threshold. A refusal is charged as a served call (§7 of `MODEL.md`)                                                                  |
| P15 | Fan-out widens the tail, because the caller waits for the slowest call | Yes    | `maxOfN` in `lognormal.ts`. The rows `parallel-3` and the fan-out rows of §9.2                                                                              |
| P16 | Shedding by class keeps the important traffic                          | No     | Shedding is in proportion across segments (§7 of `MODEL.md`)                                                                                                |
| P17 | A client that throttles itself settles at a fixed share of refusals    | No     | Not in the model. A retry budget is the nearest thing                                                                                                       |
| P18 | A hidden limit is crossed at a peak, or when the fleet grows           | Partly | Thread pools and queues have limits. A cost on each node that grows with the count of replicas does not exist                                               |
| P19 | Autoscaling reads overload wrongly, or overload defeats it             | Partly | `Node.autoscale` and the rule `scale-autoscaler-at-ceiling`. The delay of a scale-up is a matter of time                                                    |
| P20 | A dependency that is best effort becomes one that blocks               | Partly | An edge is sync or async. A buffer that fills and blocks is not in the model                                                                                |
| P21 | A peak or a new mix of requests starts the failure                     | Yes    | The traffic factor and the segments. How long the peak lasts is a matter of time                                                                            |
| P22 | A breaker that opens helps a system in overload                        | Partly | A breaker is a fixed open share. It cannot trip or close (§7 of `MODEL.md`)                                                                                 |
| P23 | The network is the bottleneck                                          | Partly | `Edge.networkMs` adds time to a call. A link has no rate of its own                                                                                         |
| P24 | A failover moves load and spreads a fault                              | Partly | The load after the move, solved. The order of the moves is not in the model                                                                                 |

**Eight yes, twelve partly and four no.** Each "partly" is a pattern where the model gives the
steady state and not the course in time. That is the cost of a model with no clock, and §7 of
`MODEL.md` states it.

## 5. The retry storm, with the figures of Bronson and others

Bronson and others give one example with figures (HotOS 2021, §2.1). A store holds 300 requests a
second. Its caller retries once after a timeout of 1 s. A short fault at 280 rps leaves the system
stuck, with twice the load and no answers. It recovers only when the load falls below 150 rps.

`testbeds/patterns/retry-storm.ts` builds that design. It solves each rate from a calm start and
from a storm start, as the recovery figure does.

| rps | Calm start: errors | Storm start: offered to the store | Storm start: errors |
| --: | -----------------: | --------------------------------: | ------------------: |
| 145 |               0.1% |                               145 |                0.1% |
| 150 |               0.1% |                               300 |                100% |
| 250 |               0.1% |                               500 |                100% |
| 270 |               0.1% |                               540 |                100% |
| 272 |               0.8% |                               544 |                100% |
| 275 |               100% |                               550 |                100% |

**The model recovers below 150 rps, as Bronson and others say.** Below 150, the storm start falls
back to the calm state. From 150, the doubled load holds the store at or above its rate, so the
timeouts and the retries go on.

**The calm state collapses at 272 rps, and not at 300.** The SQL store of the registry sheds from
90% of its rate (`shedAbove: 0.9`). At 270 rps it starts to refuse. Each refusal is retried, and by
275 rps the calm state has gone. A node cannot change `shedAbove`, so the store of the example
collapses at 91% of its rate. The example has a store with no shedding, so its collapse is at 300.
This is the shed threshold that §10.2 of `MODEL.md` already names, seen from another side.

**A retry budget of 0.1 removes the stuck state.** With the budget, the storm start falls back to
the calm state at each rate to 272 rps. The load at the store is at most 1.1 times the rate of
the caller. The SRE book gives the same figure for a budget of 10%. One solve, the storm start at
270 rps, stops at the cap of rounds as `unfinished`, with less than 1% of change left.

## 6. What the model cannot express

The incident reports show more that the model cannot express than it can. Each item here is
outside the model by design, because the model has no clock and no state from one moment to the
next.

- **The cause of a fault.** In the work of Huang and others, about 45% of triggers were a deploy,
  a change of configuration or a latent bug. The model can take the effect of each, as a loss of
  capacity, and not its cause.
- **How long a fault lasts.** In one experiment of Huang and others, a fault of 9 s recovered and
  one of 10 s did not. The model cannot tell those apart.
- **The time to recover.** The model says whether a system recovers, and not how long it takes.
- **Order.** Clients that return at the same moment, backoff and jitter, the pace of a rollout,
  and the order in which nodes fail.
- **Memory.** Garbage collection, a buffer that fills, and a cache that shrinks under memory
  pressure.
- **Loops through the operators.** A monitor that depends on the system that fails, and capacity
  that cannot be added during the overload.
- **Bugs that load reveals.** A race, a lock, or a structure whose cost grows with the square of
  its size.

## 7. What this list does not settle

- **A size.** A pattern says what happens, and not how much. §9 and §10 of `MODEL.md` carry the
  sizes.
- **Whether each "partly" matters.** That depends on the questions that users ask, and nobody has
  measured that.
- **More of each source.** One chunk of Alibaba, and what the Meta paper states. The Meta data
  has a file of each parent call, which could give the spread of fan-out for one endpoint (S2).
