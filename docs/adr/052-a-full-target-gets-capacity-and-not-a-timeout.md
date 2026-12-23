---
status: accepted
date: 2026-12-23
deciders:
  - Guilherme Doval
related:
  - ADR-049
  - Phase 12
tags:
  - rules
  - product
---

# ADR-052: A full target gets capacity, and not a timeout

## Context

`sync.without-timeout-into-saturated` fires on a synchronous call with no timeout into a node that is
past its capacity. ADR-049, which this record replaces for that rule only, gave it a timeout of four times the caller wait at 8× traffic. That
timeout is longer than each wait of today. So "Apply fix" cleared an error, and the p99, the errors
and the status of the target stayed the same.

## Decision

The fix of this rule adds replicas to the target. The number is the smallest at which the target
refuses nothing: its rate has room, and its thread pool is not full. The engine finds it with a solve
of the design at each candidate size, as `retry.storm` does. Where no size does that, the dialog says
why. `retry.without-timeout` keeps the timeout of ADR-049, because there the missing timeout is the
defect.

## Consequences

- **The fix repairs what the rule reports.** The wait has no end because the target is full, and the
  target is no longer full.
- **More often there is no fix.** In a sweep of generated designs, 2,434 of 3,322 full targets have
  such a size. The others are stores where each copy takes every write.
- **The finding can clear while the limit moves** to a node behind the target. The dialog names that
  node.
- **The call still has no timeout.** The text of the rule says that a timeout is a safety limit for a
  target that hangs.

## Alternatives considered

| Option                                        | Why it lost                                                                                                                  |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Keep the timeout                              | It clears the finding and moves no figure                                                                                    |
| The size at which the target is not saturated | 1,629 of 2,782 targets still refused requests at that size                                                                   |
| The size at which it is not shedding either   | 449 of 2,434 targets still refused requests, for a full thread pool. The chosen goal needs no more replicas in 1,984 of them |

## Implementation notes

- `packages/kzkt/src/design/fix.ts`: `findClearingCapacity`, with the kind `replicasThatRefuseNothing`.
