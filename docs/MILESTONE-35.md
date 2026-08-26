# Milestone 35 — designs leave the table

Every design lives in a git repository. The `designs` and `design_history` tables go, and with
them the last storage model that is not git.

## Status

**Scoped 2026-08-26, gate questions answered. Not started.**

**Entry gate: one thing outstanding, and it is done.** `docs/MILESTONE-34.md` made the
migration's own check a prerequisite of THIS phase rather than of Phase 37 — the source cannot
be deleted before somebody has read the destination on the board. `KZKT realtime path` is on
`Dovalization/test-kzkt-repo` with its 52 commits, and it opens.

**The biggest remaining L, and Phase 27 already shrank it.** Sharing was roughly a third of the
reads this phase has to answer for, and every one of those answers was _gone_ — which is why it
went first.

## What is actually there

Measured 2026-08-26 against `main` at `3b8dd38`, after Phase 27.

| File                                         | Lines | Fate                                       |
| -------------------------------------------- | ----: | ------------------------------------------ |
| `src/components/canvas/history-panel.tsx`    |   389 | whole — reads `design_history`             |
| `src/components/canvas/history-timeline.tsx` |   361 | whole — the session strip Phase 37 retires |
| `src/storage/design/history.ts`              |   348 | whole                                      |
| `src/storage/design/designs.ts`              |   341 | whole                                      |
| `src/app/designs/actions.ts`                 |   288 | whole — seven actions                      |
| `src/storage/design/autosave.ts`             |   198 | whole — the Postgres write cadence         |
| `src/app/designs/[id]/page.tsx`              |   108 | whole                                      |
| `src/app/designs/page.tsx`                   |    44 | whole                                      |
| `src/components/designs/design-list.tsx`     |     ~ | whole, with its story                      |
| `tests/db/designs.db.test.ts`                |  ~330 | whole                                      |
| `tests/db/history.db.test.ts`                |  ~530 | whole                                      |
| `tests/autosave.test.ts`                     |     ~ | whole                                      |
| `src/components/canvas/design-provider.tsx`  |   ~90 | the autosave branch and its two warnings   |
| `src/app/scenarios/actions.ts`               |   ~60 | retargeted — see below                     |
| `src/app/page.tsx`                           |   ~15 | `listDesigns` comes off the home page      |
| `prisma/schema.prisma`                       |   ~60 | two models, plus a migration               |

**Roughly 3,000 lines**, two tables, seven Server Actions, three routes.

## Decided in the gate interview, 2026-08-26

### New designs land in a scratch repository

`createScratchDesign` already does it — Phase 33 built it and the workspace surface already
lists what it makes. **New design** and **Import** both retarget to it, and both stop being
`/designs/<uuid>` routes: they land on `/workspace/local-<uuid>?design=<name>`.

Nothing new is built for this, which is the point of choosing it. A design that starts local is
durable in one browser and says so — the storage-permission notice added on 2026-08-26 is
already the honest version of that sentence — and **Publish to a repository** gives it a remote
whenever somebody wants one.

The alternative was asking for a repository up front, so nothing is ever local-only. Declined:
it puts a provider round trip and a decision in front of the first node, and the wedge is a
tool you open and start drawing in.

### A scenario attempt is IndexedDB, and is not a design

**The one place a new store appears.** An attempt is a `Design` row today, keyed
`(userId, scenarioId)` — Phase 26 put it there so a reload keeps your work. That durability
stays; what goes is the pretence that an attempt is a document.

An attempt gets no commits, no branches, no remote and no place in the workspace list. It is
one file in a store of its own, read when the scenario opens and written when it changes:

```
/kzkt-attempts/<scenarioId>.design.yaml
```

**Why not a scratch repository**, which would have been the consistent answer: it gives an
attempt a history nobody asked for, a publish button that makes no sense, and a row in the
workspace list for every scenario anybody ever tried. `designs.ts:126` already calls a
continuity row "scratch state for a scenario", and the storage should agree with that sentence
rather than contradict it.

**Why not letting it die with the tab**, which was the tidiest: Phase 26 chose durability
deliberately and nothing has changed about the reason. Reopening a problem should give you back
what you were drawing.

**Invariant 12 permits this, on its own test**, and the phase should say so rather than assume
it. The test is _would this storage let someone use the tool across a reload without ever
having an account?_ — and `proxy.ts` gates `/scenarios/[id]` like everything else, so no. It is
the same answer the workspace got on 2026-08-25.

### The history panel goes, and there is a gap

