# Scoping — "Repo connect + drafts" (slice 6 of the git-native arc)

Dated 2026-08-19. Read-only investigation against the tree at `54710af`. This is a
**scoping note, not a milestone**: it proposes a decomposition, states dependencies with
their direction, and reports what the code says that `docs/evidence/git-native.md` does not.

> **SUPERSEDED IN PART, 2026-08-20 — read `docs/roadmaps/30-the-provider-port.md` first.**
>
> Phases 22, 25, 29 and 29.5 landed after this was written, and four of the eight
> contradictions in §4 are dead: **§4.2** (repo creation — reopened and deferred to Phase 31),
> **§4.3** (the token store — the user access token rides the session, no KV), **§4.4**
> (magic-link accounts — Phase 25 shipped the linking), and the premise of **§1** (there is a
> connection set with declared scopes now, not a bare OAuth sign-in with an unread column).
>
> Paths moved too: `src/design/**` is `packages/kzkt/src/design/**`, `src/design/storage/`
> is `src/storage/design/`, `src/realtime/**` is deleted, and "forge" is spelled
> `GitProvider`.
>
> What is still live and still worth reading: **§3** (rate limits, the debounce, and the
> seven sync states), **§4.1** (the sequence deletes Postgres before it migrates designs
> out), **§4.5** (invariant 12 has no text for a design with two homes), **§4.6** (a retarget
> replays checkpoints, not WIP), **§4.7** (public repos make a session-gated viewer look
> wrong) and **§4.8**.

Everything below is grounded in files that exist today. Line references are to the tree
as read.

---

## 1. What exists, and what does not

### The GitHub identity that exists is OAuth sign-in, and it is not an App installation

`src/shared/infra/auth.config.ts:42` is the whole of it:

```ts
providers: [GitHub],
```

No `authorization` block, so no scopes are requested beyond Auth.js's default for the
GitHub provider (`read:user`, `user:email`). The provider is declared in the **edge-safe**
config on purpose (`auth.config.ts:36-40`) — that file is what `src/proxy.ts:23` builds
its middleware instance from, and it must never reach Prisma.

Three consequences for this slice:

