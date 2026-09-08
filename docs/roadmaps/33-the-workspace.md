# Phase 33 — the workspace, and push

Several repositories in one browser, and work that reaches the remote on purpose rather than
as a side effect of committing.

## Status

**Scoped 2026-08-25.** Depends on Phase 32, which put a real repository in the browser and
left four things half-connected — listed below, all four found by reading the code rather
than by using it, and all four reachable by a person.

**Steps 0 and 1 ship independently of steps 2 and 3.** Push and pull fix defects in something
that is already live; the workspace surface and `scratch` add a surface that is not. If the
phase runs long, that is the seam to cut on, and the table in `docs/evidence/git-native.md` keeps one
number either way.

**Steps 0, 1 and 2 built and verified 2026-08-26**, against a real GitHub repository rather than
only against tests — the practice Phase 32 adopted, for the same reason. It found three more,
each of them invisible to a green suite:

- **Reconciling on open read the branch off the published snapshot.** On mount that still
  holds the PAGE's value, because the first refresh has not run — so a working copy left on a
  local branch would have had the default branch's files written over it and committed there.
  Every test starts on the branch the page names, so none of them could see it.
- **`isomorphic-git` silently drops a config write whose variable name contains a digit.** It
  validates with `/^[A-Za-z][A-Za-z-]*$/` where real git allows `[A-Za-z][A-Za-z0-9-]*`. The
  remote sha was keyed `kzkt.remote.<branch>`, so `main` was stored and `phase-33-branch-push`
  was not, with no error at all: a branch with a number in its name could be committed to and
  never pushed. It is a ref now, `refs/kzkt/remote/<branch>` — ref names take exactly the
  characters branch names do, and `writeRef` will hold an oid this repository does not have.
- **A push sent a target the Server Action refused.** One schema served both actions and
  required `designPath`, which `pushCommits` never reads, so every push answered "that is not
  a repository path" — about a field nothing looks at. The client test mocks the action and so
  never meets its parser. The caller's target is typed now, making it a compile error.

Verified end to end: a commit retried after a failed push lands; a commit on `sale-prep-2026`
creates that branch on GitHub, one ahead of `main`, under the message that was written; `main`
stays where it was.

**The repository state moved to a status bar along the bottom (2026-08-26)**, which is an
editor's, borrowed because the things it carries are the same things one carries. It replaced
a sentence in the header, and the sentence said less: "Only on this device" is seven states
under one label, so the two axes Phase 32 split apart arrived back at the reader fused — a
design with uncommitted edits AND an unpushed commit read as "Uncommitted", with the unpushed
commit invisible behind it. `main*` and `↑1` are two marks for two facts, in less space, and
the words come back only for the states `needsAttention` already names. The design's file name
is gone with it: it named the one thing on screen that was never in question.

**Covering it with stories found three more things**, which is the argument for the convention:

- **The bottom panel's collapse control sat inside `role="tablist"`**, which may contain
  nothing but tabs. Axe had never seen it, because no story had ever mounted the panel.
- **`isomorphic-git` needs a `Buffer` and Storybook's Vite does not supply one.** Next's client
  build does, so the app has always worked; under Vite the working copy threw on its first
  write, the binding caught it the way it catches a full disk, and the bar said "cannot reach
  the repository". A story asserting a `*` on the branch then PASSED — the tree was dirty
  because the repository was half created, not because anything had been edited. That is a
  story passing for the wrong reason, and it is what the assertion added beside it now
  forbids. `buffer` is a devDependency and `preview.tsx` assigns the global.
- **A failed push showed the reason and not the amount.** The count and the words were one
  item, so "Cannot reach the repository" appeared with nothing saying how much work it was
  about. Two items now, because they answer two questions — and the reason is on the item's
  `title`, the way an editor carries the detail.

The generic "could not write to this browser's storage" now carries what actually went wrong.
It was the same sentence for a quota, a revoked database and a bug in this code, and the one
time it fired that sentence was all there was to go on.

## Why this exists — four things Phase 32 left half-connected

Phase 32 shipped local branches, and shipped push as the tail of `commit()`. The two were
never joined, and the joins are all missing in the same direction: **git's account of where
work is and the app's account of it are two accounts.**

### 1. A commit on a local branch is pushed to the wrong branch, silently

`repository-binding.ts:149` destructures `branch` from the design's `RepositoryHome` once,
at bind time, and `commit()` passes that same value to `commitDesign` at `:307`. The branch
HEAD is actually on is tracked separately, in `at.branch`, and nothing reads it on the push
path.

So: start a branch, edit, commit. The local commit lands on the branch. The push writes the
branch's content **to the branch the design was opened at** — normally the default branch —
under a parent sha that has not moved, so the provider accepts it. There is no error. The
work somebody deliberately kept off `main` is on `main`.

