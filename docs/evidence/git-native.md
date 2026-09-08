# The git-native arc — a discovery record

> **Superseded 2026-09-08, and kept as the record.** Its decisions are ADRs now: 005 a
> design's home, 016 the licence split, 017 the funnel and the gate, 028 git as the
> substrate, 031 the Git provider vocabulary, 032 pluggable identity, 034 the port as an
> intersection, 035 the command log as a tracked file. Its measurements are elsewhere in
> this folder.
>
> Nothing here is edited into agreement with those records. Ninety-one citations across the
> roadmaps and the evidence point at this document, and every one of them was correct when
> it was written. Read it for what the arc decided and when, not for what is true now.

Dated 2026-08-19. This is a **discovery document, not a milestone**: it records a
direction and the decisions that shape it, taken in one scoping session, before any of
it is built. The decisions are binding the way `DESIGN.md` decisions are — do not
relitigate them silently — but the sequencing is provisional until each slice gets its
own `MILESTONE` doc.

## Where this came from

It started as a feature idea: deploy a design to a provider, directly from KZKT. The
first analysis mapped a ladder of five rungs — scaffold, patch-out, GitOps PR,
plan-and-apply, managed platform — and found that rung 2 with an Argo/Flux-watched
repo is already automatic deployment with zero credential custody. That pulled the
work toward the PR flow, which pulled it toward git, and a second session established
that the codebase is already half git without saying the word: commands are commits,
`canonicalDesignForm` is tree hashing, Phase 16's revert is `git revert`, Phase 17's
reconnect replay is a rebase with conflict detection.

The fork that followed — git as mental model over Postgres, or git as the actual
substrate — was decided for the substrate: **designs are files in real repos, and the
provider's branches, PRs and permissions are THE branches, PRs and permissions.** Every
decision below flows from that call.

## The decision set

### Direction

| Decision                                                                                                            | Reasoning, in one line                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Git is the substrate.** Designs are files in the user's GitHub/GitLab repo                                        | Not a metaphor; the provider drives collaboration, review and history                                                                                                                                                           |
| **Deployment lands via GitOps delegation** — design change + manifest patch in one PR, Argo/Flux converges          | Automatic deployment with zero credential custody; rungs 3–4 (KZKT holding cloud credentials) deferred indefinitely                                                                                                             |
| **The CI gate is the MOAT** — findings as checks, solve-diff as a review comment. _(Said "wedge" until 2026-08-23)_ | The one thing no adjacent tool can copy without building a solver first — but it is inert until a design exists, so it defends adoption rather than causing it. The wedge is the canvas, seen. `docs/evidence/design-doc.md` §2 |
| **Open source everything** — the whole tool, not open-core                                                          | The CI gate gave open-sourcing the product reason it lacked; IaC culture reads what gates its builds                                                                                                                            |
| **License split**: Apache-2.0 for engine/CLI/schema/registry, AGPL-3.0 for the app                                  | The CLI must be frictionless in corporate CI; the app is the future hosted product                                                                                                                                              |
| **Portfolio now, product-shaped** — no billing built; tenancy choices don't foreclose a tier                        | If a database ever returns for billing it holds commercial records only, never Design data                                                                                                                                      |

### Identity and storage

| Decision                                                                                                                     | Consequence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Forge account required; magic link retires**                                                                               | GitHub OAuth (then GitLab) is the identity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **The canvas comes before the provider** _(added 2026-08-20)_                                                                | A signed-in user reaches the board immediately, on a design that lives in the browser session until "Save to a repository" gives it a home. Needs no invariant-12 change: its own test asks whether the tool works across a reload with no account, and both halves fail. `docs/roadmaps/29-the-forge-identity.md`                                                                                                                                                                                                                               |
| **Everything migrates to repos** — no app-hosted mode survives                                                               | Invariant 12 reverses a second time; see below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Drafts, shape A — AMENDED 2026-08-20: the provider is your disk. REOPENED the same day: whether you bring the disk**       | The repository is one the user picks. **Whether KZKT can also create one is open again and deferred to Phase 31** — creating needs `administration: write`, which every installer would see including the majority connecting an existing repository, and a prefilled `github.com/new` with a `template_name` is a third option that costs no permission and returns a repo with the CI gate already wired. `docs/roadmaps/29-the-forge-identity.md`. "Push" is still a retarget; shape B (KZKT-hosted git bundles) stays deferred, not rejected |
| **Postgres deleted.** Prisma, `compose.yaml`, `pnpm dev:up`, the test database, the migrations — all of it                   | JWT sessions with no Auth.js adapter; a thin KV layer remains for App refresh tokens, webhook dedupe, and a rebuildable designs-index cache                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Multiplayer deleted.** Presence, cursors, locks, relay, the realtime route, the local realtime server, and Redis with them | One concurrency model — git's. The provider is the collaboration layer. It was live for nobody (`REDIS_URL` unset in production). The reconnect-replay machinery survives, repurposed as the branch-moved-externally refresh                                                                                                                                                                                                                                                                                                                     |

