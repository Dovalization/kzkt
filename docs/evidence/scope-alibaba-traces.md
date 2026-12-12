# The model, checked against forty million production calls — 2026-09-01

`scope-p50-reopened.md` §6 said the fact that decides the p50 item was unknown: whether real
measured service times land in the shape band the queueing approximation covers. It is known
now, and the answer inverts the prediction the note was written on.

Two other things fell out of the same data without being asked for, and one of them contradicts
a corpus assumption that a shipped decision rests on.

**Nothing here is built.** This is measurement.

---

## 1. What was fetched, so it can be fetched again

Alibaba's `cluster-trace-microservices-v2022` — call graphs from a production fleet of ~20,000
microservices, published under their open trace programme. The whole release is ~2 TB, which is
why the first read of it in `scope-p50-reopened.md` assumed it was out of reach. **It is chunked
at three minutes**, and one chunk is about 200 MB:

```
BASE=https://aliopentrace.oss-cn-beijing.aliyuncs.com/v2022MicroservicesTraces/CallGraph
curl -sL -o CallGraph_0.tar.gz "$BASE/CallGraph_0.tar.gz"      # 213 MB, ~40s
```

Three chunks from separated points in the release — `_0`, `_200`, `_600` — give **39,945,871
calls**, and the analysis below runs in about seventy seconds of Python.

