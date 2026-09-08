---
status: accepted
date: 2026-08-06
deciders:
  - Guilherme Doval
related:
  - Phase 5
tags:
  - solver
  - registry
  - claims
---

# ADR-020: Cost is dimensionless units, and the solver never sees a currency

## Context

A design has a cost. The registry could carry a price per component, and the solver could
total it in money.

A price is regional, contractual, and out of date the month after somebody writes it.

## Decision

The registry carries dimensionless `costUnits`, and the solver totals them. One user-set
rate converts to a currency in `scenario/slo.ts`, which is already the unit-conversion seam.

`solve()` never sees a currency.

## Consequences

- **The engine's claim stays comparative**, which is the only claim it can honestly make. It
  can say this design costs twice that one. It cannot say what either costs.
- **A stale price never reaches a number.** The registry has no price to go stale.
- **A fleet's bill does not move with traffic unless it declares `Node.autoscale`**, and a
  fixed fleet's bill genuinely does not. What was missing was the mode, not the number.

## Alternatives considered

| Option                                | Why it lost                                                                                                |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| A price per component in the registry | Regional, contractual, and stale the month after it is written                                             |
| A currency in `solve()`               | Puts an absolute claim in the one place that must stay comparative                                         |
| No cost at all                        | Cost is one of the four things a design trades against, and leaving it out makes the other three look free |
