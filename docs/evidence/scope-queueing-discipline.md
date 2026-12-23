# The queueing discipline, settled in a testbed — 2026-09-01

`scope-alibaba-traces.md` §5 chased `queueingFactor` through forty million production calls and
ended by saying the question was **unresolvable from a production trace**: two independent load
proxies both showed flat latency, neither observed a system near capacity, and a model too
pessimistic near ρ=1 is indistinguishable in such data from a fleet that never goes there. It
named the instrument that would settle it — a system driven to saturation on purpose.

This is that, and it is smaller than a downloaded benchmark: **a controlled testbed is the one
setup where ρ is KNOWN rather than proxied**, which is precisely what sank both production
attempts. CPU utilisation was not ρ. An instance's busiest minute was not its capacity.

~~**Nothing here is built.**~~ **Built, in five commits ending `ab132ce` (2026-09-01) — §15.** The
finding was larger than either of those, and the reason to be careful about it was that both of
those shrank on inspection. This one grew twice (§10, §11) and then landed.

---

## 1. The testbed — SUPERSEDED, see §10

**The table below was measured with a broken instrument and is kept only because §10 explains
what it got wrong.** Its arrivals were driven by `setTimeout`, which clamps at a millisecond, so
every row with more than a few slots ran at a lower ρ than its own label. The conclusion survived
and grew; these particular numbers did not.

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

~~**Recommended before anything else:** classify the fourteen components.~~ — **done, §6.**
It changed the answer: nine components are genuinely parallel and §2 holds for them, two are
compute-bound and unverified, and **two reverse** — Redis is single-threaded, so `1/(1−ρ)` is
right for the part of its service time that actually queues. The repair is therefore not a global
constant, which is the finding that matters.

---

## 6. The reading exercise, done — and it splits the registry three ways

§5 recommended classifying the components before anyone acts on §2, on the grounds that it
costs nothing and decides whether the table is real. Done, and the answer is better than a
blanket claim: **the finding holds for nine components, weakens for two, and reverses for two.**

**Genuinely parallel — the implied `c` is real, and §2's overstatement stands.**
`net.api_gateway` (90), `net.load_balancer` (100), `cache.cdn` (200), `compute.app_server` (36),
`queue.broker` (90), `stream.log` (160), `storage.nosql` (36), `storage.search` (30),
`storage.sql` (24). Every one of these spends its request holding a connection open while
something else works — `compute.app_server`'s own summary says it "queues behind whatever it
calls". The requests in flight are real and concurrent, the "servers" are the waits, and M/M/c
is the honest model.

**Compute at the bottleneck — the implied `c` needs cores to back it.** `storage.vector` (15) is
approximate nearest-neighbour search, which is graph traversal rather than waiting; `compute.worker`
(25) is whatever the job does. Fifteen concurrent HNSW traversals need fifteen cores or they
time-slice, and time-sliced requests do not each finish in the uncontended `p50`. Plausible on a
large instance, unverified, and the smallest overstatement in the table anyway.

**And two reverse.** `cache.redis` and `storage.keyvalue` both imply `c = 50` and **Redis executes
commands on a single thread** — that is the engine's defining property, and both components' own
`confidence` notes name Redis. Their 50 in flight are requests on the wire, not commands in
service: the 1 ms `p50` is dominated by a network round trip, and the part that queues behind a
serialisation point is a small fraction of it. For the portion that actually queues, `c = 1` is
right and `1/(1−ρ)` is the correct model.

**That is the most useful thing in this file**, because it means the repair is not a global
constant. A correct model needs to know, per component, how much of `serviceTimeMs` is served in
parallel and how much serialises — which is a registry field nobody has proposed, and a larger
change than swapping one formula for another.

## 7. A coherence check that passes, worth recording because it could have failed

`concurrency` and the implied `c` are different quantities — an admission ceiling against a
Little's Law in-flight count — and nothing has ever compared them. They are consistent on all
thirteen: `c ≤ concurrency` everywhere, with the tightest margin on `compute.app_server`
(36 against 128) and `storage.vector` (15 against 64).

The direction is the meaningful part. `c > concurrency` would say a component saturates at a rate
it cannot admit enough requests to reach, which is incoherent in the same way §3 of the Little's
Law check was — and the check shipped in `218ede0` tests the other inequality, so this one was
genuinely unguarded. It passes on all thirteen, so there is nothing to fix and no reason to add a
second check for a thing the numbers already do.

---

## 8. Three measurements that resize this, taken before acting on it

