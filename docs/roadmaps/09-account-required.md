# Phase 9 — Account required, and the end of local-only mode

**Closed 2026-08-07.**

**Goal:** collapse two persistence paths into one. Every design, every scenario attempt,
and every in-progress scenario lives in Postgres, scoped by `userId`, the same way
`design/storage/designs.ts` already works — and IndexedDB, the signed-out canvas, and the
local-draft branch of import are removed from the codebase rather than left dormant.

**Entry gate: passed.** Phase 8 closed 2026-08-07, same day this is scoped. Unlike Phase 8,
this phase didn't come from `ROADMAP.md`'s "Not scheduled" list — it's the direct
implementation of reversing invariant 12, recorded in `ROADMAP.md` under "Reopened once, on
the record" and in `CLAUDE.md`'s invariant 12 itself. The strategic "why" lives there and
isn't repeated here; this doc is the "how," and the "what has to be decided to do it."

---

## Status

| Step                                                                                 | State                       |
| ------------------------------------------------------------------------------------ | --------------------------- |
| 0. Route gate — `proxy.ts` through `auth.config`, `/scenarios*` exempted             | done                        |
| 1. Scenario continuity and attempts move to Postgres                                 | done                        |
| 2. Delete the local design path — `/draft`, local autosave                           | done                        |
| 3. Import simplifies — drop the signed-out branch                                    | done                        |
| 4. Scenario preview runs unauthenticated and stateless; share-link decision recorded | done                        |
| 5. Corpus and tests — remove signed-out fixtures, add exemption tests                | done, folded into steps 1–3 |

**Step 4 finished in two passes, and the second one revised the first rather than
merely completing it.** Step 1 already had to build the core mechanic — a
`"scenario"` scene with `isSignedIn={false}` runs entirely in memory, and
`submit()` computes and shows a verdict locally without persisting, so
interaction stays free with no account. What step 1 did _not_ build was any
path from that local verdict to a saved one, and this doc's own central-design
section had said submitting itself "routes through sign-in first" — which
would have meant redirecting away the instant Submit is clicked, before
showing anything. Revisited rather than implemented as originally written: an
immediate forced redirect contradicts "interaction is free" for the one
interaction (submitting) that most wants to be seen before anything is asked
of the visitor. What shipped instead — `attempt-provider.tsx`'s `saveAndSignIn`,
`scenario/storage/pending-attempt.ts`, a "Sign in to save this attempt" button
in `scenario-log.tsx` next to "Start a fresh attempt" — offers the redirect
once a verdict is already showing, never before. It bridges only the latest
local attempt across the OAuth round trip via `sessionStorage`, the same shape
`pending-import.ts` used before it was deleted in steps 2–3; earlier
local-only attempts from the same visit are not recoverable, which is the
accepted cost of never having persisted them.

**Steps 2 and 3 landed together, not sequentially — they shared one dependency
neither could avoid.** `pending-import.ts`'s entire reason to exist was the
handoff from `/import` to `/draft`; deleting `/draft` without also dropping
`ImportForm`'s signed-out branch would have left it calling a bridge to a route
that no longer existed. Done: `/draft` and `pending-import.ts` are deleted;
`design/storage/autosave.ts`'s local half is gone, replaced by
`startCloudAutosave` — extracted rather than duplicated a third time (Rule of
Three), since a named design's own autosave, scenario continuity, and the old
local version were three occurrences of the same debounce shape;
`SaveButton` is removed, since automatic debounced Postgres autosave replaces
what a manual trigger was for. That last one is a call made during
implementation, not pre-confirmed at this doc's gate — flagged in the
session, not buried.

Most of step 5 fell out of 1–3 rather than remaining separate work: the local
IndexedDB-backed test suites (`attempts`, `autosave`, `scenes`) were replaced
or deleted alongside the code they tested, not left for a cleanup pass.
`docs/roadmaps/08-import-from-kubernetes-manifests.md`'s signed-out-import acceptance criterion, already
flagged superseded, is now actually unreachable — `ImportForm` has no
signed-out branch left to exercise it.

---

## What is already true, which changes the shape of this phase

**`design/storage/autosave.ts` is the local half, and it says so in its own comments.**
`restoreDocument`/`startAutosave` are built on `idb-keyval` (`get`/`set`/`del`), and the
file's header comment calls it "local-first persistence... the save that has to work
signed out, offline, and in a fresh clone with no OAuth app registered." That sentence is
exactly the claim invariant 12 retracted. The whole local-write half of this file goes; its
Zod schemas and quarantine logic don't need to survive either, since `designs.ts` already
re-parses on the way out for the same "storage guarantees nothing" reason.

