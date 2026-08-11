# Milestone 15 — Undo becomes an inverse command

**Scoped 2026-08-11. Not started.**

**Goal:** `undo` stops being a cursor move over a replayed log and becomes what every other
mutation in this app already is — a forward `Command`, appended to the log, applied once.
`history` becomes append-only. `cursor` and branch-truncation go away.

**Entry gate: passed.** Phase 14 closed 2026-08-10. This phase exists because scoping the
realtime work found that the current undo cannot survive a second editor, and the fix is a
self-contained refactor that is fully testable with nobody else in the room.

**Nothing here is collaborative.** No sockets, no authorship, no persistence change. Those
are Phases 16 and 17, and both depend on this one.

---

## Status

| Step                                              | State   |
| ------------------------------------------------- | ------- |
| 0. Gate — how a param is unset, confirmed         | open    |
| 1. `CommandResult.inverse`, and the ten inverses  | pending |
| 2. Append-only history; `undo`/`redo` append      | pending |
| 3. The timeline, which now has undo entries in it | pending |
| 4. Verification                                   | pending |

---

## Why the current design cannot stay

Two reasons, and only the second is a bug today.

**Undo has no wire representation.** Every user action in this app is a serialisable
`Command` — except undo, which is `cursor -= 1` plus a recompute. There is nothing to send
to another client. Phase 17 needs one, and inventing a special "undo happened" message means
a second path through the relay, the lock check, autosave and the timeline that has to be
kept in step with the first one forever.

**Branch-truncation destroys concurrent work.** `dispatch` does
`history.slice(0, cursor + 1)` — correct single-player, and its comment says why. With a
second person's commands in that array it becomes a data-loss bug:

1. Alice dispatches C1, relayed to Bob. Bob dispatches C2, relayed to Alice. Both hold
   `[C1, C2]`.
2. Alice undoes → her design is C1 only. Bob's work is off her screen.
3. Alice dispatches C3 → `kept = slice(0, 1)` = `[C1]`. **C2 is gone from her history.**
4. Alice has C1+C3, Bob has C1+C2+C3. Permanently diverged.

Step 3 is the bad one: she does not hide Bob's edit, she erases it, by pressing undo and
then typing.

**With inverses both problems stop existing rather than getting handled.** Undo is a forward
command, so it relays, locks, autosaves and renders through the paths that already exist. And
nothing truncates, because nothing rewinds.

---

## This reverses a considered decision, in two places

Not an oversight either time, so both are quoted rather than paraphrased.

**Invariant 8** says all mutations are serialisable `Command`s, and warns: _"An ad-hoc
inverse-operation stack gets you undo and then two rewrites."_ The reading this phase relies
on is that the warning is against an inverse stack **instead of** a command log — one
mechanism for undo and another for diff and history. Here the inverse **is** a command in the
same log, so there is still exactly one mechanism and undo simply appends to it. The
invariant is satisfied more literally afterwards than before, since undo stops being the one
mutation that is not a `Command`.

**`removeNode`'s own doc comment predicted this exact change and priced it:**

> Putting them back is undo's problem, and undo replays the log from a snapshot instead of
> inverting operations, so the cascade needs no inverse. Under inverse-op undo this command
> would have to carry the edges it swallowed, which is exactly the bookkeeping replay avoids.

That cost is real and this phase pays it deliberately. What changed is the constraint: that
comment was written when one person edited one design, and the bookkeeping replay avoided is
cheaper than the second relay path replay would now force.

---

## The ten inverses

`applyCommand` already receives the pre-state and returns `{design, dirty}`. It returns
`{design, dirty, inverse}`, and every inverse is computable from the argument it already has.

