# Milestone 39.5 — git is real

The working copy becomes a clone. Commits are sent as commits, the sha means the same thing on
both sides, and the machinery that existed because neither was true goes.

## Status

**Scoped 2026-08-27, and both open questions decided the same day** — browsing clones too, and
uncommitted work at migration goes to Phase 39's conflict dialog. See the sections marked
_decided_.

**Built and closed 2026-08-27.** All four steps. Steps 1 and 2 landed as ONE commit and had
to: a real clone with a replay push keeps both models and the fiction, which is the half-state
"What this is not" rules out. The marker proves it rather than the argument — `isPreMigration` reads
`refs/kzkt/*`, and a replay would keep writing that namespace into freshly cloned repositories, so
the two steps are inseparable by construction.

**Net −1658 lines across the phase**, and the port is one method.

**This replaces a narrower Phase 39.5 scoped the same morning** — "a branch on the server is a
branch you can open", which hand-built what a fetch gives away. It is not superseded because it
was wrong; it is superseded because the spike that afternoon made its whole subject a consequence.
Its steps survive below as things that stop needing to be built.

## Why now

`docs/evidence/real-git.md` has the evidence and the numbers. In short:

- **`docs/evidence/browser-git.md`'s §4 is falsified** — not its measurement, which reproduces, but its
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

| Method             | Call sites | After                                                                  |
| ------------------ | ---------- | ---------------------------------------------------------------------- |
| `listRepositories` | 7          | **the only survivor** — an installation's grants are not a git concept |
| `readFile`         | 5          | read from the clone                                                    |
| `readHead`         | 6          | `resolveRef`                                                           |
| `listBranches`     | 1          | `listBranches({ remote })`                                             |
| `listTree`         | 1          | the clone's tree — see "browsing clones", below                        |
| `createBranch`     | 1          | `branch`                                                               |
| `deleteBranch`     | 1          | `deleteBranch` + push a deletion                                       |
| `writeCommit`      | 2          | `commit` + `push`                                                      |

**The port survives as what it always claimed to be and mostly was not: the things a PROVIDER
does that git does not.** Which repositories an installation grants, and where a design came from.
One method, and with it most of `github/adapter.ts` and the GitLab twin that never had to be
written.

### Browsing clones too — decided 2026-08-27

`/designs/<host>/<path>` lists a repository's designs before anything has been cloned, so it was
the one plausible reason to keep `listTree` and `readFile` on the port. It does not.

**Measured.** A clone of `test-kzkt-repo`: **853 ms / 36 KB** at depth 1, **750 ms / 64 KB** in
full. Two things fall out. The design files are simply THERE — a listing needs no separate call —
and the shallow clone was **slower than the full one**, because at this size round trips dominate
bytes. So there is probably no reason to fetch shallowly at all, which removes a decision rather
than adding one.

**Browsing then opening is the common path**, and cloning at browse time makes the open cost zero
requests instead of two. What it costs is somebody who bounces off three repositories without
opening anything: three clones, about 108 KB and two and a half seconds of work nobody used.
Accepted — that is the uncommon path, and it is cheap in absolute terms.

The alternative that was rejected outright is browsing from a cache when one exists and from REST
otherwise. It is the fastest and it makes the answer depend on whether you happened to open a
design earlier, which is the state-dependent behaviour this codebase keeps deleting.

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

**Built 2026-08-27**, and the guards found two holes that the tests written alongside them did not.

**A browser folds the traversal before the guard can see it.** `upstreamUrl` refuses a `..`
segment and a test pinned that, and the live probe came back `403 Please upgrade your git client.`
— which is GitHub's sentence, not a refusal, so the request had been forwarded. The browser
normalises `owner/../info/refs` to `info/refs` before it is ever sent, so what arrived was a
well-formed path naming no repository. The fix is a second question the guard was not asking: what
is left after the endpoint has to be an owner and a name.

**And the size cap did not cap anything a client chose not to declare.** It read `Content-Length`
and answered `true` when there was none — which is right for a GET and is a hole for a POST, since
the route then buffered the body whole to find out how big it was. The cap is only enforceable
because a declared length is one the HTTP parser itself enforces, so a body that declares nothing
is refused rather than measured. The restriction is free twice over: `isomorphic-git` sends a
`Uint8Array`, which `fetch` always gives a length, and Chrome refuses to send a streaming body over
plain HTTP at all — the probe for that case never left the browser.

**Both were found by probing the running route rather than by review**, which is the note worth
keeping: every one of these guards passed its unit test while the composition of them leaked.

### Step 1 — the working copy is a clone

`openWorkingCopy` stops seeding from bytes the page fetched and clones instead. The synthetic root
goes with it; so does `Snapshot of <branch>`.

**The migration is the hard part and it is not optional.** Every existing working copy in every
browser has a synthetic history that shares no commit with the remote. There is no merging the
two, so it must be detected and re-cloned.

**Uncommitted work goes to the conflict dialog — decided 2026-08-27.** It is literally the
situation Phase 39 shipped for: two designs, no common ancestor, take theirs / keep mine / replay
mine. The migration needs no new surface, no new copy and no new decisions, and the machinery was
built and verified the same day.

