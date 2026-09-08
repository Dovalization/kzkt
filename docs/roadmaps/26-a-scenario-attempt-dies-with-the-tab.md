# Phase 26 — a scenario attempt dies with the tab, and needs an account first

Scenarios stay loadable, the picker stays, the seeded designs stay and grading stays live.
What goes is the **submitted attempt's durability**: it lives for the visit and no longer.

## Status

**Scoped and shipped 2026-08-20.** Parallel to the arc's spine in `docs/evidence/git-native.md`,
which resolved the decision itself and left it unbuilt. Depends on nothing.

## Why it goes

An `Attempt` holds a design, a workload and a registry version. That is **Design data**, and
invariant 12 v3 — no Design data in any KZKT store, git is the only durable home — leaves it
nowhere to live. It could have earned an exception; it does not. What is lost is comparing
against your own past attempts, which is the one thing durability bought, and it is not worth
a table that survives the demolition for it alone.

## What the code already knew

The signed-out path in `attempt-provider.tsx` is **already exactly this**: submit computes a
verdict, reveals it, appends the attempt to React state and persists nothing. Its own comment
says so — _"interaction is free… nothing is persisted, since there is no account to scope a
row to"_.

So this phase does not build a session-only mode. It deletes the other branch, and the whole
apparatus that existed to bridge between them:

- `storage/scenario/attempts.ts` and its Server Actions.
- The `Attempt` model, its index and its migration.
- **`storage/scenario/pending-attempt.ts`** — the `sessionStorage` handoff that carried an
  attempt across the OAuth round trip. With nothing durable on the far side there is nothing
  to carry it to, and the whole sign-in-to-save flow it served goes with it: `saveAndSignIn`,
  the offer that raised it, and `AttemptProvider`'s `isSignedIn` prop.

That last one is the part worth noticing. `CLAUDE.md` names `pending-attempt.ts` as the
canonical example of storage invariant 12 permits — _"the shape that survives, bridging an
attempt across the OAuth round trip"_. It survived because it bridged to something durable.
Once the far side is gone it is a bridge to nowhere, and the invariant's illustration has to
find a new subject or lose one.

## The exemption went too, which was not in the original scope

Asked mid-phase and decided: **a scenario requires an account like everything else.**

`/scenarios` was exempt from `proxy.ts`'s gate, and it was a real Phase 9 decision rather
than a leftover — _"a scenario preview is meant to run stateless and unauthenticated by
design"_, MILESTONE-9 step 4, arrived at over two passes. It is reversed. What stays public
is `/`, the menu: it names the product, counts the registry and lists the ways in. **The app's
own work needs an account; describing that work does not.**

The public list is written to GROW rather than as two special cases. The next entry is
already decided and unbuilt — a share link has to work for a recipient with no account,
because decoding a `ShareBundle` is pure and client-side; viewing is public and forking is
what needs a session (`CLAUDE.md`, resolved 2026-08-07).

**`isSignedIn` went with it, everywhere.** It threaded through `Workspace`,
`CanvasProviders`, `DesignProvider` and `AttemptProvider`, and with scenarios gated there is
no route left that can render without a session. Two branches it guarded are now
unconditional: loading a scenario's progress, and autosaving it.

Removing it corrected a comment that had been wrong for a while. `canvasHarness` said the
flag was "load-bearing twice over — it skips the attempt-loading Server Action on mount, and
it skips autosave". Half true: the flag gated the SCENARIO branch of both, and the harness
mounts a `"design"` scene, which neither branch ever applied to. What actually keeps a story
off the database is that autosave is debounced and writes only on a change.

## Done when

- Submitting a scenario reveals a verdict and stores nothing anywhere.
- The `attempts` table, its Server Actions and the OAuth bridge are gone.
- Nothing in the app asks whether you are signed in in order to decide whether to keep an
  attempt.
- `prisma/schema.prisma` has one model fewer, with a migration.
- No route but the menu and `/sign-in` renders without a session, and nothing in the app
  asks whether you are signed in.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 26 — a scenario attempt dies with the tab, and needs an account first

**Shipped 2026-08-20.** Full breakdown in `docs/roadmaps/26-a-scenario-attempt-dies-with-the-tab.md`.

An `Attempt` holds a design, a workload and a registry version — Design data, which invariant
12 v3 leaves nowhere durable to live. It could have earned an exception and does not; what is
lost is comparing against your own past attempts, and that is not worth a table surviving the
demolition for it alone.

**Most of the phase was deletion, because the signed-out path already was this.** Its own
comment said so: submit computes a verdict, reveals it, appends to React state, persists
nothing. So the other branch went, along with the apparatus that bridged between them —
`pending-attempt.ts`, the `sessionStorage` handoff carrying an attempt across the OAuth round
trip, and the whole sign-in-to-save flow it served. `CLAUDE.md` names that file as the
canonical example of storage invariant 12 permits; it survived because it bridged to
something durable, and with the far side gone it was a bridge to nowhere.

**The scenario exemption went too, asked mid-phase and decided.** `/scenarios` ran
unauthenticated by design (MILESTONE-9 step 4, arrived at over two passes) and now does not.
What stays public is `/` — the menu that names the product. **The app's own work needs an
account; describing that work does not.** The public list is written to grow: the share-link
viewer is already decided and unbuilt.

`isSignedIn` went with it everywhere — `Workspace`, `CanvasProviders`, `DesignProvider`,
`AttemptProvider` — since no route can render without a session any more. That corrected a
comment in `canvasHarness` claiming the flag kept stories off the database: it gated the
scenario branch of two effects, and the harness mounts a design scene, which neither applied
to. What actually keeps a story off the database is that autosave writes only on a change.
