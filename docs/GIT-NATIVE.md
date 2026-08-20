# The git-native arc — a discovery record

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
forge's branches, PRs and permissions are THE branches, PRs and permissions.** Every
decision below flows from that call.

## The decision set

### Direction

| Decision                                                                                                   | Reasoning, in one line                                                                                              |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Git is the substrate.** Designs are files in the user's GitHub/GitLab repo                               | Not a metaphor; the forge drives collaboration, review and history                                                  |
| **Deployment lands via GitOps delegation** — design change + manifest patch in one PR, Argo/Flux converges | Automatic deployment with zero credential custody; rungs 3–4 (KZKT holding cloud credentials) deferred indefinitely |
| **The CI gate is the wedge** — findings as checks, solve-diff as a review comment                          | The one thing no adjacent tool can copy without building a solver first                                             |
| **Open source everything** — the whole tool, not open-core                                                 | The CI gate gave open-sourcing the product reason it lacked; IaC culture reads what gates its builds                |
| **License split**: Apache-2.0 for engine/CLI/schema/registry, AGPL-3.0 for the app                         | The CLI must be frictionless in corporate CI; the app is the future hosted product                                  |
| **Portfolio now, product-shaped** — no billing built; tenancy choices don't foreclose a tier               | If a database ever returns for billing it holds commercial records only, never Design data                          |

### Identity and storage

| Decision                                                                                                                     | Consequence                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Forge account required; magic link retires**                                                                               | GitHub OAuth (then GitLab) is the identity                                                                                                                                                                                                                                                                                                                |
| **Everything migrates to repos** — no app-hosted mode survives                                                               | Invariant 12 reverses a second time; see below                                                                                                                                                                                                                                                                                                            |
| **Drafts, shape A: the forge is your disk**                                                                                  | A private auto-provisioned `username/kzkt-designs` repo is the zero-ceremony scratch space; "push" is a retarget — history replayed into the real project repo via the forge's Git Data API. Shape B (KZKT-hosted git bundles in blob storage) stays available as a later upgrade if draft latency or forge-pollution bites; it is deferred, not rejected |
| **Postgres deleted.** Prisma, `compose.yaml`, `pnpm dev:up`, the test database, the migrations — all of it                   | JWT sessions with no Auth.js adapter; a thin KV layer remains for App refresh tokens, webhook dedupe, and a rebuildable designs-index cache                                                                                                                                                                                                               |
| **Multiplayer deleted.** Presence, cursors, locks, relay, the realtime route, the local realtime server, and Redis with them | One concurrency model — git's. The forge is the collaboration layer. It was live for nobody (`REDIS_URL` unset in production). The reconnect-replay machinery survives, repurposed as the branch-moved-externally refresh                                                                                                                                 |

### The format — public API, designed first

- **Id-keyed maps** in the file serialization, derived from `canonicalDesignForm`
  (arrays-as-maps), so plain git text merge is mostly-correct with no custom driver.
  Sparse params (invariant 3) do the rest: disjoint edits produce disjoint diffs.
- **A design is a directory** holding three fixed names — `design.yaml` (semantic),
  `layout.yaml` (the sidecar, in a file reviewers collapse, so drag-churn is quarantined
  out of review diffs) and `workload.yaml` (invariant 4, as file separation). Discovery is
  content-based: glob `**/design.yaml` and keep what the schema line claims.
- **`schema: sdc/design@1`** with migrations shipped in the loader forever. Files in
  user repos never die; an old CLI meeting a newer file fails by name. The dormant
  registry-migration question is now load-bearing and gets designed here.
- **No secrets-shaped fields**, enforced as a schema check — files live in possibly
  public repos, and text params already never reach the solver.

### Architecture rules

- **KZKT never runs git.** Forge APIs for read, write, branch and PR; structural
  three-way merge in pure TypeScript; real git exists only in the user's environment
  and the CLI. No clones, no git binary, no hosted repos.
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
  command log attaches per-commit as git notes (`refs/notes/kzkt`) — portable,
  survives clones.
- **Comments are forge review comments.** Id-keyed YAML makes node ↔ file-line
  mapping possible, so a thread on a node renders in KZKT anchored to the node and on
  the forge anchored to the diff. One comment store, theirs.
- **The forge port exists from day one.** GitHub adapter first (App + Checks API);
  GitLab second, self-hosted included (a base-URL config, and disproportionately
  where paying enterprises are). Design to the intersection, decorate per-forge —
  GitHub check annotations, GitLab code-quality artifacts.
- **Rules become API.** `kzkt check` pins engine and registry versions in its output,
  so a CI failure is attributable to our rule changes or their design changes, never
  ambiguously either. Rule and solver changes become semver events — the existing
  sign-off discipline, promoted to contract.
