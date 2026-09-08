# Scoping: the GitLab adapter (arc slice 9)

Dated 2026-08-19. Read-only investigation of the repo as it stands, plus anticipatory
research. Nothing in the repo was modified.

Binding inputs: `docs/evidence/git-native.md` (the arc), `docs/roadmaps/21-the-document-forgets-the-room.md` (the CLI and its
reporters), `docs/roadmaps/19-the-file-format.md` (the format), `docs/roadmaps/20-multiplayer-comes-out.md` (the package),
`CLAUDE.md` (invariants, layout, conventions).

---

## 1. What the code actually says today

### Auth is one provider, split across two files for one reason

`src/shared/infra/auth.config.ts` holds GitHub and nothing else, and its own header says
why: an email provider needs an adapter to store `VerificationToken`, Auth.js throws
`MissingAdapter` without one, and this file is what `src/proxy.ts` builds its edge-runtime
`NextAuth(authConfig)` from. `src/shared/infra/auth.ts` adds Resend plus
`PrismaAdapter(getPrisma())` and `session: { strategy: "jwt" }`.

**A second OAuth provider slots into `auth.config.ts` alongside GitHub with no adapter
pressure at all.** OAuth providers need no adapter; that constraint is specific to the
email provider. `providers: [GitHub, GitLab]` is edge-safe. This is the cheap half.

**The expensive half is the throw.** `auth.config.ts:28-34`:

```ts
const { AUTH_SECRET, AUTH_GITHUB_ID, AUTH_GITHUB_SECRET, DATABASE_URL } = env;
if (!AUTH_SECRET || !AUTH_GITHUB_ID || !AUTH_GITHUB_SECRET || !DATABASE_URL) throw …
```

This is where invariant 12 is enforced, and it hard-requires GitHub. With two forges the
predicate becomes **at least one forge provider configured**, and it must stay in this file
— it is the only module both `proxy.ts` and `auth.ts` import, which is what makes it fire on
every request and every server action. Left unchanged, a GitLab-only deployment is
impossible. Changed carelessly (`||` where `&&` was), a deploy missing both fails later and
less legibly. Small diff, high blast radius: this file gates every request in the app.

`DATABASE_URL` is in that predicate and disappears in Demolition II, so the predicate is
getting rewritten anyway — worth doing both edits in one place rather than twice.

### Sign-in is a hardcoded GitHub button

`src/app/sign-in/page.tsx` posts to `signInWithGitHub` (`src/app/actions.ts:15`, a one-line
`signIn("github", { redirectTo })`), with `EmailSignInForm` below a separator. Two forges
means either two bound actions or one taking a provider id — the latter needs the provider id
validated server-side, since it arrives from a form.

### `proxy.ts` gates everything; webhooks have nowhere to land yet

`src/proxy-exemptions.ts` exempts exactly `/sign-in` and `/scenarios`. `isApiRoute` makes
every other `/api/*` return **401** without a session rather than redirecting. A forge
webhook carries no session, so **`EXEMPT_PREFIXES` must gain the webhook prefix** before any
forge can call in, and that route then owns its own verification. This is a Phase-24 change,
not a GitLab one — but the GitLab slice is where "one route, two verification schemes"
becomes a live temptation, and it should be refused (§4.8).

`config.matcher` already skips `api/auth`, so the OAuth callback path needs nothing.

### `env.ts` is one parsed const, and a base URL fits it cleanly

`src/shared/infra/env.ts` parses each variable **as a named member**, never
`safeParse(process.env)` — deliberately, so a bundler can substitute only what is written
and secrets cannot ride into the client bundle. Auth fields are `.optional()` for the same
client-bundling reason, with the real requirement enforced in `auth.config.ts`.

A self-hosted base URL goes in here as three more optional members —
`AUTH_GITLAB_ID`, `AUTH_GITLAB_SECRET`, and the instance URL — added to both the schema and
the `parseEnv()` member list (both, or the field silently reads `undefined` forever). Match
local style: the file writes `z.string().url("…")`, not `z.url()`.

