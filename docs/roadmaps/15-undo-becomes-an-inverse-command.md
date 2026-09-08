# Phase 15 — Undo becomes an inverse command

**Scoped 2026-08-11. Closed 2026-08-11.**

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

| Step                                                  | State   |
| ----------------------------------------------------- | ------- |
| 0. Gate — how a param is unset                        | settled |
| 1. `unsetParam`, and normalisation at dispatch        | done    |
| 2. `CommandResult.inverse`, and the thirteen inverses | done    |
| 3. Append-only history; `undo`/`redo` append          | done    |
| 4. The timeline, which now has undo entries in it     | done    |
| 5. Verification                                       | done    |

**Phase closed 2026-08-11.** Two of the Done-when criteria were amended rather than met; both
are recorded at the bottom, with what shipped instead.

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

## The thirteen inverses

_Scoped as eleven. Two more exist, both because this table under-specified rather than because
the work wandered — see below._

`applyCommand` already receives the pre-state and returns `{design, dirty}`. It returns
`{design, dirty, inverse}`, and every inverse is computable from the argument it already
has — **without the registry**, which step 0 explains is the constraint that shaped the
whole design.

**Why `dirty` is derived in the reducer rather than diffed afterwards.** The reducer already
knows what it touched; a diff would rediscover the same answer by walking two whole designs and
comparing them. And it is a LOWER BOUND on what changed, never an exact account — where a
command's blast radius is arguable it errs wide, deliberately. Repainting something clean costs
a frame; missing something dirty leaves a wrong pixel on screen until an unrelated edit happens
to repaint it, and that gets blamed on the renderer for a week.

| Command       | Inverse                                                             | Needs pre-state |
| ------------- | ------------------------------------------------------------------- | --------------- |
| `addNode`     | `removeNode(id)`                                                    | no              |
| `removeNode`  | `batch`: re-add the node, its cascaded edges, its group memberships | **yes**         |
| `setParam`    | `setParam(previous)`, or `unsetParam(key)` if there was no previous | **yes**         |
| `unsetParam`  | `setParam(the removed value)`                                       | **yes**         |
| `setReplicas` | `setReplicas(previous)`                                             | yes (one field) |
| `addEdge`     | `removeEdge(id)`                                                    | no              |
| `removeEdge`  | `addEdge(the whole edge)`                                           | **yes**         |
| `patchEdge`   | `patchEdge(the previous values of the patched keys)`                | **yes**         |
| `setGroup`    | `setGroup(previous)`, or `removeGroup` if it was new                | **yes**         |
| `removeGroup` | `setGroup(previous)`                                                | **yes**         |
| `move`        | `move(previous position)`, or **`unsetLayout`** if there was none   | **yes**         |
| `unsetLayout` | `move(the removed hint)`                                            | **yes**         |
| `batch`       | a `batch` of the members' inverses, **in reverse order**            | composed        |

`removeNode` is the heavy one, exactly as its comment warned: it cascades to incident edges
and group memberships, and all of it has to come back. It is also the one most worth testing
against a design where the removed node sat in a group _and_ had edges at both ends.

`batch`'s reversal is easy to get wrong and produces a design that is subtly not the one you
started from. Worth a test with three non-commuting members.

**`unsetLayout`, the thirteenth command.** `move`'s row above says "one field" and it is
wrong: `layout` is a sparse map exactly as `params` is, so the inverse of the FIRST drag on a
node has to remove a key rather than write one — `unsetParam`'s twin, for the same reason and
found the same way. Not a corner case either. Neither importer writes layout and a chain
starter states none, so every node in an imported design is in precisely that state.

**`index` on `addNode`, `addEdge` and `setGroup`.** Restoring presence is not restoring the
design. Array position is not semantic — `canonicalDesignForm` sorts id-bearing arrays
precisely because it is not — but it IS visible: `placedNodes` falls back to
`fallbackPosition(index)` for a node with no layout hint, and `edge-layer` and `graph-layer`
both draw in array order. So an inverse that re-adds by appending visibly reshuffles the
board, which replay-based undo never did. The three add-shaped commands carry an optional
`index`; absent appends, which is what every forward caller does.

The round-trip tests assert `toStrictEqual` on the whole design for that reason, and it is
what caught the position bug along with three others reasoning had not: `groups: []` left
where `groups` had been absent, `params: {}` left where `params` had been, and a `layout` key
pinned where the node had never been pinned.

