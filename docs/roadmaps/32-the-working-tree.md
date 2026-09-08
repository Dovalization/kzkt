# Phase 32 — the working tree

A real git repository in the browser. Not a metaphor for one: `isomorphic-git` over a
filesystem, with objects, refs, branches and a log that `git` itself would read.

## Status

**Scoped 2026-08-21; building since 2026-08-25.** **Replaces the previous Phase 32** ("a
session edits on a branch"), which dissolves rather than ships: with a local repository, a
branch is a branch.

**Steps 0 and 1 are done and verified against a real repository (2026-08-25).** The
filesystem, the working copy, the save/commit split, and the wiring — Phase 31's committer,
its debounce and its `wip:` messages are gone. Two of the three gate questions are answered
below; the `scratch` one is not, and blocks nothing.

**Verification found what the tests could not, which is the argument for doing it.** A
reload silently destroyed uncommitted work: `openWorkingCopy` preserved the tree and the
next line wrote the store — seeded from the SERVER's copy — straight over it, after which
the header reported "Pushed" over work that no longer existed. `fake-indexeddb` cannot model
a reload, so nothing had caught it. The tree wins on open now, and a test covers the
situation even though it cannot cover the reload.

Two smaller things the same session turned up, neither of this phase's making. A revoked
credential read as an ungranted installation, because `listRepositories` turned every
failure into `[]` — fixed, and it is why the phase could not be verified for an hour. And
the header's commit sha is server-rendered, so it does not move after a commit; it was
documented as "a STARTING point rather than live state" and that was harmless when every
save was a commit.

**Closed 2026-08-25.** Every "Done when" below is met, and all four steps are reachable by
a person rather than only by a test.

Step 2 was as thin as the scoping promised — `branches.ts` is four operations over
`isomorphic-git` and the acceptance is one test. Only `revert` needed writing out, because
`isomorphic-git` has none: read the commit's parent, restore the file, commit that.

**Step 3's acceptance earned its wording.** Asserting against real `git` rather than our own
reader found a bug the same test written the easy way would have missed entirely: the
bundle carried `refs/heads/*` and no `HEAD`, so `git clone` landed on git's own default
branch name with no commits on it. `isomorphic-git` would have read that bundle back
perfectly. Mutation-checked by removing the HEAD line — three of the five tests fail.

**Depends on Phase 31.5**, which makes a design one file. The working tree is written against
whatever the format says, and writing it against three files and then again against one is the
avoidable version.

## Why this exists, and the thing it deletes

Phase 31 conflated two operations that are separate in every editor ever written, and it had to,
because there was no disk. **The only way to make work durable was to commit it.** So commits
became automatic, automatic commits became noise, and noise needed WIP-versus-checkpoint,
squashing, a debounce, a floor, and an arithmetic of content-generating requests per hour.

With a working tree:

|            | Phase 31                                | With a working tree                           |
| ---------- | --------------------------------------- | --------------------------------------------- |
| **Save**   | a commit, debounced 30s, 3 API requests | writing three files, continuous, free         |
| **Commit** | automatic, `wip: 2 changes`             | deliberate, because you have something to say |

Everything in the first column exists to manage the absence of the second. **The apparatus was
scaffolding around a missing filesystem**, and this phase removes the absence rather than
improving the scaffolding.

That is the argument for this phase, and it is a better one than the mental-model argument that
started the discussion.

## Decided in discussion, 2026-08-21

Recorded because each one closed an alternative, and the alternatives were live.

### Local means the browser, not the filesystem

A `kzkt edit .` CLI serving the canvas against a real checkout was considered and set aside. It
is the purest version — your git, your hooks, your signing key — and it makes the hosted app a
second product with a licence boundary through the middle of it (`packages/kzkt/` is Apache-2.0,
the canvas is AGPL-3.0). **The hosted canvas stays the product**; the browser gets the working
tree. The CLI keeps the job it has: `kzkt check`, in CI, where git already is.

### A workspace holds SEVERAL repositories

The first answer was one repository holding every design, and it was withdrawn within the same
conversation for a reason worth keeping: **it cuts against the wedge.** `docs/evidence/git-native.md`'s
claim is that designs live next to the code they describe, so a design change meets the same CI,
the same pull request, the same reviewers. Put every design in a personal `kzkt-designs` and
`kzkt check` runs somewhere nobody's pull requests go through — the gate still works and stops
being in anyone's way, which was the point of it.

So a workspace is what VS Code means by the word: **a set of folders, each usually its own
repository.**

```
workspace
  ├── acme/platform      ← the design sits beside the service it describes
  ├── acme/checkout
  └── scratch            ← no remote; things that belong nowhere yet
```

**One repository ships first**, because multi-root is a UI problem more than an engine one. But
the local layer is keyed from the first commit — `Map<repoId, Repository>`, never a singleton.
Un-singletoning three layers later is the retrofit this project keeps paying to avoid, and Phase
29.5 made exactly this argument about one credential becoming a set.

### Git is the durable record; the command log is the session undo stack

KZKT already has a version control system, and for designs it is better than git: Phase 15 made
every mutation a `Command` with an inverse, Phase 16 persisted the log, and `revertCommand` can
undo _"scaled DB to 9"_ specifically — which git cannot, because git reverts a text diff.

Keeping both as durable records is two accounts of what happened that have to agree, which is
the sync-bug factory one layer down. So:

> **Undo and redo live in the editor and die with the session. Commits live in git and do not.**

Exactly the split every editor has. The command log keeps earning its place — it is what drafts
a commit message that says something, which is only possible because commands are semantic.

### Push is the provider REST API, not git's wire protocol

`isomorphic-git` can push, and **GitHub has not added CORS headers to its git endpoints**, so a
browser push needs a CORS proxy. Every design would flow through a proxy to reach a repository
KZKT can already write to directly.

So push **replays local commits through the provider port that Phase 30 built**. No proxy, no
git-over-HTTP, and it keeps the arc's rule that the write primitive is one atomic commit call —
which is what GitLab needs, since it has no object-write API at all.

The cost, accepted: **a replayed history gets new SHAs.** Nothing in this product compares SHAs
across that boundary, and the alternative is operating a proxy that sees every design.

### `git bundle` is how work escapes without a remote

`isomorphic-git` can write a packfile, so "download my work" is a real bundle somebody clones on
their laptop with history intact — not a JSON export.

It matters more than a convenience: it is what makes **no remote** a way to live rather than a
waiting room, and it is the answer to both risks below.

## Risks, named rather than discovered

### A browser evicts storage; a disk does not

Safari's ITP clears origin storage after roughly seven days without interaction, and every
browser evicts under pressure unless persistent storage was granted. So "your work lives in your
browser" has a failure mode `git` on a laptop does not: **it can vanish while you are on
holiday.**

Three things, all of them in this phase rather than after it:

- `navigator.storage.persist()`, requested when the first repository is created.
- **"No remote" is a loud state, not a quiet one.** The sync indicator already exists for this.
- Bundle export, so there is always a way out that does not need a provider.

### Local work does not follow you to another machine

True of a local clone as well, and technical users accept it there — but they may not expect it
from something they reached by signing in. **The UI must never imply the account carries the
work.** Push and bundle are the two ways it travels, and both are explicit.

### The bundle cost is real and should be measured

`isomorphic-git` is a full git implementation and is not small. It is lazy-loadable — nothing
needs it until a workspace exists — and the number should be measured before the phase closes
rather than estimated here.

## What this is not

**Not merge.** `isomorphic-git` has one, and a design wants the structural three-way merge Phase
39 scopes. What this phase gives that phase is the thing it was missing: **a real merge base.**

**Not multi-device sync.** Push and bundle, and nothing pretending otherwise.

**Not the CLI serving the canvas.** Set aside above, on the record, not rejected forever.

**Not a CORS proxy.** See above.

## What Phase 31 loses, and what survives

Worth stating precisely, because the answer is "less than it looks".

**Goes:**

- the 30-second debounce, `floorMs`, and the request-per-hour arithmetic behind them
- the WIP-versus-checkpoint split, and the squash that was deferred with it
- `commit-sink.ts`'s scheduling — a working tree is written on every edit, not on a timer

**Survives, all of it:**

- the provider port, `writeCommit`, the GitHub adapter, the empty-repository bootstrap
- the connection model, capabilities, the install flow — Phases 29 through 30 entire
- the file format, and `read-design` / `write-design`
- the sync states, reshaped: `dirty` becomes "uncommitted files", `behind` becomes "the remote
  moved", and both mean what git means by them
- provenance, and the foreign-file mark

## The modules, and what each one owns

```
src/workspace/
  repo.ts             A repository as a value: id, name, remote, head. Pure.
  workspace.ts        The set, keyed. Pure — `Map<repoId, Repo>` from the first commit.
  status.ts           Working tree vs HEAD → what changed. Pure.
  storage/
    fs.ts             LightningFS, one filesystem per workspace.       browser-only
    git.ts            isomorphic-git, lazily imported.                 browser-only
    bundle.ts         A packfile somebody can clone.                   browser-only
src/components/workspace/
  changes-panel.tsx   What changed, and the button that commits it.
  history-panel.tsx   The log, reading git rather than the command table.
```

## Steps

### Step 0 — the filesystem, and what invariant 12 has to say

`LightningFS`, persistence requested, and the invariant text that makes a browser repository
legal. It already nearly is — `docs/evidence/git-native.md` records "durable in the browser" with the
reasoning that invariant 12's own test asks whether the tool works across a reload **with no
account**, and an account is still required. This phase writes that down where the invariant is.

**Acceptance.** A repository survives a reload. Persistence is requested and its refusal is
visible rather than silent — a browser that says no is a browser where work can vanish.

### Step 1 — a repository, and the save/commit split

`init`, the working tree written on every edit, `status`, `commit`, `log`. One repository.

**Acceptance.** Editing writes files and makes no commit. Committing is an act somebody
performs. **No timer anywhere** — the absence is the deliverable.

**Found while building it: `statusMatrix` cannot be used, and the reason generalises.**
It reads a file's oid out of the index whenever the file's stats match the index's —
`compareStats`, following git's own `racy-git.txt` — but it compares mtime at SECOND
granularity and implements none of the "racily clean" re-check that makes that safe in
real git. So two writes inside one second whose contents are the same LENGTH are
invisible: the disk says one thing and status reports nothing changed.

That is not an edge case here. `replicas: 2` becoming `replicas: 3` is the same length,
saving writes on every edit, and the result is a design somebody cannot commit because
the tool insists there is nothing to commit — with the file plainly different on disk.
It reproduced on the second commit of the first test that made two same-size writes.

`walk` with `WORKDIR()` is no escape: `GitWalkerFs.oid()` ends in the same
`oid = stage.oid`. So `changesIn` hashes the working tree itself and compares against
HEAD's tree, consulting no index at all — which is what `status.ts` already said the
model was, made literal. **`add` is unaffected and does re-hash**, verified separately,
so committing was always going to write the right bytes; the lie was only ever in the
gate that decides whether there is anything to write.

Two consequences for what follows. A union walk over `TREE` and `WORKDIR` descends into
`.git`, which `statusMatrix` filters and raw `walk` does not — the TREE walker then
rejects it as an unsafe path — so the two sides are walked separately. And **any later
step that asks git "what changed" has the same trap**: Step 2's branch and checkout, and
Step 3's bundle, must go through `changesIn` rather than reach for `statusMatrix`
because it is shorter.

**Wired 2026-08-25, and three things fell out of the deletion.** `commitDesign` took the
command log ONLY to draft an unattended `wip:` message, so deleting the fallback made the
parameter unreachable and the compiler said so — a Server Action stopped needing the
history. "Checkpoint" went with it: it was the escape hatch from the debounce, and when
every commit is deliberate there is nothing to escape. And the sync vocabulary was
rewritten rather than renamed, because `dirty` had meant "in one tab and nowhere else"
— a hazard — and now means "on a real disk, not yet committed", which is ordinary. It
split into `uncommitted` and `unpushed`, two facts with two remedies.

### Step 2 — branch, revert, and the log

Free once there is a repository, which is the point. The history panel reads git instead of the
command table, and the command log becomes the undo stack it always was.

**Acceptance.** A branch, an edit, a checkout back, and the design is what it was. Revert is
git's, and the semantic revert stays where it belongs — inside a session.

### Step 3 — bundle export

A packfile, downloaded, `git clone`-able with history.

**Acceptance.** The bundle clones with `git` itself, and the log matches. Asserted against real
git rather than against our own reader, because this is the escape hatch and it has to work when
everything else has not.

## Done when

- A workspace holds a repository that git would recognise.
- Editing saves; committing is deliberate; no timer exists.
- Branch, checkout and revert work with no network at all.
- Work leaves as a bundle without a provider.
- The command log is the undo stack, and nothing persists it as a second history.
- Nothing in Phases 29–31 was rebuilt to get here.

## What it does to the phases after it

| Phase  | Was                                          | Becomes                                                 |
| ------ | -------------------------------------------- | ------------------------------------------------------- |
| 33     | a checkpoint is a commit somebody wrote      | **the workspace: several repos, and push**              |
| 34     | out of Postgres: migration, retarget-on-push | designs move into the workspace; push replaces retarget |
| 35, 36 | designs leave the table; Postgres goes       | unchanged                                               |
| 37     | the panel reads git                          | smaller — the git it reads is local                     |
| 38     | propose from the canvas                      | unchanged in spirit; push is local → remote             |
| 39     | a conflict is two designs you can run        | **easier** — a real merge base exists                   |

## Open, to answer at the gate

- ~~**Whether `scratch` is a repository or an absence.**~~ — **answered 2026-08-25: a
  repository.** `Repository.remote` is already optional and already documented as a real
  state rather than a missing value — "`git init` with no remote is a repository with zero
  destinations" — so the git-shaped answer costs nothing that has not been paid. An absence
  would need a second kind of home, a second place a design can be, and a conversion when it
  gains a remote; a repository with no remote gains one by getting one.

  It also falls out of what building the phase showed. Every operation here —
  `writeFile`, `commit`, `changes`, `createBranch`, `createBundle` — takes a repository id
  and never asks whether it has a remote. Only push does. A `scratch` that was an absence
  would have to re-implement all of them against nothing, which is the definition of the
  wrong answer.

  **Not built, and that is the honest state**: nothing creates a remote-less repository yet,
  because every design still arrives from a provider. Phase 33 is where a workspace holds
  several repositories and this becomes reachable. The decision is recorded so it is not
  re-asked from scratch there.

- ~~**What happens to the repository-backed designs Phase 31 can already edit.**~~ —
  **answered 2026-08-25: they gain a local repository.** On open, the tree is fetched over
  REST, `init` runs, and one synthetic commit records what the remote said. Every design
  then behaves identically, which is what lets Phase 31's cadence apparatus be deleted
  rather than kept beside a second model. Two visibly different save behaviours in one app
  was the alternative and buys only a smaller diff.

  The synthetic commit is the cost, named rather than hidden: it is a SNAPSHOT labelled
  with the sha it came from, not the repository's history, so the local log begins at the
  moment you opened the design. Fetching real history needs the smart-HTTP path or a bulk
  object fetch and is much larger than this step — it was the third option and is deferred,
  not rejected. Phase 39's conflicts are the thing that will want it, since a true merge
  base is exactly what a snapshot does not give.

  **The consequence that nearly made this a regression: push is Phase 33.** Deleting the
  API commit path here would leave a repo-backed design editing locally and never reaching
  GitHub — work that used to be safe after thirty seconds becoming work that never leaves
  the browser. So the REST write is NOT deleted; it is retargeted. **Committing means a
  local commit and a push**, using the same `commitDesign` path, triggered by a person
  instead of a timer. What dies is the cadence — the debounce, the floor, the `wip:`
  messages, the squash — rather than the ability to reach the remote. That also happens to
  be exactly what invariant 12's amendment already claims: a working copy and its remote
  are ONE home, and reconciling them is what git is rather than a sync process somebody
  writes.

- **Whether OPFS should replace LightningFS.** OPFS is faster for many small files and needs an
  adapter `isomorphic-git` does not ship. Measure first.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 32 — the working tree: git in the browser

A real repository, on a real filesystem, in the browser. `isomorphic-git` over `LightningFS`
over IndexedDB — objects, refs, branches and a log that `git` itself reads.

The phase's argument is a deletion. Phase 31 conflated two operations that are separate in
every editor ever written, and it had to, because there was no disk: the only way to make
work durable was to commit it. So commits became automatic, automatic commits became noise,
and noise needed WIP-versus-checkpoint, squashing, a thirty-second debounce, a floor, and an
arithmetic of content-generating requests per hour. All of it was scaffolding around a
missing filesystem, and all of it is gone. There is no timer anywhere in the replacement,
and a test asserts the absence rather than a comment claiming it.

#### `statusMatrix` cannot be used, and finding out why was most of step 1

It reads a file's oid out of the index whenever the file's stats match the index's —
`compareStats`, following git's own `racy-git.txt` — but compares mtime at SECOND granularity
while implementing none of the "racily clean" re-check that makes that safe in real git. Two
writes inside one second whose contents are the same LENGTH are therefore invisible: the disk
says one thing and status reports nothing changed.

Not an edge case here. `replicas: 2` becoming `replicas: 3` is the same length, saving writes
on every edit, and the result is a design somebody cannot commit because the tool insists
there is nothing to commit. It reproduced on the second commit of the first test that made
two same-size writes. `walk` with `WORKDIR()` is no escape — `GitWalkerFs.oid()` ends in the
same `oid = stage.oid` — so `changes` hashes the working tree itself and consults no index at
all, which is what `status.ts` already claimed the model was.

`add` re-hashes correctly, verified separately. Committing was always going to write the right
bytes; the lie was only ever in the gate deciding whether there was anything to write.

#### Verification found what the tests could not, which is the argument for doing it

Everything was green — 1556 tests — and a reload silently destroyed uncommitted work.
`openWorkingCopy` preserved the tree, and the next line wrote the store over it; on a reload
that store is seeded from the SERVER's copy, so every uncommitted edit was replaced by
whatever the remote last had, after which the header reported "Pushed" over work that no
longer existed.

The comment defending it reasoned the store might be ahead after a rebase, so the first write
should be unconditional. It protected a rare case by destroying the common one. A working
copy that survives a reload IS step 0, and surviving means the tree is what you get back.

`fake-indexeddb` cannot model a reload, which is why nothing caught it — but it can model the
SITUATION, which is a second binding arriving over a surviving working copy with a store
seeded from the server. That test exists now and fails against the old behaviour.

#### Step 3's acceptance earned its wording

"Asserted against real `git` rather than against our own reader, because this is the escape
hatch and it has to work when everything else has not." That caught a bug the easy version of
the test would have missed completely: the bundle carried `refs/heads/*` and no `HEAD`, so
`git clone` landed on git's own default branch name with no commits on it. `isomorphic-git`
would have read that bundle back perfectly.

#### Step 2 was as thin as the scoping promised

"Free once there is a repository, which is the point" — four operations over
`isomorphic-git`, and the acceptance is one test: branch, edit, check out back, and the design
is what it was. Only `revert` needed writing out, because `isomorphic-git` has none, and it is
git's revert rather than Phase 15's: `revertCommand` undoes "scaled DB to 9" semantically and
dies with the session; this reverses a text diff and lives in the history forever.

Switching branches is offered only with a clean tree, and the guard is a disabled control
rather than a dialog. `checkout` overwrites uncommitted work exactly as git's does, so the
honest place to stop somebody is before they ask.

#### Two things it broke that were not its own

A revoked credential read as an ungranted installation — `listRepositories` turned every
failure into `[]`, and the page renders that as "you have not chosen repositories yet". A dead
token therefore sent somebody to GitHub to redo a consent step that was already correct, and
redoing it could not help. Found because it blocked this phase's verification for an hour.

And the naming standard that four sessions had been rediscovering by hand is written down and
enforced: a preposition may lead, never trail. `CS014` holds the line at warn over 132
existing findings, at error over the abbreviations and mechanism words that are all at zero.
The checker also stopped scanning `src` alone — `packages/kzkt/` had fifteen errors it had
never been shown.

1567 tests, 214 stories. Phase 32 is closed.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 32 — the working tree: git in the browser

**Closed 2026-08-25.** Full breakdown in `docs/roadmaps/32-the-working-tree.md`. A real repository in the
browser — `isomorphic-git` over `LightningFS` over IndexedDB — and with it the deletion the
phase existed for: Phase 31's debounce, floor, `wip:` messages and WIP-versus-checkpoint
split are gone, because all of them were scaffolding around a missing filesystem. There is
no timer anywhere in the replacement.

**Verified against a real repository, which found what 1556 green tests could not.** A
reload silently destroyed uncommitted work: the working copy was preserved and the store —
seeded from the SERVER's copy — was written over it one line later, after which the header
reported "Pushed" over work that no longer existed. `fake-indexeddb` cannot model a reload.
It can model the situation, and that test exists now.

**`statusMatrix` is unusable here and the reason generalises.** It reads a file's oid from
the index whenever stats match, comparing mtime at second granularity without git's
"racily clean" re-check — so two writes in one second with the same-LENGTH contents are
invisible. `replicas: 2` becoming `replicas: 3` is exactly that shape, which would have made
designs uncommittable while the disk plainly disagreed. `changes` hashes the working tree
and consults no index.

**Step 3's acceptance was written strictly and earned it.** Asserting the bundle against
real `git` rather than our own reader caught a missing `HEAD` ref that `isomorphic-git`
would have read back perfectly, and that `git clone` could not use at all.

Invariant 12 keeps its meaning and loses its mechanism: "IndexedDB is gone from the
codebase" was true from Phase 9 until this phase, and the invariant's own test — would this
storage let somebody use the tool across a reload with no ACCOUNT — is untouched, because
`proxy.ts` still gates every route.
