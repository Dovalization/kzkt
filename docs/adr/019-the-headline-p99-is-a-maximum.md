---
status: accepted
date: 2026-08-02
deciders:
  - Guilherme Doval
related:
  - Phase 2
tags:
  - solver
  - claims
---

# ADR-019: The headline `system.p99` is a maximum over segments

## Context

A workload has several segments. Each has its own tail. The header shows one number.

A nightly batch at half a percent of the load can own that number.

## Decision

Take the maximum. Do not weight, gate or filter by a segment's share.

## Consequences

- **A tiny segment can own the headline**, and that is accepted rather than hidden.
- **Overstating a tail is the safe direction** for a tool whose claim is that it does not
  overclaim. That is the whole argument, and it survives the objection below.
- **The consistent alternative was declined for three reasons.** Gating a segment out below
  a share of 1 minus q would match how the walk gates a child out of a quantile. It needs a
  rule for when no segment clears the bar. It puts a second step-change into a headline. And
  it trades a safe error for an unsafe one.
- **The consequence is written where the number is computed**, in `systemMetrics`, rather
  than only here.

## Alternatives considered

| Option                             | Why it lost                                                                               |
| ---------------------------------- | ----------------------------------------------------------------------------------------- |
| Gate a segment out below share 1−q | Needs a rule for when nothing clears the bar, and puts a second step-change in a headline |
| Weight by share                    | An average tail is not a tail, and the number stops meaning what its name says            |
| Show one figure per segment        | The header has room for one, and the panel already shows the split                        |