**Normalisation belongs here, once.** A self-hosted URL arrives with or without a trailing
slash and with or without `/api/v4`. A Zod `.transform()` in this schema is the one place
that is settled; every call site doing `replace(/\/$/, "")` is the failure this file's
existing shape already argues against. No derived boolean exports (`isGitLabConfigured`) —
that is the saved preference and `redis.ts`'s `isRealtimeConfigured()` is not a
counter-example worth copying into `env.ts`; it lives in the module that owns the
connection.

### The ESLint fences say exactly where the port may live

`eslint.config.ts:209-259` fences the pure contexts — `shared`, `simulation`, `registry`,
`design`, `scenario`, `board`, `realtime` — by **exclusion**: the impure side is
`src/*/storage/**`, `src/*/interaction/**`, `src/*/store.ts`, `src/*/cache.ts`,
`src/shared/infra/**`, `src/shared/ui/**`. The fence forbids packages as well as folders,
including `node:*`, `fs` and `path`.

So a forge adapter — which is HTTP, tokens and secrets — has exactly three legal homes:

1. **`src/forge/storage/`** — a new context whose impure leaf is already exempt by the
   existing pattern globs. No new ignore entry needed; `src/*/storage/**` matches. The pure
   half (`src/forge/*.ts` — the port's types, the event model, the capability record,
   severity/fingerprint mapping) is fenced by default, which is correct and is the fail-closed
   property the config was built for.
2. `src/shared/infra/` — already whole-impure. Wrong: `infra` is "talks to the outside" as a
   thin utility layer (`env`, `prisma`, `auth`), not a bounded context with a model.
3. `src/app/` — routes only.

**Recommendation: `src/forge/` as a bounded context**, pure port + `storage/` adapters, added
to the fence's `files` list the day the folder is created. The config's own comment demands
this: _"Contexts arrive one commit at a time; a glob matching nothing enforces nothing, so
each is added to `files` as it is created and checked by a deliberate violation the same
day."_ Note the ordering trap that already bit once — `realtime` "went two commits unfenced"
while its own header claimed it was fenced.

`scripts/check-code-style.ts` carries the two boundaries ESLint cannot see (BD001 server
component importing `@/render`, BD002 missing `server-only` marker). Adapters are
server-only modules; **BD002 will require the marker**, which is correct and free.

### The precedent for a port with two implementations — and it is not a class hierarchy

Two exist, and they agree with each other:

**The importers.** `src/design/kubernetes-import/` and `src/design/otel-import/` are two
implementations behind one result type, `src/design/import-result.ts`:

```ts
export interface ImportResult {
  design: Design;
  skipped: string[];
}
```

Its comment states the pattern outright — _"One type for both importers because the form
treats them identically … everything past the parse call is source-agnostic."_ Selection is a
plain `Record<Union, Config>` in `src/components/designs/import-form.tsx:34`:
`const SOURCES: Record<ImportSource, SourceConfig>` with per-source dynamic imports. No
factory, no registry, no DI container, no `cva`. That matches the saved
`no-needless-indirection` preference exactly.

**The realtime session.** `src/realtime/storage/session.ts` is the shared behaviour; two
adapters call it — `src/app/api/rooms/[designId]/route.ts` and `scripts/dev-realtime.ts`. Its
header states the discipline that matters most here:

> What is duplicated between them is the upgrade and nothing else. Presence, ordering,
> relay, locks and redaction are here, once — which is the whole point, since a second copy
> of any of those would be a second thing to get wrong and the local one would be the one
> nobody deploys.

And `RoomSocket` — two methods, `send` and `isOpen` — with `isOpen` **required rather than
optional so a new adapter has to answer it**. That is the house shape for a port: the
smallest interface that the second implementation cannot silently no-op.

**House shape for the forge port, therefore:** a `Record<ForgeId, ForgeAdapter>` (or a
narrow factory taking a credential), one shared result/error type, everything that is not
genuinely per-forge written once above the port, and required members rather than optional
ones so the second adapter cannot skip a decision.

### Findings, severities and subjects — what a reporter has to work with