### Destinations — a design's home is a set, not a repository _(added 2026-08-20)_

The identity provider and the destination are **different things**. Sign in with GitHub and
push to GitHub and GitLab, both at once. The arc had treated GitLab as a second adapter for
different USERS (Phase 43); this is both adapters for one user, simultaneously, and it is a
different requirement.

| Destinations  | What it is            | Git's own equivalent  |
| ------------- | --------------------- | --------------------- |
| 0             | a local design        | `git init`, no remote |
| 1 origin      | the normal case       | one remote            |
| 1 + N mirrors | a migration in flight | multiple remotes      |

- **Origin is the design's identity and the save.** Phase 19 §3 says a design is identified
  by its path in a repository; under more than one, that is origin's path. Mirrors are
  copies.
- **Mirrors are best-effort, and never block a save.** Dual writes are not atomic, so
  something has to be the truth. Requiring both makes every save as reliable as your least
  reliable provider — the wrong trade exactly during a migration, when the new one is the one
  you trust least. A mirror's state is shown separately and never reported as success.
- **A mirror write is fast-forward-only.** If somebody committed directly to it, stop
  mirroring and say so. Losing a direct commit to a migration tool is unrecoverable in a way
  nothing else here is.
- **Promotion is how a migration ends**: add the mirror, keep both current, promote it to
  origin, drop the old one. Every step reversible except the last.
- **Zero destinations is a design with no remote**, durable in the browser. It is also what
  makes the first run good — the alternative puts an OAuth consent screen in front of the
  canvas.
- **The provider you sign in with is connected from that moment**, so nobody is asked to connect
  a provider they just logged in with. Connected is not the same as usable: a GitHub App
  authorises (identity) and installs (repositories) in two separate consents, and only the
  first happens at sign-in. A connection therefore carries a CAPABILITY — `identity` or
  `repos` — and "connected, no repositories yet" is the honest first state rather than "not
  connected". `docs/roadmaps/29.5-a-second-git-provider.md`.

Consequence for Phase 29, which assumed one credential: `token.forge` becomes a keyed set,
refresh becomes per-provider, and **connecting a second provider is not a sign-in** — Auth.js
models account-linking through the adapter's `Account` table, which this arc deletes, so that
OAuth round trip becomes ours to run. **Built 2026-08-20**, as `token.gitProviders` keyed by
`${gitProvider}:${host}`, with the round trip and its `state` in `shared/infra/connect-state.ts`.

### Whether KZKT creates repositories — _resolved 2026-08-20: yes, through a template_

Phase 29 settled this as **no** — the user picks a repository, KZKT never makes one — on the
strength of the install prompt. Reopened the day it shipped, on the argument that a tool which
cannot make you a place to put things is doing half a job.

**Deferred to Phase 31 rather than answered**, because that is the phase where a design first
needs a home with no repository yet, and therefore the first point where this can be judged
against a working first run instead of in the abstract. Phase 30 connects an existing
repository and needs none of it.

The three candidates, so 31 starts from here:

- **Prefilled `github.com/new`**, with `template_owner`/`template_name`. One click, no new
  permission, and the repository comes back with `.kzkt/` and a `kzkt check` workflow already
  in it — more than the API would give, since `POST /user/repos` creates an empty one. Costs a
  round trip, and KZKT has to work out which repository came back.
- **`administration: write` on the App.** Genuinely in-app, never leaves the canvas.
  `POST /user/repos` is UAT-only so it runs as the user, but the permission is declared on the
  App and is all-or-nothing — **every installer sees it**, including the majority connecting a
  repository that already exists.
- **Both**, which is worse than either: the permission cost is paid the moment it is declared,
  so offering a fallback buys nothing back.

