# Phase 16 — Document history: persisted, authored, revertible

**Scoped 2026-08-11. Closed 2026-08-11.**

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
| 4. Owner revert                                            | done    |
| 5. Verification                                            | done    |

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

ADR-023 settled on 2026-08-02 that **the session's edit history is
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

**What actually bites first is the read**, and it bites whatever the retention rule is: every
page load would serialise the whole log into its payload, and the panel would render all of
it. So the bound goes there instead — the panel pages, and the store holds a window (below).
Revisit when a real design's log crosses a few thousand rows, or when the design page's load
time moves.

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

### Seeding the whole log costs something, ~~and the guess about what was wrong~~

**The store seeds a window, not the log**: the entries back to the snapshot at or before the
last N, with `base` set to that snapshot. `designAt` stays correct inside the window, and
positions stay real. This is where the 2026-08-02 decision's "the bound interacts with the
snapshot interval" objection actually lands — not on truncation, which is gone, but on how much
of the log a client holds.

It means `designAt` stops being able to assume `history[0]` is position 1. That index
arithmetic is step 2's work.

**Why** was argued from the wrong place, and step 5 measured it. The claim made here, in
`store.ts` and in a commit message was that `history` is copied on every dispatch, so ten
thousand entries would put a ten-thousand-element copy in the path of every keystroke. That is
true and it does not matter: the copy is of pointers, and it measures at **0.0067 ms per
dispatch at five thousand entries** against 0.0023 ms at zero — 0.04% of a frame. The timeline,
the other thing keyed on `history`, recomputes its twenty-four points in **3.2 ms at twenty
thousand entries**, and it is behind `useDeferredValue` anyway.

What the window actually saves is the **page payload**. A seeded entry serialises to 146 bytes,
so a ten-thousand-entry log is **1.4 MB** into every load of the design page, against **29 KB**
for a window of two hundred. That is the reason, and `WINDOW_SIZE` is sized against it.

Recorded rather than quietly corrected because the wrong reason was load-bearing in three
places and would have justified the wrong follow-up work — tuning the edit loop, where there is
nothing to win.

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

## A history table, not a JSON column — subject to the gate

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

Checked one by one on 2026-08-11. Two are recorded as amended, and one as narrower than it
sounds.

| Criterion                                                           | Pinned by                                                                                                                                                              |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every command lands in a persisted, ordered, authored log           | **Narrower than it sounds — see below.** `history.db.test.ts` for numbering, authorship and the cascade; a browser pass for the reload                                 |
| The panel names who did what and when, and which were undos         | Browser, with two accounts: an owner seeing both names, a viewer seeing neither, and a reversal reading "undid scaled to 6" against its own mark                       |
| Owner revert, as its own authored entry, itself revertible          | "is itself revertible" in `history.db.test.ts`, and a browser revert past a co-editor's work that landed as entry 8 authored by the reverter                           |
| A non-owner cannot revert, and the ACTION refuses it                | `revertPlan` refuses an editor and a stranger. The gate moved into storage so this could be tested at all — `auth.ts` is stubbed, so an action-only rule is unprovable |
| The chosen retention is implemented, including `base` and snapshots | **Amended** — the gate chose no bound, so nothing ages out and there is no `base` rewriting to do                                                                      |
| Writing history does not make the canvas feel slower — measured     | Measured, and it **disproved this phase's own stated reason for the window**. Numbers above                                                                            |
| `pnpm check` is green                                               | Green, plus `pnpm test:db` (68), which `check` does not run                                                                                                            |

### Narrower — "every command"

Two exclusions, both deliberate, neither obvious from the sentence.

**A scenario's row keeps no log.** It is scratch state for an attempt, not a shared document
with a record, so `design-provider.tsx` sends no entries for a `"scenario"` scene.

**A refused save keeps its entries pending rather than dropping them**, and if the tab closes
first they are lost from the record while the design column may already hold their effect —
`saveDesign` refuses whole, so in practice both are lost together and the log stays consistent
with the design. What cannot happen is the log and the design disagreeing, which is the
property revert depends on.

### Amended — retention, `base` and snapshots

The criterion presupposed a bound. Step 0 chose not to have one, so "what happens to `base` and
to snapshots when entries age out" has no answer to implement: nothing ages out, `base` keeps
meaning the design as created, and snapshots stay a pure read optimisation.

What got built in its place is the thing the bound was standing in for — a bounded READ. The
panel pages, and the store seeds a window. That is where the snapshot interaction the 2026-08-02
decision worried about actually turned up.