- **CI failure policy**: errors fail the build, warnings annotate, configurable.
  Confirmed as the default; specified in `docs/MILESTONE-20.md`, including where
  suppression lives — a config file, not a comment in the design YAML.

## Rejected, and why

- **Git as mental model over Postgres** (native branching, KZKT-built PRs) — full
  semantic power, no ecosystem reach; overruled for the substrate.
- **The hybrid** (native engine, git mirror) — recommended and overruled; the mirror
  keeps two sources of truth, which is the sync-bug factory the substrate avoids.
- **Closed CLI or server-side checks** — a black box gating builds fights IaC
  culture; server checks add availability coupling and exclude self-hosted forges.
- **AGPL everything** — enterprises blanket-ban AGPL in CI, which lands the friction
  exactly on the adoption wedge. **Apache everything** — zero protection for the
  hosted product. The split takes both halves' strengths.
- **KZKT-org-hosted repos for email-only users** — the muddiest ownership story;
  killed with the magic link itself.
- **Keeping multiplayer alongside branching** — two answers to "what happens when two
  people edit." Figma-with-branching is the complicated hybrid; the editor's answer —
  single-player tool, forge collaboration — is one model, and it is the grammar KZKT
  already borrows everywhere else.
- **Deploy rungs 3–4** (KZKT applies with credentials; KZKT as control plane) —
  deferred indefinitely, revisit only on real user pull, and only re-argued on the
  record.

## What this does to the invariants

- **Invariant 12 completes its arc.** v1 "no design data outside the browser" →
  v2 "no Design data outside Postgres" → v3, final form: **no Design data in any KZKT
  store — git is the only durable home; KZKT holds only tokens and caches it could
  lose without losing anything.** The v3 text lands in `CLAUDE.md` when the demolition
  phases ship, not before — the invariant describes the code as it is.
- **Invariant 11's dropped hash returns by other means** — git's own content
  addressing. `canonicalDesignForm` becomes the basis of the file format, and the
  open canonicalisation question ("agreement across independent implementations")
  becomes real: the CLI and the app are the two implementations.
- **Invariants 1, 3, 4, 5 pay out.** Pure `solve()` is why CI runs offline; sparse
  params and sorted id-arrays are why git can merge designs; workload-as-input
  survives as file separation; the layout sidecar is why diffs review clean. None of
  them were designed for git — they are exactly what git-native requires.

## What happens to shipped phases

- **Phase 14** (permissions, sharing) — replaced by forge repo access. Anyone-can-
  propose via forks is the open-source contribution model for architecture.
- **Phase 16** (persisted history) — survives, translated: git log for checkpoints,
  git notes for the command log, the panel reading both.
- **Phase 17** (realtime) — deleted, except the reconnect-replay machinery, which
  becomes the webhook-driven refresh when a branch moves under an open session.

## The sequence

Provisional; each slice becomes a milestone when scoped. Every slice is
independently valuable.

1. **The format** — spec, id-keyed serialization, layout split, versioning and
   migrations, the secrets check. Nothing visible ships; everything depends on it.
2. **The move** — the four pure contexts and `shared/lib`/`shared/utils` relocate to
   `packages/kzkt/`. No behaviour changes. Scoped as part of the CLI slice and split
   out deliberately: the licence boundary is a legal question, and a directory anyone
   can point at beats a path manifest they have to be told to trust.
3. **The CLI + CI gate** — `npx kzkt check`: parse, integrity, solve, rules; exit
   codes, SARIF and GitHub annotations. The open-sourcing happens here. Standalone
   value before any App exists.
4. **Demolition I** — multiplayer, Redis, the realtime route and local server.
5. **Demolition II** — Postgres, Prisma, magic link, the permissions and history
   tables; JWT auth and the KV layer in; forge OAuth as the identity.
6. **Repo connect + drafts** — the GitHub App, the auto-provisioned draft repo,
   retarget-on-push, migration of existing designs, sync-state UI (dirty/clean,
   ahead/behind).
7. **Repo-backed editing** — branch-per-session, auto-WIP + named checkpoints,
   webhook refresh via the repurposed replay.
8. **PRs in the product** — propose-from-canvas, solve-diff + findings-delta
   comment, node-anchored comments, the conflict assistant.
9. **The GitLab adapter** — proves the port; self-hosted arrives with it.
10. **The deploy junction** — import provenance, manifest patch-out, design and
    infra in one PR, GitOps convergence. The original vision, delivered with zero
    credential custody.

## Open, deliberately

- **Drafts shape B** (KZKT-hosted bundles) — the upgrade trigger is draft latency or
  forge-pollution actually biting, not a schedule.
- ~~**The `kzkt` npm name**~~ — checked 2026-08-19, unregistered. Claimed in Phase 20.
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