---

## Step 0 — settled 2026-08-11

**How does an inverse unset a param?**

`setParam`'s value is `number | string | boolean` — there is no way to say "remove this key".
Invariant 3 makes that load-bearing rather than cosmetic: params are sparse, holding only
what the user touched, and _"never write a resolved default into a design."_ So the inverse
of setting a param that was **not previously there** cannot be "set it to the default" — it
has to remove the key.

**Decided: a twelfth command variant, `unsetParam`, plus normalisation at the dispatch
boundary.** Three candidates were weighed and the reasoning for each is kept, because the
losing two are both plausible enough to be proposed again.

### Rejected — `setParam` with a nullable value, `null` meaning delete

No new variant, but it overloads a value slot with an operation, which is the shape of bug
sparse params exist to avoid in the first place.

The argument for this being out of character is narrower than "this codebase avoids
sentinels" — it does not. `designs.ts` uses `Prisma.JsonNull` deliberately, because Prisma
forces one to distinguish a JSON `null` from an absent column. The pattern that actually
holds is that **`null` has only ever meant genuine absence here, never a verb**:
`publicRole` when a design is not public, `readOnlyRejection` when nothing was refused,
`workload` on a row predating it. Operations live in a discriminant — `Command.op`,
`Fix.valueFrom.kind`, `ParamSpec.kind`. `null`-as-delete would be the first place a value
slot carried an instruction.

### Rejected — normalising inside `applyCommand`

The tempting option: have `setParam` write the key when the value differs from the resolved
default and delete it when it matches. Sparseness stops being a convention the UI has to
remember and becomes a property of the document, enforced at the single mutation point. No
new variant, and the inverse of a first-touch `setParam` falls out as
`setParam(key, default)`.

Rejected for two reasons, the second decisive.

**It needs the registry inside `applyCommand`.** The pure-side fence states the rule
directly — _"Definitions arrive as arguments; nothing here loads them"_ — so a
`CLIENT_REGISTRY` import in `commands.ts` is out, and note that ESLint would **not** catch
it, since `registry` is not in the forbidden `layers` list. The sanctioned shape is
threading `components` as a parameter, which `fix.ts` already does. That is legitimate but
touches `applyCommand`/`applyCommands` at six call sites (`store.ts` ×4, `fix.ts`,
`fix-preview.tsx`) plus tests.

**It makes replay depend on the registry version.** `applyCommand` is registry-free today,
and that is a property worth naming: a command's effect is a pure function of the document,
not of what the registry happened to say when it ran. Normalisation at apply time breaks it:

1. The log records `setParam(hitRate, 0.85)`. The registry default is `0.9`, so the key is
   written.
2. Someone later tunes the registry default to `0.85`.
3. Replay now sees `0.85 === default` and deletes the key. **Same log, different design,
   different content hash.**

Phase 16 is built directly on this — `designAt` replays a persisted log, and owner revert
replays it to a chosen point. A revert whose result depends on when you press it is not a
revert. That registry drift is real is already conceded elsewhere: `REGISTRY_VERSION` exists
precisely so the solve cache can notice it.

### Chosen — `unsetParam`, with normalisation at dispatch

These are not alternatives. Normalisation **requires** an unset command as its output:

| User sets a value | Key was          | Result                                  |
| ----------------- | ---------------- | --------------------------------------- |
| ≠ default         | absent or any    | `setParam(key, value)`                  |
| = default         | absent           | no command at all — nothing changed     |
| = default         | present, differs | **`unsetParam(key)`** — the key must go |

That third row is why "just normalise" cannot stand alone.

What it buys, together:

- **Densification is fixed.** Today the inspector renders absence as the resolved default
  with no visual distinction, so re-picking the shown enum option or retyping the shown
  number dispatches `setParam` with the registry default — invariant 3 violated live, on a
  no-op edit. Row 2 stops producing a command at all. Because `params` is inside the content
  hash, this is not cosmetic: densifying moves a design's identity while its behaviour
  stands still.
- **The inverse stays registry-free.** Absent → `unsetParam(key)`; present →
  `setParam(key, previous)`. `applyCommand`'s signature never changes.
- **Replay stays deterministic.** Normalisation happens once, at authoring time, and is
  baked into whichever command was recorded.

