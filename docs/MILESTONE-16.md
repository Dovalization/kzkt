# Milestone 16 — Document history: persisted, authored, revertible

**Scoped 2026-08-11. Not started.**

**Goal:** a design gets a record of what happened to it and who did it, surviving a reload,
readable by anyone with access. The owner can revert the document to any point in that
record, regardless of who made the edits in between.

**Entry gate: Phase 15 must close first.** A revert is a batch of inverses applied in reverse
order, which is only expressible once inverses exist.

**Deliberately before the realtime phase.** Phase 14 already shipped collaborators, so two
people can edit the same design _today_ — sequentially, with no record of who changed what.
The audit trail should exist before simultaneous editing makes edits collide, not after.

---

## Status

| Step                                                       | State   |
| ---------------------------------------------------------- | ------- |
| 0. Gate — retention, and what a revert is allowed to reach | open    |
| 1. Schema and storage for a persisted, authored log        | pending |
| 2. Writing to it, without slowing the canvas down          | pending |
| 3. The history panel — who did what, when                  | pending |
| 4. Owner revert                                            | pending |
| 5. Verification                                            | pending |

---

## Two mechanisms, deliberately not one

This is the distinction the phase turns on, and conflating them is what made the realtime
scoping difficult in the first place.

**Undo is personal.** Ctrl+Z touches your own commands. It is Phase 15's mechanism and this
phase does not change it.

**Document history is the record.** Ordered, authored, shared, persistent. Everyone with
access can read it. Only the owner can act on it.

They are not two views of one thing. Undo answers "take back what I just did"; history
answers "what happened to this document, and can we go back to Tuesday." Google Docs draws
the same line, and it is the reason a per-user undo and an owner-level revert can coexist
without either being a special case of the other.

---

## This reverses a recorded decision

`CLAUDE.md`'s "Open, deliberately" settled on 2026-08-02 that **the session's edit history is
not persisted** — "reloading loses the timeline, on purpose." It gave two reasons, and both
come back as this phase's actual work rather than being waved off:

- **It needs a length bound.** An append-only log grows forever. What the bound is, and what
  happens at it, is step 0.
- **The bound interacts with the 50-entry snapshot interval.** `HistoryEntry.snapshot` holds a
  full `Design` every 50 entries so replay stays cheap. Truncating a log without regard for
  snapshots can strand entries with no snapshot at or before them, and `designAt` would then
  replay from `base` — which, after truncation, is no longer the design the log starts from.

The decision also said "revisit if it actually bites." It bit: a shared document with no
record of who changed it is a different product from a private scratchpad, and Phase 14 made
it shared.

---

## Step 0 — what has to be settled first

| Question                                        | Why it decides the shape                                                                                                                                                                                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Retention**                                   | Keep everything, keep N entries, or keep a time window. "Everything" is simplest and honest for a tool with no scale problem yet; a bound needs a rule for what happens to the oldest entries and how `base` moves when they go.                                    |
| **What `base` means once the log is truncated** | Today `base` is the design the log starts from. Dropping the oldest entries means folding them into `base` and rewriting it — which is fine, but it means `base` is no longer "the design as created" and anything assuming otherwise has to be found.              |
| **How far back a revert may reach**             | To any entry, or only within retention? These are the same question if retention is "everything".                                                                                                                                                                   |
| **Whether the log is the source of truth**      | The `design` column stays authoritative for loading, with the log as a parallel record — or the design is derived by replaying the log. The first is much less work and keeps load fast; the second removes a way for the two to disagree. **Proposal: the first.** |
| **Write cadence**                               | Every command, or batched on the same debounce autosave already uses? Every command is a write per keystroke-ish action; the debounce risks losing the tail of a session. **Proposal: batched, flushed on the same trigger autosave already flushes on.**           |
| **Who can read it**                             | Anyone with access, or editors and up? A viewer seeing who changed what seems right and matches the "View only" framing, but it is a real disclosure decision, not an obvious default.                                                                              |

---

## The shape, subject to the gate

1. **A `DesignRevision` table**, not a JSON column on `Design`. Append-only rows are exactly
   what a table is for; a JSON array column means read-modify-write on every append and a row
   that grows without bound. `designId`, `logPosition`, `authorId`, `createdAt`, `command`, `label`, optional
   `snapshot`, with `@@unique([designId, logPosition])` and `@@index([designId])`. Foreign keys cascade
   from `Design` so deleting a design takes its history with it.
2. **`HistoryEntry` gains `author`.** In-memory and persisted. Phase 15 deliberately left this
   out so that phase stayed a pure refactor.
3. **Writes go through a Server Action** scoped by the same `writableBy` the design's own
   saves use — the log must not be writable by someone who cannot edit the design.
4. **The history panel** reads the log rather than the in-memory array: who, what, when, and
   for undo entries, what they undid (Phase 15's `undoesLogPosition` is what makes that legible).
5. **Revert is a `batch` of inverses**, in reverse order, from the tip back to the chosen
   entry — an ordinary forward command, so it lands in the log as its own authored entry and
   is itself revertible. No new mechanism, no state restore, no special path.
6. **Revert is owner-only**, gated the way `deleteDesign` already is rather than through
   `writableBy`. Same reasoning the Phase 14 gate recorded for delete: an editor changing a
   field is recoverable, and rolling the whole document back over other people's work is a
   different kind of act.

---

## Done when

- Every command lands in a persisted, ordered, authored log, and survives a reload.
- The history panel names who did what and when, including which entries were undos and what
  they undid.
- The owner can revert to any point in the record; the revert appears in the record as its own
  entry, authored by them, and can itself be reverted.
- A non-owner cannot revert, and the Server Action refuses it rather than the UI merely hiding
  it.
- Whatever retention the gate chose is implemented, including what happens to `base` and to
  snapshots when entries age out.
- Writing history does not make the canvas feel slower — measured, not assumed.
- `pnpm check` is green.

## Explicitly out of scope

- **Anything realtime.** No sockets, no presence, no locks — Phase 17. Two people using this
  phase's output still means two people taking turns.
- **A history tree.** Unchanged from Phase 15.
- **Restoring a deleted design.** History cascades away with its design; undelete is a
  different feature.
- **Diffing arbitrary pairs of revisions.** `compareSolves`/`designAt` already back the
  existing compare affordance; generalising it is not this phase.