### "Forge" is retired as vocabulary _(decided 2026-08-20)_

The word above used to be **forge** — the term of art for GitHub, GitLab, Gitea and their
kind. It is precise and it is insider jargon: a reader who has not met it cannot guess it,
and this arc's own documents are the first thing somebody reads. **`GitProvider` replaces it
everywhere in code, and "Git provider" in prose.**

Spelled as two words joined, never bare, and that is the load-bearing half. **Auth.js already
owns the word "provider"** — GitHub, an OIDC issuer and the developer bypass are all
"providers" to it, and `account.provider` is a field this code reads. The two vocabularies
overlap on GitHub and nowhere else: GitLab is a Git provider nobody signs in with here, and
an IdP is a sign-in provider with no repositories behind it. So ours is always `gitProvider`,
Auth.js's is always `authProviderId`, and a bare `provider` variable appears nowhere.

That overlap is also the mechanism rather than only a hazard: an Auth.js provider id that
parses as a `GitProvider` is one, which is how `signInConnection` decides without keeping a
list of names in step with the provider list.

**Milestone documents before this one keep the old word**, deliberately — they are the record
of what was decided when, and rewriting them would make the record say something it did not.
Read "forge" there as "Git provider".

### Identity is pluggable; entitlement is somebody else's _(added 2026-08-20)_

Drawn from how this works in a real enterprise rather than from first principles: sign-in via
Okta, access to each app requested through SailPoint sitting in the Okta dashboard, approval
flows and self-service owned there, and **the applications themselves knowing none of it**.
An engineer requests access to the provider, to the app, and to the network as three separate
things, and each application only ever sees the result.

Three consequences, and the third is the one that keeps this small.

- **Identity is not the provider.** Phase 29.5 already separates who you are from where your
  work goes, so an OIDC identity with zero provider connections is an expressible state rather
  than a special case — it is a user whose designs are local until they connect one.
  **Built 2026-08-20**, as generic OIDC over an `issuer` rather than a provider per vendor.
- **Entitlement is a claim to read, not a workflow to build.** Built with it: an optional
  required group, checked in the `signIn` callback. Most deployments will not set it, because
  an IdP does not issue tokens for a user the application is not assigned to — the gate is
  already upstream, and this covers only an IdP application fronting several audiences.
- **It is invisible to everyone else, and that is the mechanism rather than a policy.** With
  no issuer configured there is no provider and no button, so an individual never learns
  single sign-on exists here. It also means **this is the first candidate for the paid
  boundary** the entry below leaves open: SSO is per-DEPLOYMENT configuration already, so
  drawing a team tier around it later needs no change to how it works.
- **The request-and-approval flow is NOT the app's.** Rebuilding it inside KZKT means
  rebuilding SailPoint badly, and it needs durable non-Design state — permitted by invariant
  12, which bans Design data rather than all data, and still a database the demolition just
  removed. An app that answers "should this person have access?" itself is one more place
  entitlement lives, which is what central identity exists to prevent.

These cluster with self-hosting rather than standing alone: the customer who wants Okta is
the customer whose provider is behind their own boundary. If it is ever scoped, it is scoped as
one thing.

### The format — public API, designed first

- **Id-keyed maps** in the file serialization, derived from `canonicalDesignForm`
  (arrays-as-maps), so plain git text merge is mostly-correct with no custom driver.
  Sparse params (invariant 3) do the rest: disjoint edits produce disjoint diffs.
- ~~**A design is a directory** holding three fixed names~~ — **AMENDED 2026-08-21: a design is
  one FILE**, `<name>.design.yaml`, and discovery globs `**/*.design.yaml` and keeps what the
  schema line claims. Content-based, as before.

  The split was two model invariants applied to files. Invariants 4 and 5 are about the MODEL —
  `WorkloadSpec` is not a field on `Design`, and no `layout` key says what no `layout.yaml`
  said — so both survive untouched while the file becomes a container for all three documents.

  What actually justified separating the layout was drag-churn in review diffs, and the real
  cause of that was **unquantised float coordinates**, not co-location. Rounding at the format
  boundary makes a trivial drag produce no diff at all, which is a better fix than collapsing a
  file. The `linguist-generated` collapse is the loss, and it is on the record.
  `docs/roadmaps/31.5-one-file.md`.

