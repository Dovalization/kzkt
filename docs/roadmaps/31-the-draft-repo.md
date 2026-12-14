# Phase 31 — the draft repo, and a design that commits itself

The phase where the arc's central claim becomes true for a real document: a design you make in
KZKT lives in your repository, as files, committed by you.

## Status

**Scoped 2026-08-20.** Not started. Seventh slice of the arc in `docs/evidence/git-native.md`, and the
first that writes.

**Scoped, decided and built 2026-08-20.** The three decisions are at the top because each one
changed what got built rather than how it was finished, and all three were taken before any of
it existed.

**Two things this phase does not claim.** The GitHub adapter has still never run against
GitHub — Phase 30's unverified half is now load-bearing for writes as well as reads, and
`writeCommit` adds three request shapes to it. And the starter template
`kzkt/designs-starter` **does not exist yet**: the link that points at it is built and correct,
and it will hand back an empty repository until somebody publishes the template.

---

## Decided before building

### 1. KZKT creates a repository — through a template, not through the API

**DECIDED: prefilled `github.com/new` with a `template_name`.** Reopened 2026-08-20 and
deferred here, because this is the phase where a design first needs a home and there is a real
first run to judge against. `docs/roadmaps/29-the-forge-identity.md` has the full record; the
three candidates were:

| Option                                    | Costs                                                           | Gets                                                                   |
| ----------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Prefilled `github.com/new` + template** | A round trip through GitHub's page; we must find what came back | No new permission at all, and the repo arrives with `kzkt check` wired |
| **`administration: write` on the App**    | **Every** installer sees a permission naming deletion           | Never leaves the canvas                                                |
| **Neither — the user picks an existing**  | One repository choice before the first save                     | Nothing new to build                                                   |

**Why the template rather than the API.** It is not the compromise, it is the better product:
`POST /user/repos` creates an EMPTY repository, and the template hands back one that already
contains `.kzkt/` and a `kzkt check` workflow. The CI gate is the wedge
(`docs/evidence/git-native.md`), so arriving with it wired is the outcome rather than a consolation
prize. And the App's install prompt is unchanged, which matters most for the majority who never
create anything and only connect a repository that already exists.

**Two costs, accepted and to be designed rather than discovered.** After the round trip KZKT has
to work out which repository came back — the honest version is to ask, with a picker that has
just been told what to look for. And the new repository is not covered by the existing
installation, so the flow ends by sending them to add it.

**A consequence for this repository, not just for the app**: `kzkt/designs-starter` has to exist
and be marked as a template. It is the first artefact KZKT publishes that is not code, and its
contents are a product surface — what a person's first repository looks like.

The template repository belongs to a personal account, not an organisation, decided on 2026-08-25. The `kzkt` handle is taken. Moving later costs one line and a transfer while the repository is private and unreferenced, and more once it is public.

### 2. The commit cadence is 30 seconds — SUPERSEDED by Phase 32 (2026-08-21)

**DECIDED: at most one commit per 30 seconds, after 30 seconds of quiet.**

**And superseded the next day, because the constraint it answered went away.** Phase 32 puts a
working tree in the browser, so saving stops being committing: files are written on every edit,
locally and free, and a commit becomes something a person performs. There is no cadence to
choose. `docs/roadmaps/32-the-working-tree.md`.

The arithmetic below is kept rather than deleted, for two reasons. It is the record of an error
worth not repeating — the options were priced per commit against a per-REQUEST limit — and it is
still the budget that governs **push**, which replays local commits through the same three
content-generating requests each.

`src/storage/design/autosave.ts` debounces at **500 ms**. Against a provider that is one write
per half-second of continuous editing — 7,200 an hour for one user before a single read —
against a **secondary limit of roughly 500 content-generating requests an hour**. It is not a
number to raise: a commit per keystroke is also a history nobody can read, which is what the
arc's WIP-plus-checkpoint split exists to avoid.

So the cadence is a debounce on quiet with a hard floor between commits, and the number chosen
is the **slowest** of the three considered — 10, 20 and 30 seconds.

**The arithmetic behind that choice was wrong when it was offered, and the choice survives it.**
The options were priced per COMMIT against GitHub's 500-an-hour secondary limit. A commit is not
a request: an atomic three-file commit through the Git Data API is **three** content-generating
requests — create tree, create commit, update ref — because the Contents API writes one file per
commit and three files must land together.