`src/registry/rule.ts:232` — `Severity = z.enum(["info", "warn", "error"])`.
`src/simulation/rules/findings-pipeline.ts` — **one finding per rule, carrying every subject
it matched**, and its comment says why: _"`supersededBy` names a rule rather than a subject,
so per-subject findings would make suppression ask a question it cannot answer."_
`FindingSubject` is `{ kind: "node" | "edge"; id }` — and those ids are node/edge UUIDs.

That last fact is load-bearing for the code-quality reporter (§4.12 / risk R6).

---

## 2. The decomposition — two phases, and not the split the brief guessed at

**Evidence first.** The obvious split is "adapter" vs "self-hosted + reporter". The code
does not support it, for two reasons:

- **Self-hosted is not separable from the adapter.** A base URL is meaningless until
  something calls an API through it, and its real content — capability probing, version
  skew, degraded verification — is adapter behaviour, not configuration. Shipped separately
  it is a config field nobody exercised, which is the exact failure `MILESTONE-21` names for
  the code-quality format ("a format shipped without a pipeline that runs it is a format
  nobody has tested").
- **The reporter needs no forge API at all.** GitLab's code-quality path is a **CI job
  artifact**, not an API call: the job writes `gl-code-quality-report.json` and declares it
  under `artifacts: reports: codequality`. That is a `--format` value in
  `src/cli/reporters/`, depending on Phase 21 and on **nothing else in the arc**. It can
  ship four phases before the adapter exists.

So the seam is **"the half that needs no forge API" vs "the half that is the forge API."**

---

### Phase A — `the gate speaks GitLab's dialect`

**Scope.** A `gitlab` reporter beside `human`, `sarif` and `github` in `src/cli/reporters/`,
emitting Code Climate JSON (`description`, `check_name`, `fingerprint`, `severity`,
`location.path`, `location.lines.begin/end`) for GitLab CI's code-quality artifact; the
severity map from KZKT's `info | warn | error` onto Code Climate's five levels; a fingerprint
scheme that is stable across runs and honest about when it is not; auto-selection on
`GITLAB_CI` the way `github` auto-selects on `GITHUB_ACTIONS`; a committed
`.gitlab-ci.yml` example; and the documentation of what a GitLab gate can and cannot be
(below). One finding still emits one entry per subject, matching the annotation decision
already taken in `MILESTONE-21`.

The documentation half is not filler. **On GitLab Free there is no per-check merge
requirement** — `Settings → Merge requests → Pipelines must succeed` gates the whole
pipeline, and `allow_failure: true` on the job silently defeats it. GitLab's **External
status checks**, the true analogue of a named required GitHub check, are **Ultimate**. A
setup guide that does not say this ships a gate that quietly does not gate.

**Why separately landable.** It touches only `src/cli/`, has no network, no credentials, no
auth, and no dependency on any forge work. It is golden-file testable exactly like the
existing reporters, and it extends the arc's wedge — a CI gate with no account and no server
— to the other half of the market immediately rather than at slice 9. It also gives the
GitLab work a real artefact to point at years before the adapter, which is worth something
for a portfolio-shaped project.

**Dependencies.** Phase 21 (`kzkt check`, the reporter shape, `--format`, exit codes) and
through it Phase 19 (source positions, discovery). **Nothing else.** Explicitly not Phases
22–26.

**Size: S.** One reporter module, one mapping table, one fingerprint decision, a golden-file
suite, a CI example. The only non-mechanical question is the fingerprint (risk R6).

**Unblocks.** GitLab CI adoption with no KZKT account. Also validates, cheaply, whether the
finding model survives a second machine-readable consumer — which is the open question
`MILESTONE-21` left at its gate ("whether SARIF alone is enough"). A second format is the
evidence that question wanted.

---

### Phase B — `the forge port grows its second adapter`

**Scope.** GitLab as a second identity provider (`auth.config.ts`, the sign-in page, the
`auth.config.ts` predicate becoming "at least one forge"); a `gitlab` adapter implementing the
whole port — repository read, the commit-changes write primitive, branch create/move, MR
create and update, MR discussions for node-anchored comments, commit status, webhook
verification; self-hosted as a base URL plus a **capability probe** (`GET /version` and a
capability record built from it) rather than a single boolean; and the correction of every
GitHub-shaped assumption the port turns out to have leaked (§4). Identity and adapter ship
**together**, deliberately: a GitLab sign-in that lands a user in an app with nowhere to put
a design is a broken account type, and by this point in the arc there is no Postgres
fallback to catch them.

**Why separately landable.** It is the whole forge surface and it is the only phase that can
prove the port is real. It cannot be usefully cut smaller — see below.

**Why not split further.** Three tempting cuts, all rejected on evidence:

- _Identity, then adapter._ Ships a broken account type (above).
- _gitlab.com, then self-hosted._ Self-hosted is where the port's capability model gets
  exercised at all; deferring it means building `capabilities` against a single instance,
  which is the same as not building it. And it is one config field plus a probe.
- _Read, then write._ The write primitive is the single decision most likely to force a
  rewrite (§4.1); discovering it in a follow-up phase is discovering it late.

**Dependencies.** Phase 22 (Demolition I), Phase 23 (Demolition II — the KV token layer this
adapter stores refresh tokens in), Phase 24 (repo connect + drafts — the GitHub adapter and
the port itself), Phase 25 (repo-backed editing — branches, commits, webhook refresh), Phase
26 (PRs in the product — MRs, review comments, the conflict assistant). Every one of the
port's surfaces has to exist before a second implementation of it can. **Also depends on
Phase A** only for the shared severity mapping, and weakly — the reporter maps severities for
a file, the adapter maps them for a status; they can differ without harm.

**Size: L,** and not close. OAuth for two instance kinds, token refresh with rotation and
single-flight, a capability probe, six-plus API surfaces each with a GitLab-shaped
divergence, webhook verification in two schemes, and a live test instance to develop
against. The self-hosted half alone needs a running GitLab in `compose.yaml` or an
externally-hosted instance, which is real setup cost this repo has not paid before —
`compose.yaml` today is one Postgres and one Redis.

**Unblocks.** Slice 10 (the deploy junction) for GitLab users — GitOps convergence via MR
rather than PR. And it is what turns "the forge port" from an interface with one
implementation into an abstraction with evidence.

---

## 3. Parallelism

**Phase A can run alongside almost everything.** It touches `src/cli/reporters/` and nothing
else. It can land any time after Phase 21 and in parallel with Demolition I and II, which
touch `src/realtime/`, `prisma/`, `src/shared/infra/` and `src/design/storage/` — disjoint
sets. It is the single best candidate in the whole arc for parallel work.

**Phase B can run alongside nothing in the arc.** It depends on the port, and the port is
still being discovered through Phases 24–26. Starting it early means implementing against an
interface that is changing under it, which is how a second adapter becomes a rewrite instead
of a proof.

**What can run alongside Phase B:** anything not touching `src/forge/`, `auth.config.ts`, or
`src/app/api/webhooks/` — registry authoring, rules, solver work, canvas work. Note that
`auth.config.ts` is a contention point with Demolition II, which rewrites the same predicate;
sequence them, do not parallelise them.

**What must NOT run alongside Phase B:** any other change to the port's interface. A second
adapter is only evidence if the interface holds still while it is written.

---

## 4. What the port must get right first time

This is the section that matters. Every item is a decision the **GitHub-first** phases
(24–26) make, and every one of them is a rewrite if made GitHub-shaped. Ordered by cost of
being wrong.

### 4.1 The write primitive is "commit a set of changes to a branch" — never blobs, trees and refs

`docs/evidence/git-native.md` says the retarget replays history _"via the forge's Git Data API"_. That
phrase is GitHub's, and it names a plumbing surface GitLab **does not have**: there is no
endpoint to create a blob, compose a tree, or write a commit object and then move a ref.

GitLab's write surface is `POST /projects/:id/repository/commits` with an `actions[]` array
(`create` | `update` | `delete` | `move` | `chmod`), plus `branch`, `commit_message`,
optional `start_branch` / `start_sha` / `start_project`. It is atomic, and it is capped at
**100 actions per commit**.

**Port shape that works on both:**

```
commit({ repo, branch, baseSha?, message, author?, changes: FileChange[] }) -> CommitRef
replay({ repo, branch, from: CommitSpec[] }) -> CommitRef      // ordered, one call per commit
```

GitHub implements `commit` as blobs → tree (with `base_tree`) → commit → ref update, entirely
inside the adapter. GitLab implements it as one POST. **If `createBlob`, `createTree` and
`updateRef` appear anywhere above the port, GitLab cannot implement the port at all.**

Two contract details to write down at the GitHub phase, not later: the **100-action cap**
belongs in the port's documented limits (a design directory is three files, so ordinary
edits are fine — a bulk migration of many designs into a repo is not one commit), and
**empty-repo initial commit** must be a case the port names, because GitHub's no-base-tree
path and GitLab's `start_branch` path differ.

