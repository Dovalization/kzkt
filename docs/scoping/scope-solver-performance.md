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
   — which is a documented invariant and one of the two things the competitor comparison found we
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

`pnpm bench` reports; `tests/solver-scaling.test.ts` asserts. Durations are machine-dependent and
have no business failing a pull request, so the CI guard is a **ratio** between two sizes timed back
to back — loose enough not to flake, tight enough to catch a walk going quadratic.
`CLAUDE.md` carries the convention.
