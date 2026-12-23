# A faster solver: three items, priced

**Date:** 2026-12-08. **Status:** a scope, not a decision. Items 0, 1 and 2 are built (§6).
§7 records a slowdown that was found on 2026-12-19.

The product owner asked for a scope of three items. They are a flat solver over typed arrays, a
cheaper retried edge, and the headroom ladder on more than one worker. An investigation read the
solver and measured it on an Apple M3 with 8 cores and Node 24.8. No file changed.

## 1. What the earlier note says, against today's code

`scope-solver-performance.md` gave the case for each item. Some of its figures are stale.

- **The retried edge is not 4.85× per round any more.** The search is a Newton search now
  (`retry-wait.ts:293-333`), started in the heaviest lobe of the mixture. The note records this
  in its later sections.
- **The bench today**, the mean of one solve:

  | Design    | Plain   | Each edge retried | Full thread pools |
  | --------- | ------- | ----------------- | ----------------- |
  | 51 nodes  | 1.00 ms | 2.44 ms           | 6.40 ms           |
  | 251 nodes | 4.95 ms | 12.37 ms          | 33.9 ms           |

- **The bench times traffic at 1× only.** From 1.5×, full thread pools start the ceiling search,
  and a solve costs 8 to 10 times more. A tree of 251 nodes takes about 48 ms at 16×, against
  5 ms at 1×. The ladder solves at those rates, so the bench does not time the case that costs
  most.
- **The clone cost has a figure.** At 251 nodes a `SolveResult` is 351 KB. Serialisation takes
  0.72 ms, and the copy back takes 1.39 ms on the receiving side.

## 2. The order

0. **Ladder benches (S).** `readLadder` on `checkout.fan-out`, the retried trees at 51 and 251
   nodes, a full pool at 51 nodes, and one rung at 16×. They report and do not assert. Without
   them, no item below has a figure to improve.
1. **A cache of the retried fit (S).** About 15 to 25% of a retried solve. The output does not
   change.
2. **The ladder on parallel workers (M).** About 2 to 3 times less wall time for the ladder. The
   output does not change. It reverses a choice that `CLAUDE.md` records.
3. **The flat solver (L to XL). Not now.** About 1.4 to 2.3 times, and not 12 times. Phase 56
   still moves figures, and a second solver would have to follow each move.

## 3. The retried edge

**Where the cost is.** `fitRetriedWait` (`retry-wait.ts:361-424`) fits the attempt mixture and
returns a quantile function. Each read of it runs a Newton search. Each step of the search costs
one `log`, and two `exp` for each lobe. Two callers make a fit:

- `walkDownstream` (`walk.ts:476-493`). It fits each child once for each node, segment and walk.
- `edgeSegmentLoads` (`edge.ts:569-586`). It fits each edge again after the solve settles.

**How many times.** On the retried tree of 251 nodes:

| Traffic | Rounds | Fits   | `normalCdf` calls |
| ------- | ------ | ------ | ----------------- |
| 1×      | 2      | 2,508  | 93,000            |
| 2×      | 5      | 31,150 | 1,220,000         |

The rounds do not explain the step from 1× to 2×. Each trial of the ceiling search makes a new
walk with an empty memo (`walk.ts:584-592`), so each trial fits each child again. A fit and its
two reads take about 1.7 µs in total, which is about a third of a retried solve.