Two smaller symptoms share the cause. `markPushed` (`:325`) and `readRemoteBase` (`:205`)
both use the same stale `branch`, so `refs/remotes/origin/<opened-branch>` is what a commit
on any branch is compared against — which means a design on a local branch reports `unpushed`
permanently, whatever it does.

### 2. A push that fails can never be retried

`commit()` is the only caller of `commitDesign`, and it returns at `:295` when there is
nothing to commit. So after an unreachable push the local commit exists, the state reads
`unpushed`, and **the only way to try again is to make another edit.** The state that
`local-repository-state.ts` calls "committed here, and nowhere else — the state the
milestone's own risk section is about" is the one state with no action attached to it.

### 3. A second local commit never reaches the remote under its own message

Push sends `store.getState()` — the current document — as one commit with the current
message. That is indistinguishable from replay while every push succeeds, because there is
never more than one commit outstanding. The moment one fails, two local commits share one
push, and the first one's message is gone: the remote gets the tip content labelled with the
last thing somebody typed.

`docs/roadmaps/32-the-working-tree.md` already decided the right answer — push "replays local commits through
the provider port" — and the code has never had more than one commit to replay.

### 4. The remote moving rebases the store, and not the repository

`design-provider.tsx:228` replays the session's commands onto the newer document when a
refresh brings a head this client has not committed against. That works, and the store
subscription writes the result to the working tree, so the FILE ends up right.

What is untouched is git. `refs/remotes/origin/<branch>` still points at the local commit the
old remote had, the local commits are still counted as unpushed, and the repository's history
has no record that the remote moved at all. The store learned; the repository did not.
`working-copy.ts` says this in its own words already — "what that cannot yet notice is the
remote having MOVED … reconciling the two is push and pull, which is Phase 33."

## Decided in scoping, 2026-08-25

### Commit and push stay one gesture, and push becomes an operation as well

Phase 32 fused them deliberately: "a local commit nobody pushed is work that lives in one
browser … offering 'commit' without 'push' would make that the default outcome of the most
common action." That reasoning is unchanged and the default button stays **Commit and push**.

What changes is that push exists on its own, reachable whenever there is something unpushed.
That is what defect 2 needs, and it costs the argument nothing: the risk was push being
_optional_, not push being _nameable_.

### Push replays commits, one remote commit per local commit

Recorded in Phase 32, built here. For each local commit not yet mirrored, in order: read its
version of the files, `writeCommit` with the previous replayed sha as parent, move the
remote-tracking ref.

**The cost is named rather than discovered.** Every `writeCommit` is three GitHub requests
against a secondary limit of 80 a minute and 500 an hour, so a long offline stretch is a slow
push. The port already reports `rate-limited` with a delay, and replay **stops on the first
non-`committed` answer** rather than pressing on.

**A partial push is therefore a real state, and it is allowed.** Git pushes a ref atomically
and this cannot, because it is N commits through an API that moves the ref each time. The
honest consequence: the remote may hold a prefix of your local commits. That is better than
the alternatives — squashing loses the messages this phase exists to preserve, and buffering
until every commit lands means a rate limit throws away work that had already arrived.
Because the remote-tracking ref moves per commit, a retry **resumes** rather than restarting.

Squash-beyond-N was considered and declined. It needs a rule for what the squashed message
says, and there is no honest answer: the whole point of a replayed commit is that somebody
wrote its message.

### Push goes to the branch HEAD is on, and creates it on the remote if it is not there

Defect 1's fix is one line; the interesting half is the branch that does not exist yet.
`writeCommit` answers `{ kind: "failed", reason: "no such branch" }` for one it cannot find,
which is correct for a typo and wrong for a branch somebody just started.

So the port grows the member it already predicted:

```ts
createBranch(repository: Repository, fromSha: string, name: string): Promise<BranchResult>
```

It was already written down under "Where this grows" in `port.ts`, attributed to Phase 32,
and Phase 32 turned out not to need it — local branching needs no provider. **Both providers
can do it**: GitHub `POST /git/refs`, GitLab `POST /projects/:id/repository/branches`. That
matters, because the port's rule is that it is the intersection, and a member GitLab cannot
implement is a bill the second adapter pays.

Widening `writeCommit` to create a missing branch was the alternative and was declined: it
makes one method mean two things, and it would turn a typo into a new branch.

### Pull is a read at the remote head, and there is no merge in this phase

There is no fetch, because there is no wire protocol — `docs/roadmaps/32-the-working-tree.md` settled that
push goes through the provider API rather than through a CORS proxy that would see every
design, and the same holds in the other direction. What a provider gives is `readHead` and
`readFile`, which is the design at the remote's current commit. That is enough for three of
the four cases and honestly short of the fourth:

- **Unchanged** — the head is what we based on. Nothing to do.
- **Fast-forward** — the remote moved and there is nothing local to lose: no unpushed
  commits, no uncommitted changes. Take the remote's bytes, commit them as the new base on
  the remote-tracking line, adopt them on the board. This is the ordinary case for somebody
  who edits the same design from two browsers.