### 4.2 A repository is a path, not `{ owner, repo }`

GitLab projects nest arbitrarily: `group/subgroup/team/project`. The API takes either a
numeric project id or the **URL-encoded full path** (`group%2Fsubgroup%2Fteam%2Fproject`).

A port type of `{ owner: string; repo: string }` is a two-field assumption that reaches every
call site, every route param, every stored record, every URL the UI builds, and every
webhook handler. Use:

```ts
interface RepoRef {
  forge: ForgeId;
  projectPath: string;
} // slash-joined, adapter encodes
```

**Corollary the arc has already written down and should revisit:** the auto-provisioned draft
repo `username/kzkt-designs` is a GitHub-shaped name. On GitLab the namespace may be a group,
the user may not be able to create at the top level, and path collision rules differ. The
draft-repo provisioning call must be a port method (`ensureDraftRepo(user) -> RepoRef`), not
a string template in the app.

### 4.3 A pull request's number is opaque

GitHub `number` is repo-scoped. GitLab has **both** `id` (instance-global) and `iid`
(project-scoped), every MR endpoint takes `iid`, and webhook payloads carry both — so storing
the wrong one is easy, silent, and breaks only on the second project. Carry
`PullRequestRef { repo: RepoRef; number: number }` where `number` means "the number in the
forge's own URL", document it as adapter-interpreted, and never do arithmetic on it.