`design_history` is Phase 16's persisted, authored log, and it dies with the table it is.
`history-panel.tsx` and `history-timeline.tsx` are 750 lines about reading it, and they go too —
`docs/MILESTONE-37.md` already decided the Timeline retires and Commits becomes the history, so
retargeting either one would be building something scheduled for replacement.

**Between this phase and Phase 37 no design has a history panel.** Repository-backed designs
already do not — that is the "one thing missing rather than untidy" Phase 37 names — so what
this adds is that Postgres designs stop having one either. Nothing is LOST: the commits are
real, and `git log` and the provider's own UI read them.

Accepted rather than fixed here, because pulling Phase 37's Commits tab forward makes the
biggest L bigger and designs that panel under time pressure.

## The shape

```
deleted   src/storage/design/            designs.ts history.ts autosave.ts
          src/app/designs/               page.tsx [id]/page.tsx actions.ts
          src/components/designs/        design-list.tsx
          src/components/canvas/         history-panel.tsx history-timeline.tsx
          tests/db/                      designs.db.test.ts history.db.test.ts
          tests/autosave.test.ts

new       src/scenario/storage/attempt.ts   one file in IndexedDB, client-only

retargeted  new-design-button.tsx   → createScratchDesign
            import-form.tsx         → createScratchDesign
            scenarios/actions.ts    → the attempt store, and it stops being a Server Action
            design-provider.tsx     → the autosave branch goes; the repository binding stays
            app/page.tsx            → no design list on the home page
            prisma/schema.prisma    → two models, and a migration
```

**`src/scenario/` is a new context**, and the fence applies: client-only, impure at
`storage/`, pure everywhere else. It is where `attempt.ts` goes, because a scenario is not a
workspace and putting an attempt under `workspace/storage/` would make it a repository by
association.

## Steps

### Step 0 — the attempt leaves Postgres

The smallest independent piece, and the only one that builds something. `scenario/storage/attempt.ts`
reads and writes one file; `scenarios/actions.ts`'s two Server Actions collapse into client
calls, because there is no server involved any more.

**Acceptance.** Open a scenario, change the design, reload: the change is there. Sign in as a
second account in another browser and the attempt is that browser's, not that account's — which
is a real behaviour change and is what "not a design" means.

### Step 1 — new designs land locally

`new-design-button.tsx` and `import-form.tsx` call `createScratchDesign`. Nothing about the
Postgres path is deleted yet, so both kinds coexist for one step and the old designs still open.

**Acceptance.** New design and Import both land on `/workspace/...`, with one commit and a
design file. The `/designs` list still shows what was there before.

### Step 2 — the Postgres routes and storage go

`/designs`, `/designs/[id]`, `actions.ts`, `designs.ts`, `history.ts`, `autosave.ts`,
`design-list.tsx`, both history components, and the `listDesigns` block on the home page.

**Acceptance.** `grep -rn "storage/design" src` returns nothing. Every canvas in the app is
repository-backed or a scenario, and `design-provider.tsx` has one save path rather than two.

### Step 3 — the tables

`designs` and `design_history`, and the `Design`/`DesignHistoryEntry` models with them. The same
`migrate diff` route Phase 27 used, because a drop that loses rows still cannot run
interactively.

**Acceptance.** `pnpm dev:reset` builds the schema from migrations alone. `pnpm test:db` passes
with the design suites gone — what is left is whatever Phase 36 has not yet removed.

## What this is not

**Not the end of Postgres.** `User`, `Account`, `Session` and `VerificationToken` stay for
Auth.js; Phase 36 is what removes them and the container.

**Not the Commits tab.** Phase 37. See the gap above.

**Not a migration.** Phase 34 already moved what was worth moving, and the rows it did not move
are dropped rather than converted.

## Open, to answer at the gate

- **What the home page shows instead of a design list.** `listDesigns` was a server read; the
  workspace is IndexedDB and cannot be server-rendered, so the block cannot simply be
  repointed. A client island, a link to `/workspace`, or nothing at all — and "nothing" is
  defensible, since the page already has Scenarios and Repositories on it.
- **Whether `/designs/[id]` should redirect rather than 404.** Every URL anybody has bookmarked
  points at a design id that no longer resolves to anything. A 404 is honest; a redirect to
  `/workspace` is kinder and lies slightly about what happened.
- **What `DesignRecord` and `DesignSnapshot` become.** Both are Postgres row shapes that leaked
  into components — `design-list.tsx` takes `DesignSnapshot[]`. The repository surfaces have
  their own shapes already, so this may be pure deletion, or it may want one shared summary
  type the workspace and the provider list both use.
