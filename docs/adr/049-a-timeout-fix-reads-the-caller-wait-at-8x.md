---
status: accepted
date: 2026-12-13
deciders:
  - Guilherme Doval
related:
  - Phase 12
supersedes: "Phase 12, the value source of Tier 1b"
tags:
  - rules
  - product
---

# ADR-049: A timeout fix reads the caller wait at 8×, and not the declared p99

## Context

Two rules fire on an edge that has no timeout: `retry.without-timeout` and
`sync.without-timeout-into-saturated`. Their fix sets `timeoutMs`. Phase 12 chose the value: two
times the declared p99 of the target, plus the network time of the edge. Phase 12 rejected a
solved value on purpose. At the load where the second rule fires, the solved p99 is "however slow
it currently is while broken" (`docs/roadmaps/12-apply-a-rules-fix.md`).

The declared value failed calls that the design served. The table gives the served rate with the
fix, against the design with no fix, at 1× to 8×. Each case is a starter design at the traffic
factor where its rule fires.

| Case                       | Declared p99 × 2                  | Caller wait at 8× × 4 |
| -------------------------- | --------------------------------- | --------------------- |
| checkout, retries, at 1×   | −41% at 4×, −72% at 8×            | 0 at each factor      |
| checkout, saturated, at 8× | −45% at 4×, −10% to −17% after it | 0 at each factor      |
| ingest, saturated, at 4×   | −88% to −95% from 3×              | 0 at each factor      |
| region, saturated, at 8×   | −38% at 1×, −100% from 3×         | 0 at each factor      |
| timeline, saturated, at 4× | −100% from 3×                     | 0 at each factor      |

A declared service time cannot see the calls below the target. On the region starter at 1×, the
caller waits 133 ms, and the declared value gave 90 ms. That fix failed calls at the current load
too.

## Decision

The two rules solve the design at 8× traffic. They set `timeoutMs` to four times the p99 wait of
the caller on the edge. In the rule files, the value source is `callerWait`. Its fields are
`trafficFactor: 8`, `percentile: p99` and `marginFactor: 4`. An unawaited async edge has no caller wait. Its timeout is four times the sum of the p99
latency of the target at 8× traffic and the network time of the edge. The caller wait on a
synchronous edge also holds the network time, so the two cases agree. The fix preview resolves the fix on a worker, and the dialog shows "Working out the fix…" until
the answer arrives. The product owner chose this on 2026-12-13.

## Consequences

- **The fix fails no call that the design serves up to 8×.** On the five cases above, the served
  rate does not change from 1× to 8×. 8× is the top of the range that the fix preview checks.
- **The timeout stops a wait with no end. It does not cut latency.** Below 8× the timeout does not
  fire, so the p99 does not change. On the starters the timeouts are 97 ms to 3.3 s. A user who
  wants a timeout that cuts the tail sets a lower value, and the fix preview shows the cost.
- **The finding clears.** Both rules fire on a missing timeout, and any timeout clears them.
- **Phase 12's objection holds in part.** On a saturated target, the wait at 8× is the saturated
  wait. The timeout does not hide the saturation, because it does not fire. Capacity on the target
  is the repair that lowers the wait, and the rule text says so.
- **The fix calls `solve()` one more time for each finding.** One solve serves all the edges of a
  finding. It took 40 ms on the checkout starter and approximately 2.3 s on the generated tree of
  251 nodes with retries. That is the reason for the worker.
- **Above 8× the timeout can fail calls.** At a slider above 8×, the preview compares the fix at
  the slider, and the regression note shows a loss there.
- **The rule output changed, and no solver figure changed.** `solve()` did not change. The tests
  that moved are `resolve-fix.test.ts`, `fix-goodput.test.ts` and `fix-toast.test.tsx`.
  `fix-goodput.test.ts` keeps the declared timeouts as a case that the user can type, because the
  rules do not propose them now.

## Alternatives considered

| Option                                                 | Why it lost                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Keep the declared p99 × 2, and let the warning show it | The fix failed calls at the current load on the region starter, and a warning does not repair it |
| The declared p99 × 8, a change to the rule files only  | Region lost 100% from 3×, and checkout lost 66% from 5×                                          |
| The wait at the highest healthy factor × 2             | Keeps Phase 12's objection, but checkout, saturated, lost 80% at 5× to 8×, and timeline lost 31% |

## Implementation notes

- `packages/kzkt/src/design/fix.ts`: `getCallerWaitTimeoutMs`, and `buildTrafficSolver`, which
  solves once for each traffic factor.
- `packages/kzkt/src/registry/rule.ts`: the value source `callerWait`.
- `src/components/canvas/solve-protocol.ts`: the question `fix`.
- `src/components/canvas/use-fix-resolution.ts`: the worker for one fix, and the fallback to the
  main thread.

## References

- `docs/roadmaps/12-apply-a-rules-fix.md`, the decision that this record supersedes
