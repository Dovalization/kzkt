# CLAUDE.md

## What this is

A canvas where you assemble a system from typed blocks — app servers, caches, databases,
queues, proxies — connect them, and then **run it**. Turn traffic up and watch what
saturates, what queues, what cascades.

It is a tool for **real systems**, not interview practice. Copy, defaults and examples
should read like a tool for a team that runs something, not a study aid.

**It sizes to the accuracy of the numbers it is given.** On registry defaults it reasons —
ratios, orderings, what gives way first — and none of those need an accurate absolute. Supply
measured figures and the same arithmetic sizes: the maths runs at single-digit percent error,
and the `rule-of-thumb` defaults were always the limit. `provenance` on a node's params is how
a figure says which it rests on, so the claim is per-figure rather than a mode. `docs/reference/MODEL.md`
§10 says which figures the single-digit error holds for today, and which it does not.

_(Reversed from "a reasoning tool, not a sizing tool" on 2026-08-31 — see `ROADMAP.md`,
ADR-006, which has the evidence that it had already stopped being
true and the price of saying so.)_

**Three numbers could not carry that claim. Two are fixed and the third is unchanged**
_(Phase 46, 2026-08-31 — `docs/roadmaps/46-the-three-numbers-the-sizing-claim.md`)_.

- ~~A network hop is priced at zero.~~ `Edge.networkMs` prices it, spent INSIDE `timeoutMs`
  rather than added to it. What survives is weaker and still worth knowing: **absent means
  zero**, so a design nobody has told still models a cross-region chain as one rack. That is
  the absence of a claim rather than a wrong one, which is the right default — but it means
  "finds sync chains that can't meet a latency budget" holds only for a design that has been
  told where its services sit.
- ~~`costUnits` does not move with load.~~ It does for a fleet that declares
  `Node.autoscale`, and a fixed fleet's bill genuinely does not move with traffic — so the
  old number was right and the missing thing was the mode. Absent is still fixed.
- ~~`p50` is overstated by the M/M/1 factor.~~ **The M/M/1 factor is gone** _(2026-09-01,
  `bee2fab`)_. Congestion is Kingman on Erlang-C — `1 + waitRatio(c, ρ) × (Ca² + Cs²)/2` —
  where `c` is the parallelism every component already implied (`replicaCapacityRps ×` the mean
  service time, 20 to 587 across the registry) and `Cs²` is derived from the declared tail but
  floored at exponential unless the pair was measured. At one server it IS `1/(1−ρ)`; at the width the
  registry declares, the old factor's p99 error ran +96% to +1920% and the replacement's runs
  −2% to +40%. `docs/reference/MODEL.md` §2 is canonical for it; `docs/evidence/scope-queueing-discipline.md`
  is how it was arrived at, three rescues of the single-server reading measured away on the way.

  **What is still known to be wrong, so nobody re-derives it as news.** The factor is a mean
  ratio applied to both quantiles, and at wide parallelism that overstates the p99 by up to 26%
  at ρ ≥ 0.9 and **understates the p50 by up to 14%** — the first number in the model known to
  err in the unsafe direction. Both figures are the exact M/M/c values; an earlier simulation had
  read them as 5–24% and 2–8%. Two others stood here — the full-queue branch firing at the shed
  threshold rather than at capacity, and a write charge that reached the status and nothing
  else, so a store at 300% shed nothing — and both landed on 2026-09-01; the corpus was then
  retuned once against the settled model on 2026-09-03 (`docs/evidence/scope-corpus-retune.md`).
  `docs/reference/MODEL.md` §8 is the live list, and `docs/evidence/scope-simulation-audit.md` has each one
  reproduced with the decision it waited on; none is a change to make quietly.

The rule those three were written under is unchanged and is not conditional on them: **do
not let the UI imply more than the model says.** Overclaiming loses an engineering team
permanently the first time they check a number against reality, and that argument got
sharper when the disclaimer went, not weaker.

## Documents