- **Diverged** — the remote moved and there are unpushed commits. **The push is refused and
  the remedy is a branch.** That is git's own answer, spelled in git's own words, and the
  local branch machinery already exists; step 0 gives it a remote to land on. Opening the
  pull request is Phase 38's; getting the work off the collision and somewhere it survives is
  this phase's.
- **The semantic replay survives**, as the convenience path it already is. When a refresh
  brings a newer document and the local work is uncommitted session edits, replaying commands
  onto it is strictly better than a text merge — the commands are semantic, which is the
  whole reason Phase 15 exists. Its limit is now written down rather than implied: **it can
  only replay what the session's command log holds**, so an unpushed commit from yesterday is
  not something it can carry, and that case goes to the branch.

**Not a merge, and not a rebase.** `isomorphic-git` has a merge and a design wants the
structural three-way merge Phase 39 scopes. What this phase owes Phase 39 is unchanged: a
real base commit to merge from.

### The repositories on disk ARE the workspace — no manifest

`workspace.ts` has been a `Map<RepositoryId, Repository>` since Phase 32 and **has no
consumer**: nothing constructs one, nothing reads one. This is where it gets one.

The tempting shape is a manifest — one JSON file at the filesystem root listing each
repository's id, name and remote. It is declined, because git already stores all of it:

| What a workspace row needs | Where it already is                         |
| -------------------------- | ------------------------------------------- |
| the repository             | a directory under `/`                       |
| its remote                 | `git config remote.origin.url`              |
| its designs                | `*.design.yaml` in the working tree         |
| what is uncommitted        | `changes()`                                 |
| what is unpushed           | HEAD against `refs/remotes/origin/<branch>` |

A manifest would be a second record of every one of those, and a second record is a thing
that drifts. `isomorphic-git` has `addRemote`, `listRemotes` and `getConfig`, so the remote is
readable and writable where git keeps it. **`workspace.ts` stays pure and gains
`storage/workspace.ts`, which builds the Map by reading the disk.**

The consequence, accepted: listing a workspace costs a small read per repository rather than
one file read. At the number of repositories a person has open, that is not a number worth
optimising, and the version that needs optimising is the one with a cache and an invalidation
rule.

### `scratch` is `git init` with no remote, and publishing is `addRemote` plus a push

Phase 32 decided `scratch` is a repository rather than an absence, and recorded that nothing
creates one "because every design still arrives from a provider". This is where that stops
being true.

Creating one is `initRepository`, `writeFile`, `commit` — every operation in
`src/workspace/storage/` already takes a repository id and never asks whether it has a remote.
Only push does, which is exactly what that decision predicted.

**Publishing is the phase's own proof.** Pick a provider repository, `addRemote`, push — and
push is replay, so every local commit arrives with the message it was given. A scratch
repository with eleven commits becomes eleven commits on GitHub. Nothing special-cases it.

**`RepositoryHome` becomes a home with an optional remote**, mirroring `Repository.remote?`
one context over:

```ts
interface WorkspaceHome {
  workspaceId: string;
  repositoryId: string;
  designPath: string;
  author: { name: string; email: string };
  /** Absent is a real state: a repository with zero destinations. */
  remote?: { gitProvider; host; projectPath; branch; headSha; text };
}
```

`workingCopyId(home)` — which today slugs a provider address — becomes `home.repositoryId`,
computed on the server for a remote home and stored for a scratch one.

**The scratch canvas has no server render, and that is the point rather than the cost.** A
design in IndexedDB cannot be seeded by a Server Component, so `/workspace/[repositoryId]`
reads the file on the client and mounts the canvas after. Every canvas in this app is
server-seeded today; this is the first that is not — and Phase 35 makes it the only kind
there is. Building it here for one case is the cheap version of building it there for all of
them.

## Risks, named rather than discovered

### A scratch design is one browser and nothing else

Phase 32 named eviction as a risk for a working copy whose commits reach a remote. A scratch
repository has no remote, so eviction is not "you lose the uncommitted tail", it is **you lose
the design**. Three things, all in this phase:

- The workspace surface says it in words, per repository, not as a general warning somewhere.
- `requestPersistentStorage`'s denial is surfaced where a scratch repository is created, not
  only where the first one was. **This one did not actually ship with the phase**, which an
  audit found on 2026-08-26: the function had no caller anywhere in `src/`, so the denial
  reached nothing while this line said it did. Landed in `92b64ab`, along with the rename —
  it is a `persistent-storage` PERMISSION in the Storage Standard's terms, not a property of
  the data. `docs/evidence/scope-browser-storage.md` §3.
- **The bundle is one click from the row**, not only from inside a design's popover.

### "Publish" is the first thing here that creates something in somebody's account