| Option                                                           | Output    | Size | Gain                                      |
| ---------------------------------------------------------------- | --------- | ---- | ----------------------------------------- |
| (a) A cache of each fit, for one solve, keyed on its exact input | No change | S    | 12 to 15% of a retried solve              |
| (b) One `exp` for the CDF and the density, and no allocation     | No change | S    | 5 to 10% more                             |
| (b') A stored `1/σ`, Halley's method, or a table of `normalCdf`  | Moves     | S    | Not measured                              |
| (c) No second attempt when its mass is very small                | Moves     | S    | About 30% at 1×                           |
| (f) Keep the walk memo across trials, for nodes a trial misses   | No change | M    | Not measured. Each design with full pools |

- **(a)** keys on six values, and compares each bit for bit. They are the edge, the segment, both
  quantiles of the target, the failure rate and the count of parallel calls. It follows the congestion memo
  (`node.ts:825-846`). Each solve makes a new cache, so `solve()` stays pure. The same input
  repeats in 49% of fits on the retried tree at 1×, 41% at 2× and 51% at 8×. The fit after the
  solve settles also becomes a hit, so the edge panel and the walk read one value.
- **(c)** moves the p99 by up to 0.13% at the error rates of the registry. That is more than
  earlier moves that needed sign-off. It also puts a step into a function that the fixed point
  iterates, and `lognormal.ts:143-151` argues against that. Not recommended.
- **(f)** is the larger gain for the ladder. The count of walks grows about 12 times from 1× to 2×
  on each design with full pools, and not only on retried ones.
- **The fdlibm port changes this.** The port of `exp` and `log` (`MODEL.md` §8, item 29) puts both
  functions in JavaScript. That changes the cost of this search, and nobody has measured by how
  much. Measure (a) and (b) before and after the port.

**Proof.** Solve the corpus and the bench before and after, at more than one traffic factor and
with the designs that oscillate. Compare each value with `Object.is`.

## 4. The ladder on parallel workers

**Each solve is independent, and the ladder is not.** `solvedAt` (`traffic-sweep.ts:129-143`)
solves each rung from the start, with no warm start. But the ladder has four phases, and each
phase needs the answer of the one before it:

- **A.** The nine rungs at calm load (`traffic-sweep.ts:147`).
- **B.** Each step of 0.25 inside an interval where A found a break (`:148-153`). Up to 55 solves.
- **C1.** A storm solve at each rung below the first break (`:202`). It can run beside B, because
  A already says which rungs are below the first break.
- **C2.** When a rung does not recover, each step below it (`:205-208`).

**Wall time.** In Node, from the time of each solve, and with no cost for the workers:

| Design             | Today    | N = 2  | N = 4  | N = 8  |
| ------------------ | -------- | ------ | ------ | ------ |
| `checkout.fan-out` | 206 ms   | 116 ms | 62 ms  | 38 ms  |
| Tree, 251          | 366 ms   | 196 ms | 104 ms | 60 ms  |
| Retried, 251       | 1,209 ms | 671 ms | 387 ms | 253 ms |
| Full pools, 251    | 439 ms   | 254 ms | 146 ms | 105 ms |

Above four workers, the slowest single rung sets the time. A browser will probably give 2 to 3
times after the code is warm. The first ladder gives less, because each new worker compiles the
solver again. Nobody has measured the start or the memory of a worker.

**The design.**

- `readLadder` becomes a planner. From the answers so far, it gives the next batch of solves or
  the final `LadderReading`. One planner serves the inline path and the pool, so the two cannot
  answer differently.
- A rung replies with a summary, and not a `SolveResult`. The summary holds the outcome, and the
  status, utilisation and offered rate of each node. At 251 nodes it is 16.9 KB, and the main
  thread reads it in 0.06 ms.
- `solve-protocol.ts` gets a third kind of question, for one rung.
- The pool holds `min(4, max(1, hardwareConcurrency − 2))` workers, so one core stays free for
  the main thread and one for the live answer. The pool keeps its workers, so their compiled
  code stays warm.
- Each ladder has a generation. A new edit drops the queued solves of the old ladder, and the
  board ignores a reply from an old generation. The last reading stays on screen until the new
  one lands, as today.

**A gain with one worker too.** Today an edit made during a ladder of 1.2 s waits for that ladder
to end. A ladder of separate solves can stop between two of them.

**What it reverses.** `CLAUDE.md` and `solve-protocol.ts:11-16` describe the ladder as one
request, and `headroom-worker.test.tsx:87` tests that. No ADR records the choice, so a change
says so in its own record.

**A separate gain that moves figures.** On `checkout.fan-out`, phase B takes 187 of the 206 ms. A
bisection of the steps would cut that about four times. But it gives a different breaking point
when a node breaks, recovers and breaks again inside one interval (`traffic-sweep.ts:118-121`).
That needs sign-off.

## 5. The flat solver

**What maps to typed arrays.** The node index, the edges as compressed rows and the topological
orders map. So do the rates of each node and segment, the terms of each round (`walk.ts:182-193`),
the walk result (`walk.ts:70-118`) and the settle state (`graph.ts:216-244`). Each per-class edge
field becomes one value for each edge and segment. Async edges drop out when the design is
compiled. Groups never reach the solver.

**What does not.**

- **The ceiling search.** `solveCeilings` (`ceiling.ts:518-905`), `ceiling-search.ts` and
  `shared-wait.ts` run trials, and each trial has its own walk. A flat version needs a stack of
  scratch buffers. Most of the code and most of the risk are here.
- **The congestion memo**, which keys on a float.
- **Autoscaling**, which returns an object for each call.
- **The cycle guard of the walk**, which depends on the path (`walk.ts:713-739`). A flat walk
  must visit the nodes in the same order.

**Where it would stop giving the same bits.**

1. **The order of a sum over segments.** `totalRate` adds the segments of a node in the order
   that their load arrived. A fixed order gives different bits with three segments or more. Each
   scenario of the corpus and the bench has exactly two segments, so a check on those fixtures
   cannot find this. Add a fixture with three segments first.
2. **The order of the keys in the output.** `check.ts` compares by key, so it does not see a new
   order.
3. **A formula written twice.** When the flat code and the readable code each have a copy of a
   formula, the copies drift. The convention on `Derivation` exists for that risk.

**The `Derivation` is already rebuilt after the solve.** `solve.ts:63-104` builds each settled
node after the fixed point ends. `utilisationDerivation` (`node-state.ts:38-101`) computes the
result again with the same functions. So the earlier note was wrong to say that a flat layout
costs the `Derivation`. To keep the two the same:

1. The flat code gives settled arrays. An adapter turns them into the maps that `solve.ts`
   reads, once for each solve.
2. Both sides use one set of functions that take numbers and give numbers. Many functions today
   take an `Edge` or a `ResolvedCapacity`, so that refactor comes first. It is M, it gives the
   same bits, and it is useful alone.
3. A test asserts that the result of each trace equals the utilisation of its node.

**Invariants.** Invariant 1: the compiled design is an input to `solve()`, or it lives in
`cache.ts`, keyed on the design object. A solve must not read buffers that another solve wrote.
Invariant 2: the state of each node and segment becomes a matrix, which suits it.

**Two solvers at once.** `solve(input, { components, engine })` can select one. A script like
`check.ts` compares the two in one engine, on the corpus, the bench and new fixtures. The new
fixtures are three segments, a sync cycle, autoscaling, a breaker with a fallback and shedding,
and a retry budget. They also include an awaited async edge, `carries` and `share` by segment,
and the damped path. The slices are the compiled design, then the walk of a plain round, then the
ceiling search, then cycles. Each slice must give the same bits.

**The real gain.** The 12.4× of the earlier note came from a small loop with no `exp`, no `log`
and no ceiling search. A layout makes four things faster. They are the `Map` lookups, the string keys
of the memo, the maps that each round builds, and the garbage they make. Those are an estimated 50
to 65% of a plain solve, and 35 to 50% of a retried one. Suppose that part becomes 5 to 8
times faster. **Then a plain solve becomes 1.8 to 2.3 times faster, and a retried solve 1.4 to
1.7 times.**

**Compiling once does not pay for one solve.** `buildDesignIndex` is 1.5 to 9% of a solve. The
live board solves once for each edit and saves almost nothing. Compiling once pays only when one
design is solved many times. Examples are the ladder, a sweep, and future work such as sampling
or a search for a size.

**Size and risk.** L to XL. The solver is about 7,500 lines in 13 files. There are five risks.
They are drift with three segments or more, the scratch buffers of the ceiling search, and the
order of a walk through a cycle. The other two are formulas written twice, and the loss of the
readable walk.

## 6. What items 0 and 1 measured, on 2026-12-08

**Item 0 is built** (`tests/bench/ladder.bench.ts`). A whole ladder costs 8 to 20 single solves.

| Design                       | `readLadder` | One solve at 16× |
| ---------------------------- | -----------: | ---------------: |
| `checkout.fan-out`           |       177 ms |           9.1 ms |
| 51 nodes, each edge retried  |       236 ms |            29 ms |
| 251 nodes, each edge retried |     1,079 ms |           125 ms |
| 51 nodes, a full thread pool |        82 ms |           7.6 ms |

**Item 1 is built, and it gains less than §3 said.** The cache keeps each fit for one solve. Its hit
rate is the one that §3 gives: 49% at 1×, 41% at 2× and 51% at 8×. One `exp` serves the
CDF and the density. Each of 195 outputs is the same to the last bit. They are 15
designs at six traffic factors, from a calm and from a storm start, and each ladder.

| Solve                        | Before  | After   |           Change |
| ---------------------------- | ------- | ------- | ---------------: |
| 51 nodes, each edge retried  | 2.41 ms | 2.29 ms |              −5% |
| 251 nodes, each edge retried | 12.4 ms | 12.2 ms |              −2% |
| A ladder                     | —       | —       | Within the noise |

**Why the estimate was wrong.** On the retried tree at 251 nodes, a profile puts the fit and its
search at 11% of a solve, and not at a third. The cache removes half of the fits, so it
saves about 5%. A key of strings and a key of numbers gave the same
result. So the cost of the key is not the cause. The shared `exp` becomes worth more with the correctly rounded `exp` of `MODEL.md`
§8, item 29, because that `exp` costs more than `Math.exp`.

**Item 2 is built** (ADR-045). `planLadder` gives the next batch of solves, and a pool of up to
four workers runs them. The ladders of the snapshot are the same to the last bit. In Chromium,
the board starts four workers on a machine of eight cores, and none fails.

**The wall time in a browser**, measured by `testbeds/ladder-pool/run.ts` in headless Chromium on
the same machine. Each figure is the median of five ladders, in milliseconds. Each pool gave the
same reading as the thread.

| Design                       | One thread | 1 worker | 2 workers | 4 workers | 6 workers |
| ---------------------------- | ---------: | -------: | --------: | --------: | --------: |
| `checkout.fan-out`           |        109 |      114 |        73 |        56 |        69 |
| 51 nodes, each edge retried  |        156 |      154 |        88 |        76 |        90 |
| 251 nodes, each edge retried |        748 |      742 |       452 |       327 |       334 |
| 51 nodes, a full thread pool |         56 |       54 |        40 |        36 |        39 |

Four workers make a ladder 1.5 to 2.3 times faster. One worker costs the same as the thread, so
the messages cost almost nothing. Six workers are not faster than four, because a batch holds
at most nine solves and the slowest solve sets its time. That agrees with the limit of four.

## 7. What the closed network cost, measured on 2026-12-19

**The figures in §4 and §6 are older than the closed network of Phase 56.** Commit `41a9fc58`
added it on 2026-12-09. On `main` at `2bc273b8`, a ladder of the retried tree at 251 nodes takes
7.8 s on one thread in headless Chromium, and 3.6 s on four workers. §6 gives 748 ms. A bisection
over the 437 commits that change the engine found `41a9fc58` as the first slow commit. A solve of
that tree at 2× takes 157 ms before it and 998 ms after it.

**Two causes multiply.**

- The solve takes 14 rounds, and not 5, at each traffic factor above 1×. The closed network makes
  the map of each round steeper near the fixed point. The first step stops 51% from the answer,
  and before it stopped 0.15% from it. Three rounds flip between 40 and 95 nodes. A slower ease of
  the damping gives more rounds, not fewer: 15 rounds with two calm rounds before an ease, and 16
  with three.
- Each round costs 2.3 times as much. The closed network takes a fifth of a solve: one solve at 2×
  calls `getClosedNetworkRps` 3.25 million times. Each round also calls the correctly rounded
  `exp` 2.2 times as often.

The plain tree at 251 nodes is slower too: 92 ms at 2×, against 34 ms before `41a9fc58`. The cause
is not measured yet.

**What is built.**

- The design index keeps each pool wait for one solve (`getCachedPoolWait`). The trial walks of
  the ceiling searches ask again for the same pools at the same load. Of 57,627 pool waits in a
  solve at 2×, 14,792 are distinct. Of the 195 outputs of the snapshot, 0 values differ. The solve
  at 2× takes 873 ms, and not 969 ms.
- `tests/simulation/solver-scaling.test.ts` fails when that solve takes more than 14 rounds, or when it costs
  20 times the plain tree or more. The bench reports and does not assert, so no test failed on the
  slowdown.

**What is open.** Two changes can remove rounds, and each one moves figures. One is a warm start
for each rung of a ladder. The other is an accelerated fixed point in place of the damping. Each
change needs the sign-off of the product owner, and neither is measured yet.
