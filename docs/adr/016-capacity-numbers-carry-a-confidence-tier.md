---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
  - Phase 46
tags:
  - registry
  - claims
---

# ADR-016: Every capacity number carries a confidence tier

## Context

A registry file says `rpsPerReplica: 40000`. A reviewer reading that in a pull request has
no way to judge it. It could be a benchmark, a vendor claim, or a guess.

The motivating case is contribution review, before any contributor existed.

## Decision

Every capacity number carries a `confidence` tier from a four-value enum. The top entry is
`benchmarked`, and the bottom is `rule_of_thumb`.

## Consequences

- **A number becomes reviewable.** `40000, rule_of_thumb` and `40000, benchmarked` are
  different claims, and a reviewer can ask for the source of the second.
- **It is the apparatus of a tool that expects somebody to check it**, which is part of
  what made ADR-006 possible. A tool that never intended to be checked would not have
  built the enum.
- **The tier reaches the reader**, through `ConfidenceMark`, in the node panel and in the
  palette. A `rule_of_thumb` throughput reads as one in both places.
- **The defaults are the limit on the sizing claim**, and the tier is how a design says so
  per figure rather than globally.

## Alternatives considered

| Option                                   | Why it lost                                                           |
| ---------------------------------------- | --------------------------------------------------------------------- |
| A free-text source note per number       | Unreviewable in aggregate, and nothing can render it                  |
| A citation URL                           | Better evidence, worse coverage. Most defaults have no citable source |
| No tier, and a disclaimer on the product | Puts one claim on every number, including the measured ones           |