- **`schema: sdc/design@1`** with migrations shipped in the loader forever. Files in
  user repos never die; an old CLI meeting a newer file fails by name. The dormant
  registry-migration question is now load-bearing and gets designed here.
- **No secrets-shaped fields**, enforced as a schema check — files live in possibly
  public repos, and text params already never reach the solver.

### Architecture rules

- ~~**KZKT never runs git.**~~ — **AMENDED 2026-08-21: the SERVER never runs git; the browser
  does.** The original wording was wrong twice over. Nothing in this codebase ever shelled out to
  git — not the app, not the CLI, whose entire dependency list is `yaml`, `zod`, `zustand` — so
  "real git exists in the CLI" described something that was not there; the CLI reads files in a
  directory that is usually a checkout and does not know that it is.

  And the rule ruled out the thing that turns out to be right. **Phase 32 puts a real git
  repository in the browser** — `isomorphic-git` over a filesystem, with objects, refs and
  branches — because the alternative was conflating saving with committing, which is what forced
  Phase 31's automatic commits, its debounce, and the WIP-versus-checkpoint machinery on top.
  `docs/roadmaps/32-the-working-tree.md`.

  **Re-examined 2026-08-26, and the record is `docs/evidence/browser-git.md`.** Nothing is reversed: it
  is evidence, an argument and a recommendation, opened because local designs turned out to be
  the weakest case for a repository and the reasoning generalised. Its sharpest finding is that
  no git object ever crosses the push boundary — `ReplayCommit` is a message, some file texts and
  some paths — so the object model is a local data structure whose identity is discarded at the
  wire. Read it before extending the working copy.

  What survives unchanged: **no server-side clones, no git binary, no hosted repos**, and
  structural three-way merge in pure TypeScript. **Push is still provider APIs** rather than
  git's wire protocol — GitHub sends no CORS headers on its git endpoints, so a browser push
  would need a proxy that sees every design, and the port already writes commits without one.

  **That is settled for `github.com`, and the reason does not generalise.** _(Narrowed
  2026-08-26.)_ CORS on a git endpoint is the SERVER's policy, and a self-hosted GitLab, Gitea
  or Gogs is configured by the customer's own admin — so on a self-hosted host the wire
  protocol is not foreclosed by anything here, it is merely unbuilt. It is worth naming
  because of where the two open questions meet: `docs/roadmaps/29.5-a-second-git-provider.md` §"A self-hosted
  provider needs a host" leaves an enterprise GitLab behind a VPN unreachable from a
  serverless function, and **the browser is inside that VPN while the server is not**. The one
  deployment shape where the API path is hardest is the one where the wire protocol is
  easiest. Not a proposal to build one; a note that this paragraph should not be read as
  having decided against it.

- **The write primitive is `commit({ branch, changes[] })`, never blobs → trees → refs.**
  _(Added 2026-08-19.)_ GitHub's Git Data API can write git objects individually; **GitLab
  has no object-write API at all.** So plumbing must not leak above the provider port, or the
  second adapter cannot implement the first one's interface. Everywhere this document said
  "the provider's Git Data API", read "one atomic commit call".
- **A repository is `{ gitProvider, projectPath }`, not `{ owner, repo }`.** GitLab projects nest
  arbitrarily deep, so a two-part identifier is a GitHub assumption. It also makes the
  draft repo a port method rather than a string template.
- **The write budget is roughly 500 requests per hour, not 5,000.** GitHub's primary limit
  covers reads; the SECONDARY limit caps content-generating requests at 80 a minute and 500
  an hour, and every commit and ref update is content-generating. The auto-WIP mechanism is
  therefore **debounce, append, squash at checkpoint** — explicitly not amend, which costs
  four to six requests where an append costs one. The accepted cost: durability regresses
  from today's 500 ms autosave to something like 10–30 seconds.
- **Truth in git, working state ephemeral.** Client-side session state with debounced
  auto-WIP commits as durability; an explicit named checkpoint makes an authored
  commit — message pre-drafted from the command log, since commands are semantic —
  and squashes the WIP beneath it.
- **Merge is three layers.** Plain git merge, safe-by-format; the CI check as the
  floor (parse + `findIntegrityProblems` + solve — git can textually merge an edge to
  a node the other branch deleted, and the check catches what text merge cannot see);
  and KZKT as the conflict assistant — structural merge on the canvas, with both
  candidate resolutions simulable side by side, because invariant 6 means a
  parseable merge is almost always a runnable one. The CLI ships `merge-driver` and
  `diff-driver` for local power users via `.gitattributes`.