§2's table is stated at ρ = 0.7, 0.9 and 0.95. Nobody had checked which of those the product
actually reaches, and the honest answer changes the number.

**The corpus operates at ρ = 0.25–0.85, and above that it saturates outright.** Every shipped
starter, at the traffic multipliers its scenario drives through:

| scenario / node        | traffic |    ρ | model | M/M/c | overstated |
| ---------------------- | ------: | ---: | ----: | ----: | ---------: |
| `ingest` / `events`    |      1× | 0.40 |  1.7× | 1.00× |       1.7× |
| `checkout` / `mailer`  |      2× | 0.62 |  2.7× | 1.00× |       2.7× |
| `checkout` / `records` |      4× | 0.60 |  2.5× | 1.00× |       2.5× |
| `feed` / `posts`       |      4× | 0.51 |  2.0× | 1.00× |       2.0× |
| `ingest` / `events`    |      2× | 0.81 |  5.2× | 1.02× |       5.1× |
| `checkout` / `ledger`  |      4× | 0.81 |  5.3× | 1.05× |       5.0× |

**So the overstatement in the operating range is 1.3× to 5×, not 10× to 20×.** The higher rows
of §2's table describe utilisations the corpus passes straight through into saturation. Rows at
ρ > 1 were briefly in a draft of this section at 38× and are struck: above 1 the queue is
unbounded, neither model applies, and the 66.7× the solver reports there is the
`MAX_UTILISATION_FOR_LATENCY` clamp — a rendering choice so a chart can draw something, not a
claim about queueing.

**And the term carries the entire load response.** Forcing `queueingFactor` to 1 and re-solving:

| scenario   |    1× |    2× |    4× |
| ---------- | ----: | ----: | ----: |
| `checkout` |  97.9 | 109.0 | 144.0 |
| ...with 1  |  89.0 |  89.0 |  89.0 |
| `ingest`   | 116.5 | 225.2 | 292.5 |
| ...with 1  |  83.0 |  83.0 |  83.0 |

**Flat. Perfectly flat.** Nothing else in the model makes latency respond to traffic at all —
error rates are untouched, because shedding is capacity-driven and separate. This is the fact
that should govern any decision here and it was not written down anywhere: the product's central
interaction, turn the traffic up and watch it degrade, is this one term and nothing else.

**A defence of the current model, tested and refuted.** The obvious rescue is that §1's testbed
used Poisson arrivals — the friendliest process a queue ever sees — and that real traffic is
burstier, so real degradation would start earlier than M/M/c predicts. `testbeds/bursty-arrivals.mjs`
tests exactly that, same rig, arrivals clumped at the same mean rate:

| slots |   ρ | Poisson p99 | bursty p99 | M/M/c | model |
| ----: | --: | ----------: | ---------: | ----: | ----: |
|    16 | 0.7 |        1.07 |       1.14 |  1.03 |  3.33 |
|    16 | 0.8 |        1.07 |       1.15 |  1.10 |  5.00 |
|    36 | 0.8 |        1.06 |       1.06 |  1.02 |  5.00 |

**It does not rescue it.** Burstiness moves p99 by 7% where the model is out by 400%; parallelism
absorbs the clumping, which is most of what parallelism is for. Recorded because it is the first
argument anyone will reach for, including whoever reads this next.

## 9. So what to do — and the honest shape of the choice

There is no longer a modelling defence for `1/(1−ρ)` in this registry's operating range. Both
attempts to build one failed: the parallelism is real for nine of thirteen components (§6), and
burstiness does not close the gap (§8).

What remains is a **product** argument, and it should be made as one rather than dressed as a
technical one. Replacing the term with M/M/c would make every board flat from 1× to 4× and then
cliff. That is more faithful to a system with 36-way parallelism and it deletes the demonstration
the product is built around.

**Recommendation: change nothing in the solver, correct the record, and treat this as a decision
someone takes deliberately rather than one this file takes by arithmetic.** Specifically:

1. The claim in `CLAUDE.md` that `p50` is "overstated 15–73% by the M/M/1 factor" is the AT-REST
   figure and does not say so. In the loaded regime the scenarios drive through it is 1.3–5×.
   That is a correction to the record, not a change of position, and it is the one piece of this
   that is unambiguously owed.
2. Anything built on top of the sizing claim — "the maths runs at single-digit percent error" —
   has to exclude the congestion term, which is out by more than that above ρ ≈ 0.5.
3. The `queueingFactor` docstring's self-assessment, _"wrong in every detail and right in the only
   respect that matters"_, is still the right posture. §8's first table is what "wrong in every
   detail" costs, and it should be quantified there so nobody re-derives it.

