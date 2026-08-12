# Milestone 16 — Document history: persisted, authored, revertible

**Scoped 2026-08-11. In progress — gate settled 2026-08-11.**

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
| 0. Gate — retention, and what a revert is allowed to reach | settled |
| 1. Schema and storage for a persisted, authored log        | done    |
| 2. Writing to it, without slowing the canvas down          | done    |
| 3. The history panel — who did what, when                  | done    |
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

## Step 0 — settled 2026-08-11

| Question                                        | Decision                                                                                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Retention**                                   | **Keep everything.** Cap the read, not the write.                                                                                  |
| **What `base` means once the log is truncated** | Moot. Nothing truncates, so `base` keeps meaning "the design as created".                                                          |
| **How far back a revert may reach**             | Any entry.                                                                                                                         |
| **Whether the log is the source of truth**      | No — the `design` column stays authoritative for loading. But the two are written in **one transaction**, so they cannot disagree. |
| **Write cadence**                               | Batched, on autosave's existing flush, in that same transaction.                                                                   |
| **Who can read it**                             | Everyone with access reads **what** happened. Only editors and the owner read **who**.                                             |

### Retention — keep everything

Measured rather than estimated: a `setReplicas` command serialises to 81 bytes, `setParam` to
97, `move` to 89, `addNode` to 142, and `removeNode`'s inverse batch on a node with one edge
to 314. With row overhead an entry is around 500 bytes, so ten thousand edits is about five
megabytes. Storage is not the constraint and pretending otherwise would buy three real
complications — `base` stops meaning "as created" and has to be rewritten, revert loses its
reach, and truncation has to respect the snapshot interval or strand entries with nothing to
replay from.

**What actually bites first is the read**, and it bites whatever the retention rule is: loading
ten thousand rows to render a panel, and holding them in a store whose `history` array is
copied on every dispatch. So the bound goes there instead — the panel pages, and the store
holds a window (below). Revisit when a real design's log crosses a few thousand rows, or when
the design page's load time moves.

### Disclosure — the record for everyone, the names for editors

The new disclosure is not "what changed" — a viewer can already reconstruct that from the
timeline strip, which reads the log and has been shipping since Phase 4. It is **who**.

The sharp edge is `visibility: "public"`. Serving authorship to anyone who can open the design
means publishing the name and email of everyone who ever edited it to anyone with the URL. So
the server omits author identity below `editor`, in the query rather than in the component: a
viewer's payload does not contain the names, so no UI mistake can leak them.

---

## Three questions the gate did not ask, and had to

All three came out of working the chosen shape through, and each one changes the schema or the
store.

### `logPosition` has to be continuous per document, and Phase 15's is per session

The store starts each session with `history: []` and assigns `logPosition = history.length + 1`.
Persisted, a position has to identify one entry for the document's life — so a second session
would start numbering at 1 again and collide with everything already there.

**Resolved by seeding the store's `history` from the persisted log on load.** Session positions
then _are_ persisted positions, and `undoesLogPosition` needs no translation — which is the
half that would otherwise get ugly, since an undo can reference an entry written in a previous
session by a different person.

`@@unique([designId, logPosition])` backs it: two sequential editors who both loaded at
position 200 collide on the constraint rather than silently interleaving. That is a failed
write and a reload, which is the right outcome for this phase. Concurrent assignment is
Phase 17's problem, and this constraint is what makes it a visible one.

### Seeding the whole log would make the canvas slower

`history` is copied on every dispatch, and the timeline's `useMemo` keys on it. Seeding ten
thousand entries means a ten-thousand-element copy per keystroke — the exact thing the
Done-when list forbids.

**So the store seeds a window, not the log**: the entries back to the snapshot at or before the
last N, with `base` set to that snapshot. `designAt` stays correct inside the window, and
positions stay real. This is where the 2026-08-02 decision's "the bound interacts with the
snapshot interval" objection actually lands — not on truncation, which is gone, but on how much
of the log a client holds.

It does mean `designAt` stops being able to assume `history[0]` is position 1. That index
arithmetic is step 2's work.

### Revert therefore has to be computed server-side

If the client only holds a window, it cannot build the inverse batch for a target outside it.
**The Server Action computes the batch and hands it back; the client dispatches it.** Revert
stays an ordinary forward command that lands in the log as its own authored entry — the whole
point of doing it with inverses — and it works regardless of what the client happens to hold.

### And one consequence worth stating rather than discovering

**Undo still does not survive a reload, and that is correct.** Seeding `history` restores the
record, not the personal stacks: `undoable` and `redoable` stay empty, so Ctrl+Z after a reload
does nothing. That is Google Docs' behaviour and it is the two-mechanisms split paying off —
undo is personal and per-session, the record belongs to the document.

---

## The shape, subject to the gate

1. **A `DesignHistoryEntry` table**, not a JSON column on `Design`. Append-only rows are exactly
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