| File                                                           | Authority                                                                                                                                 |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/reference/strategic-ddd.md`                              | **Canonical for structure.** Contexts, subdomains, context map, glossary.                                                                 |
| the context folders                                            | **Canonical for the schema.** Each context owns its types; there is no barrel.                                                            |
| `docs/reference/SCHEMA.md`                                     | How the schema works and why. Read before changing the types.                                                                             |
| `docs/reference/FORMAT.md`                                     | **The file format, normatively.** Public API — read before changing what a file says.                                                     |
| `docs/evidence/design-doc.md`                                  | **Superseded.** The original design doc, 30 July. Its decisions are ADRs.                                                                 |
| `docs/reference/UI.md`                                         | **Canonical for the visual language.** Art direction, surfaces, colour, motion, and the references behind them.                           |
| `docs/reference/PLACEMENT.md`                                  | **Canonical for what the board should DO when you place things.** User stories for node and edge layout; §9 is where today differs.       |
| `docs/reference/JOURNEYS.md`                                   | **Canonical for what a user must be able to do.** Three personas and their journeys, as numbered stories; §6 is where today differs.      |
| `ROADMAP.md`                                                   | **Sequencing and status.** Phases, and what is locked.                                                                                    |
| `docs/roadmaps/`                                               | One record per phase, and `interludes.md` between them. Rows below stop at Phase 52; `ROADMAP.md` indexes every record.                   |
| `docs/roadmaps/01-the-thing-runs.md`                           | Phase 1 in detail — tasks and acceptance criteria. Closed.                                                                                |
| `docs/roadmaps/02-retries.md`                                  | Phase 2 in detail — retries and the fixed point. Closed.                                                                                  |
| `docs/roadmaps/03-rules.md`                                    | Phase 3 in detail — rules, the matcher, interrogation. Closed.                                                                            |
| `docs/roadmaps/04-a-scenario-becomes-a-loadable-problem.md`    | Phase 4 in detail — a scenario as a loadable problem. Closed.                                                                             |
| `docs/roadmaps/04.5-the-submission-gate.md`                    | Phase 4.5 in detail — the submission gate and an exercise set. Closed.                                                                    |
| `docs/roadmaps/05-fallbacks.md`                                | Phase 5 in detail — fallbacks, breakers, and cost. Closed.                                                                                |
| `docs/roadmaps/06-group-authoring.md`                          | Phase 6 in detail — group authoring. Closed.                                                                                              |
| `docs/roadmaps/07-async-latency-semantics.md`                  | Phase 7 in detail — async latency semantics. Closed.                                                                                      |
| `docs/roadmaps/08-import-from-kubernetes-manifests.md`         | Phase 8 in detail — import from Kubernetes manifests. Closed.                                                                             |
| `docs/roadmaps/09-account-required.md`                         | Phase 9 in detail — account required, end of local-only mode. Closed.                                                                     |
| `docs/roadmaps/10-import-from-opentelemetry-traces.md`         | Phase 10 in detail — import from OpenTelemetry traces. Closed.                                                                            |
| `docs/roadmaps/11-a-richer-registry.md`                        | Phase 11 in detail — a richer registry, and the first free rule. Closed.                                                                  |
| `docs/roadmaps/12-apply-a-rules-fix.md`                        | Phase 12 in detail — apply a rule's fix, for the rules that can prove it. Closed.                                                         |
| `docs/roadmaps/13-closedform-capacity-fixes.md`                | Phase 13 in detail — closed-form capacity fixes, and the one rule that needs to search. Closed.                                           |
| `docs/roadmaps/14-permissioned-designs.md`                     | Phase 14 in detail — permissioned designs, and sharing to an account. Closed.                                                             |
| `docs/roadmaps/15-undo-becomes-an-inverse-command.md`          | Phase 15 in detail — undo becomes an inverse command. Closed.                                                                             |
| `docs/roadmaps/16-document-history.md`                         | Phase 16 in detail — document history: persisted, authored, revertible. Closed.                                                           |
| `docs/roadmaps/17-presence.md`                                 | Phase 17 in detail — presence, cursors, one editor per node. Closed.                                                                      |
| `docs/roadmaps/18-issues-and-timeline.md`                      | Phase 18 in detail — Issues and Timeline in a bottom panel. Closed.                                                                       |
| `docs/evidence/git-native.md`                                  | **Superseded.** The arc's discovery record, 2026-08-19. Its decisions are ADRs 005, 016, 017, 028, 031, 032, 034, 035.                    |
| `docs/evidence/browser-git.md`                                 | Git in the browser, re-examined — 2026-08-26. **Superseded**: the sha is true now.                                                        |
| `docs/evidence/real-git.md`                                    | **Spike, 2026-08-27: the sha CAN be made true.** Falsifies BROWSER-GIT's §4. Built as 39.5.                                               |
| `docs/roadmaps/19-the-file-format.md`                          | Phase 19 in detail — the file format, which is public API. Closed.                                                                        |
| `docs/roadmaps/20-multiplayer-comes-out.md`                    | Phase 20 in detail — multiplayer comes out. Closed.                                                                                       |
| `docs/roadmaps/21-the-document-forgets-the-room.md`            | Phase 21 in detail — the document forgets the room. Closed.                                                                               |
| `docs/roadmaps/22-the-engine-moves-into-a-package.md`          | Phase 22 in detail — the engine moves into a package. Closed.                                                                             |
| `docs/roadmaps/23-kzkt-check.md`                               | Phase 23 in detail — `kzkt check`, and the engine ships. Built, short of `npm publish`.                                                   |
| `docs/roadmaps/25-the-magic-link-retires.md`                   | Phase 25 in detail — the magic link retires. Closed.                                                                                      |
| `docs/roadmaps/26-a-scenario-attempt-dies-with-the-tab.md`     | Phase 26 in detail — an attempt dies with the tab, and needs an account. Closed.                                                          |
| `docs/roadmaps/27-sharing-retires.md`                          | Phase 27 in detail — sharing retires, and a design is one person's. Closed.                                                               |
| `docs/roadmaps/29-the-forge-identity.md`                       | Phase 29 in detail — the Git provider identity: tokens, scopes, refresh. Closed.                                                          |
| `docs/roadmaps/29.5-a-second-git-provider.md`                  | Phase 29.5 in detail — a second Git provider, and the flow that connects it. Closed.                                                      |
| `docs/roadmaps/30-the-provider-port.md`                        | Phase 30 in detail — the provider port, and a repo you can read. Closed.                                                                  |
| `docs/roadmaps/31-the-draft-repo.md`                           | Phase 31 in detail — the draft repo, and a design that commits itself. Closed.                                                            |
| `docs/roadmaps/31.5-one-file.md`                               | Phase 31.5 in detail — one file, and a design that is one. Closed.                                                                        |
| `docs/roadmaps/32-the-working-tree.md`                         | Phase 32 in detail — the working tree: git in the browser. Closed.                                                                        |
| `docs/roadmaps/33-the-workspace.md`                            | Phase 33 in detail — the workspace, and push. Closed.                                                                                     |
| `docs/roadmaps/34-out-of-postgres.md`                          | Phase 34 in detail — out of Postgres, as a script. Closed; its subject went at Phase 36.                                                  |
| `docs/roadmaps/35-designs-leave-the-table.md`                  | Phase 35 in detail — designs leave the table. Closed.                                                                                     |
| `docs/roadmaps/36-postgres-goes.md`                            | Phase 36 in detail — Postgres goes, and the container with it. Closed.                                                                    |
| `docs/roadmaps/37-the-git-surfaces.md`                         | Phase 37 in detail — the panel reads git. Closed; the deferred half shipped at 38.5.                                                      |
| `docs/roadmaps/38-one-address-for-a-design.md`                 | Phase 38 in detail — one address for a design. Closed; a branch, and a declined split.                                                    |
| `docs/roadmaps/38.5-one-panel-for-git.md`                      | Phase 38.5 in detail — one panel for git, then git back on the bar. Closed.                                                               |
| `docs/roadmaps/39-a-conflict-is-two-designs-you-can-run.md`    | Phase 39 in detail — a conflict is two designs you can run. Closed; reopened once, then built.                                            |
| `docs/roadmaps/39.5-git-is-real.md`                            | Phase 39.5 in detail — **git is real**: the working copy becomes a clone. Closed.                                                         |
| `docs/roadmaps/40-propose-from-the-canvas.md`                  | Phase 40 in detail — propose from the canvas, and the gate says what changed. Closed.                                                     |
| `docs/roadmaps/43-the-provider-port-grows-a-second-adapter.md` | Phase 43 in detail — the second provider adapter. Closed; sized L, built as S.                                                            |
| `docs/roadmaps/44-the-board-reads-at-every-distance.md`        | Phase 44 in detail — zoom tiers, wider starters, and a chip built then dropped. Closed.                                                   |
| `docs/roadmaps/45-an-edge-you-can-aim.md`                      | Phase 45 in detail — an edge you can aim, and three rules that had to go. Closed.                                                         |
| `docs/roadmaps/46-the-three-numbers-the-sizing-claim.md`       | Phase 46 in detail — the three numbers the sizing claim was sequenced behind. Closed.                                                     |
| `docs/roadmaps/47-a-palette-you-summon.md`                     | Phase 47 in detail — the component palette, and a component's summary. Closed.                                                            |
| `docs/roadmaps/48-one-extent.md`                               | Phase 48 in detail — one extent, and the repairs that follow. Closed.                                                                     |
| `docs/roadmaps/49-a-card-you-cannot-drop-on-another.md`        | Phase 49 in detail — a card you cannot drop on another. Closed.                                                                           |
| `docs/roadmaps/50-the-face.md`                                 | Phase 50 in detail — the crest, the title strip, and the status in words. Closed; the per-kind figure table split out.                    |
| `docs/roadmaps/51-an-edge-that-stays-where-you-put-it.md`      | Phase 51 in detail — the edge default is fixed, and a selected edge says which ends are. Closed.                                          |
| `docs/roadmaps/52-yours-or-the-boards.md`                      | Phase 52 in detail — an end is yours or the board's, and a bend stays until you straighten it. Closed.                                    |
| `docs/reference/MODEL.md`                                      | **Canonical for what the solver models, and why.** Every choice, its reason, its limits. Read before touching the solver.                 |
| `docs/evidence/`                                               | Working notes — evidence, and the measurements that changed a plan. Not decisions. Its README indexes all 37, and says what came of each. |
| `packages/kzkt/registry/`                                      | Real files that parse. Keep them valid — they're the test corpus.                                                                         |
| `code-style.md`                                                | TypeScript, React and Next conventions. Binding, not aspirational.                                                                        |
| `docs/reference/pixi-notes.md`                                 | Pixi v8 traps found here. Not an API reference — use `context7`.                                                                          |
| `docs/reference/DOCS.md`                                       | **Canonical for how to write and keep a doc.** The header of each kind, superseded text, numbers, names, and the language.                |

**`docs/adr/` records decisions and the reasoning behind them**, including what was
considered and rejected. If something looks arbitrary, the rationale is in there — check
before changing it. Don't relitigate a settled decision without saying so explicitly, and
when you do, supersede the record rather than editing it into agreement.

## Invariants

These are cheap to honour now and expensive to retrofit. Violating one is not a style
disagreement, it's rework.

1. **`solve()` is pure.** Same input, same output. No clock, no ambient state, no
   unseeded RNG. Run history, diff and the solve cache all depend on this.
2. **Load propagates as a per-request-class vector**, never a scalar — from the very
   first commit. Scalar→vector is the one retrofit that touches every line of
   the solver.
3. **Design params are sparse.** Only what the user touched. Never write a resolved
   default into a design.
4. **Workload is not part of the Design.** It's a pinned input to `solve()`.
5. **Layout is a sidecar.** Deleting `design.layout` entirely must leave a valid,
   simulable design. No renderer state in the semantic model — no sprite coords, no
   pixel offsets, no z-order.

   Paint order is the case worth naming, because it looks like a violation and is not.
   `LayoutHint.layer` says which node draws in front, and it lives in the sidecar
   beside `x` and `y`: drop `layout` and every node falls to layer zero, which is a
   valid design that paints in document order. What the invariant forbids is z-order
   in the SEMANTIC model — and the tempting version of that, reordering `design.nodes`,
   is also the broken one: `toCanonicalDesignForm` sorts arrays of id-bearing elements,
   so a pure reorder produces an identical form and the diff would report no change to
   a document that had changed. `buildPlacedNodes` is the one place a layer becomes an
   order, which is what stops the painter and the picker disagreeing.
   `docs/roadmaps/17-presence.md`

6. **Every design is always simulable.** No required fields, no validation gates, no
   "configure this node before continuing." Incompleteness lowers confidence, never
   availability.
7. **`accepts` ranks, never forbids.** It sorts the insertion menu. It must not block a
   connection. Questionable topologies get a Rule finding, not a hard stop.
8. **All mutations are serialisable `Command`s.** Undo, diff and run history are one
   mechanism. An ad-hoc inverse-operation stack gets you undo and then two rewrites.
9. **Component behaviour is archetype-driven.** Contributors set numbers; they never
   write behaviour. Adding an eighth archetype is an engine change and should be rare.
10. **Text params never reach the solver.** They're for the language layer. Keeping that
    boundary sharp is what stops LLM plausibility leaking into the numbers.
11. ~~The content hash covers the canonical semantic form, `layout` excluded.~~
    **The hash is dropped; the canonical form stays.** _(DECIDED 2026-08-11.)_
    `toCanonicalDesignForm` survives and is what the diff's `differs` and the solve
    cache key always actually used. The SHA-256 over it, the `content_hash`
    column and the six-character badge in the design list are gone: auditing
    them during Phase 15 found the badge was the only live consumer, the hash
    `saveDesign` returned was never read, and `ShareBundle.contentHash` was
    declared and never verified. `updatedAt` covers what the badge showed, since
    autosave only writes when the document actually changed.

    The half worth keeping is unchanged and still binding: **`layout` stays out
    of the canonical form**, so moving a node must not change what a design
    compares as. Arrays of id-bearing elements are sorted there too, added when
    Phase 15's `removeNode` inverse began re-adding nodes by appending.

12. **No Design data on a KZKT server, and a design in this browser needs no account.**
    `proxy.ts` gates every route except the exact shapes in `src/proxy-exemptions.ts`, rather
    than merely enabling auth-dependent features when configured. _(DECIDED 2026-08-07,
    reversing "the tool works signed out and offline" — see `ROADMAP.md`, "Reopened
    once, on the record". Narrowed by ADR-042 on 2026-12-07, then by ADR-046 on 2026-12-10.
    ADR-047 dropped the account half on 2026-12-11 and kept the server half.)_

    **Two homes in this browser, and neither needs an account.** ADR-047 supersedes ADR-003
    and ADR-046. "Shared in this browser", at `/designs/local/public/<design>`, is open to
    anybody on the browser profile: a visitor's designs and every scenario attempt go there.
    "My local designs", at `/designs/local/<login>/<design>`, opens only for its signed-in
    account, and its files are encrypted at rest with a key that only a signed-in session gets.
    That protects them from a reader of the profile who is signed out, not from one who has
    the session. The scene decides what is kept, never an `isSignedIn` flag. Phase 72 builds
    it and removes the tab store of Phases 70 and 71.

    **v3, landed with Phase 36 (2026-08-26), and the arc is complete.** v1 was "no
    design data outside the browser", v2 "no Design data outside Postgres", and this
    is the text `docs/evidence/git-native.md` reserved for the phase that removed the last
    database:

    > **No Design data on a KZKT server.** A design's durable home is its repository.
    > A design with NO remote is durable in the browser and nowhere else, for a
    > signed-in user — and the account requirement is untouched, which is the half of
    > invariant 12 that never moved.

    ADR-047 moved that half on 2026-12-11: no account is needed to keep a design in this
    browser. The server half holds for storage. A design with a remote still passes through
    the git proxy in transit, and ADR-047 says so.

    It is a statement rather than the first draft's "no Design data in any KZKT
    store", which was about our servers and accidentally silent about the browser —
    a silence that would have permitted durable local designs by omission, which is
    the wrong way to decide something v2 removed on purpose.

    **What the interim clause said, and what survives it.** Between Phases 31 and 36
    a design had exactly one home at a time — Postgres until it was migrated, a git
    repository afterwards, never both — because mirroring across the two is the
    hybrid `docs/evidence/git-native.md` rejected, "the mirror keeps two sources of truth,
    which is the sync-bug factory the substrate avoids." Postgres is gone, so the
    choice is gone with it. **The half that outlives it is that a working copy and
    its remote are ONE home, not two.** A design normally exists both in this
    browser and at a remote it was pushed to, which looks like two stores and is
    not: a clone and its origin are one repository in two places, and reconciling
    them is not a sync process somebody has to write, it is what git is. The test is
    whether anything other than git has to keep them in step.

    **IndexedDB is back, and it does not reverse anything**, because the invariant
    was never about IndexedDB. `src/workspace/storage/filesystem.ts` is a POSIX
    filesystem over it, and a design in a workspace is durable there with no row
    anywhere — and its own test is the one at the bottom of this entry. What Phase 9
    removed was the signed-out canvas; banning browser storage was the mechanism, not the
    point, and ADR-047 brought the canvas back under the same test.

    One thing that does NOT license. A workspace
    is durable in ONE browser — no sync, no sharing, no recovery from a cleared
    profile — so `requestPersistentStorage` returns a refusal rather than swallowing
    it, and the UI has to say so rather than let somebody discover it.

    The rule is narrower than "no browser storage" — it's **no Design data is durable
    outside the home the design declares.** Ephemeral, single-flow storage that never
    outlives one action is not what this bans either.

    **Nothing claims that exception any more, and both claimants went the same way.**
    The import flow's sessionStorage handoff was read this way and then turned out
    not to need it at all: with both ends behind a session, `/designs/import` hands its
    design straight to the repository and the relay was deleted. This text then named
    a pending-attempt module as "the shape that survives", bridging an attempt across
    the OAuth round trip — and Phase 26 had already deleted it, in the commit called
    _an attempt dies with the tab_. A scenario attempt is a file in a store of its own
    now, with no commits, branches or remote (`src/scenario/storage/attempt.ts`). `sessionStorage` came back at
    Phase 70 for a visitor's work (ADR-046), under the test below rather than as an
    exception to it, and went again at Phase 72 (ADR-047).

    The carve-out stays written down because the TEST is what matters, not its
    examples — and non-Design UI state still uses it freely: which panel is open, the
    grid step, theme. The test: does this storage keep Design data anywhere other than
    this browser or the remote that the design names? If yes, it's the kind that's gone.
    If no, it was never the problem. _(Until ADR-047 the test asked whether storage kept
    work after the tab closed with no account, and until ADR-046 whether it kept work across
    a reload.)_

    **The closest calls are `workspace/storage/last-branch.ts` and `recent.ts`**, which survives a
    reload on purpose and is worth naming because it looks like the banned kind. It is
    a POINTER: a branch name in `localStorage`, where the branch and everything in it
    live in the repository, so clearing it loses a convenience and nothing else. It
    passes the test for the ordinary reason — every route is gated, and a branch name
    on its own draws nothing.

    What it does NOT do is decide what an address means: `?branch=` omitted is the
    default branch for everybody, and the memory rides on the LINKS into a design
    instead. That distinction is the load-bearing half — a remembered value that
    changed how a URL READS would make one address open two different designs.
    `recent.ts` is the same shape and passes for the same reason: a repository id
    and a design name, ordered, where both live in the working copy. Clearing it
    loses an ORDERING — every repository is still on the page below, under the
    name it always had. It is also read against the workspace rather than
    trusted: a repository named in the history that is no longer on disk simply
    does not render, so the store cannot outlive what it points at.
    `docs/roadmaps/38-one-address-for-a-design.md`

## Stack

- TypeScript, **Next.js 16** (App Router, Turbopack)
- **PixiJS v8** for the canvas, **React 19** for the frame (inspector, panels, findings)
- **Auth.js v5 with GitHub, and no database at all.** Sessions are JWT, so the session is
  built from the token rather than from a row, and the token is seeded from the provider's
  profile — which is why removing Prisma at Phase 36 cost nothing on the identity side.
  `session.user.id` is the **Git provider's account id**, not a uuid this app minted, and
  both browser stores are named after it.

  Three things that were true here until Phase 36 and are worth knowing went deliberately.
  `allowDangerousEmailAccountLinking` configured linking between an account table's rows and
  there is no table, so it went with the adapter. `VerificationToken` stayed in the schema
  purely because `PrismaAdapter` referenced it, and went with the schema. And the magic link
  over Resend was the second way in, retired at Phase 25 because every phase after it
  assumes a Git provider identity — `DEV_SIGN_IN` replaced its one useful side effect, two
  sessions without two GitHub accounts, and needs no database either.

- **Git in the browser is `isomorphic-git` over `@isomorphic-git/lightning-fs`**, both MIT.
  LightningFS is a POSIX-shaped filesystem over IndexedDB, which is what makes the
  repository real rather than a metaphor — objects, refs and an index, written the way they
  would be on any disk. `isomorphic-git` is lazily imported; it is the largest thing in the
  client bundle and nothing on the board's path needs it. Tests get a real IndexedDB from
  `fake-indexeddb`, which is not optional: `new FS(name)` opens the database in its
  CONSTRUCTOR, so it has to exist before the module under test is evaluated.
  **`client-only` marks the browser side** the way `server-only` marks the other, and for
  the same reason — importing IndexedDB from a Server Component should be a build error
  rather than a crash at request time. `docs/roadmaps/32-the-working-tree.md`

  **Two of its traps have cost real time here.**
  `statusMatrix` reads a file's oid out of the index whenever stats match, comparing mtime at
  SECOND granularity with none of git's "racily clean" re-check — so two writes in one second
  with same-LENGTH contents are invisible, which `replicas: 2` becoming `3` is exactly.
  Nothing asks git what changed; `changes` hashes both sides. And **`setConfig` silently
  discards a write whose variable name contains a digit** (`/^[A-Za-z][A-Za-z-]*$/`, where
  real git allows `[A-Za-z][A-Za-z0-9-]*`), so anything keyed by a branch name belongs in a
  ref rather than in config — ref names take the characters branch names do, and `writeRef`
  will hold an oid the repository does not have. `docs/roadmaps/33-the-workspace.md`

  **It also needs a `Buffer`, which only Next supplies.** The client build polyfills one, so
  the app has always worked; Storybook's Vite does not, and the failure is silent — the
  working copy throws on its first write and the binding reports it the way it reports a full
  disk. `buffer` is a devDependency and `.storybook/preview.tsx` assigns the global, the same
  shape `stubs/server-only.ts` exists for.

- **There is no backing service.** `pnpm install && pnpm dev` is the whole of setup —
  Phase 36 removed the Postgres in Docker, its three databases, the migration step and the
  four Prisma packages, and nothing replaced them. A design is a file in a git repository,
  and the one in this browser is IndexedDB, which needs nothing installed. `compose.yaml`
  and `pnpm dev:up` are **deleted rather than kept as a convenience**: a container nothing
  reads is a thing a new contributor starts, waits for, and learns nothing from. A Redis sat
  beside the Postgres for Phase 17's room state, outlived its reader by sixteen phases, and
  went at the same time
- **Tailwind v4** (CSS-first, no config file) and shadcn `base-nova` for the frame — the
  inspector, the panels, the findings list, the header. `globals.css` is the whole
  palette and **a token that is another token's value is written as one**: there is one
  red (`--destructive`, which `--status-saturated` reads), one amber, one dim grey, one
  bright canvas cyan. `src/shared/lib/colours.ts` maps a MEANING to a token and
  `TEXT_TONE`/`BACKGROUND_TONE`/`BORDER_TONE`/`RING_TONE` map a token to the class that
  paints it — plain `Record<Tone, string>`, so a token added to `Tone` fails to compile
  until all four paint it. `cva` is for variant components (`ui/button.tsx`,
  `ui/badge.tsx`), not for a one-axis lookup. **Not over the canvas.** An HTML
  overlay of per-node controls was built and removed: anything anchored to a world
  position has to re-render on every camera change, so panning re-rendered N React
  subtrees per `pointermove` while the board itself was only redrawing a dirty set. A
  control on a node is drawn in Pixi and hit-tested in world space like everything else.
  `lucide-react` icon _paths_ are still worth taking — see `type-icons.ts` — just
  rasterised into the design rather than mounted as DOM.

  **One exception, and the test it has to pass.** A hover panel naming a Pixi-drawn mark is
  HTML over the canvas — `status-badge-tooltip.tsx` for a node's status badge,
  `edge-panel-overlay.tsx` for a hovered edge. They qualify because they
  break none of the three things that killed the overlay: each is **one** element rather
  than N, anchored to a **screen** point captured on hover rather than to a world position,
  and it exists only while hovering — which is never while the camera moves, since
  `viewport-controls` clears hover the moment a gesture starts. `isSameHovered` also excludes
  the pointer position, so the state driving it changes once per mark entered rather than
  at pointer rate. Anything anchored to a node fails that test; a transient panel at the
  pointer passes it.

  The shape is **`canvas/hover-panel.tsx`** now rather than a rule to re-follow. It was
  four copies of one class string that had already drifted to two widths, and
  `legend-popover` carried a comment about a fourth writing its own while being that
  fourth. `MarkTooltip` is the shadcn `Tooltip` with a **virtual anchor** —
  `Positioner.anchor` takes anything with a `getBoundingClientRect`, which is how a
  Pixi-drawn mark gets a DOM-positioned popup — and `HoverPanel` is the surface for the
  one case with a real DOM trigger. The rect is still measured in
  `board/interaction/hover-target.ts`, never in the component: a component holding a projector
  re-renders on every pan, which is the cost that killed the overlay in the first place.
  **A fifth reuses the shell** — the test above is still the rule for whether it may exist
  at all

- YAML for component/rule/scenario files, compiled to a typed module at build time by
  `scripts/build-registry.ts`
- Dark spatial vector aesthetic — grid background, flat group panels, a frame that
  collapses to a contextual bar. Not isometric, not pixel art. _("Tilted group planes" was
  the phrase here through the pitched-camera era; the square-on reversal below makes a
  tilted floor plane inexpressible, so groups are scoped as a flat treatment — see
  `docs/roadmaps/06-group-authoring.md`.)_
- **Square-on camera. Pan and zoom, never rotate or tilt.** _(DECIDED 2026-08-03,
  reversing the pitched camera — see ADR-002.)_ The
  board plane is z = 0, viewed along the axis perpendicular to it, so scale is uniform and
  the grid does not converge. `Camera` is `{ focusX, focusY, zoom }`; pitch and yaw are
  gone rather than pinned, because a field nobody can change is state that misleads.
  All of it still goes through `src/board/projection.ts`, which is dependency-free with
  an exact closed-form inverse. That inverse is what makes world-space picking possible:
  unproject the pointer into world space and intersect there, never project N candidates
  into screen space.

  Two consequences to keep in mind before proposing board work. **Extruded faces are not
  expressible** — from directly above there is no side to see, and `height` survives only
  as a scale change. And **depth carries no information**: every ground point shares one
  depth, so overlap resolves by draw order rather than by distance, and no visual channel
  can be keyed on depth. That last one bit twice — `picking.ts` had
  to change its tie-break to prefer the later node, and the grid's depth fade silently
  became a function returning its own `bright` argument. The grid fades on **distance from
  the camera focus** now, and its minor lines fade by **screen spacing** rather than by
  anything spatial; `render/board-layer.ts` has the reasoning. Reach for one of those two
  before inventing a third — a new cue keyed on depth cannot work.

**Rendering has two modes.** Dirty-set, render-on-demand while editing (ticker stopped);
live ticker while simulating. Get this in early — retrofitting it is unpleasant.

**The solve runs in a Web Worker, and the last answer is held.** `solve()` is pure, so
`components/canvas/solve.worker.ts` is one line: `postMessage(answer(request))`, the same function
against the same bundled registry, a thread away — never a server, which invariant 12 and the "Do
not" list forbid. `solve-protocol.ts` is what crosses the boundary: two kinds of question, the live
answer the board draws and one rung of the ladder headroom asks for. **The ladder is a plan, not
one request** (ADR-045, reversing "the ladder as ONE request" on 2026-12-08): `planLadder` gives
the next batch of independent solves or the reading, `readLadder` follows it on one thread, and
`use-ladder-pool.ts` follows it on `min(4, cores − 2)` workers that each reply with a rung's
summary. One plan, so the two cannot read the ladder differently; a generation per ladder, so an
edit drops the old queue and ignores its late replies. `use-solve-worker.ts` is the live answer's
protocol — a sequence id per request, a reply to a superseded request dropped, at most one
question queued while one is in flight, and the last answer held until the next lands — on a
worker of its own, deliberately, so a ladder never sits in front of the live answer. `solution-provider.tsx` computes its first answer inline, so `solution`
is defined from the first render and hydration matches, and `useSolveInput()` is the SOLVED input:
what is on screen, which is what headroom ladders, so an edit reaches headroom one live reply
later. Where there is no `Worker` — the server, jsdom — `isInline` is true from the first render
and the memo is the whole story, which is why no component test changed. A worker that fails to
load falls back to inline AND says so in the console, because the alternative is a board frozen on
its first answer with nothing to read. The measurement it rests on: the main thread's share of a
round trip is 1.5ms at 251 nodes against an 11–25ms solve. `docs/evidence/scope-solver-performance.md`

## Layout

**Bounded contexts, one folder each.** `docs/reference/strategic-ddd.md` names them, classifies the
subdomains and draws the context map; this is the shape on disk. There is no `server/`
folder: Next _is_ the server, and `import "server-only"` marks that boundary better than a
directory name.

**Two trees: the engine the CLI ships, and the app.** Every file is Apache-2.0 (ADR-041,
which superseded ADR-016's Apache/AGPL split on 2026-12-07). The package no longer marks a
licence; it holds what must run with no app. The app depends on the package; nothing goes
the other way, and the ESLint fence proves it.

```
packages/kzkt/                                     ← the engine, imported as `kzkt/…`
  registry/      components/ rules/ scenarios/ — *.yaml, compiled at build time
  src/
    simulation/  solver/ rules/ workload output solve-diff critical-path
    design/      the document — commands, diff, integrity, canonical form, history, format
    scenario/    scenario objective submission verdict findings-gate
    registry/    ComponentDefinition, Rule + loader yaml validate generated
    cli/         main check diff explain config — the ONE place allowed to touch a disk
    primitives.ts  the shared kernel — Unit, NodeStatus, NumericValue, SchemaFileBase

