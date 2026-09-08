---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 3
tags:
  - product
  - rules
  - ui
---

# ADR-033: An advisory must not nag

## Context

The rules layer finds things wrong with a design. A tool that finds things can say all of
them, every time, on every surface.

A reader who is told the same true thing on every load stops reading the thing that finds
it. The finding does not become wrong. It becomes invisible, and the surface that carries
it becomes noise.

## Decision

**Say it once, where it applies, and only while it applies.**

- Severity-ranked, and collapsed by default.
- Interrogation on request rather than by default:

  - what breaks if this dies
  - where is my bottleneck at ten times
  - compare this to before I added the queue

- **Ship six rules, not sixty.**

## Consequences

- **A permanent entry is the failure mode**, not a missing one. A limitation that is true
  of every design forever belongs on the thing it is about, not in a list somebody must
  dismiss. ADR-018 applies that rule. The solver ignores a declared circuit breaker on
  every design, so that limitation prints on the edge rather than becoming a finding.
- **A caveat goes on the edge it concerns**, not on a panel above it.
- **A rule that fires on a configuration with no consequence is a defect.**
  `cache.on-write-path` firing on a write segment declared at share 0 is one.
- **It cuts against redundancy, and there is a limit.** The marks that can FALSIFY another
  channel are not the ones to cut. The traffic animation ran backwards for 698 commits,
  because somebody removed the arrowhead that could have contradicted it. The reasoning was
  that the animation already showed direction. That reasoning was circular, and it is what
  this rule looks like one step too far.
- **It is the most-cited rule in the codebase.** Eleven comments invoke it, across the
  solver, the board, the inspector and the import form.

## Alternatives considered

| Option                              | Why it lost                                                                               |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| Show every finding, every time      | A reader stops reading the surface. The finding becomes invisible rather than wrong       |
| A dismissible list with persistence | Somebody dismisses it once and never sees a real one again                                |
| Sixty rules, ranked                 | Ranking a long list is still a long list, and each rule costs an engine change to express |