1. **`Account.access_token` is written and never read.** The column exists
   (`prisma/schema.prisma:60`, snake_case because the adapter builds these objects
   dynamically — see the schema's own header comment at `prisma/schema.prisma:6-13`), the
   `PrismaAdapter` at `src/shared/infra/auth.ts:51` persists it, and a grep across `src/`
   finds no consumer. There is a GitHub token in the database that nothing has ever
   called an API with.
2. **A GitHub App installation is a second identity, not an upgrade of this one.** OAuth
   sign-in answers "who is this person". An installation answers "which repositories may
   this app touch, and with what permissions". They are different tokens with different
   lifetimes (user-to-server: long-lived, refreshable; installation: minted from the App
   private key, expires in an hour). Nothing in the codebase mints, stores or refreshes
   either.
3. **The magic-link provider is first-class and is not in the edge config.**
   `src/shared/infra/auth.ts:54-58` declares Resend, and `auth.ts:32-45` explains why it
   cannot move: an email provider needs an adapter for `VerificationToken`, and
   `auth.config.ts` has none by design. A user created this way has **no `Account` row
   with `provider: "github"`** — Auth.js links by provider, not by email address. See §4.4.

### There is no integration layer for an outbound API to sit beside

`src/shared/infra/` is seven flat files: `accounts.ts`, `auth.config.ts`, `auth.ts`,
`email.ts`, `env.ts`, `prisma.ts`, `redis.ts`. `docs/reference/strategic-ddd.md:55` gives the
folder's test — "Talks to the outside world" — so it is the right _kind_ of home, but
every file there is one concern in one module. A forge adapter is a dozen files.

`email.ts` is the closest existing analogue of an outbound call and it is a thin
send-or-log wrapper. **There is no retry, no backoff, no rate-limit accounting and no
circuit breaker anywhere in `src/`.** A grep for `backoff|rate.?limit|retryAfter|
exponential` across `src` and `scripts` returns only the _solver's_ own vocabulary
(`simulation/solver/edge.ts`, `graph.ts`, `solve.ts` — retries as a modelled concept),
`board/camera.ts`, the registry's generated module, and one real one:
`src/shared/infra/redis.ts:38` sets `maxRetriesPerRequest: 2` on the ioredis client, with
a comment arguing that a socket handler cannot wait out a long backoff. That is
configuration of somebody else's retry, not a utility this slice can reuse.

**So the forge adapter brings the first genuine HTTP-client concerns into this codebase:
conditional requests, rate-limit headers, 403/429 handling, secondary-rate-limit backoff.**
Size that in.

### The write path is a 500ms debounce with swallowed failures

`src/design/storage/autosave.ts:23` — `const DEBOUNCE_MS = 500`.

The mechanism (`autosave.ts:56-148`):

- subscribes to the store directly, not through a component, so a background write is not
  coupled to a render;
- on any change to `state.design` or `state.workload`, captures a snapshot and restarts the
  timer (`schedule`, line 88);
- **stopping flushes rather than cancels** (line 145) — "the pending write is the last
  `debounceMs` of someone's work, and a teardown is when it is most likely to be the only
  copy";
- **failures are swallowed** (line 82, `void save(document).then(...)`), and entries are
  marked persisted only when the save reports it landed, so a failed write leaves them
  pending for the next flush;
- `onlySaveLocalEdits` (line 20) holds back a flush whose change came from a **peer** —
  this option exists only because of Phase 17's relay, and it dies with multiplayer.

The sink is wired in `src/components/canvas/design-provider.tsx:245-323`:

- `document.history.length === 0` → the change was the workload alone (invariant 4 — the
  one change with no command behind it), so `saveWorkloadAction` writes only that column;
- otherwise `saveDesignAction(id, design, workload, historyEntries, expectedTip)`;
- **a 409 is not a toast** — it calls `router.refresh()` (line 301), and the effect at
  `design-provider.tsx:174-205` adopts the server's newer document via `store.rebase()`,
  replaying unsaved local commands onto it and reporting what could not be reapplied;
- everything else surfaces through `warnAutosaveFailed` (`design-provider.tsx:118-127`),
  which fires **once per episode** and clears on the first success.

That 409/`expectedTip`/rebase loop is the closest thing in the codebase to
`git pull --rebase`, and it already lives in the **Design** context — `store.rebase`
(`src/design/store.ts:151`) and `src/design/reconcile.ts` — not in `realtime/`. See §4.8.

### Working state is client-side already

`src/design/store.ts` is the Zustand store, exempt from the purity fence by the
`src/*/store.ts` pattern. The state relevant here: `design`, `workload`, `base`,
`basePosition`, `history`, `persistedThrough` (line 87), `readOnly` (line 94),
`markPersisted` (133), `reseed` (144), `rebase` (151), `load` (169). Nothing in it knows
what Postgres is. **The store needs no change for this slice** — which is the single
biggest reason the arc is affordable.

### The design surface that must learn about repos

- `src/app/designs/actions.ts` — 14 Server Actions. `createDesign` (47), `createDesignFrom`
  (77, the import entry point), `saveDesign` (130), `saveWorkload` (191), `removeDesign`
  (208), `designHistoryPage` (231), `revertCommandFor` (272), and five sharing actions
  (331–488) that Phase 14 added and forge repo access replaces.
- `src/design/storage/designs.ts` — the repository. Note `listDesigns` (171) is a **raw
  SQL query** using `jsonb_array_length(design -> 'nodes')` to get `nodeCount` without
  transferring every document. There is no forge equivalent; see §3.
- `src/components/designs/design-list.tsx` — 96 lines, rows of `DesignSummary`
  (`{id, title, updatedAt, nodeCount}`) plus a destructive-delete dialog.
- `src/components/designs/new-design-button.tsx` — a two-field dialog (name, rps) that
  calls `createDesign` and routes to `sceneHref.design(id)`.
- `src/components/designs/import-form.tsx` — Kubernetes/OTel paste → `createDesignFrom`.
- `src/app/scenes.ts` — `OpenDesign` is `{id, design, workload?, history?}`, and
  `sceneHref.design(designId) => /designs/${designId}`. **The `id` is the Postgres row id
  everywhere.**
- `src/app/designs/[id]/page.tsx` — loads the row, computes the caller's role, seeds the
  history window, hands a `CanvasScene` to `Workspace`.
- `src/components/canvas/workspace-header.tsx` — the header. Its right-hand group
  (`ml-auto`, line ~107) holds `PresenceRoster`, the history panel trigger, a role badge
  and the share panel. **That is where a sync-state indicator goes**, and Demolition I
  frees the leftmost slot by deleting `PresenceRoster`.

### Env

`src/shared/infra/env.ts:36-67` is one Zod object, each variable named as a **member** in
`parseEnv` (85-104) — deliberately, so the module is importable from a Client Component
(`design-provider.tsx:17` reads `NODE_ENV` off it) without a bundler substituting secrets.
Auth fields are `.optional()` here and the real requirement is enforced in
`auth.config.ts:28-34`, which throws at import on every request and every Server Action.

**A GitHub App needs the same treatment**, and it needs it for exactly the same reason.
Also note `AUTH_URL` is documented in `.env.example` but is not in the Zod schema — Auth.js
reads it from `process.env` directly. A new integration should not copy that.

`scripts/check-code-style.ts:142` — `SERVER_ONLY_MODULES` is a hardcoded set with **one
entry** (`src/shared/infra/prisma.ts`). Any module holding the App private key must be
added to it, or BD002 does not protect it.

---

## 2. The forge port: shape, and where it lives

### Where the fence puts it

`eslint.config.ts:209-259` fences the pure side **by naming contexts explicitly**:

```
files: [ "src/shared/**", "src/simulation/**", "src/registry/**",
         "src/design/**", "src/scenario/**", "src/board/**", "src/realtime/**" ]
ignores: [ "src/*/storage/**", "src/*/interaction/**", "src/*/store.ts",
           "src/*/cache.ts", "src/shared/infra/**", "src/shared/ui/**" ]
```

`CLAUDE.md` says a new file in a context "is fenced by default". True **within a listed
context**; a _new context_ matches nothing until it is added, and the config's own comment
knows it: "Contexts arrive one commit at a time; a glob matching nothing enforces nothing,
so each is added to `files` as it is created and checked by a deliberate violation the same
day" (`eslint.config.ts:206-208`). So: `src/forge/**/*.ts` joins that array in the same
commit that creates the folder, and gets a deliberate violation to prove it bites.

**Recommendation: `src/forge/` as a bounded context, with the adapters under
`src/forge/storage/`.** This needs _no new exemption pattern_ — `src/*/storage/**` already
matches — and the naming is honest rather than a stretch: in this codebase `storage/`
already means "the seam that talks to a durable store", and under this arc **the forge IS
the durable store**. That is the whole claim.

The alternative considered and not recommended: putting the adapter in
`src/shared/infra/forge/`. It is already exempt and `strategic-ddd.md:55` says that folder
"talks to the outside world" — but every file there is one module for one concern, and the
context map (`docs/reference/strategic-ddd.md:97`) wants a named context for something this large.
Flag the choice at the milestone; do not take it silently.

Split:

```
src/forge/
  port.ts            The interface + its types. Pure, fenced.
  identity.ts        Repo/branch/path as a value; parse and print. Pure.
  sync-state.ts      Derive {clean,dirty,committing,ahead,behind,conflicted,unreachable}
                     from (working state, last known head, last commit result). Pure.
  discovery.ts       Which tree entries are designs. Wraps Phase 19's `discover.ts`. Pure.
  retarget-plan.ts   What commits to replay, in what order. Pure — the plan, not the calls.
  storage/
    github/
      client.ts      fetch, auth, conditional requests, rate-limit accounting.  server-only
      app-token.ts   App JWT -> installation token, cached to expiry.           server-only
      adapter.ts     ForgePort implementation over client.ts.
```

Everything above `storage/` is testable with no network, which is the same argument
`reconcile.ts` already makes for the rebase logic.

`fetch` is a global, not a package import, so the fence's package list does not forbid it —
but a pure module calling `fetch` would be a purity violation the fence cannot see. That
is a review rule, not a lint rule, and it is worth saying out loud in the milestone.

### The minimal interface

Design to what slice 6 uses. An interface with unimplemented members is worse than a small
one, and `GIT-NATIVE.md:86-88` says the port is "the intersection, decorated per-forge" —
so members that only GitHub can answer belong on the adapter, not the port.

**Slice 6 needs:**

| Member                                                        | Why                                                             | Trap                                                                                                                                |
| ------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `resolveIdentity()`                                           | who the token belongs to; the account the draft repo goes under | user-to-server, not installation                                                                                                    |
| `listWritableRepos()`                                         | the repo picker                                                 | pagination; installation-scoped                                                                                                     |
| `listTree(repo, ref, prefix?)`                                | content-based discovery per `MILESTONE-19.md:113-118`           | GitHub's recursive tree call **truncates** on large repos and says so in the response — must be handled, not ignored                |
| `readFile(repo, ref, path)` → `{text, blobSha, etag} \| null` | open a design                                                   | must return an etag; see §3                                                                                                         |
| `createRepo(owner, name, {private})`                          | the draft repo                                                  | **not an installation-token operation** — see §4.3                                                                                  |
| `writeCommit(repo, branch, {parentSha, files, message})`      | one commit, three files, atomically                             | the Contents API writes **one file per commit**; three files atomically needs the Git Data API (blobs → tree → commit → update-ref) |
| `createBranch(repo, fromSha, name)`                           | retarget's landing branch                                       |                                                                                                                                     |
| `headOf(repo, ref)`                                           | ahead/behind, and the write's parent                            |                                                                                                                                     |

**Declared later, deliberately not now:** `openPullRequest` (slice 8), `verifyWebhook` /
`parseEvent` (slice 7), `createCheckRun` (slice 8/CI). Name them in the milestone as the
port's intended growth so the shape does not foreclose them; do not add empty members.

`writeCommit` taking a file _set_ rather than a file is the load-bearing decision. Three
files (`design.yaml`, `layout.yaml`, `workload.yaml`, `MILESTONE-19.md:91-99`) must land
in one commit or a reader can see a design whose layout references nodes that do not exist
yet. It is also what makes retarget expressible at all, since replaying a commit is
constructing a tree and pointing a commit at it.

---

## 3. Rate limits, the debounce, and what the header says meanwhile

**The budget.** A GitHub App installation gets on the order of 5,000 requests/hour
(scaled by repository and user count); a user-to-server token gets its own ~5,000/hour per
user per app. Both are _shared across everything the app does for that account_.

**The current cadence cannot survive contact.** 500ms
(`src/design/storage/autosave.ts:23`) means one write per half-second of continuous
editing — 7,200/hour for **one** user, before a single read. It is not a matter of raising
the number: a commit-per-edit is also a garbage history, which is the thing the arc's
"auto-WIP commits + named checkpoints" split (`GIT-NATIVE.md:68-71`) exists to avoid.

**Recommended policy** (a proposal for the milestone to settle, not a decision taken here):

- **Idle-commit**: debounce on ~20–30 seconds of _quiet_, not 500ms of quiet.
- **A hard floor**: never more than one commit per N seconds regardless of idleness, so a
  user who types-pauses-types in a rhythm cannot beat the debounce.
- **Flush on the boundaries that already exist**: `startAutosave`'s teardown already
  flushes rather than cancels (`autosave.ts:145`), and that behaviour becomes much more
  important at 30s. Add `visibilitychange`/`beforeunload`.
- **An explicit checkpoint always commits now.** That is the escape hatch that makes a
  long debounce acceptable — the user has a way to say "make this durable".

**The trade to name in the milestone, on the record:** the window of client-only work goes
from 0.5s to ~30s, a 60× increase in what a tab crash loses. The honest framing is that
this is what git offers everyone — uncommitted work is lost work — and the answer is a
_visible_ state rather than a shorter window.

**Reads are the other half of the budget**, and the lever is conditional requests: a
GitHub request that returns `304 Not Modified` against an `If-None-Match` **does not count
against the rate limit**. That is why `readFile` returns an etag in the table above, and
why the port should carry it from the first commit rather than have it retrofitted — the
same argument `MILESTONE-19.md:235-243` makes for source positions.

The design list is the read that hurts: today it is **one SQL query** with
`jsonb_array_length` (`src/design/storage/designs.ts:171-186`), deliberately, because
"counting nodes through Prisma means selecting `design` for every row, which transfers a
megabyte of graph to render a list of titles". Against a forge it is one tree call plus one
`readFile` per design just to know how many nodes each has. Hence the **rebuildable
designs-index cache** `GIT-NATIVE.md:45` puts in KV. Before webhooks exist (slice 7) that
cache has no invalidation signal but the etag, which is a real constraint on slice 6 and an
argument for the index caching _tree shas_, not parsed documents.

**What the sync-state UI shows.** Today the vocabulary is binary and almost invisible:
either it saved, or `warnAutosaveFailed` fires one toast per episode
(`design-provider.tsx:116-131`). The states the forge introduces:

| State         | Means                                | Today's equivalent                                    |
| ------------- | ------------------------------------ | ----------------------------------------------------- |
| `clean`       | working state == last commit         | (implicit, unshown)                                   |
| `dirty`       | edits not yet committed              | none — the 500ms window was too short to name         |
| `committing`  | a write is in flight                 | none                                                  |
| `behind`      | the branch moved under us            | the 409 → `router.refresh()` → `rebase` path          |
| `ahead`       | local commits not in the target repo | none — only exists once retarget does                 |
| `conflicted`  | rebase dropped commands              | `dropped.length > 0` toast, `design-provider.tsx:192` |
| `unreachable` | 401/403/429/network                  | `warnAutosaveFailed`                                  |

Only two of seven have any existing UI. That is a real chunk of the write phase's size,
and it is the difference between a tool people trust and one they reload to check on.

---

## 4. Contradictions with `docs/evidence/git-native.md`

Ordered by how expensive they are to discover late.

### 4.1 The sequence deletes Postgres one slice before it migrates designs out of it

`GIT-NATIVE.md:158-162`:

> 5. **Demolition II** — Postgres, Prisma, magic link, the permissions and history
>    tables; JWT auth and the KV layer in; forge OAuth as the identity.
> 6. **Repo connect + drafts** — the GitHub App, the auto-provisioned draft repo,
>    retarget-on-push, **migration of existing designs**, sync-state UI …

Migration reads `designs` and `design_history` (`prisma/schema.prisma:145`, `:188`) through
`listDesigns`/`getDesign` (`src/design/storage/designs.ts:171`, `:194`). Slice 5 deletes
them. **Slice 6 cannot migrate out of a database slice 5 removed.**

This is not a wording problem — the two slices have to swap, or migration has to move
forward into Demolition II, or (recommended) the migration half of slice 6 becomes its own
phase that is an explicit **precondition** of Demolition II. §5 takes the third option.

### 4.2 The App cannot create the repository it is meant to be installed on

`GIT-NATIVE.md:44` — "a private auto-provisioned `username/kzkt-designs` repo is the
zero-ceremony scratch space".

A GitHub App installation is scoped to repositories that **already exist** and that the
user selected at install time. Creating a repository in a personal account is a
user-to-server operation, not an installation one. So the flow is at minimum:

1. OAuth sign-in (exists — `auth.config.ts:42`) establishes who they are;
2. a user-to-server token with repo-creation permission creates `username/kzkt-designs`
   — **which the current provider does not request**: no `authorization` block, so no
   `repo`-equivalent scope;
3. the user installs the App on it (a redirect out and back);
4. from then on, installation tokens do the reads and writes.

That is a three-hop onboarding, and "zero-ceremony" is the phrase the doc uses. Either the
ceremony is accepted and designed (a good onboarding screen), or the draft repo is created
lazily on the first write rather than at sign-in. **This is the single largest unknown in
the slice and it should be spiked before the milestone is written**, because it determines
whether the App is needed at all in phase A (see §5) or whether user-to-server tokens
carry the whole slice and the App arrives with Checks in slice 8.

### 4.3 There is a token to store, and the store it needs is deleted

`GIT-NATIVE.md:45` — "JWT sessions with no Auth.js adapter; a thin KV layer remains for
App refresh tokens…".

Today `src/shared/infra/auth.ts:51` passes `PrismaAdapter(getPrisma())` and
`auth.ts:60` sets `session: { strategy: "jwt" }`. The JWT half of the arc's plan already
exists; the adapter is what persists `Account.access_token`. Remove the adapter and the
user-to-server token has nowhere to live until the KV layer exists.

**Direction of the dependency depends on an unmade decision.** If the write path uses only
**installation** tokens, they are minted from the App private key on demand and cached to
expiry in memory — no durable store, and this slice does **not** depend on the KV layer. If
it uses **user-to-server** tokens (which §4.2 says it needs for at least repo creation),
they are long-lived and refreshable and they must be stored. Answer this before sequencing.

### 4.4 Retiring the magic link strands accounts that have no forge identity

`GIT-NATIVE.md:42` — "Forge account required; magic link retires."

`src/shared/infra/auth.ts:54-58` declares Resend as a full provider, and
`src/shared/infra/email.ts` prints the link to the dev console with no key configured —
which `CLAUDE.md` names as "how you sign in as a second account with no second GitHub
account". So the local development workflow depends on it, and so does the invite flow:
`inviteCollaborator` (`src/app/designs/actions.ts:331`) resolves an invitee through
`findUserByEmail` (`src/shared/infra/accounts.ts:41`).

Auth.js links accounts **by provider**, not by email. A user created by magic link has no
`Account` row with `provider: "github"` (`prisma/schema.prisma:53-72`), owns rows in
`designs.user_id`, and after Demolition II has no identity on any forge. `GIT-NATIVE.md:108`
kills "KZKT-org-hosted repos for email-only users" — which settles where their designs
_live_ (nowhere) but not **how they get them out**.

This slice forces an export path for them, or an account-linking step, or an explicit
written-down decision that their data is forfeit at a stated date. None of the three is in
the arc.

### 4.5 Invariant 12 has no text for the window this slice opens

`CLAUDE.md` invariant 12 as it stands: "**no Design data is durable anywhere outside
Postgres**". `GIT-NATIVE.md:120-124` sets v3 — "no Design data in any KZKT store" — and
says explicitly that the v3 text "lands in `CLAUDE.md` when the demolition phases ship, not
before — the invariant describes the code as it is."

The write phase of this slice makes Design data durable in a forge **while Postgres is
still the home**. That violates the standing text and does not yet qualify for v3. Two
homes for one document is also exactly the failure the arc rejected: "the hybrid (native
engine, git mirror) — recommended and overruled; the mirror keeps two sources of truth,
which is the sync-bug factory the substrate avoids" (`GIT-NATIVE.md:101-102`).

