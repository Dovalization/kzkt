---
status: accepted
date: 2026-08-29
deciders:
  - Guilherme Doval
related:
  - Phase 44
  - Phase 45
tags:
  - board
  - ui
---

# ADR-021: The board does not draw the document's own values

## Context

An edge declares `fanout`, `retry` and `timeoutMs`. A reader who cannot see the fan-out,
the argument went, cannot see why the design fails.

A chip naming those fields was built to satisfy that.

## Decision

Drop the chip. **Anything worth seeing on an edge already raises a rule.**

Draw `Edge.label` instead, beside the line rather than on it.

## Consequences

- **The premise was disproved rather than outweighed**, on four pieces of evidence:
  - 25 of the corpus's 29 `fanout` declarations are `1`, so the chip said nothing on 86% of
    edges
  - the rule that fires on it already states the fact, with its repair attached, which a
    number cannot
  - the EFFECT is drawn anyway, in the downstream meter and the edge's own rate
  - widening the starters had already fixed it, because a fan-out is topological before it
    is numeric
- **Authored is the whole argument for the label.** The chip drew on every edge because it
  could. A name appears only where somebody typed one.
- **`Edge.label` was in the schema, authored, sparse, and rendered nowhere** before this.
- **The rule to re-argue against is the rule, not the chip.** If a future reader wants a
  value on the board, the question is why the rule that should fire does not.

## Alternatives considered

| Option                                   | Why it lost                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------- |
| A chip on every edge                     | Says nothing on 86% of them, and duplicates a surface that explains it better         |
| A chip only where a value is non-default | Still a number without its meaning, and the rule already carries both                 |
| Nothing on the edge at all               | `Edge.label` was authored and rendered nowhere, which wastes something somebody typed |
