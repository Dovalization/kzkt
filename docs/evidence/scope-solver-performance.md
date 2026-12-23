# Where the solver's time goes — 2026-09-03

**A profiling pass, prompted by asking whether the engine would be faster in another language.** It
would not, and the more useful answer is that there is nothing wrong with it: no hotspot, no
redundant work, no runaway iteration. Two optimisations were tried and measured as not worth
keeping, and one number this project had been quoting was wrong by a factor of two.

## What the board actually recomputes per frame

`solution` changes on every pointer move of the traffic slider, and three things are memoised on it:
the solve, `collectFindings` in `findings-provider`, and — through the solve cache key —
`canonicalDesignForm`.

| nodes | solve   | findings | canonical | per frame         |
| ----- | ------- | -------- | --------- | ----------------- |
| 9     | 0.45ms  | 0.03ms   | 0.01ms    | **3% of a frame** |
| 51    | 2.82ms  | 0.13ms   | 0.08ms    | 18%               |
| 121   | 5.80ms  | 0.28ms   | 0.18ms    | 36%               |
| 251   | 13.72ms | 0.65ms   | 0.32ms    | 86%               |
| 501   | 32.74ms | 1.32ms   | 0.59ms    | 204%              |

**`collectFindings` is 4% of the solve and `canonicalDesignForm` is 2%** — eighteen rules across
five hundred nodes cost 1.3ms. Both are ruled out. The solve is the whole cost.

**The frame budget was quoted at twice its real size for most of this investigation**, from a
misreading of `solution-provider.tsx` — its "two full graph walks per frame" describes what happens
WITHOUT the context, which is the argument for having one. Solve runs once. That moves the point
where dragging stops being smooth from about 120 nodes to about 300.

## The profile: there is no hotspot

`node --cpu-prof` over 120 solves of a 501-node design attributes self-time roughly evenly —
`node.ts` ~15%, `walk.ts` ~14%, then `edge.ts`, `by-segment.ts`, `graph.ts`, `node-state.ts` at
about 2% each. Nothing to snipe at.

Call counts per solve, on 501 nodes:

```
capacityAt             36,555        resolveCapacity   501   ← once per node
scaledReplicas         32,055        toCapacity        501   ← once per node
writeChargeMultiplier  23,538
chargedLoad            22,536        ← 45 per node
```

The expensive setup runs **exactly once per node**, which is correct. The 45 is
`2 (served + offered) × 2 segments × ~11 rounds` of the fixed point — and eleven rounds is right for
a tree six levels deep plus a convergence tail, against a `MAX_ITERATIONS` of 64 that never binds.

## Two optimisations, measured and dropped

**A `WeakMap` memo on `chargedLoad` made it SLOWER** — 30.6ms to 32.4ms at 501 nodes. The
hypothesis was that 45 calls per node repeated the same answer; they do not. `ratesAt` returns a
fresh map each round, so there is nothing to hit and the memo is pure overhead. The prediction was
wrong and the measurement cost ten minutes to disprove it.

**Removing an allocation from `totalRate` and `writeRate` was worth 4%.** Both built an array per
call — `[...rates.values()].reduce(…)` and `[...rates]` — roughly 45,000 allocations per solve.
Rewriting them as loops is correct and identical, and it needs a `let`, which
`no-restricted-syntax` bans. Iterator helpers (`rates.values().reduce(…)`) would satisfy both but
need a `lib` past ES2022 with a browser target. Not proportionate for 4%; reverted.

## The language question, answered with numbers

Two microbenchmarks, same algorithm both sides, identical results to the last digit:

| shape                                           | node    | python 3.11 | ratio     |
| ----------------------------------------------- | ------- | ----------- | --------- |
| solver-shaped: string keys, maps, small objects | 0.126ms | 0.427ms     | **3.4x**  |
| pure scalar float loop                          | 68ms    | 732ms       | **10.7x** |

So the gap is **3–11x depending on code shape**, and the solver sits at the low end — its hot path
is string-keyed `Map` lookups, which are C inside CPython and not in V8's JIT sweet spot either.
An earlier claim of "10–50x" in conversation was the worst case quoted as the general one.

And the comparison that settles it, in the SAME language:

