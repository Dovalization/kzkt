---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
  - Phase 3.5
tags:
  - engine
  - solver
  - testing
---

# ADR-010: `solve()` is pure

## Context

A simulator can read a clock, hold state between runs, or draw random numbers. Each makes
some behaviour easier to express, and each makes the same input give a different answer.

## Decision

Same input, same output. No clock, no ambient state, no unseeded RNG.

## Consequences

- **Three features depend on it and would not otherwise work.** Run history compares two
  answers and needs them comparable. The design diff asks what a change did. The solve
  cache keys on the input, which is only sound if the input decides the output.
- **Discrete-event simulation is ruled out** by the same decision. What is left is
  closed-form propagation plus a fixed point.
- **Some questions become unanswerable, and that is accepted.** A circuit breaker's
  `openMs` is a duration, so "is it open" is a question about a moment. A clockless steady
  state cannot answer it, so `EdgeState.breakerOpen` is deleted rather than faked. The
  question a clockless model CAN answer became a rule instead.
- **The cache is the one impure module**, and it is named as such at a seam.

## Alternatives considered

| Option                    | Why it lost                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------- |
| Discrete-event simulation | Gives up reproducibility, the diff and the cache, to buy behaviours the closed form can state anyway |
| A seeded RNG              | Reproducible, and still makes the answer depend on something the reader cannot see                   |
| Purity by convention      | The three consumers break silently when somebody forgets                                             |

## References

- Invariant 1 in `CLAUDE.md`.
- `packages/kzkt/src/simulation/cache.ts` is the named exception.