Repriced:

| Cadence | Commits/hour | Requests/hour | Against a 500/hour limit |
| ------- | ------------ | ------------- | ------------------------ |
| 30s     | 120          | **360**       | 72%, workable            |
| 20s     | 180          | 540           | **over the limit**       |
| 10s     | 360          | 1080          | more than double         |

So 30 seconds was not the conservative option among three workable ones. **It was the only one
that fits**, and 20 seconds would have exceeded the budget under continuous editing — which
nobody would have discovered until a user hit a 403 that reads as a permission error.

What it buys, then: the only cadence inside the limit, 28% headroom for checkpoints and Phase
32's branch operations, and the most readable WIP history of the three since each auto-commit
under a checkpoint covers more work.

What it costs is the thing to keep in view: **the window of work a crash loses goes from half a
second to half a minute, a sixty-fold increase.**

**At 30 seconds the three mitigations below stop being garnish and become the feature.** At 10
seconds a missing `dirty` indicator would be a rough edge; at 30 it is the difference between a
tool people trust and one they reload to check on. They are acceptance criteria, not polish:

- **An explicit checkpoint always commits now.** The escape hatch is what makes a long debounce
  tolerable — a person has a way to say "make this durable", and it is the same gesture that
  writes an authored commit message.
- **The state is visible.** Today the vocabulary is binary and nearly invisible: it saved, or a
  toast fired once per failure episode. Six states replace it (below), and `dirty` is the one
  that has never existed because a 500 ms window was too short to name.
- **The framing is git's own.** Uncommitted work is lost work. That is the deal every engineer
  already has with their editor, and the answer is a visible state rather than a shorter window.

`startAutosave` already flushes rather than cancels on teardown, and at this cadence that
behaviour goes from a nicety to load-bearing — its own comment says the pending write "is the
last `debounceMs` of someone's work", and `debounceMs` is now sixty times what it was when that
was written. `visibilitychange` joins it for the same reason.

### 3. A design has exactly one home at a time

**DECIDED: the interim clause below lands as invariant text in this phase, with the code.**
This phase makes Design data durable in a provider **while Postgres is still the home for every
other design.** The invariant as written — "no Design data is durable anywhere outside
Postgres" — forbids that, and the v3 text (`docs/evidence/git-native.md`) does not apply until
the demolition ships.

Two homes for one document is also precisely what the arc rejected: _"the hybrid (native engine,
git mirror) — recommended and overruled; the mirror keeps two sources of truth, which is the
sync-bug factory the substrate avoids."_

> **A given design has exactly one home at a time.** Postgres until it is migrated, the
> provider afterwards, never both. A design's home is a property of the design, not of the
> deployment, and the two kinds coexist in the app without either being a copy of the other.

The alternative — mirroring a design during a transition — was the option considered and
declined, and declining it is what keeps the arc from drifting into the hybrid it rejected:
_"the mirror keeps two sources of truth, which is the sync-bug factory the substrate avoids."_
The wording is the decision rather than the paperwork after it, which is why it lands with the
code and not with the demolition.

---

## What this is

- **A design gets a home**, and writing to it is what makes it durable.
- **`writeCommit` on the port**, with GitHub's adapter behind it: three files, one commit.
- **The write path**: a debounced commit replaces the Postgres autosave for repo-backed designs
  only. Postgres-backed designs keep the 500 ms path untouched.
- **Named checkpoints**: an authored commit, with a message pre-drafted from the command log.
- **The sync-state vocabulary**, and the header indicator that shows it.

## What this is not

**Not migration.** No existing design moves. That is the out-of-Postgres phase, and it is a
precondition of the demolition rather than part of this. Splitting them means the write path is
proven on new designs before it is trusted with everybody's existing ones, which is the right
order for a one-way operation.

**Not branches.** Every commit here goes to the repository's default branch, and that is only
honest because of what a home is: **writes go to a home you designated**, which for most people
is a repository of designs. A design read out of somebody else's project repository stays
read-only until Phase 32 gives a session a branch. That is the reason 32 exists and the reason
this phase can commit to `main` without alarming anybody.

**Not retarget.** Replaying a draft's history into a project repository is Phase 34, and the
decision it turns on is recorded below rather than made here.

**Not conflict resolution on the canvas.** A refused write refreshes and rebases, which is the
machinery that already exists. Structural three-way merge with both candidates simulable is
Phase 39.

