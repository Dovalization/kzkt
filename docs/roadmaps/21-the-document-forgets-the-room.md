# Phase 21 — the document forgets the room

Phase 20 deleted the socket. It left behind a surface that still compiles, still has tests,
and can never again hold a value: `locks` that nothing populates, a `pendingRemote` queue
nothing enqueues to, a held-node tint drawn from a map that is permanently empty. This
phase removes it.

## Status

**Scoped and shipped 2026-08-20**, from `docs/evidence/scope-demolition-1.md`. Strictly after
Phase 20 — not reorderable, because the provider that pushed into all of this had to go
first.

## Why this is a phase and not the tail of the last one

Two reasons, both about the character of the diff.

**The defect is real and it is the one `CLAUDE.md` already names.** The pitched camera's
`pitch` and `yaw` were deleted rather than pinned because "a field nobody can change is
state that misleads". Every field below is now exactly that. Leaving them earns its own
landing rather than riding along.

**And this is surgery on the two hottest stores in the app.** `dispatch`, `undo`, `redo`,
`markPersisted`, `pendingHistory` and `selectNodes` all thread through the code coming out.
Landing it inside Phase 20 would have made a regression in undo attributable to either a
deleted socket or a re-cut reducer, and undo is the one place in this codebase where a bad
merge is silent.

## Settled at scoping

### `rejection` loses its discriminant, not just its second arm

`DesignStoreState.rejection` is a union: `read-only` and `held-by-another`. The second arm
goes with the locks — and the first should stop being an arm.

Its own comment argues for the union shape: "A union rather than one shape with a nullable
holder. A read-only refusal has nobody to name, and the holder on the other arm is the
connection the lock check just read out of `locks`." That reasoning is entirely about
having two arms. With one, `reason: "read-only"` is a discriminant that can only ever hold
one value, which is the same defect as the empty map — a reader has to check it, and no
check can fail.

So it collapses to `{ occurrence: number } | null`. `occurrence` stays and is the whole
point: it counts refusals rather than flagging one, so the same refusal twice running is two
events a listener fires for.

### `markPersisted` stays; `lastPersisted` goes

They read as a pair and are not one. `markPersisted` records what a save assigned and is
called by the autosave path on every write — it is how the log learns its positions.
`lastPersisted` existed so `RealtimeProvider` could subscribe inward and relay what had just
been written; its own comment says so. Nothing subscribes now.

### `persistedPatch` simplifies rather than dying

`design/reconcile.ts` keeps it. What comes out is the half that paired a durable row with
the ref it was relayed under — `localRefs` and `lastPersisted`. What a save assigned to the
log is still a thing the store has to record.

`confirmedPatch` and `rollbackPatch` go whole: one files a **peer's** persisted entry and
renumbers around it, the other takes back edits a lock refused. With no peers and no locks,
neither is reachable.

### `rebasedPatch` is not in this phase, and the reason is worth repeating

It looks like relay machinery and is not. `rebasedPatch` was built for the **autosave 409**
path, imports nothing that ever existed in `realtime/`, and keeps a live caller and live
tests through this phase and the next. Its hazard is Demolition II, where Postgres takes the
409 with it — pinned there, not here.

### The five cursor colours go, and the palette gets its check back

`shared/lib/colours.ts` declares five `cursor-*` tones, `CURSOR_COLOURS` and
`cursorColourFor`; `globals.css` carries their ten lines. The last consumer is the held-node
tint in `graph-layer.ts`, which goes with the rest.

`TEXT_TONE`/`BACKGROUND_TONE`/`BORDER_TONE`/`RING_TONE` are plain `Record<Tone, string>`, so
removing five members of `Tone` means removing twenty entries — and the compiler is what
makes that exhaustive rather than a grep. That is the property `CLAUDE.md` claims for the
palette, exercised.

`Design System/Colours` loses its Cursors section. `Design System/Typography` loses the lock
holder's row, and `TEXT_SIZE.holderInitials` goes with it — the sibling `cursorChip` went in
Phase 20 when its layer did.

### `docs/roadmaps/17-presence.md` is cited by comments that outlive it

