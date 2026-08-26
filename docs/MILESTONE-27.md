# Milestone 27 — sharing retires, and a design is one person's again

Phase 14 made a design a shared document. This takes it back, so that the phase which moves
designs into git has one owner to move rather than a many-to-many grant to translate.

## Status

**Scoped 2026-08-26, and its three gate questions answered the same day. Not started.** Entry
gate passed: its one dependency was Demolition I, and `src/realtime/` has not existed since
Phase 20.

**A strict narrowing, and nothing new is built.** Every mutation goes back to owner-only,
which is what shipped before Phase 14. There is no new capability anywhere in this phase,
which is why it is scoped as a deletion with a migration attached rather than as a feature.

## Why now, and not after Phase 35

`docs/scoping/scope-demolition-2.md` argued this in 2026-08-19 and the argument has aged into
a sharper one. It said sharing should retire **before** repo-connect, because "running it
after would mean building forge-permission plumbing for a surface that is being deleted."
Repo-connect shipped at Phases 30–33, so the sentence now points at Phase 35.

**Phase 35 has to answer "what does this become in git?" for every read of the `Design`
row.** Roughly a third of those reads are about sharing, and the answer for all of them is
_gone_. Answering it twice — once as a translation, once as a deletion — is the waste.

It is also a prerequisite of Phase 36 (`docs/GIT-NATIVE.md`, arc table: 36 depends on 35, 25,
26, 27), and the only one of those three still outstanding.

**Some of what this phase edits, Phase 35 deletes outright.** `designs.ts`, `actions.ts` and
`/designs/[id]` all go when designs leave the table. That is not an argument against doing
this first — the point is to hand Phase 35 a smaller thing to delete and no permission model
to port — but it is worth saying plainly rather than discovering at the gate.

## What is actually there

Measured 2026-08-26 against `main` at `df03249`.

| File                                     | Lines | Fate                                          |
| ---------------------------------------- | ----: | --------------------------------------------- |
| `src/components/canvas/share-panel.tsx`  |   598 | whole                                         |
| `src/stories/app/SharePanel.stories.tsx` |   178 | whole                                         |
| `tests/components/share-panel.test.tsx`  |   170 | whole                                         |
| `tests/db/designs.db.test.ts`            |  ~240 | the `sharing management` block, and 6 others  |
| `src/app/designs/actions.ts`             |  ~190 | lines 306–488, plus two Zod schemas — **39%** |
| `src/storage/design/designs.ts`          |  ~130 | lines 319–446, plus two `writableBy` branches |
| `src/shared/infra/email.ts`              |    84 | whole                                         |
| `tests/permissions.test.ts`              |    73 | whole                                         |
| `src/shared/infra/accounts.ts`           |    46 | whole                                         |
| `src/storage/design/permissions.ts`      |    40 | whole                                         |
| `tests/db/accounts.db.test.ts`           |    33 | whole                                         |
| `prisma/schema.prisma`                   |   ~40 | 1 model, 2 enums, 2 columns, 1 relation       |
| `src/app/designs/[id]/page.tsx`          |   ~25 | second query, role, the `share` slot          |
| `tests/db/history.db.test.ts`            |   ~15 | the withheld-authorship test                  |
| `src/shared/infra/env.ts`                |    ~8 | `RESEND_API_KEY`, `RESEND_EMAIL_FROM`         |

**~1,870 lines, 15 files.** The 2026-08-19 note said ~950 and counted source only; the
stories and the three test suites are the rest.

### What is actually shared, in the live database

| Design                | Visibility   | Owner         | Grants                           |
| --------------------- | ------------ | ------------- | -------------------------------- |
| `Bob's capacity plan` | `restricted` | Bob Mercer    | the developer, as `viewer`       |
| `Untitled design`     | `private`    | the developer | `viewer-test`, `bob` as `editor` |
| the other three       | `private`    | the developer | none                             |

All three grants are Phase 14's two-account verification artefacts, and the one design the
developer does not own is a fixture. **Nothing real is lost**, which is a stronger version of
the cost the old note accepted.