## Settled at scoping

### `writeCommit` takes a file SET, and that is the load-bearing decision

Three files — `design.yaml`, `layout.yaml`, `workload.yaml` — must land in **one** commit, or a
reader sees a layout referencing nodes that do not exist yet. Phase 30 already reads them as one
logical read for that reason; this is the half that makes it true.

It is also why the port must never expose blobs-then-trees-then-refs. **GitHub can write git
objects individually and GitLab has no object-write API at all**, so plumbing above the port
means the second adapter cannot implement the first one's interface. Everywhere
`docs/evidence/git-native.md` says "the provider's Git Data API", read "one atomic commit call".

Signature, matching what `port.ts` already names as its growth:

```ts
writeCommit(repository, branch, {
  parentSha: string,          // refuse on mismatch; this is the 409
  files: { path, text }[],    // one commit, or none
  message: string,
}): Promise<CommitResult>
```

### The conflict path exists already, and needs a caller rather than a rewrite

`parentSha` mismatch is the same shape as the `expectedTip` 409 the app already handles:
`design-provider.tsx` refreshes, the effect adopts the newer document through `store.rebase()`,
and unreapplied commands are reported. That loop is the closest thing in this codebase to
`git pull --rebase` and it lives in the design context, not in anything Phase 20 deleted.

**This phase gives it a second caller. It does not rewrite it.** Sizing the phase as though the
conflict machinery were new would be sizing it wrong.

### Checkpoints land here, not in a later phase

The scoping note left it open and recommended here. Taking that: a 20-second debounce is only
acceptable **with** a "make it durable now" gesture, so shipping the cadence without the
checkpoint ships the cost without the mitigation.

A checkpoint is an authored commit whose message is **pre-drafted from the command log** —
possible because commands are semantic, which is what Phase 15 bought and Phase 16 persisted.

**It does NOT squash the WIP beneath it, and that is a correction to what this document
originally said.** `docs/evidence/git-native.md`'s "debounce, append, squash at checkpoint" needs the
squash half to rewrite history — the WIP commits are already on the branch, so replacing them
with one authored commit is a force-push. `writeCommit` refuses non-fast-forwards on purpose,
and the reason is this phase's own boundary: it commits to a repository's DEFAULT branch, and
force-pushing one of those is the single most destructive thing this app could learn to do.

So squashing waits for Phase 32, where a session has a branch of its own and rewriting it harms
nobody. Until then a checkpoint is an authored commit on top, which is honest and readable —
`wip:` commits are visibly WIP, and the authored one says what the work was.

### Six sync states, and `ahead` is deliberately absent

| State         | Means                            | What exists today                          |
| ------------- | -------------------------------- | ------------------------------------------ |
| `clean`       | working state is the last commit | implicit, unshown                          |
| `dirty`       | edits not yet committed          | **nothing** — 500 ms was too short to name |
| `committing`  | a write is in flight             | nothing                                    |
| `behind`      | the branch moved under us        | the 409 → refresh → rebase path            |
| `conflicted`  | the rebase dropped commands      | a toast when `dropped.length > 0`          |
| `unreachable` | 401/403/429/network              | `warnAutosaveFailed`, once per episode     |

`ahead` — local commits not in the target repository — only exists once retarget does, so it is
not in this phase. Naming it now and leaving it unimplemented would be a state nothing can
enter.

Two of six have any UI today. **That is a real share of this phase's size**, and it is the
difference between a tool people trust and one they reload to check on.

### The rate-limit budget finally has a consumer

Phase 30 built `budgetFrom`/`retryAfterMs` and nothing read them — a client that counts, with
nothing spending. The write path is the spender: a commit is content-generating, the secondary
limit is the one that bites, and `retryAfterMs` is what turns a 403 into a wait rather than an
error.

### A design's home is a preference, and preferences are not Design data

Invariant 12 bans durable **Design** data outside Postgres. Which repository a person's designs
go to is a preference about them, so it can live on the `User` row without touching the
invariant — and it makes the second design free, where a per-design prompt would ask the same
question forever.

It dies with the `User` table in the demolition, which is fine: by then a design's home is the
repository it is already in.

## Found while building

### The installation IS the designation

Scoping said writes go to "a home you designated", which implied a preference to store and a
step to designate it. Building it showed the designation already exists and is stronger than
anything this app could record: **a GitHub App is installed on repositories the user chose,
with `contents: write`, on a consent screen that said so.** Inventing a second one would ask
somebody to say the same thing twice — the exact move Phase 29.5 refused about connecting the
provider you signed in with.