Everything Phases 29–32 write goes to a repository the user already chose, on an installation
they consented to. Publishing a scratch repository picks a target from the same list and
writes to it the same way — so the permission story is unchanged — but it is the first action
whose subject did not previously exist on the provider. It states the target repository, the
branch and the number of commits before it runs.

### A partial push is a state somebody can be in

Written above as an accepted cost. It needs to be legible rather than merely permitted: the
indicator says how many commits are still local, and retrying resumes.

## What this is not

**Not merge.** Diverged means a branch. Phase 39 is the merge, and this phase's job is to
leave it a real base.

**"A real base" means a local one, and `docs/roadmaps/32-the-working-tree.md` is right that it is not a
shared ancestor.** _(Reconciled 2026-08-26.)_ That milestone says "a true merge base is
exactly what a snapshot does not give", and read beside this sentence the two look like a
contradiction. They are about different things. A working copy's history begins at a
synthetic snapshot, so it has no ancestry in common with the remote — that is 32's point and
it stands. What this phase leaves is narrower and is the half a merge can actually use:
every local commit descends from a commit that is HERE, and a diverged push is refused rather
than replayed onto a stranger's work, so nothing in the local line is ever built on a commit
whose content nobody in this browser has seen. Phase 39 still needs real history to merge
against a remote branch, which needs the smart-HTTP path or a bulk object fetch — deferred by
32, not delivered here.

**Not a fetch.** No wire protocol, no CORS proxy — unchanged from Phase 32, in both
directions.

**Not multi-device sync.** Push and bundle, and nothing pretending otherwise.

**Not a merged design list.** `docs/roadmaps/30-the-provider-port.md` declined a list that blends provider
repositories with local ones, because it needs an index cache and the webhooks to invalidate
it. The workspace surface lists **what is in this browser** and reads no provider API at all,
which is a different question and needs no cache.

**Not a change to what "New design" does.** It still creates a Postgres design. Making scratch
the default for new designs is Phase 34/35's, after migration, so that there are not two kinds
of new design to migrate.

## The modules, and what each one owns

```
src/workspace/
  workspace.ts              gains its first consumer. Still pure.
  storage/
    workspace.ts            the Map, read off the disk. browser-only
    remote.ts               addRemote / listRemotes / the url. browser-only
    push.ts                 which commits are unpushed, in order.  browser-only
src/git-provider/
  port.ts                   + createBranch
  storage/github/adapter.ts + POST /git/refs
src/components/workspace/
  workspace-list.tsx        the repositories in this browser, and their state
  publish-dialog.tsx        give a scratch repository a remote
src/app/workspace/
  page.tsx                  the list
  [repositoryId]/page.tsx   a design with no server render
```

## Steps

### Step 0 — push is an operation, and it goes where HEAD is

The four fixes above that are about push: the branch HEAD is on, replay in order, resume after
a failure, and `createBranch` on the port for a branch the remote has never seen.

**Acceptance.** Start a branch, commit twice, push once — the remote has that branch, with two
commits, carrying both messages. Make the provider fail on the second: the remote holds the
first, the indicator says one commit is still local, and pushing again sends exactly that one.
Committing on a branch never writes to the branch the design was opened at — asserted
directly, because that is defect 1 and a test that only checks the happy path would pass over
it.

### Step 1 — pull, and the three cases it has

`readHead` before a push; fast-forward when there is nothing to lose; refuse and offer a
branch when there is. The semantic replay keeps its job and gains the missing half: when it
runs, `refs/remotes/origin/<branch>` moves too, so git's account and the store's agree.

**Acceptance.** A design edited in a second browser is picked up by the first with no
uncommitted work, and the local log shows the remote's commit rather than a rewritten one.
With unpushed work, the push is refused, the reason is git's, and the offered branch carries
the work. After a semantic replay, `basedOn` and the remote-tracking ref say the same thing —
which is defect 4, and asserting it on the ref rather than on the store is what makes the test
about the defect.

### Step 2 — the workspace, read off the disk

`storage/workspace.ts` builds the Map from the directories under `/`, their remotes and their
designs. `/workspace` lists them: name, remote or "No remote", what is uncommitted, what is
unpushed, a bundle, and the designs inside.

**Acceptance.** Two designs in two different repositories, both open at some point, both
listed with their own state — and a repository with unpushed commits says so on a page where
nobody has the design open. `workspace.ts` has a consumer.

**Built 2026-08-26.** `readWorkspace` walks the directories under `/`, keeps the ones with a
`.git`, and reads each one's remote out of `remote.origin.url`; `readRepositories` adds what is
in it and how it stands. `/workspace` is a client route because the answer is in IndexedDB —
the first page in this app whose content no server render can produce, which is the shape
Phase 35 makes ordinary.