`board/store.ts`, `canvas-providers.tsx` and `shared/lib/colours.ts` all point a reader at
Phase 17 for reasoning about a feature that no longer exists. The milestone is not rewritten
— it is the record of what shipped, and a milestone edited to pretend otherwise is worse
than one that says a thing was built and later removed. The **comments** are what change,
since a comment sending a reader to an explanation of deleted behaviour is a comment that
lies.

## What was deleted

**`design/store.ts`** — `locks`, `selfConnectionId`, `setLocks`, `rollbackDenied`, the
`held-by-another` arm and `rejectHeld`, `applyRemotePreview`, `confirmRemote`,
`pendingRemote`, `localRefs`, `localRefAt`, `lastPersisted`, `applyRemoteWorkload`,
`pendingRelay`, and the `newRef` option.

**`design/reconcile.ts`** — `confirmedPatch`, `rollbackPatch`, and the ref-pairing half of
`persistedPatch`.

**`board/store.ts`** — `locks`, `selfConnectionId`, `setLocks`, `claimRefused`,
`selectionRefusal`, `refusalOf`, `isHeldByAnother`, `heldByOthersIn`, `withoutHeldNodes`, and
the re-gating inside `select`.

**`render/`** — `HeldNode`, the held branch in `graph-layer.ts`, `labels.holder` in
`node-labels.ts`, `heldNodes` from `BoardViewState`, `TEXT_SIZE.holderInitials`.
**`board/node-geometry.ts`** — `holderMarkCentre`, `HOLDER_MARK_RADIUS`.

**`shared/lib/colours.ts` and `app/globals.css`** — five tones, twenty `*_TONE` entries,
`CURSOR_COLOURS`, `cursorColourFor`, ten custom properties.

**Tests** — the `rollbackDenied`, `confirmRemote` and `pendingRemote` blocks in
`tests/design-store.test.ts`; the `applyRemotePreview` test in `tests/autosave.test.ts`. The
rebase and reseed blocks stay **verbatim**, and cutting the wrong side loses the coverage
protecting the one thing the arc says survives.

## Done when

- No store field can only ever hold one value.
- `BoardViewState` has neither `cursors` nor `heldNodes`.
- `Tone` has no member no component can paint.
- `pnpm check`, `pnpm test`, `pnpm test:db`, `pnpm test:stories` green — axe included, since
  the palette changed.
- **`rebasedPatch` is untouched, with its caller and its tests.**

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 21 — the document forgets the room

**Shipped 2026-08-20.** Full breakdown in `docs/roadmaps/21-the-document-forgets-the-room.md`.

The surface Phase 20 left inert: `locks` nothing populated, a `pendingRemote` queue nothing
enqueued to, a held-node tint drawn from a permanently empty map. Roughly 1,400 lines out of
the two stores, the reconciler, the renderer and the palette, and 47 tests with them.

It is the defect `CLAUDE.md` already names. The pitched camera's `pitch` and `yaw` were
deleted rather than pinned because "a field nobody can change is state that misleads"; every
field here had become exactly that.

**`rejection` lost its discriminant, not just its second arm.** Its own comment argued for
the union shape on the grounds that one arm names a holder and the other has nobody to name
— reasoning entirely about having two arms. With one, `reason: "read-only"` is a check no
reader can fail, so it collapsed to `{ occurrence: number } | null`.

The palette's own claim got exercised. `Tone` lost five members, and because
`TEXT_TONE`/`BACKGROUND_TONE`/`BORDER_TONE`/`RING_TONE` are plain `Record<Tone, string>`, the
compiler named all twenty entries rather than a grep finding nineteen.

Two things the scoping pass had wrong. `headerBandBounds` was listed as surviving because it
was "used elsewhere"; its only consumer was the held branch. And the gating was described as
living in `selectNodes`, but `click-target.ts` threaded `heldByOthers` through three
functions of its own — a group refusing to drag when one member was held, a multi-selection
filtering the held out of its move.

`rebasedPatch` is untouched, with its caller and its tests, for the third phase running.