**`design/storage/designs.ts` needs nothing structural — it's already the target shape.**
`server-only`, every function takes and filters by `userId`, and single-row writes use
`updateMany`/`deleteMany` so ownership and the write are one statement. This phase's design
work is routing everything through this file, not changing it.

**`scenario/storage/attempts.ts` is local for the identical reason, stated just as
directly.** Its header comment: "a scenario is reachable signed out, so finishing one has
to be too. No account, no network, no cloud fallback — invariant 12." This file's
replacement needs the same shape `designs.ts` already has, not a new one invented for
scenarios specifically.

**The IndexedDB dependency runs deeper than "attempts," and `design-provider.tsx` is where
that shows.** Its restore effect calls `restoreDocument`/`startAutosave` for both the
`"scenario"` and draft branches of `CanvasScene` — not just for completed attempts. The
comment names why: "A scenario DOES restore: its slot is the only copy there is, so leaving
and coming back to a problem has to find the work where you left it." Whatever replaces
`attempts.ts` has to carry **in-progress** scenario state, not only submitted attempts, or
this phase silently regresses a working feature.

**`app/import/page.tsx` already branches on `isSignedIn`, and the signed-out branch is
named in its own doc comment:** "signing in only changes what 'open on the canvas' does...
signed out, it becomes the local draft, the only slot a signed-out session has." That branch
is deleted, not merely made unreachable. `design/storage/pending-import.ts`'s sessionStorage
handoff stays — it was never the local-persistence problem, see the invariant 12 addendum in
`CLAUDE.md` — simplified to assume both `/import` and wherever the design lands already
require a session.

**`app/draft/page.tsx` is a dedicated route with nothing to preserve once IndexedDB is
gone.** Deleted outright.

**`proxy.ts` currently protects nothing, and says so.** "This refreshes the session cookie.
It protects nothing, because nothing here is behind a login... Authorization... is per-action
... which middleware cannot make." It becomes a real gate. The existing constraint that it
must be built from `auth.config` and not `auth.ts` — the latter carries the Prisma adapter,
which the edge runtime can't run — doesn't change; only what happens when `auth()` reports no
session does.

---

## `proxy.ts` gates every route, and autosave loses IndexedDB

1. **`proxy.ts`** keeps its matcher (skip static assets and the auth callback route) and
   adds `/scenarios` and `/scenarios/[id]` to the exemption — the stateless preview
   confirmed below. The handler changes from an unconditional cookie refresh to: exempted
   route → proceed regardless of session; everything else, no session → redirect to
   `/sign-in` with a return-to param; session present → proceed.
2. **`design/storage/autosave.ts` loses its IndexedDB implementation.** "Save while you
   work" becomes a debounced call to a server action wrapping `saveDesign` from
   `designs.ts`, which already has everything a save needs — `userId`, the ownership-safe
   write. The debounce logic in `startAutosave` (subscribe, compare `design`/`workload`
   identity, debounce, flush on teardown) is the one piece of this file worth keeping; only
   what it calls at the end changes.
3. **`scenario/storage/attempts.ts` splits into two, not one.** In-progress scenario state
   isn't a new shape — it's a `Design` row: the existing `Design` table gains a nullable
   `scenarioId` column, and "the design you're mid-attempt on for scenario X" is saved and
   loaded through the same `saveDesign`/`getDesign` functions `designs.ts` already has,
   scoped by `userId` + `scenarioId`. Submitted attempts get a separate, append-only table —
   `userId`-scoped like `designs.ts`, but insert-only, since an attempt is never updated once
   submitted. Splitting them preserves the exact reasoning the current file already gives for
   keeping them apart: overwriting a mutable draft on every debounce tick and appending to an
   immutable history are different access patterns, and one table serving both would make
   each autosave a rewrite of the whole attempt history. Both apply only to a _signed-in_
   visitor — an unauthenticated one gets neither, per step 4 below.
4. **`design-provider.tsx`'s `initialDocument` and restore effect drop the `"draft"` case
   entirely** — no scene reaches this provider without `scene.name` being `"design"` or
   `"scenario"`, since there is no more unauthenticated entry point that could produce one.
   For `"scenario"`, the restore/autosave effects only run when `currentUser()` resolves to
   someone — unauthenticated, the provider seeds the scenario's starter and stops there:
   no restore call, no autosave subscription, nothing written anywhere, exactly the
   stateless preview confirmed below. Submitting an attempt while unauthenticated still
   computes and shows a verdict locally — interaction stays free — and a "Sign in to save
   this attempt" offer appears once it does, rather than a forced redirect the moment
   Submit is clicked. Accepting that offer bridges the attempt across the OAuth round trip
   the same way `pending-import.ts` bridged import → creation before it was deleted in
   steps 2–3 — stashed in sessionStorage immediately before the redirect, consumed and
   actually persisted once a session exists.
