---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
tags:
  - product
  - positioning
---

# ADR-007: Real systems, not interview practice

## Context

A canvas that simulates a system has two obvious markets. One is people who practise system
design interviews. The other is teams who run something.

The interview wedge is occupied by a free product with a working simulator.

## Decision

Build for a team that runs something. Copy, defaults and examples read like a tool for
operators rather than a study aid.

Scenarios survive as onboarding material and as solver fixtures. The interview wedge is
abandoned.

## Consequences

- **Every surface has to hold the line.** A defaults table full of round teaching numbers,
  or a scenario written as a quiz, pulls the product back toward the abandoned wedge.
- **Scenarios earned a narrower job.** They are a loadable problem and a fixture, not a
  curriculum.
- **The competitor is not a rival for the same users.** It is evidence that the other wedge
  is taken.

## Alternatives considered

| Option                               | Why it lost                                                               |
| ------------------------------------ | ------------------------------------------------------------------------- |
| Interview practice with AI feedback  | A free product already does it, with a simulator                          |
| Both markets at once                 | The two want opposite defaults: teaching numbers against measured ones    |
| Teaching tool for university courses | Same defaults problem, and a longer sales cycle than one person can serve |