src/                                               ← the app
  app/           routes, layouts, server actions   ← global CSS lives here, only here
                 scenes.ts    every route in one place — sceneHref
  components/    ALL React, by feature             ← ui/ canvas/ scenarios/ designs/ auth/ git-provider/ workspace/
  board/         projection camera picking layout *-geometry node-* edge-*
                 interaction/ and store.ts         ← impure: DOM, zustand — two seams
  design/        store.ts reconcile.ts design-name ← store.ts impure: zustand — the document's client state
  simulation/    cache.ts                          ← impure: memoises solves
  git-provider/  the port — identity config port repository rate-limit git-proxy propose
                 install provenance template design-path commit-message
                 design-scan  what a repository's files say — pure, no credential
                 storage/     github/ gitlab/ credential-exchange connect-state
                              connections connection-repositories git-provider-port
                                                     ← impure: fetch, next/headers
                 ONE port method: listRepositories. See below.
  workspace/     git in the browser — repository workspace status
                 storage/     filesystem working-tree history refs remote
                              workspace bundle design-without-remote last-branch
                              recent new-design sign-out
                              encrypted-backend encryption-migration workspace-key
                                                     ← impure: IndexedDB. client-only
                              one module per git noun — see below
  render/        Pixi — draws a resolved BoardViewState and nothing else
  scenario/      storage/     attempt autosave      ← impure: IndexedDB. client-only
  shared/  lib/    the frame's vocabulary — colours, format, initials, component-icons
           utils/  liftable anywhere — result, cn
           infra/  talks to the outside — env, auth
  stories/       Storybook — design-system/ ui/ canvas/ app/, plus two helpers
  proxy.ts       Next 16 middleware