| representation                                     | per solve |
| -------------------------------------------------- | --------- |
| string keys, `Map`, objects (what the solver does) | 0.133ms   |
| flat `Float64Array` + CSR children, no allocation  | 0.0107ms  |

**12.4x, in TypeScript.** More than porting to any other language would buy, and available without
one. Rust or WASM on top of a flat layout is realistically another 2x, not another 12x — once the
loop is over typed arrays, TurboFan is already close to native.

## What this argues for

Nothing, yet. At 3% of a frame on real designs and a wall near 300 nodes, this is a capacity
question for later rather than a defect now. The largest starter in the corpus is nine nodes; the
only realistic route to a design big enough to matter is an import.

Ranked for the day it does matter:

1. **Throttle the slider above ~250 nodes.** One line, invisible below it.
2. **A Web Worker** — `solve()` is pure with no DOM, store or clock, so it moves easily. But it
   removes the BLOCKING rather than the work, and the result is a large object graph — per-node
   states, derivations, findings — whose structured-clone cost has not been measured and could
   exceed the solve. Measure before planning.
3. **The flat layout**, for the 12x, at the cost of the readable walk and the per-node `Derivation`
   — which is a documented invariant and one of the two things the comparison with another project found we
   actually win on. A bad trade for a problem nobody has.

## The pointer path, which was worse than the solver

Measured after the above, and the reason the frame budget above is only half the story: `pickAt`
runs on every `pointermove` with **no throttle**, and it was recomputing every edge anchor in the
design each time.

| nodes | before  | after   |
| ----- | ------- | ------- |
| 51    | 2.12ms  | 0.010ms |
| 101   | 7.65ms  | 0.018ms |
| 201   | 29.78ms | 0.037ms |
| 401   | —       | 0.085ms |

**29.8ms to answer what the pointer is over**, at a design size a quarter of where the solver
starts to hurt. The profile put 90% of it in `edge-anchors.ts`.

Three changes, in order of what they were worth:

1. **`documentEdgeAnchors` memoises on the design object.** The routing cannot be skipped — a hit
   test needs the same `via` the renderer strokes — but a design does not change while a mouse
   crosses it, and invariant 8 guarantees every edit returns a NEW object, so identity is a key that
   cannot go stale and needs no invalidation. Worth ~900x.
2. **`clearTurns` scores only the cards a route could reach.** Ten candidate routes over three
   segments each meant thirty `overlapAlong` calls per card per edge. Worth 2.0x to 2.4x.
3. **`resolveEdgeAnchors` keys its side lookup** instead of two `claims.find(…)` per edge, which was
   O(E squared). Measured as noise, kept because it is free and correct.

**The renderer had to be excluded from (1), and the typechecker is the only reason it was.**
`render/edge-labels.ts` computes anchors from LIVE positions read off each renderable, which is
where a node being dragged actually sits — not what the document says. Memoising that on the design
would freeze every edge for the whole of a drag. A grep for callers missed it; `tsc` did not.

## What is still superlinear, and when it would matter

`resolveEdgeAnchors` on a miss still grows faster than the design — 2.56ms, 7.27ms, 31.5ms across
101, 201 and 401 nodes — because the narrowing in (2) is itself a scan of every card per edge.

**It matters for DRAGS rather than edits.** `dragNodes` dispatches a `move` command every time the
pointer crosses a snap cell, so the design object changes repeatedly mid-drag and the memo misses
each time. On a 400-node board that is a dropped frame per grid crossing.

Not fixed, deliberately: real designs are nine nodes, and the fix is only worth writing when
somebody has a board where it shows. Two candidates, both exact because cards are a uniform
192 x 120 so `maxX` is always `minX + 192`:

- **Sort the cards by `minX` once and binary-search the window** an edge's bounds can reach.
  O(N log N) once, O(log N + k) per edge. Simplest, and the search loop fights the
  `no-restricted-syntax` immutable-flow rule.
- **Bucket the cards into a grid** and query the cells an edge touches. More code, no ordering
  assumption, and the cell size is a tuning parameter that would need its own justification.

## A caveat the harness earned on its first day

The bench's first run collected **36 samples** for the 251-node solve, because tinybench runs for a
wall-clock budget and the sample count falls as a case gets more expensive. A `p99` of 36 samples is
the maximum — so the case whose tail matters most was the one reporting a statistic it could not
support. Fixed with a 200-sample floor.