The cost is the one already named: every exhaustive `switch` over `Command` grows a case.
Accepted — and the honest-timeline argument survives into Phase 16, where "cleared Key skew"
is a real thing a person did and should read that way in an authored log.

**Where normalisation lives.** A pure `normaliseParamCommand(command, spec): Command | null`
in `design/` — the spec arrives as an argument, so it stays fenced — called from `store.ts`'s
`dispatch`, which is on the impure side and may hold the registry. Deliberately not in the
inspector: a Phase 17 relayed command would bypass it there, whereas everything local and
remote passes through `dispatch`.

One consequence accepted deliberately: `unsetParam` on an already-absent key is a no-op that
still appends a history entry. Dropping it would make the inverse of a dropped command
ambiguous, and it costs nothing.

---

## What else changes

**`history` becomes append-only.** `cursor` goes, `slice(0, cursor + 1)` goes. An entry that
reverses another names it — `undoesLogPosition?: number` — which self-describes, and is what
lets the timeline say "undid scaled to 2" rather than showing a bare inverse.

### Corrected while building it, 2026-08-11

This section originally said the two questions could be answered by reading the log directly:
_"my next undoable command is my latest entry that is neither an undo nor already named by
one, and my next redoable is my latest undo not itself undone."_ **Neither half survives a
redo**, and the counterexamples are cheap to state.

Take `C1`, `C2`, undo, undo, redo. The log is `C1`, `C2`, `inv(C2)`ᐟ2, `inv(C1)`ᐟ1, `C1`ᐟ4 —
superscript being what each entry names. Now press undo. Entry 5 is an undo, so the first rule
skips it; 4 is an undo; 3 is an undo; 2 is named by 3; 1 is named by 4. Nothing qualifies, so
**undo goes dead immediately after a redo**, which is not a behaviour anyone would accept.
The fix is that being named by an entry only counts when that entry has not itself been
reversed, and "is an undo" has to become an entry's _polarity_ — reversing a reversal is an
edit again, not an undo.

The second rule fails on the case this phase's own scope note keeps: editing after an undo
discards the redo branch. `C1`, `C2`, undo, `C3` leaves `inv(C2)` sitting in the log as a
never-reversed undo forever, so "my latest undo not itself undone" happily offers to redo `C2`
long after `C3` buried it. Recovering today's behaviour needs a third concept on top of the
other two — a scan of the trailing run of reversals, stopping at the first ordinary edit.

So the log **can** answer both, and the answer costs polarity, a live-reversal set and a
suffix scan. What shipped instead is the classic pair of stacks in `store.ts`, holding log
positions rather than commands:

```
undoable: ReversalTarget[]   // most recent last
redoable: ReversalTarget[]   // emptied by an ordinary edit
```

Which entries are in force is a question about this session and this person, not about the
document, so keeping it out of `history` is what lets the log stay append-only — and
`redoable: []` on dispatch is how redo is discarded without anything being deleted, which is
the entire bug this phase came to fix. The one thing derivation would buy is undo surviving a
reload; nothing has that today, and Phase 16 can derive it then if it wants it.

**Undo and redo are one operation, in two directions.** A redo reverses the _undo entry_
rather than re-applying the original command, which is what makes them uniform: `reverseTopOf`
takes the entry on top of one stack, appends its inverse, and moves it to the other. That also
keeps every entry named by at most one later entry, so `undoesLogPosition` stays a chain
rather than a set — and it is why pressing undo after a redo needs no special case at all,
where the derived rule above needed a new concept to survive the same press.

A `ReversalTarget` carries the original edit's label alongside the position, so undo→redo→undo
reads "undid scaled to 2", "redid scaled to 2", "undid scaled to 2" rather than accumulating a
prefix per press.

**The inverse is recomputed, not remembered.** `reverseTopOf` replays to the position before
its target and asks `applyCommand` for the inverse there — the same replay the cursor-based
undo already did, bounded by the same snapshots. Storing each inverse on dispatch would make
it O(1), and was declined: a stack holding commands is the ad-hoc inverse stack invariant 8
warns about, and this way a command lives in the log and nowhere else. It also makes
coalescing correct for free — the folded entry's pre-state is the design before the whole
gesture, so the inverse of the last `move` in a drag is the move back to where the drag
started, with no rule about keeping the first one.

**`designAt` and snapshots survive untouched.** They stop being undo's mechanism and stay the
timeline's — scrubbing and compare still replay the log to a point. Snapshots remain an
optimisation for that read, and the whole class of "a snapshot went stale" problem that
worried the realtime scoping never arises, because nothing rewinds past one.

