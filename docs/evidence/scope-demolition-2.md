# Scoping — Demolition II (Postgres out)

Read-only investigation, 2026-08-19. Slice 5 of `docs/evidence/git-native.md`. Nothing in the
repo was modified.

**Headline: slice 5 is not one phase, and it is not even wholly one slice.** Four of its
six pieces are landable today and independent of each other. Two cannot land until
designs live in a repo, which is slice 6. The arc's sequence puts Demolition II _before_
repo-connect, and for the design-storage half that ordering is impossible.

---

## 1. What is actually there

### `prisma/schema.prisma` — 258 lines, 8 models, 2 enums

| Model                | Rows written by                                        | Read by                                                                                                                                              | Fate                                             |
| -------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `User`               | `@auth/prisma-adapter` (`shared/infra/auth.ts:51`)     | `shared/infra/accounts.ts:42` (`findUserByEmail`), joined in `designs.ts:357,362` (`getDesignAccess`) and `history.ts:100` (`authorSelect`)          | dies; identity becomes the forge account         |
| `Account`            | adapter                                                | **nothing in `src/`** — `refresh_token`/`expires_at` are written and never read (grep: zero hits outside the schema)                                 | dies; App refresh tokens move to KV              |
| `Session`            | **never written** — `session: { strategy: "jwt" }`     | nothing. Exists only because the adapter references `prisma.session` (schema comment, lines 14–18)                                                   | dies                                             |
| `VerificationToken`  | Resend provider only                                   | Auth.js internals                                                                                                                                    | dies with the magic link                         |
| `Design`             | `designs.ts` — `create`/`updateMany`/`upsert`/`update` | `listDesigns`, `getDesign`, `getDesignAccess`, `getScenarioDesign`, `history.ts:261` (`revertPlan`'s owner check), `realtime/storage/participant.ts` | **the ordering trap — see §3**                   |
| `DesignHistoryEntry` | `history.ts:326` (`appendHistory`, in the tx)          | 9 query sites in `history.ts`, 1 in `designs.ts:263`                                                                                                 | translates to git log + `refs/notes/kzkt`        |
| `DesignCollaborator` | `designs.ts:421,441`                                   | `writableBy` (`designs.ts:129`), `getDesign`, `getDesignAccess`                                                                                      | replaced by forge repo access                    |
| `Attempt`            | `scenario/storage/attempts.ts:69`                      | `attempts.ts:37` only                                                                                                                                | **deleted, not relocated** (`GIT-NATIVE.md:180`) |

Enums `DesignVisibility` and `CollaboratorRole` are imported as _types_ by
`src/design/storage/permissions.ts:1` — a pure-context file that reaches `@prisma/client`
legally, because `storage/` is one of the four named impure seams.

### The 18 Server Actions

The Storybook stub says "seventeen actions across three files"
(`.storybook/stubs/prisma.ts:12`). It is **18** now — the comment has drifted.

| File                           | n   | Actions                                                                                                                                                                                                             |
| ------------------------------ | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/actions.ts`           | 3   | `signInWithGitHub`, `signOutOfAccount`, `signInWithEmail`                                                                                                                                                           |
| `src/app/designs/actions.ts`   | 11  | `createDesign`, `createDesignFrom`, `saveDesign`, `saveWorkload`, `removeDesign`, `designHistoryPage`, `revertCommandFor`, `inviteCollaborator`, `setCollaboratorRole`, `removeCollaborator`, `setDesignVisibility` |
| `src/app/scenarios/actions.ts` | 4   | `getScenarioProgress`, `saveScenarioProgress`, `loadScenarioAttempts`, `submitScenarioAttempt`                                                                                                                      |

Classified:

- **Die outright, no replacement (6):** `signInWithEmail` (magic link retires),
  `inviteCollaborator`, `setCollaboratorRole`, `removeCollaborator`,
  `setDesignVisibility` (repo access replaces them), `loadScenarioAttempts`.
- **Become client-side / session-only (2):** `submitScenarioAttempt` collapses into
  React state in `attempt-provider.tsx`; `getScenarioProgress`/`saveScenarioProgress`
  have **no stated home** — see §5, Risk 3.
- **Move to the forge (7):** `createDesign`, `createDesignFrom`, `saveDesign`,
  `saveWorkload`, `removeDesign`, `designHistoryPage`, `revertCommandFor`.
- **Survive (2):** `signInWithGitHub`, `signOutOfAccount` — but see contradiction C2.

### Tests

`tests/db/` — 7 files, **101 tests**, 2068 lines.

| File                                  | tests | store    |
| ------------------------------------- | ----- | -------- |
| `designs.db.test.ts`                  | 30    | Postgres |
| `history.db.test.ts`                  | 27    | Postgres |
| `room.db.test.ts`                     | 23    | Redis    |
| `attempts.db.test.ts`                 | 10    | Postgres |
| `migrate-traffic-segments.db.test.ts` | 5     | Postgres |
| `participant.db.test.ts`              | 4     | **both** |
| `accounts.db.test.ts`                 | 2     | Postgres |

74 tests are Postgres-only; 23 are Redis-only; 4 are dual. The `db` vitest project
(`vitest.config.ts`, fourth entry) cannot be deleted by Demolition II alone — the Redis
half belongs to Demolition I. `tests/setup-db.ts` (104 lines) guards _both_ stores and
goes only when both do.

`tests/permissions.test.ts` covers `designRoleFor` with no database. Stories that die:
`EmailSignInForm.stories.tsx`, `SharePanel.stories.tsx`, and `DesignList`/`HistoryPanel`
need reshaping (61 stories total; the story suite is Axe-gated at `test: "error"`).

### Infrastructure surface

`compose.yaml` (66 lines, postgres + redis), `docker/postgres-init.sql`,
`prisma/migrations/` (8 directories, 191 lines of SQL), `prisma.config.ts`,
`scripts/migrate-traffic-segments.ts` (211 lines, its own PrismaClient),
`.github/workflows/check.yml` (2 service containers, 3 Postgres-specific steps),
4 `package.json` scripts prefixed with `prisma generate` (`predev`, `prebuild`,
`pretest`, `precheck`) plus `dev:up`/`dev:down`/`dev:reset`, and 4 dependencies
(`@prisma/client`, `@prisma/adapter-pg`, `@auth/prisma-adapter`, `prisma`).

---

## 2. Proposed phases

Numbers assume Demolition I takes 22.

### Phase 23 — the magic link retires, and GitHub is the only way in

**Scope.** Delete the Resend provider (`auth.ts:47–58`), `sendMagicLinkEmail`
(`email.ts:92–112`), `signInWithEmail` + `EmailSignInState` + `EmailAddress`
(`actions.ts:23–53`), `email-sign-in-form.tsx` (52 lines), `sign-in/check-email/page.tsx`
(38 lines), `pages.verifyRequest` (`auth.config.ts:47`), `EmailSignInForm.stories.tsx`,
and the `VerificationToken` model plus one `DROP TABLE` migration. `sign-in/page.tsx`
loses its separator and second form. `sendCollaboratorInviteEmail` and the `RESEND_*`
env vars stay — invites still send until Phase 26.

**Why separately landable.** Nothing else writes or reads a verification token. No
design data moves. The whole change is verifiable by signing in.

**Dependencies.** None. Independent of Phases 19–21 and of Demolition I.

**Size — S.** ~7 files, 1 model, 1 migration, 1 story, ~180 lines net deleted.

**Unblocks.** The Auth.js adapter's _only structural requirement_ disappears. The
`auth.ts` / `auth.config.ts` split is documented at `auth.ts:32–38` as existing **because**
the email provider needs an adapter and `proxy.ts` cannot carry one — with the provider
gone, the split survives on the adapter alone, which is what makes Phase 28 a collapse
rather than a rewrite.

---

### Phase 24 — a forge App, and the KV layer it needs

**Scope.** The GitHub **OAuth App** becomes a GitHub **App**: installation identity,
user-to-server tokens (8-hour expiry), refresh tokens, a webhook secret. New
`src/shared/infra/kv.ts` — the arc's "thin KV layer" — holding App refresh tokens and
webhook dedupe keys. A `jwt` callback that refreshes an expiring token, which today's
`auth.ts:67–72` does not need because OAuth App tokens never expire. `env.ts` gains the
App vars; `.env.example`, `compose.yaml` and the CI env follow.

**Why separately landable.** The App authenticates exactly as the OAuth App does. Nothing
about design storage changes. Verified by signing in and by a token surviving past 8 hours.

**Dependencies.** None unshipped — **but see contradiction C6**: the arc deletes Redis in
Demolition I and requires a KV in Demolition II, and has not said what backs the KV. That
decision is an input to this phase, not a gate question.

**Size — M.** 1 new module, ~8 edited files, +4 env vars, no deletions.

**Unblocks.** Repo-connect (slice 6) cannot begin without App credentials. This is the
phase that must precede it, and it is the one piece of Demolition II that is additive.

---

### Phase 25 — a scenario attempt dies with the tab

**Scope.** Delete `scenario/storage/attempts.ts` (82 lines), `loadScenarioAttempts` and
`submitScenarioAttempt`, the `Attempt` model + migration, and
`tests/db/attempts.db.test.ts` (10 tests, 200 lines). `attempt-provider.tsx` holds the
attempt list in React state. **Also delete `scenario/storage/pending-attempt.ts`** (51
lines) and `saveAndSignIn` — that module exists solely to bridge an attempt across the
OAuth round trip _so it can be saved_, and after this there is nothing to save it into.

**Why separately landable.** The decision is already taken (`GIT-NATIVE.md:180–183`) and
it is a deletion, not a relocation. It touches no design row, no permission and no
history. Grading stays live; the picker and seeded designs survive untouched.

**Dependencies.** None.

**Size — S.** 3 files deleted, 1 model, ~10 tests, ~340 lines.

**Unblocks.** One of the four Postgres tables that must be empty before the container
can go. It also removes the one live consumer of CLAUDE.md invariant 12's blessed
`sessionStorage` exception — see contradiction C5.

---

### Phase 26 — sharing retires, and a design goes back to being one person's

**Scope.** Delete `share-panel.tsx` (596 lines), the four sharing actions,
`inviteCollaborator`, `findUserByEmail` + `shared/infra/accounts.ts` (46 lines),
`shared/infra/email.ts` entirely (112 lines) and the `RESEND_*` vars,
`design/storage/permissions.ts` (40 lines) + `tests/permissions.test.ts`,
`getDesignAccess` (`designs.ts:349–384`), the `DesignVisibility`/`CollaboratorRole`
enums, `DesignCollaborator`, and `writableBy`'s two non-owner branches
(`designs.ts:129–135`). `designs/[id]/page.tsx` loses its second query and its `readOnly`
computation; `Workspace`'s `share` slot goes. `SharePanel.stories.tsx` goes.

**Why separately landable, and why it should land BEFORE repo-connect.** This is a strict
narrowing — every mutation goes back to owner-only, which is what shipped before Phase 14.
It needs no new capability, and it makes the repo-connect migration a single-owner problem
rather than a many-to-many one. Running it after repo-connect instead would mean building
forge-permission plumbing for a surface that is being deleted.

**Dependencies.** **Demolition I must land first.** `realtime/storage/participant.ts:24–25`
calls `getDesignAccess` + `designRoleFor` and is the third consumer of the permission
model. The arc's ordering (Demolition I = slice 4, II = slice 5) happens to be right;
it does not say why, and reversing it breaks the room route.

**Size — M.** ~10 files, 1 model, 2 enums, ~950 lines deleted.

**Cost, on the record.** A design currently shared with a collaborator becomes invisible
to them at merge. Same class of loss as the magic-link lockout — acceptable only because
`GIT-NATIVE.md:36` says "portfolio now".

---

### ⛔ The line: everything below needs repo-connect (slice 6) shipped

### Phase 28 — designs leave the table

**Scope.** `design/storage/designs.ts` (490 lines) and `design/storage/history.ts` (355
lines) are replaced by forge reads and writes. Seven actions are rewritten against the
forge. `designs/page.tsx` reads the KV designs-index cache rather than `listDesigns`'s raw
`jsonb_array_length` query (`designs.ts:171–186`). `designs/[id]/page.tsx` reads the repo.
The history panel switches to git log + notes — already decided as one switch, not a
transitional merge (`GIT-NATIVE.md:183–186`). Drops `designs` and `design_history`.
`tests/db/designs.db.test.ts` (30) and `history.db.test.ts` (27) go.

**Why it cannot be earlier.** §3.

**Dependencies.** Phase 19 (the format — this is its first real consumer), repo-connect,
Phases 24 and 26.

**Size — L.** ~845 lines of storage, 488 lines of actions, 2 tables, 57 tests, plus a
live-row migration.

---

### Phase 29 — Postgres goes, and the container with it

**Scope.** `prisma/` (schema + 8 migrations), `prisma.config.ts`,
`shared/infra/prisma.ts`, the `PrismaAdapter` line (`auth.ts:51`) — which collapses
`auth.ts` into `auth.config.ts`, since the adapter was its last Node-only content —
`compose.yaml`'s postgres service, `docker/postgres-init.sql`, `dev:up`/`dev:reset`,
the `prisma generate`/`migrate deploy` prefixes on 4 scripts,
`scripts/migrate-traffic-segments.ts`, `tests/setup-db.ts`, the `db` vitest project,
`.storybook/stubs/prisma.ts`, `.github/workflows/check.yml`'s Postgres service and 3
steps, 4 dependencies, `env.ts`'s `DATABASE_URL`, and `auth.config.ts:30`'s throw.

**Why last.** Every earlier phase leaves the client with one fewer caller. This one is
only safe when the count reaches zero.

**Dependencies.** Phase 28 and everything it depends on.

**Size — M.** No logic, wide blast radius: ~25 files, 4 dependencies, 8 migrations.

**Unblocks.** Invariant 12 v3 lands in `CLAUDE.md` here — `GIT-NATIVE.md:124` says the
text lands "when the demolition phases ship, not before".

---

## 3. THE ORDERING TRAP

**Designs exist in exactly one place: the `designs.design` jsonb column.** There is no
second copy and no export path.

- `share-link.ts` is **decided and unbuilt** — its own doc comment says so (lines 14–16),
  and a grep for importers of `@/design/share-link` across `src/` and `tests/` returns
  **zero hits**. Nothing encodes or decodes a `ShareBundle`.
- Phase 19 builds a serialiser and explicitly writes nothing anywhere:
  "**Not git, and not a forge.** Nothing reads a repository here… Designs still live in
  the database" (`MILESTONE-19.md:31–35`).
- Phase 21's CLI reads files from a filesystem, never a database.

So: **the `designs` table cannot be dropped until repo-connect (slice 6) exists.** The
arc's sequence — Demolition II at 5, repo-connect at 6 — inverts that for the
design-storage half. Phases 23, 24, 25 and 26 above are the part of slice 5 that genuinely
can go at position 5; Phases 28 and 29 must move to position 6.5 and 7.

### The second, sharper half of the trap: identity changes shape

`GIT-NATIVE.md:45` says "JWT sessions with no Auth.js adapter". JWT sessions **already
exist** (`auth.ts:60`). The real change is dropping the adapter, and that change has a
consequence the arc does not name:

- Today `User.id` is `@default(uuid())` (schema line 35), and `auth.ts:67–71` copies it
  into `token.sub` on sign-in.
- `designs.user_id`, `design_collaborators.user_id`, `design_history.author_id` and
  `attempts.user_id` are all that uuid.
- **With no adapter, Auth.js's `jwt` callback receives the provider profile, so
  `token.sub` becomes GitHub's account id.** Every design becomes invisible to its owner.
- The only uuid → GitHub-id mapping in existence is `accounts.provider_account_id`,
  keyed by `[provider, providerAccountId]` (schema line 69) — a table Demolition II
  deletes.

**Migration path for existing rows, in order:**

1. Phase 19 ships `toDocument` / `text.ts` — the only thing that can turn a row into files.
2. Phase 24 ships the App, so a user has a forge identity that can be resolved.
3. Repo-connect provisions `username/kzkt-designs`.
4. **Before the adapter is dropped**, a one-shot script joins `designs` → `users` →
   `accounts` to resolve each row's owner to a GitHub login, serialises the row through
   Phase 19's writer, and commits it to that user's draft repo under `kzkt/<slug>/`.
   `scripts/migrate-traffic-segments.ts` is the precedent for a standalone Prisma script;
   `tests/db/migrate-traffic-segments.db.test.ts` (5 tests) is the precedent for testing one.
5. Only then does the adapter go and `token.sub` change meaning.

**Rows with no GitHub account cannot be migrated at all** — see Risk 1.

---

## 4. PARALLELISM

**Can run alongside Demolition II:**

- **Phases 19, 20, 21** (format, package move, CLI) are wholly independent of Phases 23,
  24 and 25. Phase 20 relocates the _pure_ halves of `design/` and `scenario/` and
  explicitly leaves every `storage/` behind (`MILESTONE-20.md`, "Stays"), so it does not
  collide with the storage deletions.
- **Phases 23, 24, 25 are independent of one another** and can land in any order or
  simultaneously. 23 touches auth providers, 24 adds a module, 25 touches scenarios.
- **Demolition I** runs alongside 23, 24 and 25.

**Cannot run alongside:**

- **Phase 26 and Demolition I** — both rewrite `realtime/storage/participant.ts`'s
  dependency. Demolition I first.
- **Phase 24 and Demolition I** collide on `compose.yaml` and on the KV-backing-store
  question (C6). Whichever lands second inherits the decision.
- **Phase 28 and Phase 20** both move or delete files under `src/design/`. Phase 20 first
  — it is already sequenced that way, and doing it after would mean moving a directory
  that is being rewritten.
- **Phase 28 and Phase 21** both consume the format. Not a file conflict, but the CLI is
  the honest first test of the serialiser and should have run before designs depend on it.

---

## 5. CONTRADICTIONS

**C1 — "JWT sessions replace the adapter" describes a change that already happened.**
`GIT-NATIVE.md:45` reads as though the session strategy is what changes. It is not:
`src/shared/infra/auth.ts:60` is already `session: { strategy: "jwt" }`, and
`src/components/auth/session-channel.ts:14–15` builds a whole cooperative sign-out
mechanism on that fact ("Sessions are JWTs… signing out deletes a cookie and leaves no
server-side record to revoke"). What actually changes is the adapter, and the consequence
is C2. **Highest-value correction in this report.**

**C2 — dropping the adapter silently re-keys every user.** See §3. `token.sub` goes from
a Prisma uuid to a GitHub account id, and the only mapping between them is in the table
being deleted. The arc treats "JWT sessions with no adapter" as a one-line swap; it is a
data migration with an ordering constraint.

**C3 — `auth.config.ts:30` makes "auth configured" and "database configured" the same
question.** The throw refuses to boot unless `DATABASE_URL` is set alongside the three
auth vars, and both `proxy.ts:23` and `auth.ts:50` import it — so this fires on every
request and every Server Action. `.env.example:1–3` restates it: "The first four are
REQUIRED." When Postgres goes, this line 500s the entire app until it is edited. It is one
line and it is the single point where the two concerns are welded together.

**C4 — `prisma.ts:37` and `redis.ts:51` still claim anonymous mode is supported.**
`prisma.ts`'s error text reads "This is a supported configuration — the canvas runs
anonymously", which is invariant 12 **v1** text that survived the v2 reversal in Phase 9.
It will read as authority to anyone doing this demolition. `redis.ts:51` has the same
shape ("the board is single-player without it") and is at least still true.

**C5 — "attempts become session-only" is not what the code will do.**
`GIT-NATIVE.md:181–183` argues an `Attempt` is Design data and "storing it anywhere of
ours needs an exception to invariant 12 v3, and it does not earn one." But
`scenario/storage/pending-attempt.ts` **already stores a full `Attempt` in
sessionStorage**, and `CLAUDE.md` invariant 12 names that exact file as "the shape that
survives". Deleting the Postgres table promotes that sessionStorage write from a bridge
to the only store. Either it is deleted with the table (recommended — its purpose was
bridging to a save that will not exist) or invariant 12 v3 has to be written to permit it
explicitly.

**C6 — Redis is deleted and a KV is required, one bullet apart.** `GIT-NATIVE.md:46` ends
"…and Redis with them". `GIT-NATIVE.md:45` requires "a thin KV layer… for App refresh
tokens, webhook dedupe, and a rebuildable designs-index cache". If Redis _is_ the KV it
does not go and `compose.yaml`'s redis service survives; if it goes, the KV needs a store
nobody has chosen, and the container comes straight back one slice later. Unresolved.

**C7 — `Design.scenarioId` becomes a second vestigial field.**
`MILESTONE-19.md:251–271` refuses to promote the vestigial document `id` to load-bearing.
`src/design/design.ts` also carries `scenarioId: z.string().optional()`, whose only
meaning is the `@@unique([userId, scenarioId])` scenario-continuity row (schema
lines 136–143). With that row gone it is a field nothing reads — exactly the shape Phase
19 declined for `id`, and the arc does not mention it.

**C8 — the Storybook stub's own count is stale.** `.storybook/stubs/prisma.ts:12` says
"seventeen actions across three files". There are 18. Cosmetic, but that file is being
rewritten anyway, and its argument ("the leaf is stubbed rather than each Server Action
module") is the one worth carrying forward to whatever replaces it.

---

## 6. RISKS the arc has not accounted for

**R1 — email-only accounts are locked out, and their designs are unmigratable.**
`GIT-NATIVE.md:42` retires the magic link; `GIT-NATIVE.md:108` rejects KZKT-org-hosted
repos for email-only users as "the muddiest ownership story". Both are recorded. What is
not is that a user whose only `Account` row is a Resend sign-in has no GitHub identity, so
step 4 of the §3 migration cannot resolve them to a repo. Their rows have nowhere to go.
`history.ts:36–40`'s own comment says name-less accounts are "every magic-link sign-in",
so this population is real in the dev data.

**R2 — invite-by-email has no cheap forge equivalent.** `inviteCollaborator` is one
`findUserByEmail` query today. Its replacement is adding a repo collaborator, which needs
a permission the App may not hold and which the invitee must accept. Phase 26 sidesteps
this by deleting sharing outright; if sharing is instead meant to survive translated, the
arc should say which API call it becomes.

**R3 — scenario continuity has no stated home.** ~~`getScenarioProgress` /
`saveScenarioProgress` write a **`Design` row** with `scenario_id` set
(`designs.ts:458–489`).~~ **Answered by deletion, and no decision is owed.** The note asked
this to be settled before Phase 28; Phase 28 is still unbuilt, so the instruction was live and
pointing at nothing — struck 2026-08-31.

Both functions are gone, along with the row they wrote and the table it sat in: Phase 26 made
a scenario attempt die with the tab, and Phase 36 took the database. What replaced them is
`src/scenario/storage/attempt.ts` — a file in a scratch repository, which is neither a `Design`
row nor a commit in the user's own repo, so the forge-pollution this note feared never arose.
The original text is kept because the REASONING still binds: Design data lives in a repository
or it is deleted, and "half-finished scenario in somebody's draft repo" remains the wrong
answer if the question is ever reopened.

**R4 — `revertCommandFor` is server-side on purpose, and loses its server.**
`designs/actions.ts:265–270` computes reverts server-side "because a client holds only a
window of the log and cannot build inverses for entries outside it"
(`WINDOW_SIZE = 200`, `history.ts:31`). With history in git notes there is no server
holding the full log. Either the client fetches all notes (unbounded) or the CLI computes
it. The arc says history "survives, translated" and does not say who computes a revert.

**R5 — autosave's 500 ms debounce becomes a commit rate.** `autosave.ts:23` is
`DEBOUNCE_MS = 500`, and stopping **flushes rather than cancels** because "a teardown is
when it is most likely to be the only copy" (lines 47–55). Against a forge API that is
two commits per second and a rate-limit violation. The arc's "debounced auto-WIP commits"
needs a constant orders of magnitude larger, which weakens the durability guarantee the
current comment is built on.

**R6 — `getDesignAccess` runs on every design page load.** `designs/[id]/page.tsx:65–67`
resolves the caller's role per render. Its forge equivalent is
`GET /repos/{owner}/{repo}/collaborators/{user}/permission` — a network round trip inside
a 5000/hr budget. The arc names a designs-index cache in KV but not a permissions cache.
Phase 26 removes the need in the interim; it returns the moment repo permissions are real.

**R7 — the truncate guard disappears with the thing it guards.** `tests/setup-db.ts` is
104 lines written after this project's own dev database was wiped once (lines 18–26), and
it now guards Redis on the same reasoning (lines 81–92). Deleting Postgres deletes the
Postgres half. Whatever backs the KV (C6) will want a test suite that flushes it, and the
hazard returns with no guard unless it is deliberately rebuilt.

**R8 — the deploy contract changes.** `prebuild` runs `prisma migrate deploy`, so every
production build currently migrates. `predev`, `pretest` and `precheck` each run
`prisma generate`. Removing them changes what a deploy does and what a fresh clone needs
before `pnpm test` will run — worth a line in the phase that does it, since four scripts
depend on it and CI's "Migrate the test database" step depends on it too.