**The manifest stayed unwritten and the origin needed one extra field.** A URL says where a
repository is and not WHICH provider is on the other end — `https://git.example.com/t/a.git`
could be either, and the design route is keyed by provider — so `kzkt.gitProvider` sits beside
it in config. A fixed name, which is what config is for, and not the branch-keyed shape the
library's variable-name regex silently breaks on.

**The pairing fix landed with it**, per the gate answer below. It is the case with LOCAL WORK
that needed it: a clean copy was already handled by fast-forwarding, which records the pair on
its way through — so the first version of the test passed with the pairing deleted, and had to
be rewritten around a commit that had not travelled.

### Step 3 — `scratch`, and publishing it

A repository with no remote: created, edited, committed, bundled. Then given a remote, and
pushed.

**Acceptance.** A design created with no provider survives a reload, commits, and produces a
bundle `git clone` reads — the same assertion Phase 32's step 3 makes, against real `git`,
because for a scratch repository the bundle is the only way out. Publishing it to a repository
puts every local commit there, in order, with its own message. Nothing on the local side
special-cases the absence of a remote except push.

**The first half is built (2026-08-26)**: created, edited, committed, reloaded, bundled, and
honest about having nowhere to push. Verified in a browser — a design named in the workspace
lands on `/workspace/local-<id>?design=<name>`, commits, and comes back after a reload with
its commit.

**`RepositoryHome`'s remote became optional**, mirroring `Repository.remote?` one context over.
That is the whole of the type change, and everything the decision predicted held: `ready` skips
`openWorkingCopy` and `reconcile` for a repository with nothing to reconcile against, `push`
returns early, and no other operation asks. The status bar grew one item — `No remote`, in the
loud tone, because `unpushed` reads "committed here, and nowhere else" and with no remote there
is no somewhere.

**A repository holds MANY designs — asked and confirmed 2026-08-26.** It was already true
everywhere except the one place it mattered: a design's identity is its path (`docs/reference/FORMAT.md`
§3), `discoverDesigns` returns a list, the repository page lists them, and the wedge depends on
it — designs live beside the code they describe, and a service repository holds a few.

Publishing did not act like it. It renamed the local directory to the one the address maps to,
so a copy with ONE design in it became "the working copy of acme/platform" — missing every
other design that repository holds — and where a copy already existed the rename refused and
left two working copies of the same repository side by side. Both were visible in a real
workspace within an hour of shipping.

**The fix is to let go rather than to rename.** The commits are on the remote by the time
publishing finishes, so the design is an ordinary design in an ordinary repository, and its
working copy is built the way every other one is: from the remote, when it is opened. Nothing
is lost — the local shas differ from the replayed ones and nothing compares them, and the
messages and content are what travelled. Only when EVERYTHING landed: a partial push leaves
commits that exist here and nowhere else.

**One repository per LOCAL design survives that**, and for a reason the confirmation does not
touch. A repository somebody already has is a place their designs go together; one created here
has no such shape to fit. It also keeps "publish this design" meaning exactly that — a local
repository holding several would make publishing ambiguous about how much of it travels. Open,
deliberately: whether a second local design should be able to join an existing local
repository.

**`forgetRepository` is how anything leaves a workspace**, and it had to exist before this
could be tidied at all: a workspace with no door accumulates whatever is put in it, which is
how a directory named after an absent value sat in one with nothing that could remove it. The
warning is about what has no other copy rather than about the act — a repository with a remote
and nothing outstanding is a clone of something that still exists, and only the only-copy case
asks for the name typed out.

**Publishing is built (2026-08-26), and it is a push.** There is no upload path of its own:
the repository gets an origin, and every commit in it replays through the same loop step 0
built. `readUnpushed` grew one arm to say so — a line the remote has NOTHING of answers with
its whole history and no parent, which is what git does for a branch the remote does not have.
Half a pair recorded is deliberately not that: it is the pre-tracking copy, and pairing those
two is `reconcile`'s content test rather than a licence to replay.

**The directory moves last.** A repository created here has an id nobody chose, and the design
route looks for a working copy under `toRepositoryId` of the address — so publishing renames
the directory, and the copy is findable there with its history rather than orphaned beside a
fresh clone. It refuses rather than merging when a copy of that repository is already present,
and the refusal is not fatal: the commits are on the provider by then, and saying so beats
undoing a push to tidy a name.

**A defect was written on purpose and found by using it.** The picker's first version dropped
per-connection failures — "a picker only needs things to pick from" — so a REJECTED credential
rendered as "KZKT is not installed on any repository yet", sending somebody to re-grant access
that was never the problem. That is the exact conflation this arc already removed from
`listRepositories` (`docs/roadmaps/32-the-working-tree.md`), reintroduced one surface over. `listPublishTargets`
has three arms now, and the dialog offers the one remedy that helps: sign in again.