The resolution is that a **given design has exactly one home at a time** — Postgres until
it is migrated, the forge afterwards, never both — and the invariant needs an interim
clause saying so, landed with the phase rather than after it. If instead a design is
mirrored during a transition period, the arc has quietly adopted the option it rejected.

### 4.6 A retarget of WIP history is unaffordable, and the doc does not say what it replays

`GIT-NATIVE.md:44` — "'push' is a retarget — history replayed into the real project repo
via the forge's Git Data API".

Replaying a commit through the Git Data API is several calls (blobs, tree, commit), and
the arc's own durability model is "debounced auto-WIP commits" (`:69-70`). At a 30-second
idle commit, a month of real work is thousands of WIP commits — a retarget of which would
be tens of thousands of API calls against a ~5,000/hour budget, to produce a history nobody
wants to read.

The doc already contains the answer without connecting it: **checkpoints are the authored
commits and the WIP is squashed beneath them** (`:70-71`), and the fine-grained command log
travels as git notes (`:80-82`). So retarget should replay **checkpoints only**, carrying
the notes. That is a decision, not an implementation detail, and it is unmade.

### 4.7 The proxy gates every route, and public repos make that visibly wrong

`src/proxy.ts:25-49` refuses or redirects everything except `/sign-in` and `/scenarios`
(`src/proxy-exemptions.ts:1`). `CLAUDE.md`'s open list records, resolved 2026-08-07: "yes,
viewing does [work without an account]; forking one into your own account is the action
that requires sign-in", and `src/design/share-link.ts` records `ShareBundle` as "decided
and unbuilt" (`share-link.ts:14-16`).