`MSCallGraph`'s columns are `timestamp, traceid, service, rpc_id, rpctype, um, uminstanceid,
interface, dm, dminstanceid, rt`. `um`/`dm` are the calling and called microservice, `rpc_id` is
a dotted path locating the call in its trace's tree, and `rt` is the observed response time in
**integer milliseconds**.

## 2. The shape of a real service time — the p50 item's missing fact

Self time, computed exactly as `otel-import/timing.ts` does it: a call's `rt` less the sum of
its DIRECT children's, floored at zero. That is what `serviceTimeMs` means — a component's own
work, not the round trip its caller sees.

The band is `p99/p50 ∈ [3.3, 8.5]`, where `scope-p50-reopened.md` §2 measured the queueing
approximation to be within about 10%.

| self p50 ≥ | services |  p25 | median |   p75 | flat (<3.3) | in band | wide (>8.5) |
| ---------: | -------: | ---: | -----: | ----: | ----------: | ------: | ----------: |
|        1ms |      731 | 3.00 |   7.00 | 20.50 |         30% | **25%** |         45% |
|        3ms |      203 | 3.44 |  10.25 | 24.25 |         21% | **23%** |         57% |
|        5ms |      119 | 3.00 |   7.80 | 18.80 |         29% | **23%** |         49% |

**About a quarter of production services sit where the approximation is accurate.** The registry
ships shapes from 3.33 to 6.00; the real interquartile range is roughly 3 to 20.

**And the prediction was backwards.** `scope-p50-reopened.md` was written on the risk of a
measured tail being FLATTER than the registry's — `p99/p50 ≈ 1.5`, the example in the commit
message that shipped `serviceTimeP99Ms`. Flat shapes are a real minority at 21–30%. The larger
population is **wider**, at 45–57%, which the same error surface says understates the p50 by up
to 26% at ratio 10 and 57% at ratio 16 — so occupancy reads low and `queueing` fires late.

Both directions understate. That does not change; which one dominates does.

**The sharpest statement of the risk is now evidence-backed.** `serviceTimeP99Ms` and the trace
importer take a user off registry defaults — which are in band by construction — and onto a
distribution where a quarter of the mass is in band. The item is not "a secondary number for the
shapes we ship". It is "the approximation covers a minority of real inputs".

## 3. The archetype question — asked by Phase 11, and it does not fire

`docs/roadmaps/11-a-richer-registry.md` left the eighth-archetype question with a trigger: revisit when a real
import produces an unmapped node that is obviously a missing kind, _"driven by a real skip
report, not by matching another project's catalog."_ `rpctype` is that report, frequency-weighted
across a real fleet rather than a catalogue:

| kind      |      calls |  share | archetype        |
| --------- | ---------: | -----: | ---------------- |
| `mc`      | 16,502,203 | 41.31% | `cache`          |
| `rpc`     | 10,524,411 | 26.35% | `service`        |
| `http`    |  8,786,547 | 22.00% | `service`        |
| `db`      |  3,174,640 |  7.95% | `datastore`      |
| `mq`      |    683,412 |  1.71% | `queue`/`stream` |
| `UNKNOWN` |    261,949 |  0.66% | —                |

**Five kinds, all mapping onto the existing seven, and no sixth bucket at 99.3% coverage.**
Invariant 9 has been an assertion since Phase 1; this is the first evidence for it.

One fact worth keeping for its own sake: **cache calls are the single largest category**, more
than RPC and HTTP together. A model in which the cache is a supporting component and the service
tier is the subject has the emphasis of a real system backwards.

## 4. Fan-out, which nobody asked about and which contradicts the corpus

`rpc_id`'s tree gives both of these directly.

| repeat calls to the same callee, from one parent |     count |  share |
| -----------------------------------------------: | --------: | -----: |
|                                               ×1 | 1,739,548 | 61.79% |
|                                               ×2 |   721,088 | 25.62% |
|                                            ×3–×4 |   197,944 |  7.03% |
|                                              ≥×5 |       ... |  5.56% |

Mean 2.15. **Production fans out past one on 38% of caller-callee relationships.**

`docs/roadmaps/44-the-board-reads-at-every-distance.md` dropped the edge chip partly on the grounds that _"25 of the corpus's 29
`fanout` declarations are `1`: a mark that says nothing on 86% of edges."_ That reasoning was
about the CHIP, which drew on every edge whether or not it had anything to say, and it survives.
What does not survive is the implied premise that fan-out of one is the normal case. **Our corpus
is at 86% where production is at 62%**, so the starters under-represent the thing
`fanout.into-loaded-dependency` exists to catch.

A service that calls anything calls a mean of **3.56 distinct things**.

Call-tree depth is reassuring rather than surprising: 43% of traces are one level deep, 20% two,
16% three, and 92% are three or shallower. The shipped starters at three to four levels are the
right shape.

## 5. `queueingFactor`, against observed load — and why the answer is "not from here"

§5 of the first draft ranked this as the one worth doing, on the grounds that every error figure
this project has about its own latency model comes from simulating the model against its own
assumptions. Done, and it is the largest finding here.

`MSMetricsUpdate` carries `cpu_utilization` per instance per minute and `MCRRTUpdate` carries
`providerrpc_rt` — what that instance took to ANSWER — on the same one-minute grid. Joined on
`(timestamp, msinstanceid)`, **one row per instance-minute**: 1,018,614 observations across
8,392 services, each normalised against its own quiet baseline.

| cpu       |       n | observed | M/M/1 | M/M/16 |
| --------- | ------: | -------: | ----: | -----: |
| 0.05–0.10 | 221,162 |     0.99 |  1.08 |   1.00 |
| 0.20–0.25 |  94,055 |     1.05 |  1.29 |   1.00 |
| 0.30–0.35 |  18,432 |     1.06 |  1.48 |   1.00 |
| 0.40–0.45 |   6,406 |     1.00 |  1.74 |   1.00 |
| 0.50–0.55 |   1,887 |     0.98 |  2.11 |   1.00 |
| 0.65–0.70 |     664 |     0.80 |  3.08 |   1.02 |
| 0.75–0.80 |     281 |     0.93 |  4.44 |   1.07 |
| 0.80–0.85 |     223 |     0.93 |  5.71 |   1.13 |

**Observed latency is flat to 85% CPU.** It does not climb at all.

**The deduplication is not housekeeping.** The first run of this joined 13,988,694 rows and got
the same curve — but 95% of them were duplicates. The release's documented topological
inconsistencies surface here as keys repeated tens of thousands of times in a file holding three
timestamps: `MS_61753_POD_20` carries 524,288 rows where the honest maximum is three, and a few
such keys can own a bin outright. The table above is what survives one row per instance-minute,
and it is the same curve — which is the only reason the first number is worth mentioning. Any
further work on this release wants that filter from the start.

### The alternative that fits, and it is one the registry already states

A result that contradicts queueing theory this badly indicts the measurement first, and the
obvious suspect is that **CPU utilisation is not ρ**. A multi-core, multi-threaded service at 80%
CPU is not a single server at `ρ = 0.8`; it is `c` servers, and M/M/c delay stays at 1.0 until ρ
is very close to one and then goes vertical. Computed rather than asserted:

| cpu   | observed | c=1 (the model) |  c=4 | c=16 | c=128 |
| ----- | -------: | --------------: | ---: | ---: | ----: |
| 0.225 |     1.05 |            1.29 | 1.00 | 1.00 |  1.00 |
| 0.425 |     0.98 |            1.74 | 1.05 | 1.00 |  1.00 |
| 0.625 |     0.95 |            2.67 | 1.21 | 1.01 |  1.00 |
| 0.775 |     0.88 |            4.44 | 1.61 | 1.07 |  1.00 |

**Any `c` from 16 up fits the observation; `c = 1` does not.** And the registry already declares
what `c` is — `concurrency` is 128 on `compute.app_server`, 512 on `net.api_gateway`, 1024 on
`storage.nosql`. The model holds that number, uses it for occupancy and `inFlightRatio`, and
applies a **single-server** delay formula to a fleet-level utilisation.

Checked within services rather than across them, to control for the selection in the table above
— 26 services observed both quiet (<25% cpu) and busy (>55% cpu):

```
  p10 0.94x   p25 1.00x   median 1.07x   p75 1.12x   p90 1.33x
  services that got slower at all: 35%
  M/M/1 over that range predicts about 1.7x