- **History translates.** Git log is the checkpoint history; Phase 16's fine-grained
  command log lives in a **tracked `.kzkt/log/` file**, committed like everything else.
  _(Corrected 2026-08-19 — this said git notes, `refs/notes/kzkt`, "portable, survives
  clones", and every part of that was wrong. `refs/notes/*` is not in the default fetch
  refspec, so it does NOT survive a clone; GitHub has not rendered notes since 2014 and
  exposes no notes API, which contradicts the very next bullet about putting things where
  the provider shows them; GitLab has no notes support at all, so notes could never be in the
  "design to the intersection" set the GitLab adapter needs; and a notes write costs four
  or five extra requests per checkpoint against a budget far smaller than assumed. A
  tracked file beats it on all four: zero extra requests, visible on both Git providers, survives
  a clone unconditionally, and no shared ref for concurrent sessions to serialise on.)_
- **Comments are provider review comments.** Id-keyed YAML makes node ↔ file-line
  mapping possible, so a thread on a node renders in KZKT anchored to the node and on
  the provider anchored to the diff. One comment store, theirs.
- **The provider port exists from day one.** GitHub adapter first (App + Checks API);
  GitLab second, self-hosted included (a base-URL config, and disproportionately
  where paying enterprises are). Design to the intersection, decorate per-provider —
  GitHub check annotations, GitLab code-quality artifacts.
- **Rules become API.** `kzkt check` pins engine and registry versions in its output,
  so a CI failure is attributable to our rule changes or their design changes, never
  ambiguously either. Rule and solver changes become semver events — the existing
  sign-off discipline, promoted to contract.
- **CI failure policy**: errors fail the build, warnings annotate, configurable.
  Confirmed as the default; specified in `docs/roadmaps/23-kzkt-check.md`, including where
  suppression lives — a config file, not a comment in the design YAML.

## Rejected, and why

- **Git as mental model over Postgres** (native branching, KZKT-built PRs) — full
  semantic power, no ecosystem reach; overruled for the substrate.
- **The hybrid** (native engine, git mirror) — recommended and overruled; the mirror
  keeps two sources of truth, which is the sync-bug factory the substrate avoids.
- **Closed CLI or server-side checks** — a black box gating builds fights IaC
  culture; server checks add availability coupling and exclude self-hosted Git providers.
- **AGPL everything** — enterprises blanket-ban AGPL in CI, which lands the friction
  exactly on the adoption wedge. **Apache everything** — zero protection for the
  hosted product. The split takes both halves' strengths.
- **KZKT-org-hosted repos for email-only users** — the muddiest ownership story;
  killed with the magic link itself.
- **Keeping multiplayer alongside branching** — two answers to "what happens when two
  people edit." Figma-with-branching is the complicated hybrid; the editor's answer —
  single-player tool, provider collaboration — is one model, and it is the grammar KZKT
  already borrows everywhere else.
- **Deploy rungs 3–4** (KZKT applies with credentials; KZKT as control plane) —
  deferred indefinitely, revisit only on real user pull, and only re-argued on the
  record.

## What this does to the invariants

- **Invariant 12 completes its arc — and v3's wording is REPLACED, 2026-08-20.** v1
  "no design data outside the browser" → v2 "no Design data outside Postgres" → v3.

  v3 was first written as _"no Design data in any KZKT store — git is the only durable
  home"_, which was about our SERVERS and accidentally silent about the browser. That
  silence would have permitted durable local designs by omission, which is the wrong way
  to decide something v2 removed on purpose. Decided by statement instead:

  > **No Design data on a KZKT server.** A design's durable home is its repository. A
  > design with NO remote is durable in the browser and nowhere else, for a signed-in
  > user — and the account requirement is untouched, which is the half of invariant 12
  > that never moved.

  The v3 text lands in `CLAUDE.md` when the demolition phases ship, not before — the
  invariant describes the code as it is. ADR-003 and ADR-005
  carry the argument, including why Phase 9's objection does not apply to a world where
  a design is files.

- **Invariant 11's dropped hash returns by other means** — git's own content
  addressing. `canonicalDesignForm` becomes the basis of the file format, and the
  open canonicalisation question ("agreement across independent implementations")
  becomes real: the CLI and the app are the two implementations.