.storybook/      main.ts preview.tsx stubs/ — see below
```

**`GitProviderPort` has one method, and both providers implement it.** It had eight, and seven were git operations wearing a provider's clothes —
`readFile`, `readHead`, `listTree`, `listBranches`, `createBranch`, `deleteBranch`,
`writeCommit`. Phase 39.5 made the working copy a real clone, so every one of them became
something git already does, over a protocol that is identical on GitHub and GitLab. What
survives is `listRepositories`: which repositories an installation grants is not a git
concept, and no amount of cloning will answer it.

The test for anything proposed on the port is that question — **can git answer it?** If
yes it belongs in `workspace/storage/remote.ts`, and putting it here would mean writing it
twice, once per provider. `docs/roadmaps/39.5-git-is-real.md`

**`workspace/storage/` is one module per git noun**, and it earned that at Phase 39.5
rather than being designed. Before it, the split was by MECHANISM — `working-copy.ts`,
`push.ts`, `publish.ts` — which was honest while a push genuinely was its own subsystem:
commits replayed one REST write at a time, minting shas the browser could not predict.
Once the working copy became a clone and a push became a packfile, those three names
described a substrate that no longer existed, and a `push.ts` that could not push is the
same failure mode as an ESLint glob matching nothing. The nouns now are the working
tree, the history, the refs, the remote, and the repositories themselves:

| Module            | Subject                                                              |
| ----------------- | -------------------------------------------------------------------- |
| `filesystem.ts`   | the disk — LightningFS over IndexedDB                                |
| `working-tree.ts` | files                                                                |
| `history.ts`      | commits                                                              |
| `refs.ts`         | branches, tracking refs, and how far a branch has drifted            |
| `remote.ts`       | the origin: who it is, and every operation that reaches it           |
| `workspace.ts`    | the repositories in a workspace — opened, listed, published, removed |

The folder also holds modules that are not git nouns: the pointers `last-branch.ts` and
`recent.ts`, `bundle.ts`, `design-without-remote.ts`, `new-design.ts`, `sign-out.ts`, and the
encryption at rest in `encrypted-backend.ts`, `encryption-migration.ts` and `workspace-key.ts`.

**`remote.ts` is the only module in this context that reaches a Git remote**, which is what
lets every other one be a local-disk operation and what lets a test stub exactly one
thing. The one other request is `workspace-key.ts`, which asks this app's own server for the
key that encrypts a store. Keeping it that way is the rule; `publishTo` lives in `workspace.ts` rather than
beside `pushBranch` because it needs `removeRepository`, and the other direction needs
`readOrigin` — putting it in `remote.ts` makes the two import each other.

`board/` looks like it belongs in the package and does not: it is pure and fenced, but it
is canvas geometry, and a CLI has no camera.

**`src/stories/` is the visual reference, and it mounts the real app.**
`canvas/harness.tsx` wraps a story in `CanvasProviders` over a scene seeded from
the registry corpus, so an inspector story runs an actual `solve()` rather than
a fixture — the same argument `canvas-providers.tsx` makes for the tests. The
scene is always `checkout.fan-out`: it retries a call with no timeout, which
makes it the one starter that fires a rule with nothing broken by hand.

`.storybook/stubs/` holds the two modules that cannot exist in a browser —
`server-only` and `@/shared/infra/auth`. A canvas component reaches
`CanvasProviders`, that nest imports the Server Actions it persists through, and
the whole server half of the app arrives behind an import no story calls. The
LEAVES are stubbed rather than the six Server Actions above them, so a new
action needs no new stub.

There were three, and the third taught the shape: `@/shared/infra/prisma` was
stubbed because `@prisma/adapter-pg` read `Buffer` at module scope — a
`ReferenceError` before React mounted, so the story showed a spinner forever with
the failure only in the console. Phase 36 deleted the module and the stub went
with it, but the same trap is live one layer down: `isomorphic-git` needs a
`Buffer` too, which is what `preview.tsx` assigns.

**Every story also runs as a test.** `vitest --project stories` renders all of
them in headless Chromium and turns each `play` function into assertions. It is
allow-listed out of `pnpm test` because that script runs with nothing but Node
and this one needs a Playwright browser on disk — a test that silently skips is
worse than one that is honestly absent. It is the only one left; `db` was the
other and went with the database at Phase 36. Axe runs with it at `test: "error"`,
so a violation fails the suite — it started at `"todo"` and was tightened once the
backlog it found was cleared (`ROADMAP.md`). It runs before each push, in
`.husky/pre-push` after the whole `pnpm test`, and not in CI: on the 2-vCPU runner the browser lost its
connection to the suite's server partway through (ADR-043).
`.github/workflows/check.yml` runs `pnpm check`.

**Every journey also runs as a test.** `pnpm test:journeys` runs Playwright
(`playwright.config.ts`) against the dev server, signed in with the developer
sign-in, so it needs `DEV_SIGN_IN=1` and is in neither `pnpm test` nor CI.
`tests/journeys/` holds a spec per journey of `docs/reference/JOURNEYS.md` and a
test per story that a browser can check. There are no `test.fail` markers: §6 of
`JOURNEYS.md` is the only record of a story that fails today.

**Every suite owns its data.** Designs live only in the browser, so a spec seeds
what it needs in `beforeAll` or `beforeEach`, from a committed design file
through the real import form or from New design, and empties the workspace in
`afterAll` or `afterEach`. `emptyWorkspace` deletes every database and stored
preference and then checks; `expectEmptyWorkspace` fails a test that finds data
it did not make. Tests that share a seeded design share one page and run in order
in one worker. The saved sign-in is cookies only. The board is Pixi, so a test
selects a node or an edge through the dev build's stores on `window`
(`tests/journeys/board.ts`), never by pixels.

**Performance is measured two ways, and the split is the point.** `pnpm bench`
(`vitest bench --project bench`, which is tinybench and ships with vitest, so the
standard costs no dependency) times `tests/bench/**/*.bench.ts` and **reports** —
hz, mean, p99, and a relative-margin-of-error per case. Nothing there asserts,
because a duration depends on the machine and on what else it is doing, and a
number like that fails a pull request for reasons unrelated to the pull request.
It is allow-listed out of `pnpm test` for that reason rather than the story
suite's.

What guards a regression instead is `tests/solver-scaling.test.ts`, which asserts
a **shape**: two sizes timed back to back in one process, and a bound on the
RATIO. It exists to catch one thing — a walk going quadratic, which is what an
accidental scan inside the per-node loop would do — and its bound is deliberately
loose, because a tight bound on a timing test is how a suite starts flaking.

`tests/bench/designs.ts` generates the fixtures both use. The corpus is the right
fixture for anything about MEANING and the wrong one for scale: its largest
starter is nine nodes, and a generated tree makes size the only variable.

When a benchmark moves and nobody knows why, the drill-down is
`node --cpu-prof --import tsx <script>` — it attributes self-time per function,
which is how the solver's hot path was found to have no hotspot at all: the cost
is spread across `node.ts` and `walk.ts` roughly evenly. **What a profile does
not show is redundancy**, and there was a quarter of the solve's worth — the
walk re-derived a node's request-class-independent terms once per request class, found by
reading the loop rather than the profile. And a profile is of the DESIGN it ran
on: that one had no retries, and a design with them costs five times per round
in a mixture inversion the bench never timed until it gained `retriedTree`.
`docs/evidence/scope-solver-performance.md` records both passes, including the
two optimisations that were tried and measured as not worth it, and the two
number moves it made — twelve bisection halvings that resolved below the CDF
they were searching, then a Newton search that lands where thirty-two of them
did at under half the cost, then a start for that search inside the mixture's
heaviest lobe — with the bound on each.

**A story does not get the typefaces for free.** `next/font` mints a hashed
family name and `layout.tsx` puts it on `<html>`; Storybook renders no layout.
`preview.tsx` puts `fontVariables` on the document root — and it has to be the
ROOT, because a custom property is substituted where it is DECLARED, so
`:root`'s `--font-mono` resolves without a variable set on a descendant,
becomes guaranteed-invalid, and the system tail never gets its turn either.

**Every context is pure except at four named seams.** `storage/`, `interaction/`,
`store.ts` and `cache.ts` — plus `shared/infra`, `render/` and the App frame (`components/`
and `app/`), which are impure whole. The App frame has no fence: it is React, and nothing
outside the app imports it.
There is no top-level `src/storage/` any more: a `storage/` is a folder INSIDE the context
that owns it, which `src/*/storage/**` is the glob for. It was app-side whole from Phase 22
because it spoke Prisma and an engine depending on the app's database singleton is a
subdirectory rather than a package; the database is gone and the argument transferred
intact — `git-provider/storage/` speaks `fetch` and `next/headers`, `workspace/storage/`
and `scenario/storage/` speak IndexedDB, and none of those belongs in something a CLI
imports. The fence in `eslint.config.ts` marks the impure side by exclusion rather than marking the pure
side, for two reasons: the pure side is the overwhelming majority, and this way it **fails
closed** — a new file dropped in a context is fenced by default and has to earn its way
out, where a `domain/` folder would leave anything outside it silently unguarded.

It forbids **packages as well as folders**. A context may not reach `react`, `pixi.js`,
`zustand` or `node:*`; `zod` is the one exception, because the schema is
Zod. That half was missing for three phases and nothing had tested it — see `docs/roadmaps/interludes.md`.
`idb-keyval` was on the list until Phase 9 took IndexedDB out; a fence naming a package
nothing can install is a rule that reads as enforced and is not.

**`render/` has a fence of its own.** It takes a fully-resolved `BoardViewState`: no store,
no solve, no registry load, no second opinion about anything decided upstream. That was a
convention held by comments until the contexts made it a rule.

Do not "temporarily" disable these. A document that reaches its renderer cannot be mutated
headlessly or tested without Pixi, and the fence is the only thing that stops that.

Two boundaries ESLint structurally cannot see live in `scripts/check-code-style.ts`
instead, because they depend on file _content_ rather than paths: a server component
importing `@/render` (BD001), and a server-only module missing its marker (BD002). Two more
rules guard the guards: the allow-lists name files that exist (BD003), and only `env.ts`
reads `process.env` (BD004).

**When a glob's subject stops existing, delete the rule.** `engine/**` and `store/**` were
removed the moment their folders were, rather than left as reassurance — a glob that
matches nothing enforces nothing, silently.

## Conventions

- **Comments are for what the code cannot say** — a library bug, a constraint invisible from
  here, a workaround, a lint exception. Nothing else, and refactor before reaching for one.
  **Decisions go in the docs**, not beside the code: a decision written twice drifts, and the
  copy in the source is the one that rots. `code-style.md`, "Prefer Self-Documenting Code",
  has the audit that settled this
- **`GitProvider`, never a bare `provider`.** GitHub and GitLab are `gitProvider` in code
  and "Git provider" in prose; Auth.js's own notion — GitHub, the OIDC issuer, the developer
  bypass — is `authProviderId`. The two overlap on GitHub and nowhere else, and a bare
  `provider` variable is the ambiguity this spelling exists to remove. "Forge" was the word
  until 2026-08-20 and is retired; milestone docs written before then keep it, deliberately,
  because they are the record. `docs/evidence/git-native.md`
- **The person at the board is the user, never the reader.** In `FORMAT.md` a reader is a
  program that parses a design file, and the two senses met in §6.1, where "the reader chose
  the port" meant a person. The person who decides what the product does is the product owner,
  not "the user". Both words changed on 2026-09-11. Records written before then keep the old
  words, because they are the record.
- Hit-testing in world space, not through Pixi's event tree
- Before touching the renderer, read `docs/reference/pixi-notes.md` — v8 traps that cost real time
  here and are in no documentation. Use `context7` for Pixi API questions; that file
  deliberately does not duplicate the API surface
- No `any` in any context — `board/ shared/` and everything in the package.
  `strict: true`, plus `noUncheckedIndexedAccess` and
  `exactOptionalPropertyTypes` — stricter than Next's template, deliberately
- Zod is canonical for anything parsed from outside the process — registry YAML,
  IndexedDB, share links, **Server Action inputs and database rows**. Below
  `simulation/output.ts` nothing is ever parsed, so those stay
  plain interfaces: they erase at build time, keeping the solver free of a runtime
  import. Schema and inferred type share a name (`const ComponentDefinition` /
  `type ComponentDefinition`); no `Schema` suffix
- **A client is not a trust boundary.** Every Server Action re-parses what it was handed,
  and reads the account from its own session: it acts only on what that session holds
- Anything owned by another user returns 404, never 403. A 403 confirms the row exists
- A rule the shape cannot express belongs on the schema as a check, not in a test. It
  then fails at load, where a contributor sees it, rather than only in CI
- The solver emits a `Derivation` per node from the start — equation, named terms,
  contributing edges. Not just the final number. Retrofitting means re-running
  instrumented, by which point derivation and computation have drifted apart
- Prefer editing `packages/kzkt/registry/` over inventing new fixtures; it's the corpus, and
  `tests/registry-corpus.test.ts` guards it. The one exception is deliberately
  malformed files, which live in `tests/fixtures/broken/` — a corpus that fails to
  load is not a corpus. Note the `examples/` folder the design docs
  refer to was not part of the handoff — the three seed components were authored fresh
- Component summaries use the `caveats` field honestly. "A cache does NOT help writes"
  teaches more per word than three paragraphs of definition

## Do not

- Do not add a "configure before you can run" step anywhere
- Do not put node properties in a modal. Sidebar, selection-driven, nodes _and_ edges.
  Nor behind a per-node disclosure: the face is 192×192 and carries its own figures —
  a meter, then four rows: the replicas and up to three figures, with the status in words
  on the row of the figure it concerns — with no click to reveal them. A popover and a
  toggling card were both built and both removed; `node-geometry.ts` records why
- Do not build a discrete-event simulation as the solver. Closed-form propagation plus a fixed
  point. The event simulation in `tests/event-simulation/` is one, and it is a test instrument:
  it measures the solver's error and never answers for it (ADR-010,
  `docs/roadmaps/57.5-a-figure-you-can-check.md`)
- **Do not remove the only thing that can contradict a visual channel.** The traffic
  animation ran BACKWARDS — target to source — for 698 commits, from `f22b073` on
  2026-07-31 until Phase 45. It survived because the one mark that states an edge's
  direction independently, the arrowhead, was drawn at the port anchor with `nodes` added
  to the world after `edges`, so it sat under the port disc on every edge, always. Two
  errors, each hiding the evidence for the other.

  No test could have caught it and that is not a gap: `strokeFlowDashes` is geometrically
  correct, the dashes lie on the path, the spacing is right. Nothing was wrong except which
  way time ran, and no assertion asks that — the story suite renders a frame, not a
  sequence. A human found it by looking at a board where the arrowhead had become visible
  for the first time.

  **The reasoning that removed the arrowhead was circular**, and that is the shape this
  mistake takes every time: "the animation already shows direction" is true only when the
  animation is right, and the arrowhead was the sole check on whether it was. Redundancy
  between two channels looks like waste right up until it is the only thing that catches
  something. `docs/evidence/design-doc.md`'s "advisory must not nag" argues for fewer marks; the marks
  that can FALSIFY another channel are not the ones to cut. `docs/roadmaps/45-an-edge-you-can-aim.md`

  **It generalises past the canvas, and Phase 40 is where that showed.** Step 1 shipped four
  defects in a row — a prefilled title that was generic by construction, "pull request" said to
  a GitLab user, a euphemism on a control nobody could find, and an offer wired to an event that
  never fires — and 1748 tests passed through all four. **A unit test checks that a value is
  passed through faithfully; it never asks whether the value is worth passing.** Every one was
  found by opening the app and using it. Where the only witness to a value is the running
  product, budget for looking at it. `docs/roadmaps/40-propose-from-the-canvas.md`

- Do not let the LLM layer compute or adjust numbers. It explains and grades only
- Do not hardcode components, rules or scenarios. Everything loads from the registry corpus
- Do not put the engine or the registry behind a server round trip. Invariant 12
- Do not build `proxy.ts` from `@/shared/infra/auth`. Use `@/shared/infra/auth.config`. The reason changed at
  Phase 36 and the rule did not: it was the Prisma adapter, which the edge runtime cannot
  run, and it is now the Git provider refresh and the developer sign-in — the first reaches
  the network on a schedule the edge instance must not, the second is an authentication
  bypass that has to be absent from a production build. The failure mode is what makes this
  worth a rule: it builds clean and fails on deploy

## Open, deliberately

Don't resolve these silently — flag them.

**Every question this list has ever settled is now an ADR.** `docs/adr/` holds the record,
one decision per file, with what lost and why. Fifteen of the twenty entries that used to
sit here are 014 through 032; the rest were phase-level and live in the milestone doc that
settled them. What is left below is what is genuinely still open.

- **Whether a rule's verdict may share an object with the document's own values.** Asked at
  Phase 44 and left open, because it stopped being a blocker the moment the edge chip was
  dropped (ADR-021). The precedent is worth knowing before it is asked again:
  `node-badges.ts` already puts `finding.title` in slot 0 of the same row as solver-derived
  status and faults, and orders that row **by stability** — "everything after it comes and
  goes with the traffic slider… at slot 0 it holds still." So the board's answer today is
  yes, most-stable first.

- **`kzkt.config.yaml` has no `schema:` line, and that is a trigger rather than a task.**
  The registry files are not the subject and never were: components, rules and scenarios
  **never leave the package**. They compile to `registry/generated.ts` and the CLI reads
  that module, so there is no user-supplied registry and **the package version IS the
  boundary**. Their `z.literal("kzkt/component@1")` is the right shape for a file that ships
  inside the build reading it, and it stays that way until a user can author one. The design
  format was finished separately — `design/format/migrate.ts` has the chain, `getOldestReadableVersion`
  and `UnsupportedVersionError`, with FORMAT §8 stating the four rules.
  The file is a `z.strictObject` as of `c520cec`, so an unknown key refuses, names itself,
  and lists the keys this build reads — which closes the half that bit, a typo'd suppression
  that appeared to work. What is left is that a key from a NEWER kzkt cannot be told from a
  typo, and the refusal already says so: _"an unknown key is a typo, or one that needs a
  newer kzkt."_ For three keys with no user-authored extension point, a version field nobody
  writes buys a better sentence in a case that has not happened. **Add it the day a config
  change is BREAKING** — a key renamed, or its meaning changed — because that is the day the
  ambiguity stops being something a message can cover. Not on a schedule.
  `docs/evidence/scope-format-versions.md`

- **Canonicalisation across independent implementations.** `packages/kzkt/src/design/canonical-form.ts`
  settles it for the storage path: recursive key sort, `layout` excluded, non-finite numbers
  throw rather than compare inconsistently. What is open is agreement between the CLI and
  the app, which the git-native arc makes real — they are the two implementations, and the
  file format is the canonical form rendered with id-keyed maps. Treat that file as a format
  decision: changing it changes what every stored design compares as. `docs/evidence/git-native.md`

- **Whether the original `examples/` corpus exists anywhere.** The three seed components
  were authored fresh, and the design docs refer to a corpus that was not part of the
  handoff. The seeds are stand-ins.