```

### The request-based test, and why it does not rescue the finding

The objection above was tested rather than argued: a load fraction built from `providerrpc_mcr`
against each instance's own busiest minute, with no CPU in it. Ten chunks spread across the
release, 9,568,193 usable instance-minutes over 370,696 instances, 70 million duplicate rows
dropped.

| load    |         n | observed | M/M/1 | M/M/16 |
| ------- | --------: | -------: | ----: | -----: |
| 0.0–0.1 | 1,716,575 |     1.00 |  1.05 |   1.00 |
| 0.5–0.6 |   520,784 |     0.99 |  2.22 |   1.00 |
| 0.9–1.0 | 1,163,600 |     1.04 | 20.00 |   1.98 |

Flat again. **And it settles nothing, because a peak is not a capacity.** If an instance's
busiest observed minute is a tenth of what it could serve, then "load 0.9–1.0" on that scale is
`ρ ≈ 0.1`, where M/M/1 predicts 1.11× against the 1.04× observed. The flat curve is exactly what
the model predicts for a fleet that never approaches saturation, so the test cannot tell the two
explanations apart. This was pre-registered as the measurement that would close the objection,
and pre-registering it that way was a mistake — the flaw is in the instrument, not the result.

### What is actually established: the fleet runs nowhere near saturation

The CPU distribution from the same join is the durable finding here, and it reframes everything
above:

| cpu       | share of instance-minutes |
| --------- | ------------------------: |
| under 15% |                    62.16% |
| under 25% |                    89.88% |
| under 35% |                    97.00% |
| under 55% |                    99.61% |
| **≥ 70%** |                **0.112%** |

**Nine instance-minutes in ten are under 25% CPU.** At that utilisation `1/(1−ρ)` predicts about
1.2× and the measurement is 1.00 — an overstatement of roughly twenty percent, not five hundred.

So the headline this section carried on its first draft — a 5× divergence — **rests on about a
thousand observations out of 863,655**, in the one regime where CPU is least defensible as a
stand-in for ρ. It is struck. The table is left in place because it is what was measured, but it
is a tail of the data and was quoted as though it were the body.

### Where that leaves the discipline question

**Unresolved, and now known to be unresolvable from this release.** Two independent load proxies
both show flat latency; neither observes a system near capacity, and a model that is too
pessimistic near ρ=1 is indistinguishable, in data like this, from a fleet that never goes there.

What survives is narrower and still worth having:

- **In the regime real fleets occupy**, the model overstates congestion modestly — call it 20% at
  the median operating point. That is the safe direction and it is small.
- **`queueingFactor` is a single-server formula applied to a fleet-level utilisation**, and the
  registry already holds the `concurrency` that says how many servers there are. That remains an
  odd thing to be true whatever this data says, because it is an argument from the model's own
  fields rather than from measurement.
- **The regime the scenarios teach in — 4×, 8×, 16× traffic, nodes past their ceiling — is the
  one regime this dataset contains almost nothing of.** Which is not a criticism of the
  scenarios. It is the reason a production trace cannot validate them.

~~**What would resolve it**~~ — **resolved 2026-09-01 in a testbed; see
`scope-queueing-discipline.md`.** The instrument was smaller than the datasets named below: a
bounded-concurrency server with a known `c` and an exactly known ρ, which is the one setup where
neither of this file's two failed proxies can recur. At ρ=0.9 a single server measures 38× and a
sixteen-slot server 1.93×, where `queueingFactor` says 10× for both — so the shape depends on
parallelism, and every component here implies a `c` between 15 and 200.

The original note, kept because the reasoning about instruments was right:

> What would resolve it is latency from a system actually driven to saturation, which is a
> load-test artefact rather than a production trace. `DeathStarBench` and the Train-Ticket
> anomaly datasets are testbeds run to breaking point on purpose, and that is what makes them the
> right instrument for this question where a production fleet is the wrong one.

## 6. What else this dataset could check, ranked

The release has three more tables. `MSRTMCR` carries per-service per-timestamp response times
and call rates **split by communication type** — `readdb`/`writedb`, `readmc`/`writemc`,
`consumermq`/`providermq`, `providerrpc`/`consumerrpc`, `http` — and `MSResource` carries CPU and
memory utilisation per instance. Both are chunked the same way.

1. ~~**`queueingFactor` itself.**~~ — **done; §5.**

2. **The read/write split.** `readdb_mcr` against `writedb_mcr` per service is the production
   read:write ratio for datastores, and `readmc`/`writemc` the same for caches. Phase 46's write
   multiplier and `TrafficSegment`'s shares are both currently authored from judgement.

3. **Fleet sizes.** Distinct `dminstanceid` per `dm` is a replica count. `CLAUDE.md` settled the
   `replicas: 1` insertion default on the argument that _"3 is as arbitrary as 1, just less often
   wrong"_ — data makes one of them non-arbitrary. **That is a settled decision and this is not a
   proposal to reopen it**, only a note that the argument it was settled on has an answer now.

4. **Cache hit rate, inferred.** `readmc_mcr` against `readdb_mcr` for the same service is a
   proxy for how much of the read path the cache absorbs. Indirect, and `cache.redis` ships 0.85
   with no evidence at all behind it, so even a weak measurement moves it.

5. **Whether replicas of one service behave alike.** Per-instance rt spread would say. The model
   assumes homogeneity everywhere; if production disagrees that is a stated limitation rather
   than a number to tune.

## 7. What it cannot check

No column carries **errors**, so `baseErrorRate`, the shedding model and every failure-combination
path stay unmeasured here. Nothing distinguishes a **retry** from a fresh call, so amplification
and `RetryPolicy` are out. There are no **timeouts**, no **circuit breakers**, and no cost. The
components most exercised by this project's own scenarios are the ones this dataset is quietest
about.

## 8. What would make any of the above wrong

- **`rt` is integer milliseconds**, and 38% of all calls are recorded as `0.0`. Every ratio at a
  small median is inflated by that flooring, which is why §2 reports several floors rather than
  one number rather than pretending the resolution is not there.
- **`db`, `mc` and `mq` callees are almost all sub-millisecond**, so they fall under the
  resolution and contribute nothing to §2. There is therefore **no evidence here for
  `storage.nosql`'s 6.00 or `cache.redis`'s 4.00** — the components whose numbers are most
  specific are the ones this cannot see.
- **One vendor, one e-commerce fleet, nine minutes**, using Alibaba's own ARMS tracing. Published
  work also documents topological inconsistencies in these files; the analysis drops rows whose
  `rpc_id` is not a dotted path, which is that defect showing up as a shifted column.
- **Self time is computed from `rt`**, so it inherits everything above and adds the assumption
  that a parent's children are sequential rather than concurrent. Concurrent children make the
  subtraction over-subtract and understate self time.

## 9. Whether the own time of a call grows with its count of calls — 2026-12-08

Phase 56.5, step 6. The model holds the own time of a node fixed, however many calls each
request sends. A real service spends work on each call it sends: it encodes the request, opens or
takes a connection, and decodes the answer. This section asks whether the traces show that work.

**Method.** One chunk, `CallGraph_0`, with 10.7 million calls after duplicate rows and rows with a
shifted column are removed. `testbeds/alibaba/own-time.py` reproduces it. Each comparison stays
inside one endpoint, which is one interface of one callee, so two different services are never
compared. For each endpoint, the script compares the median own time at its two most common
counts of synchronous calls (`rpc`, `http`, `db` and `mc`). It uses only an endpoint with 30 calls
or more at each count, and an own time of 1 ms or more.

**The first pass cannot decide.** The trace does not say if the children of a call overlap. So
own time has two bounds. The bound `rt − Σ child` is low, and the bound `rt − max child` is high.
Each bound has an error that grows with the count of children. That error is as large as one child.

With both counts above zero, the two bounds disagree. The median that the low bound gives for each added call is 0 ms. The high bound gives 0.67 ms for the same median. With zero calls at the lower count,
own time falls when the count rises. A call with no recorded children is probably a call whose
children the trace lost.

**The test that can decide.** Each child of the call took less than 1 ms, so the trace records
it as 0. Then the two bounds are the same, and own time is exactly `rt`.

| What                                        |   p25 | Median |   p75 | Above 0 |
| ------------------------------------------- | ----: | -----: | ----: | ------: |
| Rank correlation of call count and own time | 0.136 |  0.289 | 0.434 |     92% |
| Own time added by each call, ms             |     0 |    0.5 |     1 |     52% |
| The same, as a share of own time            |     0 |    17% |  100% |     52% |

The filter keeps 66 endpoints and 55,859 calls. In each endpoint, the two counts are 1 and 2
calls. The median own time at one call is 2 ms. No endpoint shows own time that falls as calls
are added.

**What this shows.** In 92% of these endpoints, a request that sends more calls has more own time.
At the median, a second call adds 0.5 ms to an own time of 2 ms, which is 17%. **The model does
not show this.** A node with a `fanout` of 2 on its out edge has the same own time as one with a
`fanout` of 1. So the own time of a node that sends many small calls is low, and the error grows
with its fan-out. `docs/reference/MODEL.md` §7 records it as a limitation.

**What it does not show.**

- **Why own time grows.** The cost to send a call, and more work in a request that needs more data,
  look the same here. Both make the model low by the same amount. But they need different
  repairs: a cost for each call, or a larger own time for the node.
- **More than one added call.** No endpoint passes the filter at three calls or more.
- **A size that is exact.** `rt` is in whole milliseconds, so 0.5 ms is the median of a change
  from 2 ms to 3 ms in about half of the calls. The direction is clear. The size is a coarse
  estimate.
- **More than three minutes of one fleet.** The other two chunks of §1 were not read again.