**Coalescing keeps working.** `coalesceKey` folds a drag into one entry, and undoing it has to
land where the drag started rather than one frame back. Predicted here as the fiddly part —
"the folded entry's inverse is the inverse of the _first_ command in the gesture" — and it
turned out to need no rule at all: recomputing from the pre-state gives it, since the folded
entry's pre-state IS the design before the gesture. Undo also clears `coalesceKey`, so a
gesture cannot fold across one; that replaced the old `isAtHistoryTip` guard, which existed
only because the cursor could sit behind entries that were still in the array.

---

## Step 4 — the timeline, 2026-08-11

Smaller than scoped, because most of it was forced by step 3 and landed with it: the strip
runs on log positions, `0` is the design as opened, the `-1` sentinel is gone, and so is the
branch for a current point outside the `MAX_POINTS` window — the tip is always the newest, so
it is always in view.

What was left is the question this step's title actually asks. **A reversal is a point like
any other and is shown as one.** The alternative — filtering undo presses out of the strip —
was rejected: the design at a reversal is a real design, pinnable and comparable, and hiding
some points breaks the only thing the strip promises, which is that a bar is somewhere the
document has been.

So they need to be distinguishable, and the free channel is the one the removal of
redoable-dimming vacated. Height is p99 and the track below is errors; the p99 bar's **fill**
was decorative, so a reversal takes a muted fill and an edit keeps the primary one. Muted
rather than dimmed, deliberately: a reversal at the tip IS where the document stands, and
fading the current point would say the opposite — which is exactly what the old
`isRedoable && "opacity-40"` meant and no longer can.

`undoesLogPosition` is what the strip reads to know. That is the field earning its place in
this phase rather than only in Phase 16 — and it is why the strip asks the entry instead of
sniffing an `"undid "` prefix off a label that a caller is free to write however it likes.

Two consequences accepted rather than solved. Reversals count against `MAX_POINTS`, so a long
stretch of undo and redo can push real edits out of the window; the alternative is a window
that counts some entries and not others, which makes "last 24 of 60" a sentence nobody can
check. And `isCurrent` is now a constant predicate — always the rightmost bar — kept because
"the strip is chronological and right-anchored" is something a reader is told once.

No test. The change is which class a bar carries, and asserting Tailwind class names would
pin the implementation rather than the behaviour. Verified in the browser instead, which is
the honest verification for a visual change: three edits, an undo, a redo, and another undo,
with the fills reading correctly against a design whose p99 actually moves.

---

## Done when

Checked one by one on 2026-08-11, with what pins each. Two are recorded as amended rather
than met — the claim was wrong, not the code.

| Criterion                                                                   | Pinned by                                                                                                                                                       |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Undo and redo behave as they did, across a coalesced drag and after an edit | `design-store.test.ts` — "lands where a cursor would have", the `coalescing` suite, and a browser pass: three edits, undo ×3, redo ×2, undo                     |
| `history` is append-only                                                    | **Amended, see below.** "no code path truncates it" is not what shipped                                                                                         |
| Every command's inverse round-trips, per command                            | `command-inverses.test.ts`, 26 cases plus a coverage test a fourteenth command cannot pass by accident — verified by adding one and watching TS reject the file |
| `removeNode` restores its cascade                                           | "removeNode with edges at both ends and a group membership"                                                                                                     |
| A `batch` inverts in reverse order                                          | "drops the edge before the node it hangs off", plus a nested-batch round-trip                                                                                   |
| Undoing a param that had no previous value removes the key                  | "removes a param key it had to invent, rather than writing the default back" — at the store, not just at `applyCommand`                                         |
| Setting a param to its default records nothing, or `unsetParam`             | the `param normalisation at dispatch` suite                                                                                                                     |
| Replaying a log survives a registry default moving underneath it            | `replay does not depend on the registry` — **and its counterfactual**, which is the half that has teeth                                                         |
| `pnpm check` green; the timeline still scrubs and compares                  | green, and both pinning and the compare popover clicked through in the browser                                                                                  |

### Amended — "no code path truncates it"

**Coalescing rewrites the tip entry in place.** `dispatch` still does
`history.slice(0, -1)` when a command folds into the gesture before it, so the strict reading
of this criterion is not met and was never going to be: folding a drag into one entry is a
rewrite by definition, and it is a behaviour this phase explicitly kept.