**Publishing to a real repository broke its own promise on the first line.** The first commit
arrived as "Initialize repository" instead of the name the design was given. `parentSha:
undefined` meant two things at once — "I have no parent" and "this repository is empty" — and
the second sent every such write down the Contents-API bootstrap, which carries a message of
its own. The adapter asks the repository now: a branch that exists is a parent to build on,
and only its absence is a bootstrap. The bootstrap's own message survives for the case it was
written for — two commits both saying "Add design: X" reads as the same thing happening twice
— and is used only when a second commit follows.

**Nothing had ever tested the adapter**, which is why an eight-line branch could mean the
wrong thing for two phases. `tests/git-provider/github-adapter.test.ts` covers how a commit
finds its parent, with the client mocked at the seam the port already has.

Verified end to end afterwards: a local design published to `Dovalization/test-kzkt-repo`
arrives as `Add design: Search read path`, authored as the user.

## Done when

- A commit lands on the branch it was made on, locally and remotely, and never anywhere else.
- A push that failed can be retried without inventing an edit, and resumes rather than
  restarts.
- Every local commit reaches the remote under its own message.
- The repository learns that the remote moved, not only the store.
- A workspace holds several repositories and there is somewhere to see them.
- A design can exist with no remote, and can be given one afterwards.
- No invariant text changes. Invariant 12's amendment already covers a working copy and its
  remote as one home, and a repository with no remote is still a git repository — the test it
  has to pass, whether the tool works across a reload with **no account**, is untouched
  because `proxy.ts` still gates every route.

## What it does to the phases after it

| Phase | Effect                                                                                    |
| ----- | ----------------------------------------------------------------------------------------- |
| 34    | migration gains a destination that is not a provider — a design can move to `scratch`     |
| 35    | the client-loaded canvas built here for scratch is what every design uses                 |
| 37    | smaller again: the panel reads a local log that push no longer rewrites                   |
| 38    | a PR needs a source branch on the remote; `createBranch` and replay are what put it there |
| 39    | unchanged — this phase deliberately leaves merge alone, with a real base to merge from    |

## Open, to answer at the gate

- ~~**Whether a partial push should be undoable.**~~ — **answered 2026-08-26: no, and the
  reason is a rule this arc already keeps.** Taking a prefix back means moving the remote's ref
  BACKWARDS, which is a force-push — and the adapter refuses one by name: "No `force`. A
  non-fast-forward is somebody else's commit, and the answer is to rebase onto it rather than
  to overwrite it." A partial push is not somebody else's commit, but the ref move is the same
  move, and having one caller allowed to make it is how the rule stops being a rule.

  The remedy is to finish rather than to reverse, and it already exists: replay resumes from
  what landed, so pressing push again sends exactly the rest. What was missing was saying how
  much is still here, and the count beside the reason is that.

- ~~**What the workspace does with a repository whose designs it cannot parse.**~~ —
  **answered 2026-08-26: the name is a prefilter and the route is the answer**, which is the
  rule `git-provider/tree.ts` already states in those words.

  Listing counts `*.design.yaml` by NAME, which is cheap and is what the format makes
  meaningful — `docs/reference/FORMAT.md` §3 puts a design's identity in its path. Deciding by CONTENT
  is `discoverDesigns`' job and costs a read of every file in every repository to draw a list.
  A file that turns out not to parse is discovered where it is opened, and `LocalDesign`
  already answers that with a state of its own rather than an empty canvas.

  The cost, accepted: a row can overstate its design count until somebody opens one. That is
  the same trade the repository browser makes, and the alternative is a listing that reads
  every file to avoid being wrong about a number.

- **Whether `/workspace` and `/repositories` should be one page.** — **carried into Phase 37
  rather than answered here.** They answer different questions and merging their LISTS is the
  cached index `docs/roadmaps/30-the-provider-port.md` declined; what is genuinely unresolved is whether a
  person looking for their designs should have to know which question they are asking. That is
  a judgement about the surface rather than about the data, and Phase 37 is the pass that makes
  it. `ROADMAP.md`
- **Whether OPFS should replace LightningFS.** Carried forward from Phase 32 for a second
  phase, and now with a trigger rather than an intention: **measure when a workspace listing
  is slow enough to notice.** `readRepositories` does a handful of reads per repository and
  `changes` hashes every file in a working tree, so the listing is the first thing that will
  feel it. Nothing has yet.

- **Whether a second local design should join an existing local repository.** New, and raised
  by the confirmation above. One repository per local design is what ships, because a
  brand-new design has nothing to join and because it keeps "publish this design" meaning
  exactly that — a local repository holding several makes publishing ambiguous about how much
  travels. The shape that would settle it is somebody with two local designs that belong
  together, and nobody has been able to have that yet.
