---
status: accepted
date: 2026-12-08
deciders:
  - Guilherme Doval
related:
  - Phase 56
  - docs/evidence/scope-solver-speed.md
tags:
  - solver
  - performance
---

# ADR-045: The headroom ladder is a plan of solves, and a pool of workers runs them

## Context

Headroom asks for the ladder. It holds nine rungs at calm load, and the steps inside each
interval where a rung breaks. It also holds the storm solves for the recovery figure. Until this
record, the ladder was one request to one worker. `CLAUDE.md` and `solve-protocol.ts` gave the
reason: the reading is a fact about the whole ladder. A reply for each solve would make the caller
put the reading back together. No ADR recorded that choice.

A ladder costs 8 to 20 single solves. On a tree of 251 nodes with a retry on each edge, it takes
1.08 s on one thread. An edit made during that time waits for the whole ladder.

## Decision

**The ladder is a plan, and a pool of workers solves it.** `planLadder` takes the solves it has
and gives the next batch of solves, or the reading. Each batch holds solves that do not depend on
each other. `readLadder` follows the plan on one thread. Headroom follows it on a pool of
`min(4, max(1, hardwareConcurrency − 2))` workers, and each worker solves one rung and replies
with the summary that the ladder reads. Each ladder has a generation, and the pool ignores a reply
to an old generation.

## Consequences

- **One plan gives both answers.** The thread and the pool cannot read the ladder differently.
  The ladders of 15 designs are the same to the last bit before and after
  (`scripts/same-figures/snapshot.ts`).
- **The caller does put the reading back together.** That was the cost the old reason named. It
  is one function in the engine, and the pool only moves solves and summaries.
- **The wall time falls with the count of cores.** `docs/evidence/scope-solver-speed.md` §4 gives
  2 to 3 times in Node for four workers. In Chromium, four workers give 1.5 to 2.3 times, and six
  give no more (§6 of the same note).
- **An edit no longer waits for a whole ladder.** A new generation drops the queue of the old one.
  Each worker finishes the rung it holds, so the new ladder waits for at most one rung.
- **A rung replies with a summary, not a solve.** The summary holds the outcome, and the status,
  fill and offered load of each node. At 251 nodes it is 16.9 KB, against 351 KB for a solve.
- **More memory.** Each worker holds its own copy of the solver and the registry. Nobody has
  measured the cost.
- **Some solves are not needed.** Two phases now ask for every solve they can need at once. A
  search one by one could stop early. On one thread, the ladder can solve more than before when a
  design does not recover. The reading does not change.

## Alternatives considered

| Option                                         | Why it lost                                                                                           |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Keep the ladder as one request to one worker   | The ladder then costs its whole time on one core, and an edit waits for it                            |
| One worker for each rung, made for each ladder | Each new worker compiles the solver again. A pool keeps its workers, so their code stays warm         |
| A bisection of the steps between two rungs     | About four times fewer solves on `checkout.fan-out`, but it moves a breaking point. It needs sign-off |

## Implementation notes

- `packages/kzkt/src/simulation/traffic-sweep.ts`: `planLadder`, `readLadder`, `RungSummary`.
- `src/components/canvas/use-ladder-pool.ts`: the pool, its generations and its fallback to the
  main thread.
- `src/components/canvas/solve-protocol.ts`: the `rung` question.
- `tests/components/headroom-worker.test.tsx` holds the pool to the reading of `readLadder`, in
  either order of replies, and with a reply to an old ladder that lands late.

## References

- `docs/evidence/scope-solver-speed.md` §4, item 2 of its order.