Vocabulary, while here: the port should use `sourceBranch` / `targetBranch`, not GitHub's
`head` / `base`. Both read correctly on both forges; `head`/`base` reads as jargon on GitLab
and invites `head: gitlabMr.source_branch` mapping bugs.

### 4.4 The status surface is "report a check result", and annotations are a separate, gated capability

This is where "design to the intersection" is easiest to violate, because GitHub's rich
surface is the one being built first.

- **GitHub Checks API is App-only.** An OAuth token cannot create a check run; it can only
  create a **commit status** (`POST /repos/{o}/{r}/statuses/{sha}` — state, context,
  description, target_url). Check runs carry `output.annotations` (batched, 50 per request).
- **GitLab's intersection is the commit status** (`POST /projects/:id/statuses/:sha` —
  state, name, target_url, description, pipeline_id). There is **no annotation API**.
  Inline findings arrive either from the code-quality artifact (CI-side, Phase A) or as MR
  discussion notes (API-side, §4.11).

**Port:**

```
postStatus({ repo, sha, key, state, title, detailsUrl, summary }) -> void
annotate(...)                                    // capability-gated, may be unsupported
```

**Concrete advice to the GitHub phase: implement the commit-status path as well as the
check-run path, on GitHub, from day one.** It is nearly free there, and it is the only way to
know the intersection actually works before a second forge arrives to discover it does not.
An intersection with zero implementations is a guess.

### 4.5 Capabilities are per-instance data, not a `forge === "github"` branch

Self-hosted GitLab 15 and gitlab.com are not the same adapter target, so a capability record
keyed on the **adapter class** is already wrong. It must be built per connected instance:

```ts
interface ForgeCapabilities {
  inlineAnnotations: boolean; // GitHub check runs; GitLab: no
  fileLevelComments: boolean; // GitHub subject_type:"file"; GitLab: newer versions only
  blockingStatusCheck: boolean; // GitHub: yes; GitLab: Ultimate (external status checks)
  signedWebhooks: boolean; // GitHub: always; GitLab: signing token, newer instances
  draftPullRequests: boolean;
}
```