- ~~**What a working copy made before push tracking should do.**~~ — **answered 2026-08-26:
  pair it when the content still matches, and only then.** What fell out was: a clean tree
  self-heals, because reconciling on open finds no recorded sha, treats the branch as moved and
  fast-forwards; one with local work cannot push, and the bundle is the way out. The first half
  is right. The second is righter than it looks and still not right enough.

  **There is a real test available, and it is not a guess.** The old code wrote
  `refs/remotes/origin/<branch>` at the moment it snapshotted the remote's files, so that
  commit's CONTENT is what the remote held then. Compare it against what the remote holds now —
  the page already carries those bytes. If they match, the remote has not moved since, and
  `home.headSha` is a correct partner for that base.

  **Correct by the pair's own definition**, which is what makes this sound rather than
  convenient: `markPushed` records "the local commit whose content the remote has", and nothing
  in this product compares shas across that boundary. Content equality is exactly the
  relationship the pair asserts, so establishing it by content is not a weaker version of the
  test — it is the test.

  When the content does NOT match, the remote moved while this copy had work, which is the
  diverged case the phase already answers: start a branch, and the bundle behind that. So the
  stuck state stops being "your copy predates a feature" and becomes "your branch and the
  remote have both moved", which is a thing that is actually true and that Phase 39 is for.

  **Built with step 2.** The case it was needed for is the one with LOCAL WORK — a clean copy
  fast-forwards and records the pair on the way through, which is why the first version of its
  test passed with the pairing deleted.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 33 — the workspace, and push

Phase 32 shipped local branches, and shipped push as the tail of `commit()`, and never joined
the two. Scoping found four defects before a line was written, all leaning the same way: **git's
account of where work is and the app's account of it were two accounts.**

A commit made on a local branch was pushed to the branch the design had been OPENED at —
silently and successfully, because the parent sha had not moved. Work deliberately kept off
`main` landed on `main`. A push that failed could never be retried, because `commit()` was the
only caller of the write path and returns early when there is nothing to commit, so the one
state the risk section is about had no action attached to it. A second local commit never
reached the remote under its own message. And a refresh that brought a newer head replayed the
command log onto it and left the tracking refs pointing where the old remote had been.

Four defects, one shape: the app knew and the repository did not.

#### Four more came from using it, which is now the habit

Everything above was found by reading. Everything below was found by opening a real design in a
real browser against a real repository, which is what Phase 32 started doing and what this
phase confirms is not optional.

**Reconciling on open read the branch off the published snapshot.** On mount that still holds
the PAGE's value, because the first refresh has not run — so a working copy left on a local
branch would have had the default branch's files written over it and committed there. Every
test starts on the branch the page names, so none of them could see it.

**`isomorphic-git` silently drops a config write whose variable name contains a digit.** It
validates with `/^[A-Za-z][A-Za-z-]*$/` where real git allows `[A-Za-z][A-Za-z0-9-]*`. The
remote's sha was keyed `kzkt.remote.<branch>`, so `main` was stored and `phase-33-branch-push`
was not, with no error at all: a branch with a number in its name could be committed to and
never pushed. It is a ref now — `refs/kzkt/remote/<branch>` — because ref names take exactly
the characters branch names do, and `writeRef` will hold an oid the repository does not have.

**A push sent a target the Server Action refused**, with a message about a field nothing reads.
One schema served both actions and required `designPath`, which `pushCommits` never touches. The
client test mocks the action and so never meets its parser; the schemas are split now and the
caller's target is typed, which makes it a compile error.

**Publishing recorded its first commit as "Initialize repository."** `parentSha: undefined` meant
two things at once — "I have no parent" and "this repository is empty" — and the second sent
every such write down the Contents-API bootstrap, which carries a message of its own. Harmless
while the only parentless caller was a genuinely empty repository. Publishing sends a history
the remote has nothing of into a repository that usually does, so the one promise publishing
makes was broken on its first line. Nothing had ever tested the adapter, which is how an
eight-line branch could mean the wrong thing for two phases.

#### And two more came from writing stories

The status bar had no story, and covering it found things.

**The bottom panel's collapse control sat inside `role="tablist"`**, which may contain nothing
but tabs. Axe had never seen it, because no story had ever mounted the panel.

**`isomorphic-git` needs a `Buffer` and Storybook's Vite does not supply one.** Next's client
build does, so the app had always worked. Under Vite the working copy threw on its first write,
the binding caught it the way it catches a full disk, and the bar said "cannot reach the
repository" — at which point a story asserting a `*` on the branch PASSED, because a
half-created repository has a dirty tree too. A story passing for the wrong reason is the
failure the suite exists to prevent, and it took four attempts to find because the message it
reported was `"Could not write to this browser's storage."` for every possible cause. It carries
the real one now.

#### The status bar, and what a sentence could not say

The repository state was a sentence in the header — "Only on this device" — and the sentence
said less than two marks do. Seven states under one label meant the two axes Phase 32 split
apart arrived back at the reader fused: a design with uncommitted edits AND an unpushed commit
read as "Uncommitted", with the unpushed commit invisible behind it.

