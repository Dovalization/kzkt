# Milestone 39.5 — git is real

The working copy becomes a clone. Commits are sent as commits, the sha means the same thing on
both sides, and the machinery that existed because neither was true goes.

## Status

**Scoped 2026-08-27. Not built.**

**This replaces a narrower Phase 39.5 scoped the same morning** — "a branch on the server is a
branch you can open", which hand-built what a fetch gives away. It is not superseded because it
was wrong; it is superseded because the spike that afternoon made its whole subject a consequence.
Its steps survive below as things that stop needing to be built.

## Why now

`docs/REAL-GIT.md` has the evidence and the numbers. In short:

- **`docs/BROWSER-GIT.md`'s §4 is falsified** — not its measurement, which reproduces, but its
  clause "within this architecture". The objection was that a proxy is a server and Phase 36
  deleted every server; Phase 36 deleted the DATABASE, and Next is already in the path of every
  repository-backed design read.
- **Measured end to end**: clone into IndexedDB through a ~60-line route in **1068 ms**, `main` at
  GitHub's own sha. Push works and the pushed sha is **identical** to the one computed locally.
- **Size is a non-issue**: ~0.44 KB per commit for a designs-shaped repository. Twenty thousand
  commits before it reaches ten megabytes.
- **GitLab is the same protocol**, so this shrinks the provider port rather than doubling it.

And BROWSER-GIT's own trigger fired first: _"If Phase 39 fetches enough of the remote to have a
shared ancestor, the object model starts doing work nothing else can."_ Phase 39 shipped without
one and says so.

## The argument, in one line

**It is net-subtractive.** It adds no capability. It removes the reasons several subsystems exist.

## What goes

Everything here exists because commits cannot be sent as commits, or because the sha is a fiction.

| Thing                                                  | Why it exists today                                     |
| ------------------------------------------------------ | ------------------------------------------------------- |
| `git-provider/push.ts` — `replayCommits`               | one REST write per commit, in order                     |
| `components/canvas/push-binding.ts`                    | the client half of that replay                          |
| `workspace/storage/push.ts` — `readUnpushed`           | walking to a tracking BASE, because shas cannot compare |
| `forkPoint` in `repository-actions.ts`                 | a branch the remote lacks has no parent to build on     |
| `markPushed` / `markCommitPushed` / `readRemoteSha`    | the `localOid → sha` correspondence                     |
| `inheritRemoteTracking`                                | a new branch inheriting a base it did not earn          |
| `openWorkingCopy`'s seeding + the `Snapshot of` commit | there is nothing to clone from                          |
| most of the superseded 39.5                            | a fetch returns every ref                               |

That is **996 lines** across four files, plus the parts of `working-copy.ts` and
`repository-actions.ts` above.

## What the port becomes

Eight methods today. Seven of them are git operations:

| Method             | Call sites | After                                                      |
| ------------------ | ---------- | ---------------------------------------------------------- |
| `listRepositories` | 7          | **stays** — an installation's grants are not a git concept |
| `readFile`         | 5          | read from the clone                                        |
| `readHead`         | 6          | `resolveRef`                                               |
| `listBranches`     | 1          | `listBranches({ remote })`                                 |
| `listTree`         | 1          | `walk`                                                     |
| `createBranch`     | 1          | `branch`                                                   |
| `deleteBranch`     | 1          | `deleteBranch` + push a deletion                           |
| `writeCommit`      | 2          | `commit` + `push`                                          |

**The port survives as what it always claimed to be and mostly was not: the things a PROVIDER
does that git does not.** Which repositories an installation grants, and where a design came from.

## Steps

### Step 0 — the proxy, with its three guards

`app/api/git/[...path]` forwarding to `https://<host>/<rest>` with Basic auth from the session's
connection — `x-access-token:<token>`, which is git's dialect and not the REST API's Bearer.

**The guards are the step, not a footnote.** A route that forwards a credential to a host named in
its own URL is an open relay until all three exist:

- **A host allow-list** — the hosts this session has connections for, and nothing else.
  `connectionByHost` is one third of this already: a host nobody connected has no token to leak.
- **A rate limit**, because the protocol carries no `X-RateLimit-*` and GitHub's secondary limits
  are undocumented. This is the app's only chance to see a wall coming.
- **A size cap**, so a large repository cannot be used to exhaust the server.

**Acceptance.** The proxy refuses an unconnected host, refuses an oversized body, and throttles.
Each proven by a test that fails without the guard.

### Step 1 — the working copy is a clone

`openWorkingCopy` stops seeding from bytes the page fetched and clones instead. The synthetic root
goes with it; so does `Snapshot of <branch>`.

**The migration is the hard part and it is not optional.** Every existing working copy in every
browser has a synthetic history that shares no commit with the remote. There is no merging the
two — the honest answer is to detect it and re-clone, and the honest UI is to say so rather than
silently discard. Anything uncommitted at that moment is the thing to protect.

**Acceptance.** A design opens from a clone; `main`'s sha equals the provider's; an existing
working copy migrates without losing uncommitted work.

### Step 2 — push sends a packfile

`git.push` over the proxy replaces `replayCommits` and everything on the table above.

**Acceptance.** A local commit's sha is the sha the remote holds afterwards — the property
measured in `docs/REAL-GIT.md` and the whole point of the phase.

### Step 3 — what falls out for free

- **Remote branches**, which is the superseded 39.5. A fetch returns every ref; the picker's union
  needs no second source, and "a branch checked out this way tracks nothing" stops being true.
- **`↓N` incoming counts**, deferred at Phase 38.5 because counting them needed a provider
  comparison and a refresh cadence. With a fetch it is `git.log` between two refs.
- **A merge base for Phase 39.** Not part of this phase — the conflict dialog keeps working
  unchanged, because two whole designs is still a good answer. But the option opens, and Phase 39
  said it could not exist.

## What this is not

**Not offline.** `proxy.ts` gates every route, so the app still needs the network to open at all.
This makes offline POSSIBLE for the first time; it does not deliver it.

**Not a change to the design format, the solver, or anything in `packages/kzkt`.** The engine does
not know what a repository is.

**Not a second substrate.** Half of this is worse than neither half: a real clone with a replay
push would keep both models and the fiction. The phase is not done until `push.ts` is deleted.

## Risks, kept sharp

- **It is a rewrite of tested, working code**, on a substrate that ships today. The tests are the
  mitigation and they are good: `tests/workspace/` and `tests/components/repository-binding.test.tsx`
  pin the behaviour that must survive, not the mechanism that implements it.
- **Rate limits become invisible.** Today the app can watch a budget approach zero. Afterwards it
  meets a wall without warning, which is why Step 0's throttle is a guard rather than a nicety.
- **The migration touches every existing working copy.** It is the one step that can lose somebody
  else's work, and it is the one to build first and test hardest.
- **Bandwidth moves onto our server.** Reads currently go GitHub → our server → browser as one
  small file; afterwards a clone's packfile takes the same path. The numbers say it is small; the
  numbers are from one repository with one design.

## Open, to answer at the gate

- **Whether `listTree` and the repository-browsing pages should also read from a clone.**
  `/designs/<host>/<path>` lists a repository's designs before anything is cloned, so it may
  genuinely still want the REST API — which would keep more of the adapter than the table above
  implies.
- **What the migration says to somebody with uncommitted work** on a synthetic history it is about
  to discard.