Once designs live in repos, a design in a **public** repo is world-readable on GitHub. An
app that refuses to render it without a session is a strictly worse viewer for bytes anyone
can already `curl`. This slice is where that gap becomes visible; it does not have to be
closed here, but it should be named.

### 4.8 Good news, stated so Demolition I does not delete the wrong thing

`GIT-NATIVE.md:46` and `:141` attribute the surviving reconnect-replay machinery to Phase 17. It is not in `src/realtime/`. `rebase` is `src/design/store.ts:151`, the reconciliation
logic is `src/design/reconcile.ts`, and the refresh that drives it is
`design-provider.tsx:174-205`. All three are in the **Design** context and survive
Demolition I untouched. What _is_ Phase 17's and does die: `realtime/`'s six files, the
relay, `pendingRemote`/`confirmRemote`/`applyRemotePreview` in the store, `PresenceRoster`,
and `startAutosave`'s `onlySaveLocalEdits` option (`autosave.ts:20`), which exists solely
to keep a peer's previewed command out of this client's save.

The last one matters for sizing: **the write phase should not inherit `onlySaveLocalEdits`.**
If Demolition I lands first, it is already gone. If not, the write phase deletes it, which
is fine but must be deliberate.

---

## 5. Proposed decomposition — three phases

Numbering assumes 19 (format), 20 (the move), 21 (CLI) are taken, and that the two
demolition slices take 22 and 23 — **except that Demolition II must move after phase C
below** (§4.1). If the demolitions renumber, these do too; the names are the stable part.