Every UI branch reads capabilities. The moment one branch reads the forge id, the port has
stopped abstracting and has become a GitHub interface with a GitLab shim — which is the
failure this whole slice exists to detect.

### 4.6 Permission granularity cannot be equalised, and no forge-agnostic copy may claim it

- **GitHub App:** per-repository installation, fine-grained (`contents: write`,
  `pull_requests: write`, `checks: write`), short-lived installation tokens minted from a
  private key, acting as a bot identity.
- **GitLab:** no App concept at all. The OAuth `api` scope grants **complete read/write
  access to everything the user can see, across all groups and projects**. `write_repository`
  is Git-over-HTTPS only and does **not** authorise REST writes — a trap worth writing down
  because it looks like the right scope. Granular OAuth scopes are still in progress as of 2026.

So any string like "KZKT can only access the repositories you choose" is **false on GitLab**
and must live behind a capability or a per-forge copy string. This is not decoration; it is a
different consent model, and it reaches the sign-in page, the connect flow, the permissions
copy and the token store.

**Token lifecycle, which is the part that silently breaks:** GitHub App installation tokens
are minted on demand and need no storage. GitLab OAuth access tokens **expire (two hours on
gitlab.com) and rotate their refresh token on use** — so two concurrent requests refreshing
the same credential race, and the loser is left holding a dead refresh token with no way
back except re-consent. The KV layer named in `GIT-NATIVE.md` ("App refresh tokens") must
therefore support a **single-flight lock**, and the port's credential seam must be
adapter-owned:

```
getToken(repo: RepoRef) -> Promise<string>      // adapter caches, refreshes, locks
```

If the GitHub adapter's model is "mint statelessly, no storage", GitLab's "store, refresh,
rotate, never race" has nowhere to live.

### 4.7 Commit authorship differs, and it is user-visible

GitHub App commits are attributed to the app's bot identity. GitLab commits through a user's
OAuth token are attributed to **that user**. Nothing in the port may promise "authored by
KZKT", and the history panel — which Phase 16 already authored and `GIT-NATIVE.md` translates
to git log plus git notes — must not key on a bot login to decide what a KZKT-made commit is.
Use the commit message convention or a git note, both of which are forge-neutral.

### 4.8 Webhook verification is adapter-owned, and one route per forge

- **GitHub:** `X-Hub-Signature-256`, HMAC-SHA256 over the raw body, constant-time compare.
  Event in `X-GitHub-Event`, delivery id in `X-GitHub-Delivery`.
- **GitLab, modern:** a **signing token**, Standard-Webhooks style —
  `webhook-id`, `webhook-timestamp`, `webhook-signature`, HMAC-SHA256 over id + timestamp +
  raw body. Event in `X-Gitlab-Event`, delivery id in `X-Gitlab-Event-UUID`.
- **GitLab, older instances and existing hooks:** the legacy `X-Gitlab-Token`, a **plaintext
  shared-secret compare**, no body integrity at all.

So verification differs across forges _and_ across versions of one forge — which is exactly
the self-hosted skew problem showing up in the security-critical place.

**Port:** `verifyDelivery(rawBody: string, headers: Headers) -> Result<ForgeEvent>`. The raw
body must reach it unparsed (Next: `await request.text()` before any JSON parse), for both
forges.

**One route per forge — `/api/webhooks/github`, `/api/webhooks/gitlab` — not one route that
sniffs headers.** A route that guesses which verification to apply is a route that can be
steered into applying the weaker one, and GitLab's legacy scheme _is_ the weaker one. This is
a security argument, not a tidiness one, and it should be written into whichever milestone
introduces the first webhook.

`src/proxy-exemptions.ts` gains the `/api/webhooks` prefix. Its existing header convention
requires the exemption to cite a decision, not appear as a leftover.

### 4.9 Listing is paginated, forever, and the limits are not knowable

GitHub: `Link` headers, 5000/hr per installation, secondary limits with `Retry-After`.
GitLab.com: `X-Next-Page` / `X-Page`, `RateLimit-*` headers, and **`X-Total` omitted on large
collections**. Self-hosted: the admin configures the limits, or disables them, or sets them
punitively low.