So there is no `User.designsRepository`, no migration, and nothing to delete at the demolition.
What survives of the original worry is the narrow part: committing to the default branch of a
real project repository. That is Phase 32's, and this phase's honesty about it is that the
branch is named on the indicator and in the checkpoint panel.

### The cadence arithmetic was wrong when the decision was offered

Priced per COMMIT against a 500-an-hour limit. A commit is three content-generating requests —
create tree, create commit, move ref — because the Contents API writes one file per commit and
three files must land together. The table above is repriced: 30 seconds is 72% of the budget,
**20 seconds would have been over it.** The choice survived the correction, which is luck
rather than judgement, and the number is now right for a reason that is written down.

### A repo-backed design has no log positions to compare

The rebase-on-refresh effect gates on `serverTip > persistedThrough`, and a design read from a
repository has no history seed at all — so `serverTip` is 0 and the effect returned before doing
anything. The conflict recovery this phase depends on would silently never have run.

The two homes count differently and now say so: Postgres compares log positions, a repository
compares the head sha this client last committed against. Same effect, two tests, one branch.

### A `"use server"` module may export only async functions

`directoryNameFrom` is a pure helper and lived beside the action that used it. Turbopack refuses
that outright, which is how it was found — and the fix is better than the original: path
arithmetic is now `git-provider/design-path.ts`, pure, imported by the writer AND by the dialog
that shows a path before it is written. Neither of those could have imported the other.

### `node:crypto` at module scope broke twenty-three stories at once

The same shape `.storybook/stubs/prisma.ts` exists for: Next strips `"use server"` bodies from
the client build, and Storybook's Vite does not. Every canvas story reaches the commit sink,
which reaches the action. `crypto.randomUUID()` — the Web Crypto global — needs no import and no
stub.

### Axe caught a popover with no accessible name

Base UI renders a `role="dialog"`, and one without a name fails. `legend-popover.tsx` already
solved it with `aria-label` and this did not. Found by the story suite, which is the argument
for running axe at `error` rather than as a backlog.

## Found while scoping

### Phase 20's deletion left three fields behind, and a comment that explains a ghost

`pendingRemote`, `localRefs` and `lastPersisted` are **initialised in the store's state object
and declared nowhere** — `packages/kzkt/src/design/store.ts:316-318` is the only place any of
the three appears in the whole repository. They are multiplayer residue that survived both
Phase 20 and Phase 21, allocated on every store creation and read by nothing.

Worse for a reader: `autosave.ts`'s flush guard explains itself **by reference to them** —
_"a peer's previewed command waits in `pendingRemote` instead"_, and _"a `confirmRemote` for an
entry this client never previewed"_. Both mechanisms were deleted in Phase 20.

The guard itself is still correct and still earns its keep, for a completely different reason
than the one written down: with no peers, what it actually prevents is a redundant write after a
rebase adopted the server's document, and after `markPersisted` cleared the log. So the fix is
**not** deletion — it is a name and a comment that describe what it does now.
`onlySaveLocalEdits` is about a peer that cannot exist; what it means is "there is unpersisted
work in the log".

This phase rewrites that file, so it is the phase that fixes it.

## The modules, and what each one owns

```
src/git-provider/
  port.ts               + writeCommit, and its result type
  sync-state.ts         Pure: (working state, last commit, last result) → one of six
  commit-message.ts     Pure: a command log → a pre-drafted checkpoint message
  storage/github/
    adapter.ts          + writeCommit over one atomic commit call
  storage/write-design.ts   A Design → three files → one commit
src/storage/design/
  autosave.ts           The cadence, and the guard renamed for what it does
src/components/canvas/
  sync-indicator.tsx    Six states, in the header slot Phase 20 freed
```

## Steps

### Step 0 — the cadence, and the guard that outlived its reason

The debounce moves to the decided cadence with a hard floor, plus `visibilitychange`. The flush
guard is renamed and re-commented for what it actually does, and the three dead store fields go.

**Acceptance.** The existing Postgres path is unchanged in behaviour and still passes its tests
at the new cadence — the cadence is a parameter, and a design in Postgres keeps 500 ms.

### Step 1 — `writeCommit`, and three files in one commit