---

### Phase A — "the forge port, and a repo you can read"

**Scope.** The `src/forge/` context and its GitHub adapter, read-only. Establish the App
and/or user-to-server identity (§4.2 decides which), mint and cache tokens, and implement
`resolveIdentity`, `listWritableRepos`, `listTree`, `readFile`, `headOf` — with conditional
requests and rate-limit accounting from the first commit, because retrofitting an etag
through every call site is the expensive version. On top of that: a design can be
**connected** to a repo + path, and a connected design opens from the forge through Phase
19's parser and renders read-only on the existing canvas. The design list grows a second
kind of row. Nothing is written to a forge; nothing leaves Postgres; the "file we did not
write" mark from `MILESTONE-19.md:297-304` ships here, since reading is when you learn a
file is foreign.

**Why separately landable.** It delivers a capability on its own — open a design that lives
in your repo — and it does it without violating anything. Nothing durable is written outside
Postgres, so **invariant 12 as written is untouched** (§4.5), and no design has to be
migrated for the phase to be useful. It also proves the two risky unknowns cheaply: whether
the installation flow works as the arc assumes, and whether Phase 19's format survives
contact with a real repository. A read-only adapter is still an adapter — the interface
GitLab has to satisfy is mostly this half.

**Dependencies.**

- **Depends on Phase 19** (the format). Hard: there is nothing to parse otherwise.
  Direction: A → 19.