5. **`pending-import.ts` and `ImportForm` drop the `isSignedIn` branch.** `/import` requires
   a session before it renders (caught by the new `proxy.ts` gate), so the confirmed
   manifest always becomes a saved design via `createDesignFrom` — never a local draft,
   because there's no such outcome left to produce.
6. **`app/draft/page.tsx` is deleted.**
7. **Share links are not built in this phase** — `share-link.ts` has only the `ShareBundle`
   schema, no encode/decode function and no route. What this phase does is make sure the
   confirmed decision below is honored whenever that feature is built: its viewing route,
   once it exists, joins the `/scenarios*` exemption rather than being swept into the
   blanket gate by default.

---

## Decisions to confirm at the gate

All four settled as of 2026-08-07. The cold-start and share-link rows rest on one governing
rule, stated once rather than re-argued per row: **"account required" gates persistence,
not interaction.** Invariant 1 already means the solver runs client-side regardless of
auth, and invariant 12's reversal was about durable Design data living outside Postgres
specifically — a persistence problem. Looking at something and running it is free; creating
or updating a durable record requires a session. The storage-shape row is a separate,
narrower call about how that persistence is structured, not what triggers it.

| Question                                                    | Landed                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Reasoning                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where scenario attempts and in-progress scenario state live | **Confirmed 2026-08-07, corrected from the original proposal.** Two structures, not one: in-progress state is a `Design` row (existing table, new nullable `scenarioId` column, same `saveDesign`/`getDesign` functions); submitted attempts are a separate append-only table, `userId`-scoped like `designs.ts` but insert-only.                                                                                                                               | A single shared store would repeat the exact problem `scenario/storage/attempts.ts`'s own comment already diagnosed and solved once — a frequently-overwritten draft and a never-overwritten history don't belong in the same record, or every debounced autosave rewrites the whole attempt list. The in-progress half also isn't new: it's the same document `designs.ts` already models, scoped by `scenarioId` instead of being a named saved design. |
| Does the cold-start/onboarding thesis for scenarios survive | **Confirmed 2026-08-07: yes, narrower.** `/scenarios` and `/scenarios/[id]` stay exempt from the `proxy.ts` gate, the same category as `/sign-in`. Unauthenticated, a scenario runs entirely in memory — seeded from its starter, solved client-side — with no restore and no autosave. Submitting still computes and shows a verdict for free; saving that attempt is the one action that requires signing in, offered explicitly once the verdict is showing. | Satisfies invariant 12's own test — nothing survives a reload without an account, because nothing is saved at all — while keeping the "try it on Twitter's feed first" pitch `docs/evidence/design-doc.md` §1 built the case on. It's also less code than today's signed-out scenario path, which currently restores from and autosaves to IndexedDB: a simplification, not a reintroduction of what this phase removes.                                  |
| Share links for a recipient with no account                 | **Confirmed 2026-08-07: viewing never requires an account; forking one into your own account does.** Decoding and simulating a `ShareBundle` is a pure client-side operation with no database read, matching its own schema comment — "reproduces forever with no infrastructure... if I open your link, I want to see what you saw." Saving it as your own design is the persisting action, and that's what requires sign-in.                                  | Gating the view itself would contradict what `ShareBundle` was explicitly designed to be, and would add a server round trip to something built specifically not to need one.                                                                                                                                                                                                                                                                              |
| Existing local IndexedDB data                               | Nothing to migrate.                                                                                                                                                                                                                                                                                                                                                                                                                                             | No external users yet — this is dev-only data.                                                                                                                                                                                                                                                                                                                                                                                                            |

---

## Done when

- Every route redirects an unauthenticated visitor to `/sign-in`, except `/sign-in` itself,
  the auth callback route, and the confirmed `/scenarios*` exemption.
- `idb-keyval` is not imported anywhere under `src/` — a mechanical grep, cheap to make part
  of `pnpm check`.
- A scenario attempt and an in-progress scenario design both survive a reload for a
  signed-in user via Postgres — parity with what IndexedDB provides today, not a regression.
- An unauthenticated visitor can open, run, and submit a scenario — nothing about that
  visit survives a reload, and nothing is persisted, but interaction is free. Signing in
  is required for one action specifically: saving a submitted attempt, offered explicitly
  once a verdict is already showing, never forced by submitting itself.