The port member, the GitHub adapter behind it, and the serialiser that turns a `Design` and a
`WorkloadSpec` into the three documents Phase 19 defines.

**Acceptance.** A commit contains all three files or none — asserted, because a partial write is
the failure a reader cannot detect. A `parentSha` that does not match HEAD is refused rather than
forced.

### Step 2 — a design that commits itself

A home, the write sink for repo-backed designs, and the conflict path wired to its second
caller.

**Acceptance.** A design created in KZKT ends up as files in a repository, and editing it
produces commits. A commit refused for a moved parent refreshes, rebases and reports what could
not be replayed — the same behaviour a stale `expectedTip` already produces.

### Step 3 — checkpoints, and the state you can see

The named checkpoint with its pre-drafted message and its squash, and the six-state indicator.

**Acceptance.** `dirty` is distinguishable from `committing` and from `clean` at a glance —
which is the whole justification for a thirty-second window, so it is the acceptance criterion
rather than a nicety.

## Done when

- A design made in KZKT lives in a repository, as three files, in commits authored by the user.
- An explicit checkpoint commits immediately and squashes the WIP beneath an authored message.
- Every state a write can be in is visible, and `dirty` exists.
- A refused write recovers through the path that already exists.
- No design has two homes, and the invariant says so.
- Nothing existing is migrated; Postgres designs are untouched.

## Open, to answer at the gate

- **What retarget replays.** Phase 34's, and unmade: at a 30-second cadence a month of work is
  thousands of WIP commits, and replaying them is tens of thousands of API calls to produce a
  history nobody wants. The doc contains the answer without connecting it — **checkpoints are the
  authored commits and the WIP is squashed beneath them**, so retarget should replay checkpoints
  only. Decide it when the write path exists to judge it against.
- **Whether the draft repo needs a branch after all.** This phase commits to the default branch
  because a designs repository is yours. The first person to designate a shared repository as
  their home will find that alarming, and Phase 32 is the answer — unless it turns out to be
  needed sooner.
- **Whether `resolveIdentity` arrives here.** Phase 30 declined to declare it with no caller. A
  commit that says who wrote it is that caller, if the provider's commit API needs to be told
  rather than inferring from the token.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 31 — the draft repo, and a design that commits itself

The phase where the arc's central claim stops being a plan: a design made in KZKT is three files
in somebody's repository, in commits, and the canvas that edits it writes them.

**Three decisions were taken before anything was built**, which is the part worth keeping. Each
changed what got built rather than how it was finished, and deciding them against a written plan
rather than against a half-finished implementation is why none of them had to be undone.

**And one of them was offered with wrong arithmetic.** The cadence options — 10, 20 and 30
seconds — were priced per COMMIT against GitHub's 500-an-hour secondary limit, and a commit is
not a request. An atomic three-file commit is three content-generating requests: create tree,
create commit, move ref, because the Contents API writes one file per commit and three files
must land together or a reader sees a layout referencing nodes that do not exist. Repriced, 30
seconds is 72% of the budget and **20 seconds would have been over it**. The slowest option was
not the conservative one among three workable ones; it was the only one that fits. The choice
survived the correction, which is luck rather than judgement, and the number is now right for a
reason that is written down rather than by accident.

**The installation turned out to be the designation.** Scoping said writes go to "a home you
designated", which implied a preference to store and a step to designate it. Building it showed
the designation already exists and is stronger than anything this app could record: an App is
installed on repositories the user chose, with `contents: write`, on a consent screen that said
so. Inventing a second one would ask somebody to say the same thing twice — the exact move Phase
29.5 refused about connecting the provider you signed in with. So there is no
`User.designsRepository`, no migration, and nothing to delete at the demolition. What survives of
the original worry is the narrow part — committing to the default branch of a real project
repository — and that is Phase 32's.

**Repository creation goes through a template, and the honest reason is that it gives more.**
`POST /user/repos` needs `administration: write`, which every installer would then read as
"repository creation, deletion, settings, teams, and collaborators", including the majority who
only ever connect something that already exists. A prefilled `github.com/new` costs no
permission and hands back a repository that already contains a `kzkt check` workflow, where the
API hands back an empty one. The CI gate is the wedge, so arriving with it wired is the outcome
rather than the consolation prize.

Four things the build found.