- **Invariants 1, 3, 4, 5 pay out.** Pure `solve()` is why CI runs offline; sparse
  params and sorted id-arrays are why git can merge designs; workload-as-input
  survives as file separation; the layout sidecar is why diffs review clean. None of
  them were designed for git — they are exactly what git-native requires.

## What happens to shipped phases

- **Phase 14** (permissions, sharing) — replaced by provider repo access. Anyone-can-
  propose via forks is the open-source contribution model for architecture.
- **Phase 16** (persisted history) — survives, translated: git log for checkpoints,
  the tracked `.kzkt/log/` file for the command log, the panel reading both.
- **Phase 17** (realtime) — deleted whole. _(Corrected 2026-08-19: this said the
  reconnect-replay machinery survives from Phase 17. It is not Phase 17's. `rebasedPatch`
  lives in `src/design/reconcile.ts`, imports nothing from `@/realtime`, and is triggered
  by an autosave 409 through `design-provider.tsx`. It therefore needs no protection during
  the deletion — but its only trigger is a Postgres conflict, so removing Postgres leaves it
  with no caller until the branch-moved refresh arrives.)_

## The sequence

Twenty-five phases, decomposed 2026-08-19 by seven parallel investigations of the actual
code. The slice list this replaces was a sketch; what follows is dependency-ordered, and
the numbers are the order. Sizes are the investigators' estimates.

**One correction from that pass reshaped the order**: multiplayer comes out BEFORE the
package move, because the move is a wide mechanical diff that must read as "files moved,
behaviour identical", and it is safer over a smaller settled codebase. Deleting realtime
first removes about 2,000 lines and eight test files from what the move has to carry, and
stops the move relocating `store.ts` and `reconcile.ts` two phases before they are gutted.

### The spine

| #    | Phase                                            | Size        | Depends on                    |
| ---- | ------------------------------------------------ | ----------- | ----------------------------- |
| 19   | the file format, which is public API             | L           | —                             |
| 20   | multiplayer comes out                            | L           | —                             |
| 21   | the document forgets the room                    | M           | 20                            |
| 22   | the engine moves into a package of its own       | M           | 19 · cheaper after 21         |
| 23   | `kzkt check`, and the engine ships               | L           | 22                            |
| 29   | the provider identity — tokens, scopes, refresh  | S           | — (additive)                  |
| 29.5 | a second provider, and the flow that connects it | M           | 29                            |
| 30   | the provider port, and a repo you can read       | M           | 19, 29.5                      |
| 31   | the draft repo, and a design that commits itself | L           | 30 · wants 21                 |
| 31.5 | **one file** — the three become one              | M           | 31 · before 32                |
| 32   | **the working tree** — git in the browser        | L           | 31.5                          |
| 33   | **the workspace** — several repos, and push      | L           | 32                            |
| 34   | out of Postgres: migration, and retarget-on-push | L           | 31 · **needs Postgres alive** |
| 35   | designs leave the table                          | L           | 34                            |
| 36   | Postgres goes, and the container with it         | M           | 35, 25, 26, 27                |
| 37   | the panel reads git                              | M           | 33, 31                        |
| 38   | propose from the canvas, and the PR answers back | L           | 19, 23, 31, 32                |
| 39   | a conflict is two designs you can run            | L           | 38                            |
| 42   | design and infra in one pull request             | S           | 38, 41                        |
| 43   | the provider port grows its second adapter       | ~~L~~ **S** | 39.5 — see below              |

**Phase 43 was sized `L` and is `S`, and the table is the last place that still said so.**
The estimate was made when `GitProviderPort` had eight methods, so a second provider meant a
second implementation of reading files, listing trees, creating branches and writing commits.
Phase 39.5 turned every one of those into something git already does over a protocol identical on
both providers, and `docs/roadmaps/29.5-a-second-git-provider.md` recorded the consequence at the time — _"there is one
method and git answers the rest."_ Built 2026-08-31; see `docs/roadmaps/43-the-provider-port-grows-a-second-adapter.md`.

### Runs in parallel

These have no place on the spine and should be picked up whenever there is capacity.