That immediately reported a **p99 of 41ms against a 15.6ms mean**, which looked like a serious
finding and is not one. The same workload timed in a bare `tsx` process reports 14.06ms mean and an
18.46ms p99 — a **1.3x** tail rather than 2.7x — and widening the young generation
(`--max-semi-space-size=64`) moved neither, so it is not the solver's allocation either. The spread
belongs to the vitest worker.

**`mean` and `p75` are what `pnpm bench` is for.** A tail worth budgeting a frame against has to be
measured somewhere quieter. Worth knowing before somebody reads a 41ms p99 as a reason to optimise —
which is exactly what nearly happened here.

## The standard this pass established

`pnpm bench` reports; `tests/simulation/solver-scaling.test.ts` asserts. Durations are machine-dependent and
have no business failing a pull request, so the CI guard is a **ratio** between two sizes timed back
to back — loose enough not to flake, tight enough to catch a walk going quadratic.
`CLAUDE.md` carries the convention.

## A second pass, the same day: what the bench was not timing

Asked "how can we improve solve performance" once the baseline above existed. Two findings, both
measured before anything was written — and the first is the reason the profile above concluded
"nothing to snipe at": it was a profile of a design with no retries.

### The retry branch, which the fixture never entered

The bench tree has `fanout: 1` and nothing else on its edges. The same tree with
`retry: { attempts: 3 }` and `timeoutMs: 200` on every one of them:

| variant     | rounds          | mean   | per round |
| ----------- | --------------- | ------ | --------- |
| plain, 1×   | 7               | 14.4ms | 2.1ms     |
| retried, 1× | 7               | 69.7ms | 10.0ms    |
| retried, 2× | 21              | 182ms  | 8.7ms     |
| retried, 4× | 64, oscillating | 524ms  | 8.2ms     |

Same round count, **4.85× per round.** The cost is `retriedWaitMs`: it inverts the attempt mixture
by bisection — `BISECTION_STEPS = 32`, each step one `normalCdf` per attempt count, 128 per call —
twice per child per node per segment per round. On this tree that is roughly 900,000 normal CDFs
per solve, which is the 55ms. It fires on every retried edge with ANY nonzero failure rate, and
`baseErrorRate` guarantees nonzero, so at 1× it runs at full cost for a second-attempt mass of a
tenth of a percent.

Two more facts in that table. The convergence tail triples at 2×: retries feed load back, so the
fixed point has a tail the plain tree does not. And a design that never settles pays all 64 rounds,
nine times the settled cost, which is the worst case on the slider.

**Cutting the bisection is a numerics decision, and it was taken the same day, signed off: 32
halvings to 20.** The argument is what sits underneath the search rather than taste. The mixture is
a sum of `normalCdf` evaluations whose own error is 7.5 × 10⁻⁸, latency is read at a tenth of a
millisecond, and twenty halvings of a bracket of seconds resolve to a few microseconds — forty
times inside the reading and already below the CDF's floor, so the extra twelve were precision the
answer never had. The constant's old docstring said the step count "is not the cost", measured on
the nine-node checkout, where the solve's fixed overhead hid it; its own figures said otherwise,
since 18 to 40 steps was +37% on that solve.

| retried tree | 32 steps | 20 steps |
| ------------ | -------- | -------- |
| 51 nodes     | 12.8ms   | 8.8ms    |
| 251 nodes    | 68.6ms   | 50.5ms   |

1.4×, under the 1.6× estimated, because building the mixture is a larger share of the branch than
the search alone. Newton from a bracketed start is the next lever if the retried wall binds again;
skipping the mixture when the retry mass is small is NOT one, since at p = 0.001 the second attempt
still shifts the p99 measurably and there is no threshold below which the answer is exactly the
single-attempt quantile.