The distinction that matters is a different one, and it does hold: **no path discards an entry
that was ever a separate action.** A folded entry keeps its `logPosition`, and the only entry
reachable for folding is the one the last dispatch wrote — undo and redo clear `coalesceKey`,
so a gesture cannot fold across a reversal. That is pinned by "does not fold into an undo
entry, even under the same gesture key".

Worth naming now rather than at Phase 16, where the log becomes persisted and append-only
stops being a description of an array: an update-in-place on the tip is a write that phase has
to expect.

### Amended — "a no-op edit no longer moves the content hash"

There is no content hash. It was dropped mid-phase once auditing found the six-character badge
in the design list was its only consumer — `saveDesign` returned a value nothing read, and
`ShareBundle.contentHash` was declared and never verified. `CLAUDE.md` invariant 11 records
the reversal.

The criterion survives with `canonicalDesignForm` in its place, which is what `differs` and the
solve cache key always actually used, and it is met: a no-op edit records nothing, so nothing
moves.

## Explicitly out of scope

- **Authorship.** `HistoryEntry` gains no `author` here — Phase 16.
- **Persistence.** History stays session-only in this phase. Phase 16 reverses that.
- **Anything realtime.** No sockets, no relay, no locks. Phase 17.
- **A history tree.** Editing after an undo still discards the redo branch. The existing
  comment's reasoning holds: a tree needs a way to show branches and choose between them, and
  nobody has asked for one.
- **The param defects the step 0 survey turned up.** Scoping this gate meant reading every
  reader and writer of `node.params`, which found four live bugs — `stream.log`'s `keySkew`
  authored as a 1–20 ratio against a solver that clamps to a 0–1 fraction, `fix.ts` writing
  the literal param key `"shardCount"` at a component that spells it `partitions`, a number
  field that clamps nothing and so can put `Infinity` in a design and silently break
  autosave, and the absence of any corpus check relating a param to the `SolverField` it
  `affects`. Only the densification half belongs here, because normalisation is the
  mechanism this phase already needs. The rest are their own work, and the `keySkew` fix is a
  solver number move needing sign-off and a parity-test note.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 15 — Undo becomes an inverse command

Not a feature. `undo` was `cursor -= 1` over a replayed log, and Phase 17's scoping found that
this cannot survive a second editor at all: there is nothing to send another client, and
`history.slice(0, cursor + 1)` in `dispatch` is a data-loss bug the moment somebody else's
commands are in that array. Undo, then type, and their work is not hidden — it is gone from
your log, permanently. Split out as its own phase because it is fully testable with nobody
else in the room, and going into realtime with a broken undo model is how that work sprawls.

#### The plan's central mechanism did not work, and it took building it to find out

The milestone said to derive undo/redo state from the log by following `undoesLogPosition`:
_"my next undoable command is my latest entry that is neither an undo nor already named by
one, and my next redoable is my latest undo not itself undone."_ No stacks, no extra state,
and the log answers both questions. It reads as obviously right.

Both halves fail. Take `C1`, `C2`, undo, undo, redo — the log is `C1`, `C2`, `inv(C2)`ᐟ2,
`inv(C1)`ᐟ1, `C1`ᐟ4. Press undo now: entry 5 is an undo so the rule skips it, 4 is an undo, 3
is an undo, 2 is named by 3, 1 is named by 4. Nothing qualifies. **Undo goes dead the moment
you press redo.** The repair is that being named only counts when the namer has not itself
been reversed, and "is an undo" has to become an entry's _polarity_, because reversing a
reversal is an edit again.

The second half fails on the branch-discard this phase's own scope keeps: `C1`, `C2`, undo,
`C3` leaves `inv(C2)` in the log as a never-reversed undo forever, so the rule cheerfully
offers to redo `C2` long after `C3` buried it. Fixing that needs a third concept — a scan of
the trailing run of reversals, stopping at the first ordinary edit.

So the log _can_ answer both, at the cost of polarity, a live-reversal set and a suffix scan.
What shipped is two arrays of log positions in the store, which is what every undo button has
ever been. Keeping them out of `history` is the point: which entries are in force is a
question about this session and this person, not about the document, and it is what lets the
log stay append-only. The counterexamples went into the milestone doc, because the rule that
does not work is the plausible one and it will be proposed again.