**What would actually settle it** is not another queueing model. It is a measured p99-against-ρ
curve from a real service with known parallelism — where real means service times with real
variance, arrivals with real structure, and the ordinary interference (pool limits, pauses,
retries) none of these models has. That is a different experiment from either testbed here, and
until someone runs it, both the current term and its replacement are choices about what to show
rather than findings about what is true.

---

## 10. §1's instrument was broken, and the corrected one makes the finding bigger

`saturation.mjs` drove arrivals with `setTimeout`, which clamps at about a millisecond. At c=36
and ρ=0.9 it asks for a 0.3 ms gap and gets 1 ms — so it measured a system at roughly ρ=0.3 while
printing 0.9. **Only its c=1 rows were honest**, which is precisely why those tracked theory and
the wide ones looked flat: the wide ones were not at the utilisation on their own label.

`testbeds/mgc-virtual-clock.mjs` replaces it. M/G/c on a virtual clock — no timers, exact ρ,
300k requests a run. It is a measurement instrument and not a proposal: CLAUDE.md rules out
discrete-event simulation for the SOLVER, and checking a closed form against one is how a closed
form gets checked.

**p99 inflation over an unloaded queue:**

| c=1 service         | ρ=0.5 | ρ=0.7 | ρ=0.8 | ρ=0.9 |
| ------------------- | ----: | ----: | ----: | ----: |
| exponential (CV=1)  |  1.96 |  3.21 |  4.83 | 10.93 |
| **model `1/(1−ρ)`** |  2.00 |  3.33 |  5.00 | 10.00 |

| c=36 service           | ρ=0.5 | ρ=0.7 | ρ=0.8 | ρ=0.9 |
| ---------------------- | ----: | ----: | ----: | ----: |
| deterministic          |  1.00 |  1.07 |  1.21 |  1.51 |
| lognormal p99/p50=3.75 |  1.01 |  1.01 |  1.01 |  1.04 |
| exponential (CV=1)     |  1.02 |  1.02 |  1.03 |  1.06 |
| lognormal p99/p50=20   |  1.01 |  1.00 |  1.00 |  1.05 |
| **model `1/(1−ρ)`**    |  2.00 |  3.33 |  5.00 | 10.00 |

The c=1 row reproducing M/M/1 to two digits is the control that says the rig is right.

**And the second defence dies with the first.** §8 refuted burstiness; this refutes variance.
The intuition was that real services have variable service times and variance is what makes
queues bite — true at c=1, and at c=36 it goes the other way. A heavy-tailed p99 is already
dominated by the service tail, so queueing adds proportionally less: the flattest row in the
table is the most variable one.

So three separate rescues of `1/(1−ρ)` have now been tried and measured: parallelism is real for
nine of thirteen components, burstiness moves p99 by 7%, and variance flattens rather than
steepens. **At the parallelism this registry declares, the true inflation at ρ=0.9 is about 1.05×
against a model that says 10×.**

---

## 11. Kingman covers all three cases at once, and Erlang-C alone fails unsafely

§10 left the model as exact-in-parallelism and blind to service variability. Kingman in the
Allen–Cunneen form closes that with one multiplicative term:

    inflation = 1 + waitRatio(servers, ρ) × (Ca² + Cs²) / 2

At `Ca² = Cs² = 1` the term is 1 and this **is** Erlang-C, so it extends §10 rather than
replacing it. At one server it is `1 / (1 − ρ)`. At `Cs² = 0` it is M/D/1. Exact for M/M/1,
M/D/1, M/G/1 and M/M/c; approximate only for the general multi-server case.

Measured against the simulator, mean latency inflation, error against a run:

| c   | service             |   ρ | simulated | Erlang-C alone | with Kingman |
| --- | ------------------- | --: | --------: | -------------: | -----------: |
| 1   | deterministic       | 0.9 |      5.44 |       **+84%** |        +1.1% |
| 1   | lognormal 3.75      | 0.9 |      7.16 |       **+40%** |        +0.8% |
| 1   | heavy tail (p99×20) | 0.9 |     22.69 |       **−56%** |        +8.6% |
| 4   | heavy tail          | 0.9 |      5.36 |       **−45%** |       +15.1% |
| 36  | heavy tail          | 0.9 |      1.33 |       **−15%** |        −0.8% |
| 36  | lognormal 3.75      | 0.9 |      1.09 |          +2.6% |        −0.9% |

