# The queueing discipline, settled in a testbed — 2026-09-01

`scope-alibaba-traces.md` §5 chased `queueingFactor` through forty million production calls and
ended by saying the question was **unresolvable from a production trace**: two independent load
proxies both showed flat latency, neither observed a system near capacity, and a model too
pessimistic near ρ=1 is indistinguishable in such data from a fleet that never goes there. It
named the instrument that would settle it — a system driven to saturation on purpose.

This is that, and it is smaller than a downloaded benchmark: **a controlled testbed is the one
setup where ρ is KNOWN rather than proxied**, which is precisely what sank both production
attempts. CPU utilisation was not ρ. An instance's busiest minute was not its capacity.

**Nothing here is built.** The finding is larger than either of those, and the reason to be
careful about it is that both of those shrank on inspection.

---

## 1. The testbed

`testbeds/saturation.mjs`, beside this file — a real bounded-concurrency server, not a simulation of one. `c`
slots, each held for a deterministic 10 ms, Poisson arrivals at a rate set as a fraction of the
true capacity `c / serviceMs`. Real timers, a real event loop, real queueing, and ρ exact by
construction.

| slots |    ρ | p50/S | p99/S | `1/(1−ρ)` | M/M/c |
| ----: | ---: | ----: | ----: | --------: | ----: |
|     1 | 0.50 |  1.16 |  5.12 |      2.00 |  2.00 |
|     1 | 0.70 |  2.07 |  8.48 |      3.33 |  3.33 |
|     1 | 0.90 | 12.27 | 37.96 |     10.00 | 10.00 |
|     4 | 0.50 |  1.03 |  1.82 |      2.00 |  1.09 |
|     4 | 0.70 |  1.05 |  2.86 |      3.33 |  1.36 |
|     4 | 0.90 |  1.87 | 10.99 |     10.00 |  2.97 |
|    16 | 0.50 |  1.04 |  1.08 |      2.00 |  1.00 |
|    16 | 0.70 |  1.04 |  1.28 |      3.33 |  1.03 |
|    16 | 0.90 |  1.06 |  1.93 |     10.00 |  1.37 |

**At the same utilisation, the number of slots changes latency by a factor of twenty.** At ρ=0.9
a single server is at 38× and a sixteen-slot server at 1.93×. `queueingFactor` says 10× for both.

The single-server rows are the control: with `c = 1` the model tracks a real queue closely, which
is what says the testbed is measuring queueing rather than something else.

## 2. The parallelism is not a missing field

The obvious objection is that the model has no `c` to use. It does, and it is the quantity the
Little's Law coherence check already computes:

**`c = rpsPerReplica × serviceTimeMs.p50`** — how many requests a replica holds at the moment it
saturates. That is the definition of the number of parallel servers.

| component            | implied `c` | ρ=0.7 model/real |       ρ=0.9 |      ρ=0.95 |
| -------------------- | ----------: | ---------------: | ----------: | ----------: |
| `storage.vector`     |          15 |       3.3 / 1.03 | 10.0 / 1.40 | 20.0 / 2.05 |
| `storage.sql`        |          24 |       3.3 / 1.01 | 10.0 / 1.21 | 20.0 / 1.61 |
| `compute.worker`     |          25 |       3.3 / 1.01 | 10.0 / 1.20 | 20.0 / 1.58 |
| `compute.app_server` |          36 |       3.3 / 1.00 | 10.0 / 1.12 | 20.0 / 1.38 |
| `storage.nosql`      |          36 |       3.3 / 1.00 | 10.0 / 1.12 | 20.0 / 1.38 |
| `net.load_balancer`  |         100 |       3.3 / 1.00 | 10.0 / 1.02 | 20.0 / 1.10 |
| `cache.cdn`          |         200 |       3.3 / 1.00 | 10.0 / 1.00 | 20.0 / 1.04 |

**Every component in the registry implies a parallelism between 15 and 200**, where the model
assumes one. Taken at face value it overstates congestion by 3× at ρ=0.7 and 7–20× at ρ=0.9.

## 3. The assumption this rests on, stated before anyone acts on it

`c = rps × p50` is the in-flight count at capacity **only if `serviceTimeMs` is uncontended** —
which is exactly how `DeclaredCapacity` defines it, "latency when comfortably below saturation" —
**and only if the parallelism is genuine rather than time-slicing.**

For I/O-bound work it is genuine. An app server holding 36 requests that are each waiting on a
database is really running 36 at once; the "servers" are the waits, not the cores, and M/M/36 is
the honest model. For CPU-bound work it is not: four cores time-slicing 36 requests do not each
finish in 12 ms, so a component like that would have `rpsPerReplica` and `serviceTimeMs` that
cannot both be right.

Most of this registry is the first kind. That is worth checking per component rather than
assuming, and it is the one thing that would shrink this finding the way the last two shrank.

**There is a second reading that makes it sharper rather than weaker.** If an app server's 36
in-flight requests are all blocked on a datastore, its own queueing contribution is nearly
nothing — the congestion is downstream, where the walk already models it. Applying `1/(1−ρ)` at
the app server then charges the same congestion twice, once where it happens and once where it
does not.

## 4. What it would cost, and what it would change about the product

`scope-solver-opportunities.md` §4 priced a `queueingFactor` replacement at "rewriting the core
latency model, re-deriving four scenarios' teaching thresholds, and re-pinning ~170 assertions".
That price is unchanged and is not the interesting part.

**The interesting part is what the board would show.** With congestion at 1.1× instead of 10× at
ρ=0.9, a node stops degrading visibly through the middle of its range and instead holds flat and
then falls off a cliff. That is how real systems behave — the Alibaba fleet sitting at 15% CPU is
the same fact from the other side — but it is a different product. "Turn the traffic up and watch
what breaks" currently shows a slope; it would show a step.

Which is more useful is a judgement, not a measurement. The slope is more legible and less true.

## 5. What is settled and what is not

**Settled:** the shape of a queue's delay curve depends entirely on its parallelism, `1/(1−ρ)` is
the `c = 1` case, and the model applies it to components whose own numbers imply `c` between 15
and 200. This is measured on a real system with an exactly known ρ, which neither production
attempt could offer.

**Not settled:** whether `rps × p50` is the right `c` for each component — §3 — and whether the
change is worth its price given what it does to the board.

**Recommended before anything else:** classify the fourteen components as I/O-bound or CPU-bound.
It is a reading exercise, it decides whether §2's table is real, and it costs nothing. If most
are I/O-bound, this becomes the largest open item on the solver. If most are CPU-bound, their
`rpsPerReplica` and `serviceTimeMs` are jointly wrong and that is a different repair.