## Explicitly out of scope

- **Anything realtime.** No sockets, no presence, no locks — Phase 17. Two people using this
  phase's output still means two people taking turns.
- **A history tree.** Unchanged from Phase 15.
- **Restoring a deleted design.** History cascades away with its design; undelete is a
  different feature.
- **Diffing arbitrary pairs of revisions.** `compareSolves`/`designAt` already back the
  existing compare affordance; generalising it is not this phase.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 16 — Document history: persisted, authored, revertible

A design's edit log used to die with the tab. It now lives in Postgres, carries a name and a
timestamp on every entry, and the owner can put the document back to any point in it. Phase 14
made a design a shared thing; a shared thing with no record of who changed it is a different
product from a private scratchpad.

#### The gate expected a bound, and measuring it removed the need for one

The 2026-08-02 decision not to persist history gave two reasons, and this phase was supposed to
pay both: the log needs a length bound, and the bound interacts with the 50-entry snapshot
interval. The first dissolved on contact with a number. A `setReplicas` command serialises to 81
bytes, `setParam` to 97, `addNode` to 142, `removeNode`'s inverse batch to 314 — so ten thousand
edits is about five megabytes, and storage is not the constraint. A bound would have bought
three complications for a problem nobody has: `base` stops meaning "as created" and needs
rewriting, revert loses its reach, and truncation has to respect snapshots or strand entries
with nothing to replay from.

**So the read is bounded instead.** The panel pages; the store seeds a window. Which is where
the snapshot objection turned out to actually live — not in truncation, which never happens
now, but in how much of the log a client holds.

#### Three questions the gate did not ask

Each surfaced from working the chosen shape through, and each changed the schema or the store.

`logPosition` is per-session in Phase 15 — `history.length + 1`, restarting at 1 every reload.
Persisted, it has to identify one entry for the document's life. Fixed by seeding the store from
the persisted log, so session positions _are_ persisted positions and `undoesLogPosition` needs
no translation. That is the half that would have got ugly: an undo can name an entry written
last week by somebody else.

Seeding the whole log is too much to send, so it seeds a window — and a window means `designAt`
can no longer assume `history[0]` is position 1. `basePosition` is that arithmetic, and it
reached the timeline and the diff panel too.

A client holding a window cannot build inverses for entries outside it, so **revert is computed
server-side** and handed back as a command to dispatch. Which turned out to be the better shape
anyway: revert stays an ordinary forward command that lands in the log as its own authored
entry, and nothing needed a second write path.

#### One thing the scope did not name, and should have

Two people can already edit a design sequentially — Phase 14 shipped collaborators. Without a
check, the second writer's commands get appended after the first's despite having been computed
against a design that has since moved, and the log stops replaying to the stored design. A
revert built from that log lands somewhere nobody asked for.

So a save carrying history entries **also carries the log tip it was computed against**, and a
mismatch refuses the whole save with a 409 and a toast telling the person to reload. That is not
a merge and not a step toward one; it is declining to write a record that would be wrong.

The design and its entries go in one transaction for the same reason. `saveDesign` reads the
stored design inside it — which is both the ownership check and, conveniently, exactly the
pre-state `appendHistory` needs for its snapshot rows, so nothing extra has to be sent.

#### Two conventions for `snapshot`, on purpose

The store's snapshot holds the design AFTER its own entry. The persisted one holds the design
BEFORE. Not an oversight: a persisted log has to be able to express _the design as created_, and
an after-the-entry snapshot cannot, because there is no entry zero to hang one on. Writing one on
position 1 under the before-convention gives it for free.

They never meet. `historyWindow` hands a client a resolved `Design`, so the boundary where the
conventions differ is one file.

#### The measurement disproved this phase's own reasoning

"Writing history does not make the canvas feel slower — measured, not assumed" was on the
Done-when list, and measuring it found that the reason given for the window was wrong. The claim
— written here, in `store.ts`, and in a commit message — was that `history` is copied on every
dispatch, so ten thousand entries would put a ten-thousand-element copy in the path of every
keystroke.

True, and irrelevant: the copy is of pointers. **0.0067 ms per dispatch at five thousand
entries**, against 0.0023 at zero. The timeline, the other thing keyed on `history`, recomputes
its twenty-four points in **3.2 ms at twenty thousand** — and it sits behind `useDeferredValue`.