| #   | Phase                                               | Size | Ready after | Notes                                                                               |
| --- | --------------------------------------------------- | ---- | ----------- | ----------------------------------------------------------------------------------- |
| 24  | the gate speaks GitLab's dialect                    | S    | 23          | A CI-job artifact, no provider API. Also answers Phase 23's "is SARIF alone enough" |
| 25  | the magic link retires                              | S    | —           | Removes the adapter's only structural requirement                                   |
| 26  | a scenario attempt dies with the tab                | S    | —           |                                                                                     |
| 27  | sharing retires, and a design is one person's       | M    | 21          | ~950 lines                                                                          |
| 28  | a node remembers where it came from                 | M    | 22          | Touches the importers, which nothing else in the arc does                           |
| 40  | a thread hangs on a node, and lives on the provider | M    | 38          | Needs Phase 19's position map INVERTED — feed that back while 19 is unbuilt         |
| 41  | a proven fix, written back as a patch               | M–L  | 28          | See the deploy note below                                                           |

### The ordering trap, and why Demolition II is six phases

Designs exist **only** in `designs.design`. There is no export path — `share-link.ts` is
decided-and-unbuilt with zero importers. So the original sequence, which deleted Postgres
at slice 5 and migrated designs at slice 6, was impossible. Migration (34) reads the tables,
so it must run while they still exist, and only then can 35 and 36 remove them.

The other four Demolition II phases have no such constraint and became parallel work: 25,
26, 27, and the additive App/KV phase 29.

### What the deploy slice actually is

The investigation found that **exactly one fix field patches out to a Kubernetes manifest**:
`replicas`. Ten of fourteen rules ship a fix; five target `replicas`, two `timeoutMs`, two
`mode`, one `fanout`. `mode` and `fanout` describe application behaviour and appear in no
manifest; `timeoutMs` lives in an Istio VirtualService or a Gateway API HTTPRoute, neither
of which the importer parses.

This inverts the argument that motivated the slice. `ROADMAP.md` sold it with "set a timeout
of 340ms on `checkout → search`" — the non-patchable case — while the field that does work,
`replicas`, is the "twelve instances or fourteen" number `CLAUDE.md` disclaims on its first
page. **The positioning has to be re-argued on the record before Phase 41 is scoped.** It is
winnable: `resolveFix` proves its number by closed-form inversion and refuses rather than
invents. But that argument was not made at the gate, and pretending otherwise is the exact
overclaim the project exists not to make.

The useful reframe: patch-out coverage is bounded above by IMPORT coverage. The lever is
widening what the importer reads, not building a bigger writer.

## Open, raised by the scoping pass

Seven investigations of the code, 2026-08-19. These are questions the arc did not have and
now does.

- ~~**What backs the KV layer.**~~ — **resolved 2026-08-20: nothing, because nothing needs
  it yet.** The reason given for it was "App refresh tokens", and that dissolves — the token
  rides the encrypted JWT, which is already `strategy: "jwt"`, already server-only (no
  `SessionProvider`, no `useSession` anywhere in the app), and already durable. The other two
  reasons are real and belong to later phases: webhook dedupe with the PR slice, the
  designs-index cache with repo-connect. When the first lands, the direction is Upstash over
  HTTP rather than `ioredis` over TCP — a Vercel function and a long-lived TCP connection are
  a poor pair, which is why Phase 20 deleted `redis.ts` outright rather than re-pointing it.
  `docs/roadmaps/29-the-forge-identity.md`.
- **Whether magic-link accounts can be migrated at all.** They own designs, Auth.js links
  accounts by provider, and they have no provider identity. There may be no path, in which case
  the answer is an explicit data-loss decision rather than an oversight.
- ~~**Which token the App uses.**~~ — **resolved 2026-08-20: both, split by what they act
  AS.** A user-to-server token for anything acting as the USER — reading and writing designs,
  commits, PRs — because a commit has to say the user wrote it, which is Phase 16's authored
  history translated rather than dropped, and an installation token authors as a bot. An
  installation token for what the App does alone: Checks, webhooks. Only the first is built;
  the second has no consumer until Checks.

  It also settled the credential itself: **a GitHub App rather than the OAuth App**, because
  an OAuth App writing to a private repo needs the `repo` scope, which grants every
  repository the user can reach. An App is installed per repository. And as the scoping note
  predicted, it dissolved the KV question above. `docs/roadmaps/29-the-forge-identity.md`.