**What moved, measured on the same 39 solves.** Twenty-seven are byte-identical — every design
without a live retry. On the settled retried designs the largest relative move on any figure is
0.02%; `checkout.fan-out` moved by 18 parts per million at every rung, on `waitMs` alone, below the
parity suite's pins, so no literal there changed. Five `edge.test.ts` pins went from four decimals
to two, which is what the estimator now claims. Two moves are worth naming because they look like
defects and are not. On the 251-node retried tree, sibling edges `e1` and `e2` had waits 0.8
nanoseconds apart and one was marked as setting the caller's wait; they quantise to the same value
now, and a tie marks both. And the four solves that never settle — a limit cycle at the 64-round
cap — moved by up to 100% on individual figures, flipped several statuses, and the finding's "10.8×"
became "10.6×": a last pass is rewritten by any change to the trajectory, and the finding beside it
already says the numbers are not an answer.

`tests/bench/designs.ts` carries `retriedTree` now, so the harness times this branch on every run.

### Then the mixture was fitted once, and the bisection became Newton

Two more on the same branch, the same day. **Fitting the mixture once for both tracks** (`166e1ce`)
was byte-identical and worth 6%, under the 10% estimated: the walk reads every child at the p50 and
the p99, and `edgeWaitMs` rebuilt the moments, the attempt law and the fitted components on each
call when only the bracket and the search depend on the level. `fitRetriedWait` fits once and
returns the quantile function, `edgeWaitByQuantile` does the same one level up, and the walk fits
each child once for the children the p99 can see. Six percent says the build is a smaller share of
the branch than the search, which the constant's old docstring had said the other way round.

**The bisection became a safeguarded Newton search, signed off on the prototype's numbers.** A
Newton step wherever it lands inside the bracket and at least halves the previous step, a bisection
of the bracket otherwise; the bracket is the one the bisection used and never widens, so the search
cannot do worse than bisection, and the tolerance is the same `ceiling / 2²⁰`. The CDF and its
density come from one `z` per component, so an iteration costs about what a bisection step did —
the old search took a log per component per step and this takes one.

| retried tree | 20-step bisection | Newton |
| ------------ | ----------------- | ------ |
| 51 nodes     | 8.3ms             | 4.5ms  |
| 251 nodes    | 47.6ms            | 25.4ms |

1.87×, above the 1.3–1.5× estimated, at a mean of 8.3 iterations and a maximum of 11 on any settled
design, half of them safeguard bisections.

**The bound is smaller than the last move's, and the reason is worth having.** Against the 20-step
output, settled figures move by at most 0.02% — the same magnitude as the previous move, in the
opposite direction. Against the ORIGINAL 32-step output they move by at most 5 × 10⁻⁶%: Newton
lands within eight digits of where thirty-two halvings landed, so the move is the 20-step bias
being taken back out rather than a new approximation. Every test passed with no pin changed. The
critical-path flips are the same sibling ties at the nanosecond level, resolving the other way.

**The bug the tests caught.** The first cut returned early on a zero residual. On a point-mass
mixture — a degenerate pair, or a timeout inside the round trip — the residual is exactly zero
across a whole tread of the staircase, and the quantile is that tread's left edge,
`inf{x : F(x) ≥ q}`. It answered 300 where the answer is 200 and 100 where the answer is 0, and two
`edge.test.ts` pins failed by exactly that. The search reads `F ≥ q` as the high side the way the
bisection did, and returns the bracket's low end whenever the bisection resolved it, which makes
every pure-staircase case identical to the bisection to within one halving. Newton's own stop is
taken only on a Newton step, and the CDF is strictly increasing wherever any component is
continuous, so a converged step is the unique root.

### Then the start: two seeds and two spaces, measured, one landed

Half the iterations were the safeguard walking in from the bracket's midpoint, which sits two to
six times above the answer, where the density is tiny and every Newton step lands outside the
bracket. Two seeds and two spaces were proposed — the heaviest component's own quantile or a
log-normal moment-matched to the whole mixture, each in linear or log space — and all six were run
through the iteration counter, the 85 edge pins, the retried bench and the 39-solve bound. The
retried tree at 1× is the low-failure, unimodal regime; checkout at 8× is a storm at 91% errors,
which is the bimodal one.