What the window actually saves is the page payload: a seeded entry is 146 bytes, so a
ten-thousand-entry log is **1.4 MB** into every load against **29 KB** for two hundred. Same
conclusion, different reason, and the wrong reason would have sent the next person to optimise
an edit loop that has nothing to win.

#### Two things only found by opening it as somebody else

Both invisible to the suite, both about what the UI _says_ rather than what it returns.

Opening the panel as a viewer showed a **column of `?` avatars** — `initialsFrom(null, null)`'s
placeholder on every row, since a viewer is served no authorship at all. It reads as "unknown
person" where the truth is "not shown to you". The slot renders nothing now.

And the revert control was `hidden group-hover:inline-flex`, which is `display: none` — out of
the tab order entirely, so a keyboard user could never reach revert. Found because the
automated click landed on the overlay behind it, which is the same fact from the other side.

The confirmation names names for a related reason: "3 changes by other people" is the line
someone clicks past, and "Includes work by Bob Mercer" is the one that makes them wonder whether
to say something first. The reverter is excluded from that list — seeing your own name in it is
noise that dilutes the point.

#### Renamed once, early

`DesignRevision` was wrong and got called out. In Google Docs a _revision_ is a stored version
of the document; a row here is one change — a command, not a state. It is `DesignHistoryEntry` /
`design_history`, matching the in-memory `HistoryEntry` it is the persisted form of, and the
reads read better for it: `listHistory`, `historyWindow`, `appendHistory`. The migration was
regenerated rather than followed by a rename, since it had only ever run on two local databases.

1040 tests and 68 database tests, up from 1031 and 41 — measured by checking out `b0204f2` and
running both, not remembered. Almost all of the growth is in `tests/db/`, which is where a
phase about persistence and authorization ought to put it, and which `pnpm check` does not run.
Phase 16 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 16 — Document history: persisted, authored, revertible

**Scoped and closed 2026-08-11.** Full breakdown in `docs/roadmaps/16-document-history.md`. Depends on
Phase 15.

Two mechanisms, deliberately not one. **Undo is personal** — Ctrl+Z touches your own commands,
and Phase 15 owns it. **Document history is the record** — ordered, authored, shared,
persistent, readable by anyone with access, and the owner can revert to any point regardless
of who made the edits in between. Conflating the two is what made the realtime scoping hard;
separating them is what made it tractable.

Revert falls straight out of Phase 15 rather than needing a mechanism: it is a `batch` of
inverses in reverse order, which is an ordinary forward command, so it lands in the record as
its own authored entry and is itself revertible.

**Sequenced before realtime on purpose.** Phase 14 already shipped collaborators, so two
people can edit the same design today — sequentially, with no record of who changed what. The
audit trail should exist before simultaneous editing makes edits collide.

**It reverses "the session's edit history is not persisted"**, settled 2026-08-02 as ADR-023,
with a "revisit if it actually bites" attached. It bit:
a shared document with no record of who changed it is a different product from a private
scratchpad, and Phase 14 made it shared.

**What shipped, and the three places the scope was wrong.**

The gate expected a length bound and got none. Commands are 81–314 bytes, so ten thousand
edits is about five megabytes — storage was never the constraint, and a bound would have cost
three real complications for a problem nobody has. **The READ is bounded instead**: the panel
pages, and the store seeds a 200-entry window. That is where the snapshot interaction the
original decision worried about actually turned up.

The gate also did not ask three questions it had to. `logPosition` is per-session in Phase 15
and has to be per-document, which is why the store now seeds from the persisted log. Seeding
the whole log is too much to send, which is why it seeds a window — and a window means
`designAt` can no longer assume `history[0]` is position 1. And a client holding a window
cannot build inverses for entries outside it, so **revert is computed server-side** and handed
back as a command to dispatch.

**One correction found by the verification step.** The window was justified — here, in
`store.ts`, and in a commit message — on the grounds that `history` is copied on every
dispatch. Measured, that copy is 0.0067 ms per dispatch at five thousand entries, which is
nothing: the copy is of pointers. What the window actually saves is the page payload, 1.4 MB
against 29 KB for a ten-thousand-entry log. The wrong reason would have pointed the next
person at the edit loop, where there is nothing to win.

A second thing the phase added that the scope did not name: **a save carrying history entries
also carries the log tip it was computed against**, and a mismatch refuses the whole save.
Not a merge — declining to write a log whose replay would not produce the stored design,
which is the property revert depends on. Reachable today, since Phase 14 shipped
collaborators.