- **Depends on Phase 20 only for convenience.** The move re-paths `design/format/`; doing A
  first means doing those imports twice. Prefer 20 → A, but it is not a blocker.
- **Does NOT depend on the CLI (21).** No shared code beyond the format module. They are
  siblings.
- **Does NOT depend on Postgres being gone.** The opposite: it is easier with Postgres
  alive, because the existing design list gives the new rows somewhere to appear.
- **Does NOT depend on Demolition I.** No overlap with `realtime/`.
- Needs a decision from §4.2/§4.3 (installation vs user-to-server) before it starts.

**Size: M.** New context, new adapter, an OAuth/App flow with a redirect out and back, new
env shape (App id, private key, webhook secret, client id/secret — all optional in `env.ts`
for the client-bundling reason at `env.ts:20-29`, enforced in a server-only module the way
`auth.config.ts:28-34` does it), one new module on `SERVER_ONLY_MODULES`
(`scripts/check-code-style.ts:142`), and a fence entry with a deliberate violation. The
unknown that could push it to L is §4.2.

**Unblocks.** Everything else in this slice. The GitLab adapter (slice 9) can be specified
against a real interface. The deploy slice's import-provenance read.

---

### Phase B — "the draft repo, and a design that commits itself"

**Scope.** Writes. Provision `username/kzkt-designs` (private) on first need; implement
`writeCommit` over the Git Data API so three files land atomically, and `createBranch`.
Replace the Postgres autosave sink with a debounced forge commit for repo-backed designs
only, on the idle-commit policy of §3 — Postgres-backed designs keep the 500ms path
untouched. Ship the sync-state vocabulary and its header indicator (all seven states of §3).
Handle the write conflict the way the app already handles 409: compare the parent sha,
refuse on mismatch, refresh, `rebase`, report what could not be reapplied — the machinery is
`design-provider.tsx:174-205` and `src/design/reconcile.ts` and it needs a new caller, not a
rewrite. Named checkpoints (an authored commit with a message pre-drafted from the command
log) land here or in slice 7; recommend **here**, because a long debounce is only acceptable
with a "make it durable now" escape hatch.