| seed, space            | iterations, tree 251 at 1× | iterations, checkout at 8× | bench 51 | bench 251 |
| ---------------------- | -------------------------- | -------------------------- | -------- | --------- |
| midpoint, linear (was) | 8.05                       | 9.3                        | 4.41ms   | 25.3ms    |
| **component, linear**  | **1.94**                   | **5.1**                    | 3.16ms   | 17.8ms    |
| moments, linear        | 1.71                       | 7.3                        | 3.29ms   | 17.1ms    |
| midpoint, log          | 7.31                       | 11.0                       | 4.31ms   | 24.6ms    |
| component, log         | 2.94                       | 6.2                        | 3.41ms   | 19.3ms    |
| moments, log           | 2.71                       | 9.8                        | 3.43ms   | 19.2ms    |

**Both seeds work and log space does not.** Either seed takes the low-failure case from eight
iterations to two with no safeguard bisections at all, and the retried bench drops 1.4×. Log space
loses in every pairing: the tangent is a better model there and the midpoint variant does take
fewer iterations, but each iteration pays an extra exponential and the floor costs an evaluation of
its own, so the bench comes out level without a seed and worse with one — the seeds already land in
the terminal regime, which is what log space was supposed to buy.

**The two seeds split where the bimodality caveat said they would.** At 1× the moment-matched
surrogate is a shade ahead, 1.71 iterations against 1.94, which is the 0.7ms between them. In the
storm it falls apart — 7.3 iterations, 45% of them safeguard bisections — because one log-normal
fitted to a bimodal mixture lands in the valley between the lobes, the same failure this file
recorded when it tried one log-normal as the ESTIMATE. The heaviest component's quantile stays
inside a real lobe and holds at 5.1. The storm is the case a real design under the slider hits,
and 4% on the bench is not worth a seed that degrades there.

Landed: the heaviest component's quantile in linear space, one `normalQuantile` call. Within
1.2 × 10⁻⁶% of the midpoint start on every settled figure and 2 × 10⁻⁹% on checkout — a hundred
times smaller than the last move, since both converge on the same root inside the same tolerance
from different sides — and no pin changed.

### A quarter of the plain solve was the walk repeating itself

`walkNode` derived its node-local half — capacity at this load, the charged load, utilisation, the
Erlang-B recursion, drain time, whether the queue is full, the node's own failure rate — once per
SEGMENT, and none of it depends on the segment. `nodeRoundTerms` derives them once per node per
round (`26d057d`):

| size      | before  | after   |
| --------- | ------- | ------- |
| 51 nodes  | 2.63ms  | 1.99ms  |
| 251 nodes | 14.42ms | 10.78ms |

1.34×, and 4% on the retried variant, where the bisection dominates. `servedRates` still computes
`capacityAt` and the charged offered load a second time per node per round, before the walk;
sharing them is the next step of the same change, an estimated 10%, unmeasured.

Three smaller ones landed beside it, each byte-identical. `contributorsTo` read every edge for
every node, the same O(V × E) the critical path had (`0e15bbb`). `hasMeasuredServiceTime` scanned
the component's params on every walk and now resolves once on the design index entry (`ec9aa9f`).
And `hasConverged` rebuilt the residual over a fresh set union per node when `toUndampedDelta` had
just computed it (`c8dffe7` — measured within noise, landed because the function now reads the
residual its own docstring says it tests).

**How "byte-identical" was established**, since the parity suite pins one corpus. Thirty-nine solves
dumped to JSON at the commit before the first change: all four scenario starters at 1×, 1.5×, 2×, 4×
and 8×, plus the 51- and 251-node trees plain, retried and autoscaled at 1×, 2× and 4×, and the
retried tree at 8×. The last two oscillate, which is the only way to exercise the damping path.
Every commit was diffed against that set. The one constraint the diff would not have caught on
this corpus and was held by reading instead: `segmentDeltas` emits `before`'s keys first, because
two readers sum a delta map and a floating-point sum depends on the order of its terms.

### Where the plain solve's time goes now

10.65ms at 251 nodes, and the retried variant adds 40ms on top of it. Seven rounds for a tree five
deep, so depth is most of the count and the tail is one round. A Gauss–Seidel sweep in topological
order would collapse the depth part on an acyclic design and leave the retry tail — up to 2× on the
plain tree, less with retries, and a change to evaluation order and trajectory that moves numbers.
The flat layout above is still the ceiling. Neither is proposed. The retried wall moved from about
60 nodes per frame to about 165 across the day, and a Web Worker is what removes it rather than
moves it.

### The clone cost, measured: a Worker is affordable

