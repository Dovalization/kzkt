---
status: accepted
date: 2026-08-03
deciders:
  - Guilherme Doval
related:
  - Phase 5
tags:
  - solver
  - rules
  - claims
---

# ADR-018: A breaker is a rule, because a clockless model cannot say "now"

## Context

`EdgeState` carried `breakerOpen`. A circuit breaker declares `openMs`, which is a
duration, so "is the breaker open" is a question about a MOMENT.

ADR-010 makes `solve()` a closed-form steady state with no clock. It cannot answer a
question about a moment.

## Decision

Delete `EdgeState.breakerOpen`. The question a clockless model CAN answer becomes a rule:
`breaker.would-be-tripping` pairs `hasCircuitBreaker` with `EdgePredicate.timeoutRate`, and
fires at a 20% timeout rate.

The static half — that declaring a breaker is something the solver ignores entirely — goes
to `modelLimitsFrom` and is printed on the edge it is about.

## Consequences

- **The rule says what a reader needs.** An open breaker fails fast and sheds load, so the
  downstream figures on that edge are the never-trips case.
- **A permanent entry in an advisory list is nagging.** The static limitation is printed on
  the edge it is about, rather than added to the findings.
- **It was re-asked at the Phase 5 gate and settled the same way.**
  `circuitBreaker.openFraction` makes the field look answerable and does not. A fraction
  says how often. A boolean says now. Only one of those is a steady state. Restoring the
  field would be worse than before, because `breakerOpen: false` beside `openFraction: 0.2`
  reads as a contradiction rather than an absence.
- **What the fraction earns instead is a named contribution in `errorBreakdown`** —
  attributable, rather than folded anonymously into `errorRate`.
- **The general constraint is the durable part.** A question about a moment has no answer in
  a steady state. Ask the question a steady state can answer, or say nothing.

## Alternatives considered

| Option                                             | Why it lost                                                             |
| -------------------------------------------------- | ----------------------------------------------------------------------- |
| Keep `breakerOpen` as a boolean                    | A boolean says "now", and there is no now                               |
| Report `openFraction` as the state                 | A fraction says how often. Beside a boolean it reads as a contradiction |
| Add a clock to the solver                          | Reverses ADR-010, and gives up the diff, run history and the cache      |
| A permanent finding on every design with a breaker | The nagging the advisory rules exist to avoid                           |