A port method returning `Promise<T[]>` for anything repo-scale bakes in "we can hold it all
and we know how many there are." Use an async iterable or an explicit cursor for repo lists,
branch lists and commit history. Retry and backoff stay inside the adapter, because the
headers that drive them differ.

### 4.10 Discovery of designs in a repo is a port method, not a tree walk

`MILESTONE-19` settles discovery as "glob `**/design.yaml`, keep what the schema line
claims." On GitHub that is one recursive tree fetch (`GET /git/trees/{sha}?recursive=1`). On
GitLab it is `GET /projects/:id/repository/tree?recursive=true&pagination=keyset`, paginated,
with no single-call equivalent. Same result, different cost profile and different failure
mode on a large repo. Keep it behind `listDesignPaths(repo, ref)` so the adapter owns the
strategy — and so the designs-index cache (`GIT-NATIVE.md`'s KV layer) has one thing to
memoise.

### 4.11 A review comment's anchor is semantic; the adapter fetches whatever refs it needs

- **GitHub:** `POST /pulls/{n}/comments` with `commit_id`, `path`, `line` / `start_line`,
  `side`, and `subject_type: "file"` for a file-level comment.
- **GitLab:** `POST /projects/:id/merge_requests/:iid/discussions` with a `position` object
  requiring **three SHAs** — `base_sha`, `start_sha`, `head_sha`, read from the MR's
  `diff_refs` — plus `position_type`, `new_path` / `old_path`, `new_line` / `old_line`.

**Port:** `comment({ pr, anchor: { path, line?, side? }, body })`. The adapter fetches
`diff_refs` itself. The trap is the inverse: if the app pre-resolves GitHub's `commit_id`
_outside_ the adapter because GitHub needs one, GitLab forces a rewrite of the caller, not
just the adapter.

File-level comments matter here specifically. `MILESTONE-21` already decided a finding about
the whole design gets **no line** and annotates at file level. That maps to GitHub's
`subject_type: "file"` and to GitLab's file-level discussions, which arrived only in newer
versions — so it is a capability (§4.5), and on an old self-hosted instance the fallback is a
plain MR note with the path in the text.

### 4.12 "The finding is visible where the reviewer is looking" is not a port guarantee

GitLab's Code Quality widget shows findings for the whole MR, but **inline, on the diff, only
for lines the MR actually changed**. GitHub's check annotations behave differently again
(outside-the-diff annotations are visible on the check-run page but not in Files Changed).

A finding about a node nobody touched in this MR — which is most of what a solver finds, since
a design change makes something _else_ saturate — is therefore reliably visible in neither
place. Do not write forge-agnostic UI copy promising it. The honest claim is the summary
comment (which the arc already plans: solve-diff plus findings-delta as a review comment),
with inline annotation as a bonus where the forge cooperates.

### 4.13 One cheap fix, available now, in a phase not yet built

`MILESTONE-19` marks the layout sidecar `linguist-generated` in `.gitattributes` so forges
collapse it by default — and the layout split is the format's headline benefit, the thing
that makes design review viable.

**`linguist-generated` is GitHub's attribute. GitLab uses `gitlab-generated`.** GitLab reads
`.gitattributes` for its own attribute name and does not honour GitHub's.

So the `.gitattributes` line Phase 19 writes should carry **both** attributes. It is one line,
it costs nothing now, and getting it wrong means the format's headline benefit silently does
not apply on the second forge — discovered at slice 9, in files already committed to
strangers' repositories.

---

## 5. Contradictions and risks in the arc's GitLab assumptions

**R1 — "self-hosted, disproportionately where paying enterprises are" collides with "KZKT is
a hosted app."** An enterprise self-hosted GitLab is usually not reachable from the public
internet. A Vercel-hosted KZKT cannot call its API. (Webhooks are outbound from GitLab and
may still arrive — though instance admins commonly restrict outbound hook destinations too —
so the failure is asymmetric and confusing rather than clean.) The honest split:

- **The CLI gate works on any instance, including air-gapped**, because it talks to nothing.
  That is already true today and needs no work.
- **The App works only against an instance it can reach.**

The paying-enterprise story therefore points at a **self-hosted KZKT app**, which the AGPL
choice permits and which nothing in the arc scopes, budgets or sequences. This is a product
decision, and it should be taken on the record rather than discovered when the first
enterprise asks. It is the single most consequential item in this document.

**R2 — "GitHub adapter first (App + Checks API)" bakes the least portable surface into the
port's first implementation.** Checks are App-only and have no GitLab equivalent below
Ultimate. Mitigation in §4.4: implement commit statuses on GitHub too, from day one.

**R3 — "design to the intersection, decorate per-forge" understates the identity
divergence.** Installation-scoped, per-repo, bot-identity, short-lived minted tokens versus
user-scoped, account-wide, rotating OAuth tokens is not decoration — it is a different trust
model touching sign-in, connect, consent copy and token storage (§4.6). The phrase is right
about reporting and wrong about identity, and the milestone should say so.

**R4 — retiring the magic link makes self-hosted sign-in un-self-serviceable.** A self-hosted
GitLab OAuth application must be registered on the instance (by an admin, for an
instance-wide app). So a self-hosted user cannot sign in the way a github.com user can.
Supporting many instances needs per-instance client credentials in a store — which the
"Postgres deleted, thin KV" architecture would have to carry, and which is a tenancy decision
in disguise. **Recommended v1: gitlab.com plus one env-configured instance, stated as a
limit**, matching the `env.ts` shape the codebase already prefers.

**R5 — `auth.config.ts`'s throw hard-requires GitHub** (`auth.config.ts:28-34`). Must become
"at least one forge", in that same edge-safe file, coordinated with Demolition II's removal of
`DATABASE_URL` from the same predicate. Small diff, every request in the app.

**R6 — the code-quality fingerprint inherits an identity problem the arc has already
named.** GitLab tracks and dedupes findings by `fingerprint`; an unstable fingerprint
re-reports the same problem as new on every pipeline. `FindingSubject.id` is a node/edge
**UUID**, and `MILESTONE-21` already rejected per-finding suppression for exactly this
reason: _"the subject it would name is a UUID that breaks silently when a node is
recreated."_ A fingerprint over rule id + design path + UUID is stable until a node is
recreated; one over a structural key (component id, label) survives recreation but collides
between two identical nodes. Neither is free. **Decide it in Phase A and write it down** — it
is the same open question, arriving in a place that forces an answer.

**R7 — `.gitattributes` collapse is forge-specific.** See §4.13. Cheap now, expensive later.

**R8 — a GitLab dev dependency this repo has never had.** `compose.yaml` today runs one
Postgres and one Redis. Phase B needs a GitLab instance to develop and test against —
self-hosted GitLab in Docker is a heavy container (multiple GB, slow first boot), and the
alternative is a real gitlab.com project plus a tunnel for webhooks. Neither is free, and
neither is in the arc's cost estimate. Budget it explicitly rather than discovering it at
step 1.

**R9 — the gate on GitLab Free is weaker than the gate on GitHub Free.** GitHub Free supports
required status checks per context. GitLab Free supports "pipelines must succeed"; the named,
externally-posted required check is **Ultimate**. So the wedge — "your build fails because of
a retry storm" — is genuinely a slightly different product promise on GitLab, and
`allow_failure: true` on the job defeats it silently. Say it in the docs (Phase A); do not
paper over it in forge-agnostic copy.

---

## Sources

- [GitLab webhooks — secret token and signing token](https://docs.gitlab.com/user/project/integrations/webhooks/)
- [GitLab Code Quality (CodeClimate-based scanning)](https://docs.gitlab.com/ci/testing/code_quality_codeclimate_scanning/)
- [GitLab external status checks (Ultimate)](https://docs.gitlab.com/user/project/merge_requests/status_checks/)
- [GitLab repository files API](https://docs.gitlab.com/api/repository_files/)
- [GitLab OAuth 2.0 identity provider API](https://docs.gitlab.com/api/oauth2/)
- [GitLab access token scopes](https://docs.gitlab.com/security/tokens/access_token_scopes/)
- [GitLab git attributes — `gitlab-generated`](https://docs.gitlab.com/user/project/repository/files/git_attributes)