The worry in "What this argues for" above was that a `SolveResult` — a `Derivation` per node, an
`EdgeState` per edge, findings — might cost as much to move across a Worker boundary as to
compute. Node's `v8.serialize` is the value serialiser `postMessage` uses, so the two halves of a
round trip can be timed apart: the serialise happens on the worker, the deserialise on the main
thread, and the main thread also serialises the input.

| design      | solve  | result | serialise (worker) | deserialise (main) | input (main) |
| ----------- | ------ | ------ | ------------------ | ------------------ | ------------ |
| checkout, 9 | 0.70ms | 10 KB  | 0.020ms            | 0.041ms            | 0.008ms      |
| tree 51     | 2.57ms | 70 KB  | 0.149ms            | 0.322ms            | 0.026ms      |
| tree 251    | 11.0ms | 346 KB | 0.684ms            | 1.425ms            | 0.122ms      |
| retried 251 | 24.7ms | 353 KB | 0.703ms            | 1.476ms            | 0.143ms      |
| tree 501    | 24.3ms | 701 KB | 1.428ms            | 3.115ms            | 0.246ms      |

**The main thread's share of a round trip is about 1.5ms at 251 nodes, 13% of the plain solve and 6%
of the retried one, and it grows at 1.4 KB and 6µs per node.** It does not rival the solve at any
size, and a frame can absorb it up to a couple of thousand nodes. What a Worker buys is the whole
solve off the thread: the board keeps drawing at frame rate on any design, and what the user sees
instead is the figures lagging the slider by one solve — 25ms on the retried 251-node tree, three
frames — which is the trade a debounced input already makes.

What it costs is the seam, not the clone. `solve()` is pure with no DOM, store or clock, so moving
it is mechanical; what changes is that `solution` becomes a value that ARRIVES rather than one
that is computed in a memo, and every synchronous caller of `solve()` on the main thread has to
choose between going through the Worker and staying where it is.

### Landed, the same day

The Next.js docs have no first-class API for a computational Worker — their only worker feature
is `next/script`'s Partytown strategy for third-party scripts, unstable and not for the App Router
— and the supported mechanism is the standard `new Worker(new URL("./solve.worker.ts",
import.meta.url))`, which Turbopack bundles as its own chunk. Verified by looking rather than by
reading: the running app fetched `turbopack-worker-[client-fs]__…js`, the slider moved every card,
the header and the edge marks, and the console carried no fallback message, which with a `Worker`
present means the replies did it.

The seam turned out to be one call site. `solution-provider.tsx` was one `useMemo`; it is now the
memo for the INPUT, a memo for the inline answer wherever there is no Worker (the server, jsdom —
so every component test is unchanged), and state for the arrived answer, seeded inline so the
first render has one and hydration matches. The protocol is a sequence id per request, a reply to
a superseded request dropped, and at most one input queued while one is in flight.
`eslint-plugin-react-hooks@7` shaped it: a synchronous `setState` inside an effect is an error
there, so the inline path is a memo rather than an effect, and the arrived answer lands only
through the reply handler.

Two things it deliberately does not do. The four occasional callers of `solve()` that remain — the
timeline, the conflict dialog, blast radius, the fix search — stay on the main thread. And a worker
that fails to load does not fail silently: the provider falls back to inline and writes to the
console, because a board frozen on its first answer with nothing to read is the failure this
repository has been bitten by before.

### Headroom followed, and the plumbing became a hook

Headroom's nine rungs per edit were the worker's second customer, and the second customer is where
the worker plumbing stopped being the provider's own: `use-solve-worker.ts` holds the protocol —
sequence ids, a superseded reply dropped, one question queued, the last answer held, the fallback —
and the provider and headroom each call it. Not a shared worker: a nine-rung ladder on a large
design is a quarter of a second, and behind it on one thread the live answer would wait its turn,
so each caller gets its own instance. The ladder crosses the boundary as ONE request, answered by
`breakingPointsAlongLadder` in the package — the one function both the main thread and the worker
run for a ladder, so the two cannot answer differently.