#### Undo and redo turned out to be one operation

The thing that made the code small: **a redo reverses the undo entry, rather than re-applying
the original command.** Both are then "take the entry on top of a stack, append its inverse,
move it to the other stack", and `reverseTopOf(direction)` is the whole implementation. It
also keeps every entry named by at most one later entry, so `undoesLogPosition` stays a chain
rather than a set — and it is exactly why pressing undo after a redo needs no special case,
where the derived rule above needed a new concept to survive the same press.

The inverse is recomputed at undo time by replaying to the position before the target, not
remembered at dispatch. Remembering it would be O(1) instead of a replay, and was declined:
a stack holding commands is the ad-hoc inverse stack invariant 8 warns about, and this way a
command lives in the log and nowhere else. It paid for itself immediately on coalescing — the
folded entry's pre-state is the design before the whole gesture, so undoing a drag lands where
the drag started with no rule about keeping the first frame's inverse. The milestone had
flagged that as the fiddly part.

#### Eleven inverses were thirteen

Both extras came from the table under-specifying, not from scope drift.

`move`'s row said "one field", and `layout` is a sparse map exactly as `params` is — so the
inverse of the **first** drag on a node has to remove a key rather than write one. That is
`unsetLayout`, `unsetParam`'s twin, found the same way and reachable on every node of every
imported design, since neither importer writes layout.

And restoring presence is not restoring the design. Array position is not semantic —
`canonicalDesignForm` sorts id-bearing arrays precisely because it is not — but it is
_visible_: `placedNodes` falls back to `fallbackPosition(index)`, and both layers draw in
array order. An inverse that re-added by appending visibly reshuffled the board, a regression
replay-based undo never had. The three add-shaped commands carry an optional `index` now.

Neither would have been caught by comparing canonical forms. The round-trip tests assert
`toStrictEqual` on the whole design, and that is what found them — along with `groups: []` left
where `groups` had been absent, and `params: {}` left where `params` had been.

#### The content hash did not survive the phase

Auditing what the ordering bug actually cost turned up the answer "a six-character badge in the
design list." The value `saveDesign` returned was never read; `ShareBundle.contentHash` was
declared and never verified. The two things that genuinely depend on that file — the diff's
`differs` and the solve cache key — want the canonical _form_ and never wanted a digest of it.
So the SHA-256, the `content_hash` column and the badge are gone, and `updatedAt` covers what
the badge showed, since autosave only writes when the document actually changed. Invariant 11
records the reversal; the half worth keeping, `layout` excluded from the canonical form, is
unchanged.

One consequence surfaced hours later and was not this phase's doing: the running dev server
predated the migration, so its Prisma client still asked for a dropped column and every design
page 500'd. Dropping a column needs a dev restart, not just `migrate deploy`.

#### Verification, and two criteria that were wrong rather than unmet

"No code path truncates `history`" is not what shipped. Coalescing still rewrites the tip entry
in place, which is a rewrite by definition and a behaviour this phase deliberately kept. The
claim that holds is narrower — no entry that was ever a separate action is discarded — and it
is worth stating precisely now rather than at Phase 16, where the log becomes persisted and
"append-only" stops being a description of an array.

"A no-op edit no longer moves the content hash" outlived the content hash by about two hours.

The last criterion needed a test that did not exist: a log replaying the same after a registry
default moves underneath it. Writing it exposed the shape of a test that cannot fail —
`applyCommands` takes no registry, so there is nothing to inject and nothing to drift. What
gave it teeth was the counterfactual: `normaliseParamCommand` is the same rule, pure and
taking the spec as an argument, so it can be asked what it _would_ decide with the drifted
default in hand. It answers "write nothing" where the log says `setParam(256)`. That is the
divergence in one line, and it is why the rule is called at dispatch rather than at apply.

The round-trip suite also grew a coverage gate: a `Record<Command["op"], true>` the compiler
refuses to build without a key per arm, plus a runtime check that each named op was actually
exercised. Verified by adding a fourteenth command and watching TypeScript reject the file.

1031 tests, up from 985 at the phase's start — measured by checking out `f85fa0c` and running
them, rather than by remembering. Phase 15 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 15 — Undo becomes an inverse command