Two things that follow from reusing it rather than assuming:

- **The copy is wrong and must vary.** "`main` moved under your work" is not what happened — the
  branch did not move, the substrate did. The dialog needs a second framing for this case, which
  is a prop rather than a fork.
- **"Keep mine" means something slightly different.** After migration there is no synthetic
  history to branch from; keeping means writing the local design onto a branch of the CLONE and
  pushing it. That is the same three calls, against a different starting point.

Rejected: downloading a `.bundle` first — honest and a dead end, since nothing in the app reads
one back. And refusing until the working copy is clean, which is the rule every other destructive
path here follows and is unavailable: somebody opens the app to find the upgrade, so there was no
earlier moment at which they could have complied.

**Acceptance.** A design opens from a clone; `main`'s sha equals the provider's; a working copy
with uncommitted work migrates into the conflict dialog and all three answers land.

**Built 2026-08-27.** `openWorkingCopy` clones; the synthetic root, its `Snapshot of <branch>`
message and the `kzkt@localhost` author are gone. The migration detects a pre-39.5 copy by the
fiction's own refs and re-clones, sending uncommitted work to the conflict dialog with
`diverged.reason = "migrated"`.

**The gate's open question is answered: the dialog is TOLD.** Inferring it was the alternative and
the state is genuinely identical — two designs, no shared commit — but "the branch moved under your
work" is false for a migration, where the branch did not move and the substrate did. One state
meaning two things is how the branch address went wrong once already.

**Verified live before wiring, and the detection against real data.** A clone through the guarded
proxy into IndexedDB in 1548 ms, at GitHub's own sha, 71 commits, all four branches. The marker read
`false` for both scratch repositories in a real browser and `true` for the remote-backed one, whose
head was `e190d2c9` against the remote's `e2a266e5` — the fiction, visible.

### Step 2 — push sends a packfile

`git.push` over the proxy replaces `replayCommits` and everything on the table above.

**Acceptance.** A local commit's sha is the sha the remote holds afterwards — the property
measured in `docs/evidence/real-git.md` and the whole point of the phase.

**Built 2026-08-27**, and it deleted more than the table predicted. `forkPoint` went because a
branch the remote lacks is created by pushing to it. `inheritRemoteTracking` went because counting
against the objects the remote HOLDS needs no fork point copied onto a new branch — the union over
`refs/remotes/origin/*` answers it. And the partial-push protocol went entirely: a packfile lands or
throws, so "partly published" stopped being a state, a toast, and a rule about when discarding was
safe.

Two Server Actions lost their last caller with it — `readRemoteDesign`, because a fetch brings the
objects, and `pushCommits`.

### The layout followed, and that was not planned

Three modules were named for a substrate that no longer existed: a `push.ts` that could not push, a
`working-copy.ts` holding three unrelated things once its snapshot machinery went, and a
`publish.ts` that was a replay protocol reduced to three calls. `workspace/storage/` is one module
per git noun now — working tree, history, refs, remote, repositories. `CLAUDE.md` has the table and
the ordering constraint that decided where `publishTo` lives.

### Step 3 — what falls out for free

**Built 2026-08-27, and "for free" was accurate.** Every item below cost less than its
scope paragraph.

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

Both of the scope's questions were decided the same day, above. What is left is one thing the
decisions created rather than left behind:

- ~~Whether the conflict dialog should be told it is a migration, or infer it.~~ **Answered in the
  build (2026-08-27): told.** `diverged.reason` carries `"migrated"`. See Step 1.

  **And answered by HALF, which running the path found.** The binding passed the reason and the
  dialog never read it, so a migration still opened under "main moved under your work" — the exact
  sentence this decision exists to avoid, with the mechanism to avoid it already in place and
  unused. The gate note said the question was settled; what was settled was the state, not the
  copy.

  A second one came out of the same run. The description offered "pick one, or replay yours onto
  theirs" while the replay button was hidden — `hasReplayable()` is false after a reload, and
  arriving at a migration MEANS a reload, so the hidden case is the common one there rather than
  the edge. The sentence names the choices that are actually on screen now.

- ~~The migration has not been exercised end to end in a browser.~~ **It has, later the same day.**
  The blocker was a GitHub App user token that expired mid-session — the git proxy answered 200 at
  21:5x and 401 an hour later, and `listRepositories` returned `unauthorized`, which the host page
  already renders as "GitHub rejected this connection… Signing in again replaces it." Signing in
  again cleared it, which is the remedy that copy names and the only one available: a GitHub App
  with expiring user tokens and no refresh token has nothing to renew.

  **Then the migration ran, on a real pre-39.5 working copy.** Two proxy requests — `info/refs` and
  `git-upload-pack`, 29 KB, 1281 ms — and the panel went from one synthetic commit to **71 real
  ones**, under their own authors, headed by `e2a266e`: GitHub's own sha for `main`. The tree was
  clean, so it migrated silently and no conflict dialog appeared, which is the correct branch of
  that decision rather than an untested one. Nothing is left open at this gate.
