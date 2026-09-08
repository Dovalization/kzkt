---
status: accepted
supersedes: "ADR-023"
date: 2026-08-11
deciders:
  - Guilherme Doval
related:
  - Phase 16
tags:
  - persistence
  - undo
---

# ADR-024: The edit history is persisted

## Context

ADR-023 settled on 2026-08-02 that the session's edit history is not persisted. Reloading
loses the timeline, on purpose. It gave two reasons and attached a trigger: revisit if it
actually bites.

It bit. Phase 14 made a design a shared document. A shared document with no record of who
changed it is a different product from a private scratchpad.

## Decision

Persist it. A `design_history` table, written in the same transaction as the `design`
column, so the two cannot disagree. An authored panel that withholds names below `editor`.
An owner revert that is an ordinary `Command`, and so is itself revertible.

## Consequences

- **Both original reasons came back as real work, and one dissolved.** The length bound is
  gone. Commands are 81 to 314 bytes, so ten thousand edits is about five megabytes, and
  storage was never the constraint.
- **What is bounded instead is the READ.** The panel pages, and the store seeds a 200-entry
  window. That is also where the snapshot interaction turned up. It is not in truncation,
  which no longer happens, but in how much of the log a client holds.
- **The revert is an ordinary command**, which follows from ADR-009 and needs no special
  case to be undoable itself.

## Alternatives considered

| Option                                  | Why it lost                                                               |
| --------------------------------------- | ------------------------------------------------------------------------- |
| Keep it session-only                    | A shared document with no record of who changed it is a different product |
| Persist with a length bound             | The bound was the objection, and the arithmetic removed it                |
| Snapshot the design rather than the log | Loses who did what, which is the thing Phase 14 created the need for      |
