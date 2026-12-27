---
status: accepted
date: 2026-12-27
deciders:
  - Guilherme Doval
related:
  - ADR-018
tags:
  - rules
  - claims
---

# ADR-058: The breaker rule reads the threshold of the breaker

## Context

ADR-018 made "the breaker would be open" a rule, `circuit-breaker.would-be-tripping`. The rule
fired where 20% or more of the calls on an edge time out. It did not read the
`errorRateThreshold` of the breaker on that edge.

A design can state that threshold. A breaker that opens at 50% then got a warning at 20%. The
message said "at least a fifth" for a breaker that the design said opens at half. A breaker that
opens at 10% got no warning at 15%.

## Decision

The rule fires where the share of the calls that time out reaches the `errorRateThreshold` of
the edge's breaker. Where the design states no threshold, the line is 20%. The message on the
board does not give the line. It says: "So many calls on this edge time out that its circuit breaker is
likely to open. These figures assume that it stays closed."

This supersedes the 20% of ADR-018 for a breaker that states its threshold. The rest of
ADR-018 stays.

## Consequences

- **A build can go red or green with no change to the design.** A design whose breaker states a
  threshold above 20% loses the warning where its timeouts sit between 20% and that threshold. A
  design whose breaker states a threshold below 20% gets the warning sooner.
- **The solver still does not read the threshold.** The rule compares a steady-state share with
  it. A breaker that counts all failures, and not only timeouts, opens sooner than the rule says.
  The rule counts timeouts only, as it did before.
- **The fix searches to the same line.** The replicas that the fix offers are the smallest count
  at which the timeouts fall under the threshold of that breaker.
- **The 20% default is a number with no source in the design.** It is the line that ADR-018
  used. Resilience4j and Hystrix use 50% as their default. The rule keeps 20%, so that a design
  with no stated threshold sees no change.

## Alternatives considered

| Option                               | Why it lost                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| Keep 20% for each breaker            | It warns on a breaker that the design says stays closed, and misses one that opens |
| Give the line in the message         | A short message reads faster. The line is in the rule and in this record           |
| Make the solver open the breaker     | ADR-018: a clockless model cannot say "now"                                        |
| Default to 50%, as many libraries do | Each design with a breaker and no threshold changes its findings                   |

## Implementation notes

`breakerThresholdReached` is the edge clause in `registry/rule.ts`.
`getBreakerThresholdShare` and `DEFAULT_BREAKER_THRESHOLD_SHARE` are in
`simulation/rules/predicates.ts`. The fix search `replicasForTimeoutRate` in `design/fix.ts`
reads the same getter.