| Command       | Inverse                                                             | Needs pre-state |
| ------------- | ------------------------------------------------------------------- | --------------- |
| `addNode`     | `removeNode(id)`                                                    | no              |
| `removeNode`  | `batch`: re-add the node, its cascaded edges, its group memberships | **yes**         |
| `setParam`    | `setParam(previous)` — or **unset**, if there was no previous       | **yes**         |
| `setReplicas` | `setReplicas(previous)`                                             | yes (one field) |
| `addEdge`     | `removeEdge(id)`                                                    | no              |
| `removeEdge`  | `addEdge(the whole edge)`                                           | **yes**         |
| `patchEdge`   | `patchEdge(the previous values of the patched keys)`                | **yes**         |
| `setGroup`    | `setGroup(previous)`, or `removeGroup` if it was new                | **yes**         |
| `removeGroup` | `setGroup(previous)`                                                | **yes**         |
| `move`        | `move(previous position)`                                           | yes (one field) |
| `batch`       | a `batch` of the members' inverses, **in reverse order**            | composed        |

`removeNode` is the heavy one, exactly as its comment warned: it cascades to incident edges
and group memberships, and all of it has to come back. It is also the one most worth testing
against a design where the removed node sat in a group _and_ had edges at both ends.

`batch`'s reversal is easy to get wrong and produces a design that is subtly not the one you
started from. Worth a test with three non-commuting members.

---

## Step 0 — the one thing to settle before writing code

**How does an inverse unset a param?**

`setParam`'s value is `number | string | boolean` — there is no way to say "remove this key".
Invariant 3 makes that load-bearing rather than cosmetic: params are sparse, holding only
what the user touched, and _"never write a resolved default into a design."_ So the inverse
of setting a param that was **not previously there** cannot be "set it to the default" — it
has to remove the key.

Two ways, and the gate picks one:

- **An eleventh command, `unsetParam`.** Keeps `value` non-nullable, and reads honestly in a
  history timeline that a person looks at — "cleared Service time" is a real thing a user
  did. Costs one more command variant, and every exhaustive `switch` over `Command` grows a
  case.
- **`setParam` with a nullable value**, where `null` means delete. No new variant, but it
  overloads a value slot with an absence, which is the shape of bug the sparse-params rule
  exists to avoid in the first place.

**Proposal: `unsetParam`.** It is the honest model of what happened, and this codebase has
consistently preferred a named thing over a sentinel.

---

## What else changes

**`history` becomes append-only.** `cursor` goes, `slice(0, cursor + 1)` goes. Redo needs
different bookkeeping: an entry that is an undo names what it undid — `undoesSeq?: number` —
so "my next undoable command" is my latest entry that is neither an undo nor already named by
one, and "my next redoable" is my latest undo not itself undone. This self-describes, which
is what lets the timeline say "undid: scaled to 2" rather than showing a bare inverse.

**`designAt` and snapshots survive untouched.** They stop being undo's mechanism and stay the
timeline's — scrubbing and compare still replay the log to a point. Snapshots remain an
optimisation for that read, and the whole class of "a snapshot went stale" problem that
worried the realtime scoping never arises, because nothing rewinds past one.

**Coalescing keeps working.** `coalesceKey` folds a drag into one entry; the folded entry's
inverse is the inverse of the _first_ command in the gesture, not the last. Easy to get
wrong, and the existing drag tests should catch it.

---

## Done when

- Undo and redo behave exactly as they do today from a user's seat — including across a
  coalesced drag, and including redo being discarded once you edit after undoing.
- `history` is append-only. No code path truncates it.
- Every command's inverse round-trips: apply, invert, and the design is deep-equal to what it
  was, proven per command rather than in aggregate.
- `removeNode` restores its cascade — edges at both ends and group membership.
- A `batch` inverts in reverse order.
- Undoing a param that had no previous value removes the key rather than writing a default,
  so invariant 3 still holds after an undo.
- `pnpm check` is green, and the history timeline still scrubs and compares.

## Explicitly out of scope

- **Authorship.** `HistoryEntry` gains no `author` here — Phase 16.
- **Persistence.** History stays session-only in this phase. Phase 16 reverses that.
- **Anything realtime.** No sockets, no relay, no locks. Phase 17.
- **A history tree.** Editing after an undo still discards the redo branch. The existing
  comment's reasoning holds: a tree needs a way to show branches and choose between them, and
  nobody has asked for one.
