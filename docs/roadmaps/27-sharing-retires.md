# Phase 27 — sharing retires, and a design is one person's again

Phase 14 made a design a shared document. This takes it back, so that the phase which moves
designs into git has one owner to move rather than a many-to-many grant to translate.

## Status

**Closed 2026-08-26.** Scoped, its three gate questions answered, and built the same day.
Verified in the browser: a design opens for its owner with no share control, the history panel
still names who made each edit, and the design this developer held a viewer grant on 404s.

**A strict narrowing, and nothing new is built.** Every mutation goes back to owner-only,
which is what shipped before Phase 14. There is no new capability anywhere in this phase,
which is why it is scoped as a deletion with a migration attached rather than as a feature.

## Why now, and not after Phase 35

`docs/evidence/scope-demolition-2.md` argued this in 2026-08-19 and the argument has aged into
a sharper one. It said sharing should retire **before** repo-connect, because "running it
after would mean building forge-permission plumbing for a surface that is being deleted."
Repo-connect shipped at Phases 30–33, so the sentence now points at Phase 35.

**Phase 35 has to answer "what does this become in git?" for every read of the `Design`
row.** Roughly a third of those reads are about sharing, and the answer for all of them is
_gone_. Answering it twice — once as a translation, once as a deletion — is the waste.

