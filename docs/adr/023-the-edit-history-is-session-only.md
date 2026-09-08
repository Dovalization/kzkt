---
status: superseded
superseded_by: "ADR-024"
date: 2026-08-02
deciders:
  - Guilherme Doval
related:
  - Phase 3.5
tags:
  - persistence
  - undo
---

# ADR-023: The edit history is session-only

## Context

The timeline shows what somebody changed. A reload could keep it or lose it.

## Decision

Lose it. The timeline is useful within a session, and the record stays small.

**Revisit if it actually bites.**

## Consequences

- **Two reasons, both about the cost of keeping it.** Persisting needs a length bound,
  because an append-only log grows forever. That bound then interacts with the 50-entry
  snapshot interval. Truncating a log without regard for snapshots strands entries with no
  snapshot at or before them. `designAt` would then replay from a `base` that is no longer
  the design the log starts from.
- **The trigger is what made this record worth keeping.** It is the reason ADR-023 exists,
  and the reason that reversal took nine days rather than an argument.

## Alternatives considered

| Option                  | Why it lost                                                              |
| ----------------------- | ------------------------------------------------------------------------ |
| Persist it now          | Needs a length bound, and the bound interacts with the snapshot interval |
| Persist without a bound | An append-only log grows forever, and nobody had done the arithmetic yet |

## References

- Superseded by ADR-024 on 2026-08-11. The arithmetic was done, and five megabytes for ten
  thousand edits removed the objection.