It is an editor's status bar now: `main*` for a tree that differs from its last commit, `↑1`
for a commit that has not travelled, and the words back only for the states `needsAttention`
already names. The design's file name went with it — it named the one thing on screen that was
never in question.

Putting the branch and the commit side by side then exposed a third thing: the sha was
server-rendered for the DEFAULT branch, so on `sale-prep-2026` it printed `main`'s. Nobody could
see that while the branch was not on screen.

#### A repository holds many designs, and publishing did not act like it

Asked at the gate and confirmed. It was already true everywhere else — a design's identity is
its path, `discoverDesigns` returns a list, the repository page lists them, and the wedge depends
on it.

Publishing renamed the local directory to the one the address maps to, so a copy with ONE design
in it became "the working copy of acme/platform", missing every other design that repository
holds. Where a copy already existed the rename refused and left two working copies of the same
thing side by side. Both were visible in a real workspace within an hour of shipping.

The fix is to let go rather than to rename. The commits are on the remote by the time publishing
finishes, so the design is an ordinary design in an ordinary repository and its working copy is
built the way every other one is. Only when everything landed — a partial push leaves commits
that exist here and nowhere else.

`forgetRepository` came out of the same conversation and had to exist before any of it could be
tidied: a workspace with no door accumulates whatever is put in it, which is how a directory
named after an absent value ended up in one with nothing that could remove it.

#### What it leaves

Four steps, all shipped: push is an operation that goes where HEAD is and carries every commit;
pull takes the remote's newer state when there is nothing to lose and refuses with git's own
reasoning when there is; a workspace holds several repositories, read off the disk with no
manifest anywhere; and a design can start with no remote at all and be published later, which
is a push and nothing else.

`/workspace/[repositoryId]` is the first canvas in this app with no server render. Phase 35
makes that the only kind there is.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 33 — the workspace: several repos, and push

**Closed 2026-08-26.** Full breakdown in `docs/roadmaps/33-the-workspace.md`. Phase 32 shipped local
branches and shipped push as the tail of `commit()`, and never joined the two. Scoping found
four defects, all in one direction — **git's account of where work is and the app's account of
it are two accounts**:

1. **A commit on a local branch is pushed to the branch the design was opened at**, silently
   and successfully, because `repository-binding.ts` reads `branch` off the home once at bind
   time and never off HEAD. Work deliberately kept off `main` lands on `main`.
2. **A failed push can never be retried.** `commit()` is the only caller of `commitDesign` and
   returns early when there is nothing to commit, so the one state the risk section is about —
   committed here and nowhere else — is the one with no action attached.
3. **A second local commit never reaches the remote under its own message.** Push sends the
   current document as one commit, which is indistinguishable from replay only while every
   push succeeds.
4. **The remote moving rebases the store and not the repository.** The file ends up right and
   `refs/remotes/origin/<branch>` still points where the old remote was.

The phase is those four, plus the two things Phase 32 recorded as deferred to it: **the
workspace gets several repositories** — `workspace.ts` has had a `Map` and no consumer since
Phase 32 — and **`scratch` becomes reachable**, a repository with no remote that can be given
one afterwards, where publishing is `addRemote` plus a push and every local commit arrives
with the message it was written with.

Two decisions worth naming here. **No manifest**: git already stores the remote, the designs
are the files, and the workspace is built by reading the disk rather than by keeping a second
record that drifts. And **a partial push is a real state and is allowed** — push is N commits
through an API that moves the ref each time, so the remote can hold a prefix; a retry resumes
rather than restarts, which is better than squashing (loses the messages) or buffering (a rate
limit throws away work that had already arrived).

All four steps shipped, and the phase produced more defects than plan. **Four more came out of
using it against a real repository**, which is now this project's habit: reconciling on open
read the branch off the published snapshot rather than off HEAD, so a copy left on a local
branch would have had the default branch's files written over it; `isomorphic-git` silently
drops a config write whose variable name contains a digit, so a branch called
`phase-33-branch-push` could be committed to and never pushed; a push sent a target the Server
Action refused, about a field nothing reads; and publishing recorded its first commit as
"Initialize repository" because `parentSha: undefined` meant both "I have no parent" and "this
repository is empty".

**Two more came out of writing stories**, which is the argument for the convention: the bottom
panel's collapse control sat inside `role="tablist"`, and `isomorphic-git` needs a `Buffer` that
Next supplies and Vite does not — under which a story asserting an uncommitted mark PASSED,
because a half-created repository has a dirty tree too.

**A repository holds many designs**, asked at the gate and confirmed. It was already true
everywhere except publishing, which renamed a one-design local copy into "the working copy of
acme/platform" and left two copies of one repository where a copy already existed. Publishing
lets go of its local copy now: the commits are on the remote, so the design is an ordinary
design in an ordinary repository. `forgetRepository` is how anything leaves a workspace, and it
had to exist before any of this could be tidied — a workspace with no door accumulates whatever
is put in it.
