---
status: accepted
date: 2026-08-01
deciders:
  - Guilherme Doval
related:
  - Phase 2
  - Phase 3
tags:
  - schema
  - registry
---

# ADR-014: An escape hatch waits until the corpus needs one

## Context

Two general mechanisms were declared in the first schema draft, before there was a corpus
to test either against.

`Expr` let a component compute a capacity value rather than state one. `Matcher.path` let a
rule match a sequence of alternating node and edge predicates, by walking the graph.

Nothing ever imported either.

## Decision

Remove both. Reinstating either is one arm on an existing union, so the cost of waiting is
one line.

`EdgePredicate` gained `from` and `to` instead of `path`. That is the fixed node, edge, node
shape, at the one position anybody wanted it, with no walker and no backtracking. The net
schema change is smaller than the arm it replaces.

## Consequences

- **The pattern is worth naming**, and the document that recorded the second removal says
  so rather than treating it as an isolated incident. Both were general mechanisms
  specified ahead of the concrete need. Both survived review because generality is hard to
  argue against in the abstract. Both fell the moment somebody wrote down what the corpus
  actually required.
- **What the corpus required was small.** Every capacity value was a literal. Every
  candidate rule wanted exactly one thing from `path`: the node at each end of an edge.
- **The general lesson is the one to keep.** In a data format, the cost of a mechanism
  nobody has used is not the code. It is that a contributor can write a document against it
  which parses, validates, and does nothing.
- **Longer paths stay unexpressible**, and that is the accepted cost.
- **`NumericValue` is kept as a named alias at every position such a value could occupy**,
  precisely so reinstating `Expr` stays a one-line change.

**Re-ask on evidence, not on a schedule.** For `Expr`: when a component cannot be expressed
by an archetype plus `affects`. For `path`: when a real rule cannot be written without a
walk.

## Alternatives considered

| Option                                       | Why it lost                                                          |
| -------------------------------------------- | -------------------------------------------------------------------- |
| Keep both, unused, until somebody needs them | A contributor can write documents that parse and do nothing          |
| Keep `Expr`, drop `path`                     | Both failed the same corpus test, for the same reason                |
| Build the walker and use it for one rule     | Every candidate rule wanted one edge's two ends, which is two fields |
