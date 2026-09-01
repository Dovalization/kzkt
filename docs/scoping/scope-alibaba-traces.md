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

`docs/MILESTONE-11.md` left the eighth-archetype question with a trigger: revisit when a real
import produces an unmapped node that is obviously a missing kind, _"driven by a real skip
report, not by matching a competitor's catalog."_ `rpctype` is that report, frequency-weighted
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

`docs/MILESTONE-44.md` dropped the edge chip partly on the grounds that _"25 of the corpus's 29
`fanout` declarations are `1`: a mark that says nothing on 86% of edges."_ That reasoning was
about the CHIP, which drew on every edge whether or not it had anything to say, and it survives.
What does not survive is the implied premise that fan-out of one is the normal case. **Our corpus
is at 86% where production is at 62%**, so the starters under-represent the thing
`fanout.into-loaded-dependency` exists to catch.

A service that calls anything calls a mean of **3.56 distinct things**.

Call-tree depth is reassuring rather than surprising: 43% of traces are one level deep, 20% two,
16% three, and 92% are three or shallower. The shipped starters at three to four levels are the
right shape.

## 5. What else this dataset could check, ranked

The release has three more tables. `MSRTMCR` carries per-service per-timestamp response times
and call rates **split by communication type** — `readdb`/`writedb`, `readmc`/`writemc`,
`consumermq`/`providermq`, `providerrpc`/`consumerrpc`, `http` — and `MSResource` carries CPU and
memory utilisation per instance. Both are chunked the same way.

1. **`queueingFactor` itself, against observed utilisation.** Join `MSResource.cpu_utilization`
   to `MSRTMCR`'s response time on `(timestamp, msinstanceid)` and plot latency against load.
   This is a direct test of `1/(1−ρ)` on production data rather than against a simulation of the
   model's own assumptions, and it is the most load-bearing formula in the solver. The caveat is
   real and worth stating before anyone runs it: CPU utilisation is not the `offered/capacity`
   that `walk.ts` divides by, it is the closest OBSERVABLE — and it is what an autoscaler reads,
   which `Node.autoscale` now models.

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

## 6. What it cannot check

No column carries **errors**, so `baseErrorRate`, the shedding model and every failure-combination
path stay unmeasured here. Nothing distinguishes a **retry** from a fresh call, so amplification
and `RetryPolicy` are out. There are no **timeouts**, no **circuit breakers**, and no cost. The
components most exercised by this project's own scenarios are the ones this dataset is quietest
about.

## 7. What would make any of the above wrong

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
