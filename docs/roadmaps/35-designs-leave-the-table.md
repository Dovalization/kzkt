# Phase 35 — designs leave the table

Every design lives in a git repository. The `designs` and `design_history` tables go, and with
them the last storage model that is not git.

## Status

**Closed 2026-08-26.** All four steps built and verified in the browser: a scenario attempt
survives a reload with no row anywhere, New design and Import both land in a local repository,
`/designs` 404s, and the tables are gone.

**Entry gate: one thing outstanding, and it is done.** `docs/roadmaps/34-out-of-postgres.md` made the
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
`docs/roadmaps/37-the-git-surfaces.md` already decided the Timeline retires and Commits becomes the history, so
retargeting either one would be building something scheduled for replacement.

**Between this phase and Phase 37 no design has a history panel.** Repository-backed designs
already do not — that is the "one thing missing rather than untidy" Phase 37 names — so what
this adds is that Postgres designs stop having one either. Nothing is LOST: the commits are
real, and `git log` and the provider's own UI read them.

Accepted rather than fixed here, because pulling Phase 37's Commits tab forward makes the
biggest L bigger and designs that panel under time pressure.

## What was deleted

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

## Answered at the gate, 2026-08-26

**The home page is Phase 37's question, and this phase does the minimum.** The list goes,
because it came off a server read a workspace cannot answer, and the card points at
`/workspace` instead of at a route that no longer exists. A retarget rather than a redesign:
what the menu should say now that a design lives in a repository is the same question as the
three doors, and `docs/roadmaps/37-the-git-surfaces.md` already owns it.

**Old URLs 404, with no stubs.** There is no id-to-location mapping, so a redirect could only
reach a generic page that does not hold what was asked for and cannot say why — and a stub
written to be deleted is what this arc calls the more expensive mistake.

**`DesignRecord` and `DesignSnapshot` were pure deletion**, which the code answered rather than
the gate: `DesignSnapshot` had two consumers, `design-list.tsx` and its story, and both died in
step 2. `WorkspaceRepository` already carries `designs: string[]`, so nothing wanted a shared
summary type.

## What the build corrected

**Two things the scope had marked for deletion survived, both found by reading before cutting.**

`history-timeline.tsx` reads the STORE, not `design_history` — `useDesign(state => state.history)`
is the session command log. Deleting it would have emptied the Timeline tab for repository-backed
designs, which nothing has replaced yet. It is Phase 37's to retire, when Commits takes over.

`autosave.ts` is still the scenario attempt's debounce. It moved to `scenario/storage/` rather
than dying, and lost the half that existed for Postgres: the pending log, the tip it followed,
`markPersisted`, the rate-limit floor, and the flush of work outstanding at subscribe time. 198
lines became 113, and three of its four test suites went with the half they covered.

**A fourth thing had to go that the scope did not name: the `db` vitest project.** `tests/db/**`
matched nothing once the last suite there was deleted, and `vitest run --project db` exits 1 on
no files, so CI would have gone red. It is the rule this repo already writes down — a glob that
matches nothing enforces nothing, silently — and the repo has been bitten by exactly that
before.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 35 — designs leave the table

The last storage model that is not git. About 4,900 lines out across four steps, two tables, and
the two migration scripts that read them — including the one written the same morning, which had
done its job.

#### An attempt stops pretending to be a design

Phase 26 made a scenario attempt a `Design` row so reopening a problem gave back what you were
drawing. That durability stays. What goes is the pretence: it has no commits, no branches, no
remote and no place in the workspace list, and the query that excluded it from the designs list
already called it "scratch state for a scenario". The storage agrees with that sentence now
instead of contradicting it.

**Invariant 12 permits it on the invariant's own test** — _would this storage let someone use the
tool across a reload without ever having an account?_ `/scenarios/[id]` is behind `proxy.ts`, and
the exemption it used to have went in Phase 26. Checked rather than assumed, because a new
browser store is exactly the thing that should have to show its permit.

Keyed by account, which is narrower than the decision required: it only asked that an attempt not
follow you to another machine. Every other browser store here is per account, and one that was
not would be the leak.

#### Reading before cutting saved two things the scope had condemned