**Why separately landable.** A user can create a design in KZKT and have it live in their
own repo, end to end, with nothing migrated. It is the first point at which the arc's
central claim is true for a real document. It also isolates the riskiest rewrite in the
slice — the write path — from the riskiest _policy_ work, which is migration.

**Dependencies.**

- **Depends on Phase A.** Hard.
- **Depends on Demolition I in practice, not in principle.** B rewrites the sink in
  `design-provider.tsx` and `autosave.ts`; Demolition I rewrites the same two files to
  remove the relay. Landing Demolition I first makes B materially smaller and avoids a
  merge nobody enjoys. Direction: Demolition I → B, by preference.
- **Must NOT depend on Postgres being gone.** Postgres-backed designs still exist and still
  autosave; this phase adds a second sink, it does not replace the only one.
- **Requires the invariant-12 interim clause** (§4.5) landed in the same phase.
- **Does not need the CLI.** Though `kzkt check` becomes genuinely useful the moment this
  ships, because there are now design files in repos for CI to gate. That is a value
  dependency, not a code one, and its direction is 21 ← B.

**Size: L.** It rewrites the most load-bearing path in the app, invents a commit policy
where none existed, invents seven UI states where two existed, brings the first real HTTP
error taxonomy into the codebase (§1), and provisions repositories. The atomic three-file
commit alone is a Git-Data-API machine.

**Unblocks.** Slice 7 (repo-backed editing — branch-per-session and webhook refresh are
extensions of this write path). Slice 8 (PRs — `createBranch` is already here,
`openPullRequest` is the increment). And phase C, which cannot write anywhere until this
exists.

---

### Phase C — "out of Postgres: migration, and retarget-on-push"

**Scope.** Move every existing design into a repo, and let a draft become a real one.
Migration is user-triggered per design (and optionally in bulk) from the design list:
read the row, serialise through Phase 19, commit into the target repo, and mark the row
migrated rather than deleting it until the phase closes. Retarget-on-push replays a draft's
**checkpoints** (§4.6) into the chosen project repo via `createBranch` + `writeCommit`, then
repoints the design. The designs-index cache in KV (§3) lands here, because a list that
reads N repos on every page load is not shippable. And the policy work: what happens to
history, to collaborators, and to designs nobody migrates.

**Why separately landable.** It is the phase whose completion is a _precondition_ rather
than a feature: when it closes, no design depends on Postgres, and Demolition II becomes
possible. Splitting it from B means the write path can be proven on new designs before it is
trusted with everyone's existing ones — which is the right order for a one-way operation.

**Dependencies.**

- **Depends on Phase B.** Hard — migration is a write.
- **Depends on Postgres being ALIVE.** This is the inversion of `GIT-NATIVE.md:158-162`
  (§4.1). Direction: **Demolition II depends on C**, not the other way round. State it in
  `ROADMAP.md` when this is scoped, because the arc currently says the opposite.
- **Does not depend on the CLI, on Demolition I, or on slices 7–10.**
- Blocked on the §4.4 decision about magic-link-only accounts, which is a product decision
  with a deadline attached, not a code one.

**Size: M–L.** The per-design mechanics are mechanical once B exists. The retarget machine
is real but bounded. The expensive half is policy: history fidelity, collaborator grants,
the never-migrated tail, and the identity question in §6.1 — a design's URL changes shape
in this phase and every bookmark, `revalidatePath` call
(`src/app/designs/actions.ts:60`, `:97`, `:175`, …) and share link keys on the old one.

**Unblocks.** Demolition II — literally the whole of it. And every later slice, since they
all assume designs are in repos.

---

## 6. Open questions the arc has not answered, which this slice forces

1. **What is a design's URL once the row id is gone?** Everything keys on it today:
   `sceneHref.design(designId)` (`src/app/scenes.ts`), the `/designs/[id]` route, every
   `revalidatePath` in `src/app/designs/actions.ts`, `HistoryPanel`'s `designId` prop.
   `MILESTONE-19.md:251-266` establishes that the _document's_ identity is its path, but
   the _app's_ route is a separate question — `/designs/:owner/:repo/:branch/*path` is
   long and leaks the branch into a bookmark; an opaque KV-backed short id reintroduces a
   second identity of exactly the kind Phase 19 argued out. Phase A can defer this (it
   connects an existing row to a repo); phase C cannot.