## Findings that reshape the old note

### `readOnly` survives, and is no longer a sharing concept

The 2026-08-19 note says `/designs/[id]` "loses its second query and its `readOnly`
computation." The computation goes. **The prop does not**, and neither does anything below
it: `src/app/repositories/design/…/page.tsx:146,151` sets `readOnly={!canCommit}` for a
repository-backed design whose head could not be resolved. `DesignStoreState.readOnly`,
`DesignProvider`'s dispatch refusal and `WorkspaceHeader`'s branch all stay exactly as they
are — only `role === "viewer"` stops being one of the two things that produce it.

### `withAuthors` loses its false case entirely

`historyWindow(id, role !== "viewer")` and `listHistory(id, role !== "viewer")` are its only
callers (`[id]/page.tsx:73`, `actions.ts:249`). Owner-only makes both constant, so
`authorSelect(false)`, the `withAuthor` branch of `parseHistoryRow` and the test at
`history.db.test.ts:541` are enforcing a rule against a reader who cannot exist. **Open at
the gate** — see below.

### `listDesigns` was already owner-only

`designs.ts:171` is `WHERE user_id = ${userId}`, so a shared design never appeared in the
recipient's list. Reaching one always meant holding the URL. The access that is being removed
is narrower than "sharing" makes it sound.

### The access change itself is one line

`getDesign` (`designs.ts:194-201`) widens its `where` to
`OR: [{ userId }, { collaborators: { some: { userId } } }, { visibility: "public" }]`.
Narrowing that to `{ userId }` **is** the security change; everything else in this phase is
removing the surface that made it worth having.

### Resend is not a dependency

Nothing named `resend` is in `package.json` — `email.ts` posts to the API with `fetch` and
logs to the console when either variable is absent. So this removes two env vars and a fetch,
not a package. It is also the **last** Resend consumer: the magic link retired at Phase 25,
and the invite is what kept the variables alive.

### `share-link.ts` is a different axis and stays

`packages/kzkt/src/design/share-link.ts` still has zero importers. It is the compressed-URL
bundle — sharing a design as a payload, not to an account — and `CLAUDE.md`'s "Open,
deliberately" records that viewing one without an account is decided and unbuilt. Untouched.

## The shape

```
deleted   src/components/canvas/share-panel.tsx
          src/storage/design/permissions.ts
          src/shared/infra/accounts.ts
          src/shared/infra/email.ts
          src/stories/app/SharePanel.stories.tsx
          tests/permissions.test.ts
          tests/components/share-panel.test.tsx
          tests/db/accounts.db.test.ts

narrowed  src/app/designs/actions.ts          four actions, two helpers, two schemas
          src/storage/design/designs.ts       getDesignAccess, setVisibility, add/removeCollaborator
          src/app/designs/[id]/page.tsx       one query, one slot
          src/components/canvas/workspace.tsx the `share` slot
          src/shared/infra/env.ts             two variables
          prisma/schema.prisma                + a migration
```

## Steps

### Step 0 — the access change, and the tests that pin it

`getDesign`'s `where` narrows to `{ userId }` and `writableBy` loses its two non-owner
branches. Nothing is deleted yet, so the sharing UI is still mounted and still calls actions
that now refuse.

**Acceptance.** `designs.db.test.ts`'s five collaborator tests fail — that is the step
working. They are rewritten to assert the refusal, or deleted where the case no longer
exists.

### Step 1 — the surface comes out

`share-panel.tsx`, its story, its component test, the `share` slot in `Workspace` and the
`[id]` page's second query and role computation.

**Acceptance.** `/designs/[id]` opens for its owner with no share control, and 404s for
anybody else. `pnpm test:stories` passes with one fewer story file and axe still at `error`.

### Step 2 — the server surface, and the email with it