Two things the change decided. The button says "Working…" while a ladder is in flight, because a
click that shows nothing for a quarter of a second reads as a click that did nothing. And headroom
ladders the SOLVED design rather than the store's: `useSolveInput()` is the input the board is
showing, which is what the provider's docstring promised its readers, so an edit reaches headroom
one live reply later and the marks never describe a design the board has not drawn yet. The test
for that property first failed on its own fixture — halving a single SQL primary's replicas moves
no rung, because a write is charged to every replica and the two cancel, which
`writeCostMultiplier`'s docstring says — and the fixture spreads the records store to sixteen
copies instead.

## A third pass, 2026-12-06: the Erlang recursion built an array for each call

Step 2 of Phase 56 put a search inside each round, and the search walks each node many times. A
profile of that build put 46% of the self time in `node.ts`, and most of it was one function.

`erlangBlockingProbability` built an array with one entry for each parallel server, and then
reduced it. The function is now a loop over one object. The operations and their order did not
change, so each result is the same number.

- Each figure of the 90 corpus solves is bit-identical: ten designs at the nine rungs of the
  ladder. The suite passes with no test changed.
- The 90 solves took 426 ms before and 163 ms after, on the solver without step 2.
- `pnpm bench`, mean of one solve:

| Bench                         | Before  | After   |
| ----------------------------- | ------- | ------- |
| 51 nodes                      | 2.15 ms | 1.76 ms |
| 51 nodes, every edge retried  | 3.18 ms | 2.83 ms |
| 251 nodes                     | 11.1 ms | 9.22 ms |
| 251 nodes, every edge retried | 17.7 ms | 15.9 ms |

The corpus gains 2.6 times and the bench gains 10% to 18%. Nothing measured the cause of that
difference. The first pass found no hotspot on the bench tree, and this cost was in the corpus the
whole time. A profile is of the design that it ran on.

## A fourth pass, 2026-12-07: what steps 2 and 6 cost

Steps 2 and 6 of Phase 56 landed together. This pass compares the committed solver, which has
neither step, with the solver that has both. The two trees ran on one machine, one after the
other, in two interleaved rounds. Each figure is the median of nine passes, after two passes to
warm up.

| Measure                                   | Without the steps | With the steps |
| ----------------------------------------- | ----------------- | -------------- |
| 90 corpus solves                          | 102 ms            | 136 ms         |
| Rounds in those 90 solves                 | 583               | 284            |
| 51 nodes, 20 solves                       | 30.2 ms           | 19.8 ms        |
| 51 nodes, every edge retried, 20 solves   | 60.3 ms           | 52.0 ms        |
| 251 nodes, 20 solves                      | 170 ms            | 94 ms          |
| 251 nodes, every edge retried, 20 solves  | 339 ms            | 269 ms         |
| The headroom ladder of `checkout.fan-out` | 12 ms             | 187 ms         |

**The bench trees got faster, and the cause is the start.** The calm start now begins at the load
of each first attempt, swept down the graph. A design with no cycle and no full pool then settles
in one or two rounds, where it took six or seven. No node of a bench tree is full.

**The corpus is a third slower.** It has full pools, and each round runs the ceiling search, which
walks a full node many times. The rounds fall by half and each round costs more.

**The ladder of `checkout.fan-out` takes 16 times as long.** The storm solves of step 6 add 9 ms,
and the rest is the search for breaks above 4.25× traffic. A solve at those steps takes 3 to 9 ms,
and a full pool changes its status at many of them. The ladder runs in its own worker, so the
board does not wait for it. The headroom panel does. The live solve is not slow: the slowest in
the corpus, `checkout.fan-out` at 16×, takes 9 ms.

**`pnpm bench` reported these steps as a gain.** Its trees had no full pool, so it never timed the
search. This is the lesson of the first pass again: a profile is of the design that it ran on.

**The bench now times a full pool.** `fullPoolTree` gives each App Server 16 threads, where the
registry gives 128. The calls of the root then wait for a free thread below it, and the pool of the
root fills. Each round runs the search. The mean of one solve:

| Bench     | Plain tree | A full thread pool |
| --------- | ---------- | ------------------ |
| 51 nodes  | 1.0 ms     | 6.2 ms             |
| 251 nodes | 4.8 ms     | 32.2 ms            |

At 251 nodes, the full pool costs 5.2 times what it costs at 51 nodes, for 4.9 times the nodes. So
the search stays linear in the size of the design.