- `/draft` no longer exists as a route.
- Import always produces a saved, listed design; there is no "local draft" outcome left to
  reach.
- The confirmed scenario-preview and share-link decisions above are implemented as
  specified, not reinterpreted at build time.
- `pnpm check` is green, with the local-storage fixtures either removed or rewritten against
  the new Postgres-backed scenario storage.

## Explicitly out of scope

- **Team mode, the ownership layer, real collaboration.** Still unscheduled. This phase
  removes the parallel signed-out path; it does not build anything team-shaped.
- **Building the share-link feature itself.** `share-link.ts` has only the `ShareBundle`
  schema — no encode/decode function, no route. This phase only records that its future
  viewing route joins the `/scenarios*` exemption; it doesn't build the feature.
- **Migrating existing local IndexedDB data.** None exists that matters — see the gate
  table.
- **OTel or any real-numbers import work.** A different, unrelated axis.
- **Any change to the solver, rules, or registry.** This phase is entirely about
  persistence and auth.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 9 — Account required, and the end of local-only mode

Not picked from "Not scheduled" — this one came out of a straight product conversation.
Registry-as-moat and schema-as-standard both got dropped as reasons for this to stay
open-source infrastructure, which left "works signed out, no account needed" holding up
nothing except its own maintenance cost. Once that was said out loud, invariant 12 — the
tool works offline, no signed-out mode — reversed outright, the same day, rather than
staying on the books as a decision nobody was still defending.

#### The route gate can't be built on the module that makes it real

`proxy.ts` is where "account required" actually gets enforced, route-wide, but it cannot
import `@/auth` to do it — that module carries the Prisma adapter, and `proxy.ts` runs on
the edge runtime, which cannot run Prisma at all. `@/auth.config` is the leaner module
underneath it (OAuth provider config, JWT callbacks, no adapter), safe on the edge and
already the thing `@/auth` itself is built from. `isExemptRoute` — `/sign-in` and
`/scenarios*` need to stay reachable with no session — lives in its own
`proxy-exemptions.ts` rather than inline in `proxy.ts`, for a narrower reason: a test
importing `proxy.ts` directly would drag in the whole NextAuth chain just to check which
paths are exempt, and the exemption list is a pure function that never needed to be next
to the code enforcing it.

#### Where "required" actually gets enforced, and the build that found the wrong place for it