The four actions, `requireEditorAccess`, `requestOrigin`, `getDesignAccess`, `setVisibility`,
`addCollaborator`, `removeCollaborator`, `permissions.ts`, `accounts.ts`, `email.ts`, and the
two `RESEND_*` variables.

**Acceptance.** `grep -rn "collaborator" src` returns nothing but the two incidental prose
mentions in `git-provider/starter.ts:7` and `board-context-menu.tsx:98`.

### Step 3 — `withAuthors`, now that nobody can be withheld from

`historyWindow` and `listHistory` lose the parameter, `authorSelect` loses its false branch,
`parseHistoryRow` loses its gate, and `history.db.test.ts:541` goes with them.

**Acceptance.** The history panel still names who made each edit, which is the behaviour that
was ever visible — the deletion removes a branch nothing could reach, not a feature.

### Step 4 — the schema

`DesignCollaborator`, `DesignVisibility`, `CollaboratorRole`, `designs.visibility`,
`designs.public_role`, and the relation on `Design`. A `prisma migrate dev` migration, which
works now that the local backing service is Docker.

**Acceptance.** `pnpm dev:reset` builds the schema from migrations alone. The three live
grants are dropped by the migration rather than by hand, and `pnpm test:db` passes.

## What this is not

**Not the end of Postgres.** Phase 36 is, and this is one of its three remaining
prerequisites.

**Not a change to how a design is reached.** Unauthorised stays indistinguishable from
missing — `notFound()` on every path, which is what `[id]/page.tsx` already does.

**Not the compressed share link.** See above.

## Answered before building, 2026-08-26

### `withAuthors` goes, and there was no bet to make

Framed as a wager on Phase 38 when this was scoped. It is not one.
**`docs/scoping/scope-demolition-2.md` has `history.ts` deleted whole at Phase 35** — "replaced
by forge reads and writes", along with the `design_history` table and
`tests/db/history.db.test.ts`. So the parameter has a lifespan of exactly one phase either way,
and the non-owner reader Phase 38 might bring reads a git history through a pull request rather
than calling `listHistory(designId, withAuthors)`. Keeping it preserves nothing for that reader,
because the function it lives on will not exist.

That leaves only the cost: a parameter that can take one value is a signature that lies about
what its caller may ask. `authorSelect`'s false branch, `parseHistoryRow`'s `withAuthor` gate
and the test at `history.db.test.ts:541` all go with it.

**The disclosure decision itself is untouched**, and this is worth separating. `docs/MILESTONE-16.md`
step 0 decided that a design's readers must not learn who edited it — and after this phase a
design has exactly one reader, who is the person who edited it. The rule is not being reversed;
its subject is being removed. When Phase 38 gives a design a reader who is not its owner, that
is a new decision about a git history, not a revival of this one.

### The `restricted` value was already inert, so the column is a plain drop

One live row is `restricted` with a null `public_role`, and `designRole` only ever consults
`visibility === "public" && publicRole !== null` — so that row grants nothing through the
visibility branch. What actually grants access to it is a `DesignCollaborator` row, which is a
different mechanism.

`restricted` appears nowhere outside the surface being deleted: `actions.ts:25`'s Zod enum, and
`share-panel.tsx` with its story. **No consumer survives the phase**, so the migration is a plain
drop with no data step and nothing to preserve.

**One accepted cost, named rather than discovered.** `Bob's capacity plan` is owned by the
seeded Bob Mercer account and shared to the developer as a viewer — the only design in the
database they do not own. After this phase it is unreachable to them. It is a Phase 14
verification fixture, Phase 35 drops it with the table, and `listDesigns` never showed it in a
list anyway.

### `DesignAccessOwner` has no afterlife

Exactly one consumer: `[id]/page.tsx:96` passes `access.owner` to `SharePanel`, which is being
deleted. It goes with `getDesignAccess`.

If a later surface wants "who owns this", the answer is unlikely to be a `User` join at all.
After the arc a design lives in a repository, and who owns it is a question for the Git
provider — which `git-provider/` already asks, and which has nothing to do with the `userId`
column on a row that no longer exists.