The plan listed `history-timeline.tsx` as dying with the table. It does not read the table —
`useDesign(state => state.history)` is the session command log, and deleting it would have emptied
the Timeline tab for repository-backed designs, which nothing has replaced yet. It is Phase 37's
to retire, when Commits takes over.

`autosave.ts` was listed as "the Postgres write cadence" and is still the scenario attempt's
debounce. Typecheck caught that after the folder went. It moved rather than died, and lost the
half that was only ever about a named design in Postgres: the pending log, the tip it followed,
`markPersisted`, the rate-limit floor, and the flush of work outstanding at subscribe time. 198
lines became 113, and three of its four test suites went with the half they covered — the
debounce, the no-op check and flush-on-teardown are what was ever worth pinning, and none of them
was about where the bytes went.

#### The test suite reported eight errors and passed anyway

Adding IndexedDB to the canvas made every scenario component test emit
`ReferenceError: indexedDB is not defined` — unhandled, while still reporting green. Vitest says
what that is: "This might cause false positive tests." jsdom ships no IndexedDB and `LightningFS`
opens the database in its CONSTRUCTOR, so `tests/setup-dom.ts` has to supply one before the module
graph is evaluated.

#### A vitest project whose glob matched nothing

Not in the plan, and not scope creep either. `tests/db/**` emptied when the last suite there was
deleted, and `vitest run --project db` exits 1 on no files — CI would have gone red. The rule is
already written down here: a glob that matches nothing enforces nothing, silently, and
`pnpm test:db` once ran zero tests and reported success for exactly that reason.

#### Four rows, and the question asked twice

Dropping the tables destroys anything not migrated, and Phase 34 had recorded that this is where
"which of these do we keep" stops being reversible — and that it must be asked again here rather
than inheriting an answer given to a different question. It was: one design was worth a remote and
is on GitHub; the other four were a rename loop, two traffic clients, a fixture owned by a seeded
account, and a scenario row Phase 26 already settled is not durable.

#### What is left

Postgres still holds `User`, `Account`, `Session` and `VerificationToken` for Auth.js. Phase 36
removes them, the container, and the Redis beside it — which has had no consumer in `src/` since
Phase 20 and nobody had noticed.

No design has a history panel between here and Phase 37. Repository-backed designs never did;
what this adds is that Postgres ones stop having one too. Nothing is lost, because the commits are
real and `git log` reads them.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 35 — designs leave the table

**Closed 2026-08-26.** Full breakdown in `docs/roadmaps/35-designs-leave-the-table.md`. Every design lives in a git
repository; the `designs` and `design_history` tables are gone, and with them the last storage
model that is not git. About 4,900 lines out across four steps.

**Roughly 3,000 lines, two tables, seven Server Actions, three routes.** Phase 27 already shrank
it — sharing was about a third of the reads this phase has to answer for, and every answer was
_gone_.

**New designs land in a scratch repository**, which Phase 33 already built. **New design** and
**Import** retarget to `createScratchDesign` and stop being `/designs/<uuid>` routes. Asking for
a repository up front was the alternative and was declined: it puts a provider round trip in
front of the first node.

**A scenario attempt becomes IndexedDB, and stops pretending to be a design.** It is a `Design`
row today so a reload keeps your work; that durability stays, and the commits, branches, remote
and workspace row it never needed do not. `designs.ts` already calls a continuity row "scratch
state for a scenario" and the storage should agree with that rather than contradict it.
Invariant 12 permits it on its own test — `proxy.ts` gates the route, so nobody reaches it
without an account.

**A gap is accepted: between this phase and Phase 37 no design has a history panel.**
`design_history` is Phase 16's persisted log and dies with the table it is; `history-panel.tsx`
and `history-timeline.tsx` are 750 lines about reading it and go too, because Phase 37 already
decided the Timeline retires and Commits becomes the history. Nothing is lost — the commits are
real, and `git log` reads them.

**Entry gate passed.** `docs/roadmaps/34-out-of-postgres.md` made the migration's own check a prerequisite of
this phase rather than of 37, and `KZKT realtime path` is on its provider repository with its 52
commits, opened and read on the board.