**A repository-backed design has no log positions to compare, so the conflict recovery would
silently never have run.** The rebase-on-refresh effect gates on `serverTip > persistedThrough`,
and a design read out of a repository has no history seed — `serverTip` is zero, and the effect
returned before touching anything. The whole `stale` → refresh → rebase → replay path this phase
leans on was dead on arrival for the only kind of design that needs it. The two homes count
differently and now say so: Postgres compares log positions, a repository compares the head sha
this client last committed against.

**A `"use server"` module may export only async functions.** A pure slug helper sat beside the
action that used it, and Turbopack refused the build outright — which is how it was found, and
the fix is better than the original. Path arithmetic is its own pure module now, imported by the
writer AND by the dialog that shows a design's path before it is written; neither could have
imported the other, since one is `server-only` and the other is a client component.

**`node:crypto` at module scope broke twenty-three stories at once.** The same shape
`.storybook/stubs/prisma.ts` exists for: Next strips server-action bodies from the client build,
Storybook's Vite does not, and every canvas story reaches the commit sink which reaches the
action. `crypto.randomUUID()` — the Web Crypto global — needs no import and no stub, and is what
the test suite was already using.

**Axe caught a popover with no accessible name.** Base UI renders a `role="dialog"` and one
without a name fails; `legend-popover.tsx` had already solved it with `aria-label` and this had
not. Found by the story suite rather than by review, which is the argument for running axe at
`error` rather than as a backlog — made again, because it keeps being true.

Phase 20's residue went too. `pendingRemote`, `localRefs` and `lastPersisted` were initialised
in the store's state object and declared nowhere — three fields allocated on every store and
read by nothing, survivors of both the multiplayer deletion and the phase named for forgetting
the room. And `autosave.ts` explained its flush guard **by reference to them**: "a peer's
previewed command waits in `pendingRemote`". The guard is still correct for a reason nobody had
written down — what it prevents is a redundant write after a rebase adopted the server's
document, and after `markPersisted` cleared the log — so it is `onlyWhenLogPending` now, with a
comment about the thing it actually does.

**Two claims this phase does not make.** The adapter has still never run against GitHub, and
Phase 30's unverified half is now load-bearing for writes as well as reads. And
`kzkt/designs-starter` does not exist: the link that points at it is built and correct, and it
will hand back an empty repository until somebody publishes the template. Both are at the top of
the milestone rather than in a footnote.

1493 tests and 210 stories. Phase 31 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

**Shipped 2026-08-20.** The arc's central claim becomes true for a real document: a design made
in KZKT lives in a repository, as three files, in commits.

**Three decisions were taken before anything was built**, because each changed what got built.
Repository creation goes through a prefilled `github.com/new` carrying a `template_name` — no
new permission on the App, and the repository comes back already holding a `kzkt check`
workflow, which is more than `POST /user/repos` gives since that creates an empty one. The
commit cadence is 30 seconds. And invariant 12 gained an interim clause, landed with the code:
**a design has exactly one home at a time**, Postgres until migrated, its repository afterwards,
never both. Mirroring was declined as the hybrid this arc already called the sync-bug factory.

**The cadence arithmetic was wrong when the decision was offered, and the choice survived it.**
The options were priced per commit against GitHub's 500-an-hour secondary limit. A commit is
three content-generating requests — create tree, create commit, move ref — because the Contents
API writes one file per commit and three must land together. Repriced: 30 seconds is 72% of the
budget and **20 seconds would have been over it**. The slowest option was not the conservative
one, it was the only one that fits.

**The installation turned out to be the designation.** Scoping said writes go to "a home you
designated", which implied a preference to store. Building it showed the designation already
exists and is stronger: an App is installed on repositories the user chose, with
`contents: write`, on a consent screen that said so. So there is no preference column and
nothing to delete at the demolition.

Four more things the build found. **A repo-backed design has no log positions**, so the
rebase-on-refresh effect returned before doing anything — the conflict recovery this phase
depends on would silently never have run; it compares head shas now. **A `"use server"` module
may export only async functions**, which Turbopack refuses outright, and the fix was better than
the original: path arithmetic became a pure module both the writer and the dialog can import.
**`node:crypto` at module scope broke twenty-three stories at once** — Next strips server-action
bodies from the client build and Storybook's Vite does not. And **axe caught a popover with no
accessible name**, which a sibling component had already solved.

Two things it does not claim: the adapter has still never run against GitHub, and the starter
template does not exist yet — the link is built and correct and hands back an empty repository
until somebody publishes it.