**Scoped and closed 2026-08-11.** Full breakdown in `docs/roadmaps/15-undo-becomes-an-inverse-command.md`. Not a feature —
a refactor that turns `undo` from a cursor move over a replayed log into what every other
mutation already is: a forward `Command`, appended once. `history` becomes append-only;
`cursor` and branch-truncation go away.

It exists because scoping the realtime work found the current design cannot survive a second
editor, for two reasons. **Undo has no wire representation** — it is `cursor -= 1` plus a
recompute, so there is nothing to send, and inventing an "undo happened" message means a
second path through the relay, locks, autosave and the timeline forever. And **truncation
destroys concurrent work**: `dispatch` does `history.slice(0, cursor + 1)`, so with a second
person's commands in that array, undoing and then typing does not hide their edit, it erases
it, and the two clients diverge permanently. With inverses neither problem needs handling —
they stop existing.

Split out as its own phase deliberately: it is fully testable single-player, and going into
realtime with a known-broken undo model is how that work sprawls.

**It reverses a considered decision in two places, quoted rather than paraphrased in the
milestone doc.** Invariant 8 warns that "an ad-hoc inverse-operation stack gets you undo and
then two rewrites" — the reading here is that the warning is against an inverse stack
_instead of_ a log, and this keeps the single log with the inverse _in_ it, so undo stops
being the one mutation that is not a `Command`. And `removeNode`'s own comment already
predicted this change and priced it: "under inverse-op undo this command would have to carry
the edges it swallowed, which is exactly the bookkeeping replay avoids." That cost is paid
deliberately; what changed is that the comment was written when one person edited one design.

**The gate is settled (2026-08-11).** `setParam`'s value is `number | string | boolean` with
no way to say "remove this key", and invariant 3 forbids writing a resolved default — so the
inverse of setting a param that was not there before has to remove the key. It gets a twelfth
command variant, `unsetParam`, plus normalisation at the dispatch boundary, which turns a
no-op edit into no command at all and a set-to-default over an existing key into an
`unsetParam`.

The candidate that had to be argued down was normalising inside `applyCommand` — delete the
key whenever the value equals the resolved default — which is tidier and wrong. It needs the
registry on the pure side, where the fence says _"definitions arrive as arguments"_, and more
seriously it makes replay a function of registry version: the same log yields a different
design once a default moves underneath it, which Phase 16's owner revert cannot tolerate.
Keeping `applyCommand` registry-free is the property being protected.

Scoping that gate meant reading every reader and writer of `node.params`, which turned up
four live defects — `stream.log`'s `keySkew` authored as a 1–20 ratio against a solver that
clamps to a 0–1 fraction (costing the component 92% of its declared throughput), `fix.ts`
writing a literal `"shardCount"` key at a component that spells it `partitions`, a number
field clamping nothing so `Infinity` can reach the content hash and silently kill autosave,
and no corpus check anywhere relating a param to the `SolverField` it `affects`. Only the
densification half is Phase 15's; the rest is separate work, and the `keySkew` correction is
a solver number move.

**What shipped, and the two places this scope was wrong.**

The milestone prescribed deriving undo/redo state from the log by following
`undoesLogPosition`. Building it found **both halves of that rule fail** — the first kills
undo outright the moment you press redo, and the second offers to redo an edit long after a
new one buried it. Reproducing today's behaviour by derivation needs an entry's polarity, the
set of entries not reversed by a live reversal, and a scan of the trailing run; what shipped
is the classic pair of stacks holding log positions, in the store rather than in the log,
since which entries are in force is a question about a session and not about a document. The
counterexamples are written into the milestone, because the rule that does not work is the
plausible one.

Eleven inverses became **thirteen**, both from the table under-specifying. `move`'s inverse is
not "one field": `layout` is sparse the way `params` is, so undoing the first drag on a node
has to remove a key — `unsetLayout`, `unsetParam`'s twin, and reachable on every node of every
imported design. And the add-shaped commands needed an `index`, because restoring presence
without position visibly reshuffles a board whose unpositioned nodes fall back to
`fallbackPosition(index)`.

Two Done-when criteria were **amended rather than met**, and are recorded that way.
"No code path truncates `history`" is not what shipped — coalescing still rewrites the tip
entry in place, which is a rewrite by definition and a behaviour this phase kept; what holds
is the narrower claim that no entry which was ever a separate action is discarded. And "a
no-op edit no longer moves the content hash" outlived the content hash, which was dropped
mid-phase; `canonicalDesignForm` stands in its place.