**The sign is the point.** Erlang-C alone understates a heavy-tailed service by 15–56%, and
understating congestion is the direction this project does not accept — the same standard that
kept `1/(1−ρ)` defensible while it was merely too pessimistic. Kingman holds near one percent
almost everywhere and never understates by more than that.

**And `Cs²` is derivable, like the parallelism was.** `p99 / p50 = exp(2.326 σ)` inverts to σ,
and `Cs² = e^{σ²} − 1`, reading the pair as log-normal — the same shape `walk.ts` already fits a
latency distribution to, so it adds no assumption the model was not making. An app server's
declared 3.75 ratio is `Cs² ≈ 0.38`: **less** variable than exponential, so assuming 1 overstates
it.

`Ca²` is fixed at 1 rather than exposed. Nothing in the schema can say how bursty a node's
arrivals are, so a parameter for it would be a knob no caller could turn, and §8 measured
burstiness at 7% against a model out by 400%. It becomes a parameter the day something can supply
one.

**What this does NOT solve is the Redis pair.** Their problem is parallelism, not variability:
`storage.keyvalue` declares p50 1 / p99 4, so `Cs² ≈ 0.44`, and at the c=50 its own throughput
implies it still lands near 1.0 where the truth is higher. §6's carve-out is unchanged and is
still the next step.

---

## 12. The two corrections do not oppose here, and that is the danger

The theory says they should. Modelling parallelism makes the mid-range more optimistic;
modelling a heavy service tail makes saturation more pessimistic. Applying only the first is how
a model ends up looking safe exactly where it is not.

**In this registry they both point the same way.** `Cs² = 1` — exponential — sits at
`p99 / p50 ≈ 6.93`, and every declared ratio in the corpus is tighter than that:

| component            | p99/p50 |   Cs² | variability term |
| -------------------- | ------: | ----: | ---------------: |
| `net.api_gateway`    |    3.33 | 0.307 |         **0.65** |
| `compute.app_server` |    3.75 | 0.381 |         **0.69** |
| `cache.redis`        |    4.00 | 0.426 |         **0.71** |
| `compute.worker`     |    4.40 | 0.500 |         **0.75** |
| `queue.broker`       |    5.00 | 0.614 |         **0.81** |
| `storage.sql`        |    5.33 | 0.679 |         **0.84** |
| `storage.nosql`      |    6.00 | 0.810 |         **0.90** |

Thirteen of thirteen below 1. So the variability term would be a SECOND optimistic correction
rather than a counterweight, and the two together strip out all the conservatism at once.

**On numbers nobody measured.** Not one `serviceTimeMs` in the corpus is `benchmarked` — six are
`estimate` and eight `rule_of_thumb`. A guessed tail buying the model headroom is the exact
failure this file has been circling, one level up.

## 13. The gate, and why the answer is not "go and benchmark them"

`serviceTimeVariability` refuses to go BELOW exponential unless the pair was measured, and never
gates the pessimistic direction — a fat tail raises `Cs²` above 1 on any provenance, because a
model may always be told it is in more trouble than it thought.

That makes the term **inert on the corpus as it stands**, which a test asserts at corpus level:
every component multiplies by exactly 1, so the model is pure Erlang-C until somebody measures
something. If that test fails because a component became `benchmarked`, the feature is working.

**Benchmarking the registry is the wrong repair**, and the gate is why. A figure tagged
`benchmarked` now unlocks the optimistic direction, so a casual benchmark — one engine, one
instance type, one dataset — would be worse than the honest `rule_of_thumb` it replaced. That is
also consistent with what the project already claims: registry defaults are for reasoning, and
absolutes come from the user.

**The right repair already exists and needed connecting.** `import-traces.ts` observes a real p50
and p99 per service and stamps `{ source: "measured" }` on both, so `hasMeasuredServiceTime` reads
node provenance first and the component's tier second. A design built from a real export earns
the variability term with nobody tagging anything — which is CLAUDE.md's sizing claim expressed
as arithmetic rather than as a paragraph.

Two things it deliberately refuses. **A measured median under an assumed tail** is not enough:
the ratio is the whole input, and that shape is the ordinary output of the importer's
`TAIL_SAMPLE_FLOOR` rather than a hypothetical. And **`derived` is not `measured`** — that
distinction exists so the importer can be honest about back-computing `rpsPerReplica`, and
laundering it here would spend it.

---

## 14. The Redis carve-out, and the field it needed

§6 said the correct repair "needs to know, per component, how much of `serviceTimeMs` is served
in parallel and how much serialises — which is a registry field nobody has proposed." It turns
out to need **one** number rather than two, because the second is derivable from the first.