It is also a prerequisite of Phase 36 (`docs/evidence/git-native.md`, arc table: 36 depends on 35, 25,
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

## What was deleted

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

**Built in dependency order rather than the order below, and the order below was wrong.**
Scoping put the access change first, with the sharing tests failing on purpose. That does not
compile: `writableBy` is shared by `getDesign` and by the three storage functions the four
Server Actions call, so narrowing it breaks `actions.ts`, which breaks `share-panel.tsx`. The
work runs UI → actions → storage → schema, because that is the direction the imports point.

`withAuthors` also moved up. It was Step 3 and landed with the first commit: `[id]/page.tsx`
calls `historyWindow(id, role !== "viewer")`, so removing the role removes the argument in the
same edit.

### The surface

`share-panel.tsx`, its story, its component test, the `share` slot in `Workspace` and
`WorkspaceHeader`, and the `[id]` page's second query and role computation. `historyWindow`
and `listHistory` lose `withAuthors` here, because the page is what was passing it.

**The `View only` badge survives and changes meaning.** It was the other arm of a conditional
whose first arm was the Share button; it now stands alone, and what sets `readOnly` is a
repository-backed design whose head could not be resolved.

### The server surface

The four actions, `requireEditorAccess`, `requestOrigin`, `getDesignAccess`, `setVisibility`,
`addCollaborator`, `removeCollaborator`, `permissions.ts`, `accounts.ts`, `email.ts`, the two
`RESEND_*` variables and their `.env.example` block — which had already predicted this, saying
"Phase 27 retires the sharing this existed to test anyway."

`getDesign` narrows to `{ id, userId }` and `writableBy` goes, because "you own it" is a thing
a `where` says plainly.

### The tests

Five ownership tests and the whole `sharing management` block go, replaced by one that says
the same thing for every non-owner. `revertPlan`'s "refuses an editor, who can otherwise write
to this design" goes too — an editor and a stranger are one caller now.

### The schema

`DesignCollaborator`, both enums, both columns and the relation. `prisma migrate dev` refuses
non-interactively when a drop would lose data, so the migration was authored with
`prisma migrate diff --from-schema` against the committed schema and applied with
`migrate deploy` — two foreign keys, two columns, one table, two types, and no data step.

## What this is not

**Not the end of Postgres.** Phase 36 is, and this is one of its three remaining
prerequisites.

**Not a change to how a design is reached.** Unauthorised stays indistinguishable from
missing — `notFound()` on every path, which is what `[id]/page.tsx` already does.

**Not the compressed share link.** See above.

## Answered before building, 2026-08-26

### `withAuthors` goes, and there was no bet to make

Framed as a wager on Phase 38 when this was scoped. It is not one.
**`docs/evidence/scope-demolition-2.md` has `history.ts` deleted whole at Phase 35** — "replaced
by forge reads and writes", along with the `design_history` table and
`tests/db/history.db.test.ts`. So the parameter has a lifespan of exactly one phase either way,
and the non-owner reader Phase 38 might bring reads a git history through a pull request rather
than calling `listHistory(designId, withAuthors)`. Keeping it preserves nothing for that reader,
because the function it lives on will not exist.

That leaves only the cost: a parameter that can take one value is a signature that lies about
what its caller may ask. `authorSelect`'s false branch, `parseHistoryRow`'s `withAuthor` gate
and the test at `history.db.test.ts:541` all go with it.

**The disclosure decision itself is untouched**, and this is worth separating. `docs/roadmaps/16-document-history.md`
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

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 27 — sharing retires, and a design is one person's again

Phase 14 made a design a shared document. This takes it back, and the reason is sequencing
rather than regret: **Phase 35 has to answer "what does this become in git?" for every read of
the `Design` row**, roughly a third of those reads are about sharing, and the answer for all of
them is _gone_. Answering it twice — once as a translation, once as a deletion — is the waste.
The scoping note from 2026-08-19 made the same argument about repo-connect and was right early.

~1,800 lines out across fourteen files, one Prisma model, two enums, two columns. Nothing new
was built.

#### The access change is one `where`

`getDesign` widened to `OR: [{ userId }, { collaborators: … }, { visibility: "public" }]`.
Narrowing it to `{ userId }` IS the security change; the panel, the four Server Actions, the
permission model, the account lookup and the invite email were the surface that made the
widening worth having.

`writableBy` went with it, because "you own it" is a thing a `where` says plainly and a helper
around a single property is a name standing in front of a fact.

#### Scoping got the step order backwards

The plan put the access change first, with the sharing tests failing on purpose. That does not
compile: `writableBy` is shared by `getDesign` and by the three storage functions the four
actions call, so narrowing it breaks `actions.ts`, which breaks `share-panel.tsx`. The work runs
UI → actions → storage → schema, because that is the direction the imports point. A plan that
reads well and does not build is a plan that was written from the outside.

#### `withAuthors` had no bet in it

Scoping called deleting it "a bet on Phase 38 reviving a non-owner reader", and checking turned
that up as false. `history.ts` is deleted whole at Phase 35, so the parameter lives one phase
either way, and Phase 38's reader reads a git history through a pull request rather than calling
`listHistory`. Keeping it preserved nothing for anybody.

**And it is not a reversal of Phase 16's disclosure decision.** That rule — a design's readers
must not learn who edited it — is untouched. After this phase a design has exactly one reader,
who is the person who edited it. The rule is not reversed; its subject is removed.

#### `readOnly` survived and changed meaning

It looked like a sharing concept and is not: `repositories/design/…/page.tsx` sets it from
`canCommit`, for a repository-backed design whose head could not be resolved. So the prop, the
store flag, the dispatch refusal and the header branch all stay. What changed is that the
`View only` badge was the other arm of a conditional whose first arm was the Share button, and
now stands alone.

#### Three things the tooling found that a person would not have

`check-code-style`'s CS013 caught a comment in `history-panel.tsx` pointing at
`share-panel.tsx`, which no longer exists — a reader who greps it finds nothing.
`exactOptionalPropertyTypes` refused a story passing `storage: undefined`, which was not a type
nuisance but a story that would have passed or failed on Chromium's storage policy. And
`.env.example` had already predicted its own deletion: "Phase 27 retires the sharing this
existed to test anyway."

#### The migration, and the one thing that needed a human

`prisma migrate dev` refuses non-interactively when a drop would lose data, so the migration was
authored with `migrate diff --from-schema` against the committed schema and applied with
`migrate deploy`. Two foreign keys, two columns, one table, two types, no data step. It dropped
three collaborator grants and five visibility values, every one a Phase 14 verification fixture.

Then the browser said `The column designs.visibility does not exist in the current database` —
which was not a defect but a stale process, the trap this project already had written down:
`migrate deploy` and `generate` do not reach a running `next dev`. After a restart, the design
opens for its owner with no share control, the history panel still names who made each edit, and
the one design this developer held a viewer grant on 404s.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 27 — sharing retires, and a design is one person's

**Closed 2026-08-26.** Full breakdown in `docs/roadmaps/27-sharing-retires.md`. ~1,800 lines out across 14
files, one Prisma model, two enums, two columns. Phase 14 made a design a shared document; this takes it back, so the
phase that moves designs into git has one owner to move rather than a many-to-many grant to
translate.

**A strict narrowing — nothing new was built.** Every mutation goes back to owner-only, which is
what shipped before Phase 14.

**It runs before Phase 35, not after.** `docs/evidence/scope-demolition-2.md` argued in
2026-08-19 that sharing should retire before repo-connect, "because running it after would mean
building forge-permission plumbing for a surface that is being deleted." Repo-connect shipped,
so the sentence now points at 35: roughly a third of the reads Phase 35 has to translate into
git are about sharing, and the answer for every one of them is _gone_.

**The access change itself is one line.** `getDesign` widens its `where` to include
collaborators and public visibility; narrowing it to the owner IS the security change, and the
rest of the phase removes the surface that made it worth having. `listDesigns` was already
owner-only, so a shared design never appeared in anybody else's list — reaching one always
meant holding the URL.

**`withAuthors` goes with it, and that is not a reversal of Phase 16's disclosure decision.**
It was scoped as a bet on Phase 38 reviving a non-owner reader, and there is no bet: `history.ts`
is deleted whole at Phase 35, so the parameter lives one phase either way, and Phase 38's reader
would be reading a git history through a pull request rather than calling `listHistory`. The
rule is not being reversed — its subject is being removed, and a design after this phase has
exactly one reader, who is the person who edited it.

Also the last of Phase 36's three outstanding prerequisites, and the last consumer of Resend,
which the magic link's retirement at Phase 25 left behind.