- ~~**Invariant 12's interim text.**~~ — **resolved 2026-08-20: a design has exactly one home at
  a time.** Postgres until it is migrated, the provider afterwards, never both; a design's home
  is a property of the DESIGN rather than of the deployment. Mirroring during a transition was
  the alternative and was declined, because it is the hybrid this document already rejected as
  "the sync-bug factory the substrate avoids". The clause lands as invariant text **with Phase
  31's code**, not with the demolition — the wording is the decision rather than the paperwork
  after it. `docs/roadmaps/31-the-draft-repo.md`.
- ~~**Whether `DesignDiff.impact` should exist.**~~ — **no; deleted 2026-08-19.** Phase 38
  composes structure and impact where it renders them, as `design-diff.tsx` already does.
  Embedding a solved block in the structural differ would make `design/diff.ts` import the
  solver's types for a field only a UI assembles.
- **A self-hosted provider is usually unreachable from a Vercel-hosted app, and this is not a
  GitLab problem.** _(Widened 2026-08-20 from field experience.)_ GitHub Enterprise Server is
  equally self-hosted and equally behind a customer's network boundary, and it answers at
  `https://<host>/api/v3` rather than `api.github.com`. So **no provider host is a constant**,
  and the provider port must carry a base URL from its first commit rather than gaining one when
  GitLab arrives.

  It also makes the reachability problem a property of the DEPLOYMENT rather than of a provider:
  if either provider can sit behind a boundary, a hosted KZKT serves that customer for neither,
  and self-hosted KZKT stops being an enterprise nicety and becomes the only shape that
  works. Still unscoped, and now clearly clustered — see the entitlement entry below.

- ~~**The commit cadence.**~~ — **resolved 2026-08-20: 30 seconds**, the slowest of the three
  considered. About 120 commits an hour at worst against a ~500/hour secondary limit, and the
  most readable WIP history of the options. The loss window goes from half a second to half a
  minute, which is accepted on git's own framing — uncommitted work is lost work — and paid for
  by the three things that ship with it: a checkpoint that commits on demand, `dirty` as a
  visible state, and a flush on teardown and `visibilitychange`. **At this cadence those are
  acceptance criteria rather than polish.** `docs/roadmaps/31-the-draft-repo.md`.
- **Whether an account is still required once the work is local.** _(Raised 2026-08-21 by
  Phase 32.)_ Invariant 12's own test asks whether a store would let somebody "use the tool
  across a reload without ever having an account", and **a git repository in the browser would**
  — it is `proxy.ts` gating every route that actually enforces the answer, not the storage.

  The reasoning behind account-required was that every phase after 25 assumes a provider
  identity: a design lives in a repository, a commit says who wrote it, a check runs under
  somebody's installation. **With a working tree, that is only true of the push half.** Editing,
  committing, branching, reverting and exporting a bundle need no identity at all.

  So the question is real and is not urgent: is the gate still earning its place in front of
  purely local work, or is signing in the thing you do when you want a remote? Both readings are
  defensible and the answer is a positioning call rather than a technical one. Not resolved
  here; recorded so Phase 32 does not settle it by accident.

- **Two YAML writers with opposite contracts.** Phase 19 is deliberately not
  comment-preserving for our files; Phase 41 must be, for foreign manifests. That boundary
  should be structural rather than a comment.

## Open, deliberately

- **Drafts shape B** (KZKT-hosted bundles) — the upgrade trigger is draft latency or
  provider-pollution actually biting, not a schedule.
- ~~**The `kzkt` npm name**~~ — checked 2026-08-19, unregistered. Claimed in Phase 23.
- ~~**Scenario attempts' new home**~~ — **resolved: scenarios stay loadable, attempts
  become session-only.** The picker and the seeded designs survive and grading stays
  live; the submitted attempt dies with the tab. An `Attempt` holds a design, a workload
  and a registry version, which is Design data — so storing it anywhere of ours needs an
  exception to invariant 12 v3, and it does not earn one. What is lost is comparing
  against your own past attempts.
- ~~**When the history panel switches to git log**~~ — **resolved: with repo-backed
  editing.** One switch rather than a transitional period where the panel merges two
  histories and has to explain which is which. The phase that breaks it is the phase
  that fixes it.
- **The paid boundary** — product-shaped says don't foreclose it; nothing draws it yet.
- **Deploy rungs 3–4** — see Rejected; deferred is not never.