The obvious place to make `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, and
`DATABASE_URL` required was `env.ts`'s own Zod schema — it was already the one shared
validation point, so tightening `.optional()` to required there looked like the entire
change. It broke every page importing `design-provider.tsx`, which reads `NODE_ENV` off
that same module. `env.ts` is imported by Client Components, and a browser bundle
substitutes an unset server-only variable with `undefined` rather than refusing to build —
so a required-field parse that's perfectly correct on the server throws on every page load
in the browser, for variables that were never supposed to reach the browser in the first
place. The schema went back to optional, matching what it had always been, and the actual
enforcement — throw if any of the four are missing — moved to `auth.config.ts`, which
`proxy.ts` and `auth.ts` both import and a Client Component never does. One file states
the shape; a different one carries the guarantee, and the two had looked like the same
file until a broken build said otherwise.

#### Two persistence paths become one, and the new shape wasn't the first draft

Every design, every in-progress scenario, and every submitted attempt needed to end up in
Postgres, scoped by `userId`, the way `design/storage/designs.ts` already worked for a
saved design. The first proposal for scenario continuity invented a new store for it;
corrected before it was built: in-progress scenario state becomes a `Design` row instead —
a nullable `scenarioId` column on the existing table, unique on `(userId, scenarioId)`, so
resuming a scenario is the same upsert-by-key `getScenarioDesign`/`saveScenarioDesign`
already do for a regular design. Submitted attempts get their own append-only table
instead, splitting the two the same way the local IndexedDB version already split
`scenario/storage/attempts.ts` from autosave — continuity is a thing you resume, an
attempt is a thing you keep. The debounce-and-persist shape underneath both was by this
point being written a third time (design autosave, scenario continuity, and now this),
which is exactly the count `CLAUDE.md`'s own DRY rule waits for — `startCloudAutosave`
is what got extracted, rather than a third hand-rolled copy.

#### Submitting stays free, saving doesn't — and the first pass had that backwards

The plan going in was that submitting a scenario would route through sign-in first. Built
that way, it was wrong: forcing a redirect the instant Submit is clicked means a visitor
never sees the one thing most worth seeing before being asked for anything —
whether their design actually meets the objective. Corrected to the governing rule this
phase converged on: **account required gates persistence, not interaction.** `submit()`
always computes and shows a verdict locally, signed in or not; a "Sign in to save this
attempt" action appears only once the verdict is already on screen, next to it rather than
in front of it. Accepting that action stashes the just-computed attempt into
`sessionStorage` through a new `pending-attempt.ts` — the same handoff shape
`pending-import.ts` used for import-before-signup, deleted a few steps earlier in this
same phase and immediately needed again for a second flow — then redirects to
`/sign-in?callbackUrl=...`. On return, the load effect calls `takePendingAttempt()`
synchronously, not inside a `.then()`, specifically to land ahead of Strict Mode's
double-invoke the way Phase 8's import bug taught this codebase to worry about: the second
of two mounts finding nothing left to consume, and silently doing nothing, is the safe
failure here — the first mount already claimed it.

#### The smaller corrections along the way

`prisma migrate dev` failed with "relation already exists" against a database that
`prisma migrate status` confirmed was actually healthy — a shadow-database
inconsistency, not a real schema problem, so the fix was hand-written migration SQL
applied with `prisma db execute` and recorded into history with
`migrate resolve --applied`, rather than reaching for `migrate reset` against a database
that had done nothing wrong. Five test files broke a second way once
`attempt-provider.tsx` started calling `useRouter()` — every test mounting
`CanvasProviders` hit Next's "invariant expected app router to be mounted" — fixed once,
globally, with a `next/navigation` mock in `tests/setup-dom.ts` rather than five local
ones. And pulling a `"use server"` action chain into `design-provider.tsx` dragged
`next-auth` itself into those same tests' import graphs, where its own `next/server`
import fails outside Next's bundler; the fix aliases `@/shared/infra/auth` — this
project's own module, never the `next-auth` package directly — to a stub, the same
seam every other impure dependency in this test suite already goes through.

`idb-keyval` came out of the dependency list entirely once nothing imported it anymore,
not just out of the import graph. The exact test count at this phase's close was never
recorded on its own — Phase 10 was scoped and built directly on top of the same
uncommitted tree, so 906, verified at Phase 10's close, is these two phases' combined
count, not Phase 9's alone. Phase 9 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 9 — Account required, and the end of local-only mode

**Closed 2026-08-07.** Full task breakdown, decisions and acceptance criteria in
`docs/roadmaps/09-account-required.md`. Direct implementation of the invariant 12 reversal above, not a pick
from "Not scheduled" — the strategic reasoning is ADR-003; this
phase is the "how."

| Step                                                                                 | State                 |
| ------------------------------------------------------------------------------------ | --------------------- |
| 0. Route gate — `proxy.ts` through `auth.config`, `/scenarios*` exempted             | done                  |
| 1. Scenario continuity and attempts move to Postgres                                 | done                  |
| 2. Delete the local design path — `/draft`, local autosave                           | done                  |
| 3. Import simplifies — drop the signed-out branch                                    | done                  |
| 4. Scenario preview runs unauthenticated and stateless; share-link decision recorded | done                  |
| 5. Corpus and tests — remove signed-out fixtures, add exemption tests                | done, folded into 1–3 |

Step 4 shipped in two passes, and the second one corrected the first rather than merely
finishing it: submitting a scenario while signed out still computes and shows a verdict for
free — an immediate forced redirect the moment Submit is clicked would have contradicted
"interaction is free" for the one interaction most worth seeing before anything is asked of
the visitor. Signing in is offered explicitly once the verdict is showing, as a "Sign in to
save this attempt" action, and bridges the attempt across the OAuth round trip the same way
`pending-import.ts` bridged import → creation before it was deleted in steps 2–3. Every item
in `docs/roadmaps/09-account-required.md`'s "Done when" list is verified, including that `idb-keyval` is gone
from the codebase entirely — not just unimported, removed as a dependency.

All four gate questions in `docs/roadmaps/09-account-required.md` are confirmed (2026-08-07). Two rest on one
governing rule — **"account required gates persistence, not interaction"** — scenarios stay
reachable signed out, narrower than before, as a stateless unsaved preview rather than the
local-draft continuity IndexedDB currently provides; share links, once built, will be
viewable with no account, with forking one into your own account as the action that requires
sign-in. The remaining storage question corrected the original proposal rather than
confirming it as written: in-progress scenario state becomes a `Design` row (a nullable
`scenarioId` column on the existing table) instead of a new store, and submitted attempts get
their own append-only table — splitting them the same way `scenario/storage/attempts.ts`
already split them from local autosave, and for the same reason.