2. **Installation token or user-to-server token for the write path?** Determines whether
   this slice depends on the KV layer at all (§4.3), and determines what happens when the
   App is uninstalled from a repo that holds designs.
3. **What is the commit cadence, and does the debounce differ for a draft repo and a
   project repo?** §3 proposes ~20–30s idle plus a floor plus explicit checkpoints. A
   project repo arguably deserves _no_ auto-commit at all — WIP commits in a team's real
   repository is exactly the "forge pollution" `GIT-NATIVE.md:174-175` names as shape B's
   trigger.
4. **One draft repo holding many designs, or one per design?** `username/kzkt-designs`
   (plural) implies many, which makes each design a directory whose name must be unique.
   Who picks it — a slug of the title? Two designs called "Checkout path" collide. And
   renaming a design becomes a `git mv`, which is a different operation from editing it.
5. **Does migration replay the command log as commits, or land each design as one commit
   with the log attached as a note?** `design_history` (`prisma/schema.prisma:188`) can hold
   thousands of entries per design; `GIT-NATIVE.md:80-82` makes notes the right home for
   fine-grained commands, which argues for one commit plus a note. Say so explicitly — the
   alternative is discovered at migration time, against a rate limit.
6. **What happens to `DesignCollaborator` grants at migration?**
   (`prisma/schema.prisma:218`.) An invited editor with no access to the target repo loses
   the design silently. Notify, export, or nothing — but decide it, because Phase 14 shipped
   an invite email (`src/app/designs/actions.ts:366`) and losing access without one is worse
   than never having had it.
7. **What does the app do at 403/429?** Today every autosave failure is one toast per
   episode (`design-provider.tsx:118-127`), which has no vocabulary for "you have forty
   requests left this hour, and here is when the window resets". Queue, degrade to
   read-only, or tell the user — this is a design decision with real UI attached.
8. **What invalidates the designs-index cache before webhooks exist?** Slice 7 brings the
   webhook. Slice 6's list has only etags and a manual refresh, which argues for caching
   tree shas rather than parsed documents.
9. **How is the App private key carried in the environment?** `env.ts` parses each variable
   as a named member (`env.ts:85-104`) and keeps auth fields optional for client-bundling
   reasons; a PEM has newlines, so it needs a shape decision (base64, or `\n`-escaped) and
   the enforced-elsewhere pattern of `auth.config.ts:28-34`. It also needs a
   `SERVER_ONLY_MODULES` entry (`scripts/check-code-style.ts:142`).
10. **What is the sync state of a design whose repo the user has lost access to?** It is
    neither dirty nor clean; it is unreachable, and the working state in the store is the
    only copy. This is the state most likely to lose someone's work and the one nothing in
    the arc mentions.
11. **Does a magic-link-only account get an export, an account-link, or a deadline?** (§4.4.)

---

## 7. Parallelism

**Can run alongside this slice:**

- **Phase 21 (the CLI).** Fully parallel. It never talks to a forge — `MILESTONE-21.md:37-39`
  says so explicitly — and shares only the format module. Different files, different
  reviewers, no ordering constraint. The only relationship is that each makes the other
  more valuable.
- **Phase 20 (the move).** Parallel in principle, sequenced in practice: it re-paths every
  import, so landing it before phase A means not doing `design/format/` imports twice. Cheap
  to sequence, expensive to merge.
- **Slice 9's GitLab adapter — the _specification_ half.** Once phase A's port exists, the
  intersection can be argued against a real interface while phases B and C proceed. The
  implementation cannot start until the port has been proven by a write (phase B), or it
  will be designed against half a contract.
- **Phase A's port design vs. Phase 19 in flight.** A consumes `discover`/`parse` as
  functions, not internals, so the port's shape can be written before the format's code is
  finished.
- **Within the slice**: phase C's migration UI and phase B's sync-state UI touch different
  screens (`components/designs/` vs `components/canvas/workspace-header.tsx`) and can be
  built by different people once B's state machine is named.

**Cannot run alongside:**

- **Demolition II.** It must come _after_ phase C (§4.1). This is the ordering the arc
  currently has backwards and it is the highest-value correction in this note.
- **Demolition I vs. phase B.** Both rewrite `design-provider.tsx` and `autosave.ts`.
  Sequence Demolition I first; the alternative is a merge in the app's most load-bearing
  effect.
- **Slice 7 (repo-backed editing).** It is a direct extension of phase B's write path —
  branch-per-session, webhook refresh — and starting it before B settles means building on
  an interface that is still moving.
- **Phases A → B → C internally.** Strictly sequential; each is the other's substrate.
