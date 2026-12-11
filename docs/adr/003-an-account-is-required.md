---
status: superseded
superseded_by: "ADR-047"
date: 2026-08-07
deciders:
  - Guilherme Doval
related:
  - Phase 9
  - Phase 26
tags:
  - auth
  - product
---

# ADR-003: An account is required, and there is no signed-out mode

## Context

The tool worked signed out and offline. A visitor could draw a board, run it, and never see
a sign-in screen. IndexedDB held the design.

That is good for a first run and bad for everything after it. A local path and a cloud path
are two representations of one document, and they must stay in step. The Phase 8
`DesignProvider` autosave defect came from exactly that gap.

## Decision

Require an account for everything the app does. `proxy.ts` gates every route rather than
enabling auth-dependent features when they are configured. There is no local draft and no
anonymous canvas.

Phase 26 tightened it further and took the scenario exemption away.

## Consequences

- **It removed a class of bug rather than an instance.** Two representations of one
  document cannot drift when there is one.
- **A visitor meets a sign-in screen before the canvas.** That is the cost, and it is the
  reason ADR-005 later returned durable local designs — for a signed-in user, which keeps
  this decision intact.
- **The invariant has been restated three times** and the account half never moved. v1 said
  no design data outside the browser, v2 said none outside Postgres, and v3 said none on a
  KZKT server.
- **The test outlived its mechanism.** The rule is not "no browser storage". It is: would
  this storage let somebody use the tool across a reload without ever having an account? A
  workspace in IndexedDB fails that test in the direction that keeps it legal, because
  reaching one means signing in first.

## Alternatives considered

| Option                                 | Why it lost                                                   |
| -------------------------------------- | ------------------------------------------------------------- |
| Keep both paths and sync them          | The sync is the bug class, not an implementation detail of it |
| An account only for saving             | The two paths still exist, and the drift still happens        |
| A local draft that upgrades on sign-in | Same, with a migration step added                             |

## References

- `src/proxy.ts` is the gate.
- ADR-005 returns local designs without reversing this.