`capacity.parallelServers` is how many requests the resource that queues serves at once. Absent —
which is eleven of thirteen components — it resolves to `rpsPerReplica × p50`, the count held at
saturation, and the contended share works out to exactly 1: the whole service time queues, which
is today's behaviour and what `nodeCongestion` reduces to.

Redis declares 1, and the split follows without a second field:

    contendedShare = parallelServers ÷ (rpsPerReplica × p50)
    congestion     = 1 + contendedShare × (parallelQueueingFactor(…) − 1)

At 50,000 rps a command takes **20µs**, so a fiftieth of the declared millisecond queues behind
the one thread and the other 980µs is a network round trip that queues behind nothing.

| ρ   | today `1/(1−ρ)` | naive c=50 | **damped c=1** |
| --- | --------------: | ---------: | -------------: |
| 0.7 |           3.33× |      1.00× |      **1.05×** |
| 0.9 |          10.00× |      1.07× |      **1.18×** |

**Bracketed by the two readings that are each wrong alone**, which is the shape §6 predicted:
treating the whole millisecond as single-server overstates tenfold, treating it as 50-way
parallel says it never queues. Neither needed to win.

**Two schema checks, both of which fire.** A declaration above the in-flight count asserts servers
that are idle at the component's own stated capacity — arithmetic error, not a configuration — and
it is caught with the number spelled out. And `parallelServers` joined `CITED_CAPACITY_FIELDS`, so
declaring it without a confidence tier fails the build. Both were verified by breaking the YAML
and watching them fire, rather than assumed from the code.

**A mutation found a branch nothing tested.** Removing the `Math.min(1, …)` clamp on the share
passed every test in the file. The schema check keeps the declaration below the in-flight count,
but it runs on the REGISTRY, and a node's params override `rpsPerReplica` and `serviceTimeMs`
afterwards — turn Redis's throughput down far enough and the share exceeds 1, inflating more
service time than exists. There is a test now.

**And a fixture that quietly tested nothing.** The simulation check for the damping was first
written with 2 rps against a 500ms median, which holds 1.0 in flight — making the share 1 rather
than the 2% it was meant to exercise. The run caught it. It reads 100 rps now, which puts 10ms on
the thread and 490ms elsewhere.

---

## 15. What landed, and what the audit of it found

Five commits, in the order the sections above earned them: the closed form for a queue with more
than one server (§10); Kingman, so one formula covers all three service regimes (§11); the gate
that keeps a guessed tail from buying headroom (§13); `parallelServers`, and the Redis carve-out
it makes expressible (§14); and the wiring, `ab132ce`, which replaced `queueingFactor` with
`nodeCongestion` in the walk and in `design/fix.ts`'s replay. Every offered, served and
utilisation figure in the parity corpus is identical to the last digit; every loaded latency
moved, and the header of `tests/simulation/solver-parity.test.ts` records the move.

The wiring exposed two defects that the five sections above could not have seen, because they
were about the term and not about what it composes with. `min(service × congestion, service +
drain)` only ever reached the drain because `1/(1−ρ)` ran away to 66×, so under a congestion of
1.12 a node at 323% offered reported 20ms; and `fix.ts` held a second copy of the latency
expression and proposed one replica for a design firing at one replica. Both are fixed, and the
first fix over-generalised: the full-queue branch now fires from the first refused request,
which every shipped component reaches at its `shedAbove`, and every scenario steps there.

**That, and eleven other things, are in `scope-simulation-audit.md`**, which read the whole
simulator against its own reasoning the same day. Two belong to this file's subject and are
recorded there with measurements: the mean-derived factor applied to both quantiles was
explained in `walk.ts` with the mechanism from the wrong regime — at wide parallelism the
distribution narrows rather than widens, so the p99 is overstated and the **p50 understated by
2–8% at ρ ≥ 0.9**, the first number in the model known to err in the unsafe direction — and the
drain branch above. `docs/reference/MODEL.md` §2 is now the canonical statement of the congestion model;
this file stays as the record of how it was arrived at.

_Corrected on 2026-12-07: the simulated M/M/c figures behind the 2–8% above were up to 7% from the
exact values. At c = 36 and ρ = 0.95, the exact p50 is 1.581 and the exact p99 is 1.132. So the
p50 is 13% low there, and the p99 is 22% high. At ρ ≥ 0.9 and 15 to 200 servers, the p50 is up to
14% low. `docs/reference/MODEL.md` §2.3 has the exact values._
