# Milestone 31 — the draft repo, and a design that commits itself

The phase where the arc's central claim becomes true for a real document: a design you make in
KZKT lives in your repository, as files, committed by you.

## Status

**Scoped 2026-08-20.** Not started. Seventh slice of the arc in `docs/GIT-NATIVE.md`, and the
first that writes.

**Three things need deciding before it is built.** They are at the top rather than at the
bottom, because each one changes what gets built rather than how it is finished.

---

## Needs deciding

### 1. Whether KZKT creates a repository

Reopened 2026-08-20 and deferred to here, because this is the phase where a design first needs
a home and there is a real first run to judge against. `docs/MILESTONE-29.md` has the full
record; the three candidates, shortest first:

| Option                                    | Costs                                                           | Gets                                                                   |
| ----------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Prefilled `github.com/new` + template** | A round trip through GitHub's page; we must find what came back | No new permission at all, and the repo arrives with `kzkt check` wired |
| **`administration: write` on the App**    | **Every** installer sees a permission naming deletion           | Never leaves the canvas                                                |
| **Neither — the user picks an existing**  | One repository choice before the first save                     | Nothing new to build                                                   |

**Recommendation: the template.** It is not the compromise, it is the better product — `POST
/user/repos` creates an EMPTY repository, and the template hands back one that already contains
`.kzkt/` and a `kzkt check` workflow. The CI gate is the wedge (`docs/GIT-NATIVE.md`), so
arriving with it wired is the outcome, not a consolation prize.

What it costs is real and is the thing to weigh: after the round trip, KZKT has to work out
which repository came back rather than knowing. The honest version is to ask — a repository
picker that has just been told what to look for.

### 2. The commit cadence, and how much a crash loses

`src/storage/design/autosave.ts` debounces at **500 ms**. Against a provider that is one write
per half-second of continuous editing — 7,200 an hour for one user before a single read —
against a **secondary limit of roughly 500 content-generating requests an hour**. It is not a
number to raise: a commit per keystroke is also a history nobody can read, which is what the
arc's WIP-plus-checkpoint split exists to avoid.

The proposal is **debounce on 20–30 seconds of quiet, with a hard floor between commits**, and
it is a product decision because of what it costs: **the window of work a crash loses goes from
half a second to half a minute, a sixty-fold increase.**

Three things make that acceptable, and they are the actual proposal:

- **An explicit checkpoint always commits now.** The escape hatch is what makes a long debounce
  tolerable — a person has a way to say "make this durable", and it is the same gesture that
  writes an authored commit message.
- **The state is visible.** Today the vocabulary is binary and nearly invisible: it saved, or a
  toast fired once per failure episode. Six states replace it (below), and `dirty` is the one
  that has never existed because a 500 ms window was too short to name.
- **The framing is git's own.** Uncommitted work is lost work. That is the deal every engineer
  already has with their editor, and the answer is a visible state rather than a shorter window.

**Recommendation: 20 seconds of quiet, a 10-second floor, flush on teardown and on
`visibilitychange`.** `startAutosave` already flushes rather than cancels on teardown, and that
behaviour goes from a nicety to load-bearing at this cadence.

### 3. Invariant 12's interim text

This phase makes Design data durable in a provider **while Postgres is still the home for every
other design.** The invariant as written — "no Design data is durable anywhere outside
Postgres" — forbids that, and the v3 text (`docs/GIT-NATIVE.md`) does not apply until the
demolition ships.

Two homes for one document is also precisely what the arc rejected: _"the hybrid (native engine,
git mirror) — recommended and overruled; the mirror keeps two sources of truth, which is the
sync-bug factory the substrate avoids."_

**Recommendation, and it needs to land as invariant text in this phase rather than after it:**

> **A given design has exactly one home at a time.** Postgres until it is migrated, the
> provider afterwards, never both. A design's home is a property of the design, not of the
> deployment, and the two kinds coexist in the app without either being a copy of the other.

If instead a design is mirrored during a transition period, the arc has quietly adopted the
option it rejected — so the wording is the decision, not the paperwork after it.

---

## What this is

- **A design gets a home**, and writing to it is what makes it durable.
- **`writeCommit` on the port**, with GitHub's adapter behind it: three files, one commit.
- **The write path**: a debounced commit replaces the Postgres autosave for repo-backed designs
  only. Postgres-backed designs keep the 500 ms path untouched.
- **Named checkpoints**: an authored commit, with a message pre-drafted from the command log,
  and the WIP squashed beneath it.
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
`docs/GIT-NATIVE.md` says "the provider's Git Data API", read "one atomic commit call".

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
possible because commands are semantic, which is what Phase 15 bought and Phase 16 persisted. It
squashes the WIP beneath it, which is `docs/GIT-NATIVE.md`'s "debounce, append, squash at
checkpoint" — explicitly **not** amend, which costs four to six requests where an append costs
one.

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

## The shape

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
