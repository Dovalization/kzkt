# Git in the browser, re-examined

A re-examination record, 2026-08-26, against `main` at `ab6b52d`.

**This relitigates a settled decision, and says so deliberately.** `docs/evidence/git-native.md` chose
`isomorphic-git` over LightningFS at Phase 32 and argued the case; `CLAUDE.md`'s stack section
and invariant 12's amendment both rest on it. `CLAUDE.md` also says not to relitigate settled
decisions "without saying so explicitly" — this is the saying-so.

**Nothing here is decided.** It is evidence, an argument, and a recommendation, in the form
`docs/evidence/git-native.md` used: a record that examines and points, with the call left to a gate.

> **Superseded 2026-08-27, and this record is kept as the record.** The gate below took the third
> option — keep the substrate, retire the fiction — and a spike the following afternoon falsified
> the premise the whole thing rested on. **The sha IS true now.** `openWorkingCopy` clones,
> `git.push` sends a packfile, and a commit's oid is the sha the remote holds. The working copy is
> not a snapshot with a synthetic root any more.
>
> Read §4 and the decision at the end with that in mind: every MEASUREMENT here still reproduces,
> and the conclusion drawn from them does not. `docs/evidence/real-git.md` is the falsification and
> `docs/roadmaps/39.5-git-is-real.md` is what was built from it.

## The question

Is a real git repository in the browser the right substrate — for a design with a remote, and
for one without?

Prompted by asking whether local designs need it. They turn out to be the weakest case, and
the reasoning generalises further than the question did.

## The finding that matters most

**Git's defining property is discarded at the only boundary the product has.**

`src/git-provider/push.ts` sends `ReplayCommit`, and the whole of it is:

```ts
export interface ReplayCommit {
  localOid: string; // "echoed back so it can be marked"
  message: string;
  files: CommitFile[];
  deletions: string[];
}
```

A message, some file texts, some paths. **No git objects cross the wire.** `localOid` is not
sent to the provider at all — it comes back so the local side can record what landed.

`docs/roadmaps/32-the-working-tree.md` states the consequence plainly and accepts it: "**a replayed history gets
new SHAs.** Nothing in this product compares SHAs across that boundary." An entire ref namespace
exists to hold the second name — `refs/kzkt/remote/<branch>`, in `working-copy.ts`, whose doc
comment explains it stores an oid "this repository does NOT have".

So content-addressing, the object store and the merkle DAG are used as a local data structure
whose identity is thrown away at the wire. That is the strongest single piece of evidence that
git is doing less work here than its cost implies.

## What it actually buys, per case

### A design with no remote — very little

`createScratchDesign` is `git init`, write a file, commit. What that produces:

| Bought           | Used by                                            |
| ---------------- | -------------------------------------------------- |
| A commit history | **Nothing.** The Commits tab is Phase 37, unbuilt. |
| Branches         | Nothing creates one on a scratch design.           |
| `git bundle`     | **Real** — a v2 bundle somebody `git clone`s.      |

The bundle is the only genuine payoff, and it is genuine: `bundle.ts` writes a real v2 bundle
so "it has to clone with `git` ITSELF rather than with our own reader". For a design that is one
YAML file of a couple of kilobytes, though, "download the file" is the same escape hatch minus a
dependency and a packfile writer.

### A design with a remote — real work, narrow

Four values carry every state the UI shows:

```
base      what the remote had when this was opened   { sha, text }
text      what is on screen now
pending   commits made here and not yet sent          [{ message, text, author, at }]
```

- **uncommitted** — `text !== (pending.at(-1)?.text ?? base.text)`
- **unpushed** — `pending.length`
- **diff** — compare two strings
- **push** — replay `pending`, which is **already exactly the shape `replayCommits` takes**
- **branch** — a second named `pending`

None of that needs an object store, an index, or refs.

## The costs, itemised

`src/workspace/` is **2,128 lines**. Beyond it:

- **Two dependencies**, one of which `CLAUDE.md` calls "the largest thing that would enter the
  client bundle" — hence the lazy import that exists only to keep it off the board's path.
- **A `Buffer` polyfill** and a devDependency, because Storybook's Vite supplies none and the
  failure is silent.
- **`fake-indexeddb` in every suite that touches it**, loaded before the module graph because
  `new FS(name)` opens the database in its CONSTRUCTOR. This bit again on 2026-08-26: eight
  unhandled `ReferenceError`s under a green suite, which Vitest calls a false-positive risk.

And four defects that exist only because the substrate does:

1. **`statusMatrix` reads a stale oid** when stats match, comparing mtime at second granularity
   with none of git's racily-clean re-check — so two same-length writes in one second are
   invisible. `replicas: 2` becoming `3` is exactly that. `working-tree.ts` hashes both sides
   itself now and never consults the index.
2. **`setConfig` silently drops any variable name containing a digit**, so a branch called
   `phase-33-branch-push` could be committed to and never pushed. Moved to a ref namespace.
3. **Opening a design absent from the current branch reports a storage failure** — `readFile`
   throws `ENOENT` and `enqueue`'s catch turns every throw into "Could not write to this
   browser's storage". Found 2026-08-26; recorded in `docs/roadmaps/37-the-git-surfaces.md`.
4. **Two tabs on one repository lose each other's commits.** LightningFS holds a cross-tab Web
   Lock, so the filesystem cannot corrupt — but `commit()` is a sequence, not an atom.
   `docs/evidence/scope-browser-storage.md` §1.

Items 1 and 2 are in `CLAUDE.md` as traps that "cost real time here and are in no
documentation." None of the four is expressible in a design where "what changed" is `a !== b`.

## The counterweights, fairly

**Branches shipped and are in use.** `sale-prep-2026` and `try-a-smaller-client-tier` are in the
live workspace right now. That is a real feature — though N named `pending` lists is also a real
feature.

**The bundle needs real git.** Nothing else produces something `git clone` accepts.

**It works.** Phases 32 and 33 verified every path against a real repository, and Phase 34's
migrated design opens from its provider today.

**Phase 39's merge sounds like it needs git — and does not, yet.** `docs/roadmaps/32-the-working-tree.md`
concedes the working copy has no shared ancestry with the remote: "a true merge base is exactly
what a snapshot does not give." Real history needs the smart-HTTP path or a bulk object fetch,
deferred. So local git is not providing a merge base today, and the merge argument cannot be
used to defend it until it does.

**One argument to discount.** Invariant 12's amendment — "a working copy and its remote are ONE
home, not two" — is good reasoning, but it was written to permit this design rather than derived
independently. A cached file plus a pending-changes list is a cache by the same argument. It
should not be read as evidence for git; it is a consequence of having chosen git.

## Where this leaves the three cases

| Case                  | Verdict                                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local designs         | **Over-engineered on its own terms** — no remote, no push, no branch anyone makes, and a history no surface shows. But not separable; see the correction below. |
| Remote-backed designs | **Narrow but real.** A durable working tree and an ordered list of unpushed commits, both expressible in a fraction of the code.                                |
| The object model      | **Unused across the wire**, and the ref namespace exists to paper over that.                                                                                    |

## The audience test

`CLAUDE.md`: a tool for "a team that runs something", IaC culture, `kzkt check` in their CI.

**Everything the wedge asks for is about the remote** — designs in their repository, reviewed in
pull requests, gated in CI. Nothing in it asks for a git repository in a browser tab.

And there is a way it could work against exactly that audience: **they know git.** A repository
whose commits carry different shas than the ones that land, tracked by a parallel ref namespace,
is a fiction they are equipped to see through. Being almost-git is worse with people who know git
than being clearly not-git.

## Correction, made while trying to scope it — 2026-08-26, same day

**The recommendation below originally had a second move: "take git out of local designs, the
half with no defender." Attempting to scope it showed the move costs more than it saves, and
this is the record of why.**

`repository-binding.ts` is ONE binding and both cases use it. Its imports are `branches`,
`bundle`, `history`, `push`, `working-copy` and `working-tree` — every one of them required by
the remote path, which is not going anywhere. So cutting git from local designs deletes
`scratch.ts` (136 lines), keeps all 2,128 lines of `src/workspace/`, and **adds** a second store
plus a substrate branch at every point the two would now differ. `repository-binding.ts` today
branches on `remote === undefined` in about six places; it would have to branch on which
STORAGE it is talking to, everywhere.

Net: more code, two substrates, wider surface. The trim is worse than either extreme.

**What that reveals is a value this record undersold.** The case for git here is not the object
model — that finding stands, no object crosses the wire. It is that **one substrate serves both
cases**, which is why a design with no remote and a design with a remote are the same code path
and the same UI. Uniformity is the payoff, and it is only collectable if both cases share it.

So the real choice is binary:

- **All of it** — both cases move to the four-value model, `src/workspace/` is replaced rather
  than supplemented, and the bundle is the casualty.
- **None of it** — keep the substrate, stop extending it, and re-ask when a phase would make the
  object model earn something.

There is no cheap middle, and the middle is what the original recommendation reached for.

## Recommendation

**Not a rewrite, and not a trim either** — see the correction above. Two moves:

1. **Stop extending it.** Phase 37 builds a Commits tab on the local repository, and that is the
   decision point rather than a detail: if those commits are worth a surface, git earns more of
   its keep. If the tab is mostly "here is what you did", the session command log already showed
   that — and Phase 37 planned to retire the Timeline in its favour.
2. **Re-ask before Phase 38/39**, when pull requests and merge either justify the object model or
   confirm it is never used. That is also when "all of it" is cheapest to decide, because a
   substrate swap and a merge design want to be reasoned about together rather than in sequence.

**Do not touch the working copy for remote-backed designs while Phase 36 is pending.** That phase
has a live identity trap keyed on the same stores — see below — and doing both at once means
debugging two things at once.

## What would change the answer

- **A Commits tab people use.** If reading local history is worth its own surface, the history is
  worth keeping in a form git already gives.
- **Real fetched history.** If Phase 39 fetches enough of the remote to have a shared ancestor,
  the object model starts doing work nothing else can.
- **Offline as a stated goal.** It is not one today — `proxy.ts` gates every route, so the app
  needs the network to open at all.
- **Designs growing past one small file.** A repository earns its keep on a tree; it is hard to
  justify on a 2 KB YAML file.

## Related, and not the same question

**Phase 36's identity trap.** `token.sub` is the adapter's uuid (`auth.ts:157`), and both browser
stores are keyed on it — `kzkt-workspace-<uuid>` and `kzkt-attempts-<uuid>`. Dropping the Auth.js
adapter changes what that value means, and every workspace becomes unreachable. The version of
this warning in `docs/evidence/scope-demolition-2.md` §3 is about `designs.user_id`, a column
Phase 35 deleted; this is the live replacement and no document names it.

Worse than the original in one way: the old trap had a fix, a script run before the switch. **A
Node script cannot write to IndexedDB** — Phase 34 established that — so this has to be handled
in the browser, or the id has to stay stable.

That is a Phase 36 question and independent of everything above. Simplifying the substrate would
not remove it; both stores would still be keyed by account.

---

# The re-ask — 2026-08-26, after Phase 38

**This is the re-ask the recommendation above scheduled**, run at its stated trigger: Phase 38
has shipped, Phase 36's identity trap is cleared, and the Commits tab that recommendation #1
named as the evidence now exists and has commits in it from four separate days.

Same day as the original, which reads oddly and is honest: the arc moved three phases in one
day. What makes this a re-ask rather than a re-read is that two things the original could only
predict are now observable.

## What the original got wrong about its own cost figure

**`src/workspace/` is 2,177 lines and that was never the object model's price.** The two
dependencies are separable and one of them already has a consumer that uses no git at all:

| Package                        | Installed | Imported by                                                          |
| ------------------------------ | --------- | -------------------------------------------------------------------- |
| `@isomorphic-git/lightning-fs` | 140 KB    | `workspace/storage/filesystem.ts`, **`scenario/storage/attempt.ts`** |
| `isomorphic-git`               | 4.8 MB    | `working-copy.ts`, `working-tree.ts` — and a lazy re-export          |

`scenario/storage/attempt.ts` arrived at Phase 35 and its own doc comment says it has "no
commits, no branches, no remote, and no place in the workspace". **A second context reached for
the filesystem and declined the object model**, which is the cleanest evidence available that the
two halves are genuinely separable — nobody was arguing about substrates when that was written.

So the price under examination is 4.8 MB installed / a ~256 KB lazy chunk, and **17 distinct git
operations across six files**: `log`, `readBlob`, `readCommit`, `walk`/`TREE`, `resolveRef`,
`listBranches`, `branch`, `checkout`, `init`, `add`, `remove`, `commit`, `hashBlob`,
`currentBranch`, `packObjects`. Not 2,177 lines. The filesystem underneath survives either
answer, because the four-value model needs somewhere durable to put `base`, `text` and `pending`
— and that is what LightningFS is.

**The binary was mis-drawn.** "All of it" was described as replacing `src/workspace/` wholesale.
It is not: it is those 17 operations becoming list operations, with `bundle.ts` (133 lines) as
the only true casualty. That is a materially smaller move than the original made it sound, and
the correction's uniformity argument survives intact — one substrate still serves both cases,
because the substrate that serves both is the FILESYSTEM.

## What the Commits tab actually settled

Recommendation #1: _"if those commits are worth a surface, git earns more of its keep. If the tab
is mostly 'here is what you did', the session command log already showed that."_

**It is better than that test allowed for, and not for the reason the test assumed.** On
`checkout-write-path` today:

```
Update design                    Guilherme Doval   4h ago    fb8ed9a
Scaled it to 24                  Guilherme Doval  21h ago    a1f789c
Scaled it to 6                   Guilherme Doval  21h ago    2c62d33   ← selected:
    Client ×5 → ×6                                                         Client ×5 → ×6
    p99 0.0ms   errors 0.0%                                                p99 0.0ms  errors 0.0%
Scale the client to 5 replicas   Guilherme Doval   1d ago    349e1ed
Snapshot of main                 kzkt              1d ago    37…9
```

That is **durable, cross-session, person-authored history with messages somebody wrote**, and
selecting one diffs it against its parent and re-solves. The Timeline cannot do it: on a fresh
load it reads "Nothing yet. Change something and this fills in." So the tab is worth its surface,
and the original's dismissal of it would have been wrong.

**But every column on it except one is in the four-value model already.** `pending` is
`[{ message, text, author, at }]` — message, author, when, and the text needed to diff against
the previous entry and re-solve. The tab is fully expressible without an object store.

**The exception is the oid column, and the oid is the fiction.** `fb8ed9a` is not the sha that
lands when this is pushed; `push.ts` replays commits and the remote mints new ones. So the one
thing the object model contributes to this surface is a set of identifiers that are wrong
everywhere except locally.

## The audience test, now visible rather than argued

The original predicted: _"a repository whose commits carry different shas than the ones that land
is a fiction they are equipped to see through. Being almost-git is worse with people who know git
than being clearly not-git."_

It is on screen. **`Snapshot of main` — author `kzkt` — sits at the root of the user's branch**,
a bot commit KZKT wrote, in a history presented as theirs. `snapshotMessage` even apologises for
it in the commit body: "KZKT wrote this commit, not a person". A git-literate engineer reading
that list sees a synthetic root and a column of shas that will not survive a push.

This is the strongest new argument, and it is not about code volume at all. It is that the
surface Phase 37 built is where the fiction becomes user-facing for the first time.

## What has not changed

- **No git object crosses the wire.** `ReplayCommit` is still a message, some texts and some
  paths, and `refs/kzkt/remote/<branch>` still exists to hold an oid the repository does not have.
- **The bundle is still the only genuine payoff** and still needs `packObjects`.
- **Phase 39's merge still has no merge base.** `openWorkingCopy` writes ONE synthetic commit as
  the root — there is no fetched remote history to share an ancestor with. The merge argument
  still cannot be used to defend the object model.
- **It still works**, and rewriting tested working code has a cost that no line count captures.
- **"Stop extending it" roughly held.** 2,128 → 2,177 lines across three phases.

## Where this leaves it

The evidence moved, and it moved toward the object model not having earned its place — but the
move that follows is smaller and more specific than "swap the substrate".

| Option                          | What it costs                                                                            | What it buys                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Keep, stop extending**        | Nothing now. The fiction stays on screen.                                                | Zero risk to working code. Re-trigger when Phase 39 needs a merge base.                        |
| **Replace the object model**    | 17 operations become list operations; `bundle.ts` dies; a tested subsystem is rewritten. | 4.8 MB dependency gone, the oid fiction gone, four defects that exist only because of it gone. |
| **Keep it, retire the fiction** | Small. Drop the oid column, and stop showing a synthetic root as a commit.               | The audience test passes without touching the substrate. Leaves the decision live.             |

**The third was not on the original's menu**, because that record was reasoning about code volume
and the fiction only became visible when Phase 37 put it on screen. It is not a "cheap middle" of
the kind the correction rejected — it changes no storage and creates no second substrate. It
addresses the strongest argument against the current design without betting on the weakest one.

**Recommendation: the third, then re-trigger on Phase 39.** The case for a swap rests on the
object model being unused, and it is nearly true — but "nearly" is carrying `packObjects`, and a
rewrite that kills `git bundle` to save a lazily-loaded chunk is a bad trade while the thing that
would settle it, real fetched history, is one phase away and undecided. Retiring the fiction is
worth doing whichever way that goes.

## Decided, 2026-08-26 — keep it, retire the fiction

**The gate took the third option.** The substrate stays; what goes is the part of it that is
untrue on screen. Re-trigger at Phase 39, on the same terms: if it fetches real history the
object model starts earning something no list can do, and if it does not, the swap case is
stronger than it is today.

> **The re-trigger fired, one day later and harder than expected.** Phase 39 shipped WITHOUT a
> merge base and said so — which is the branch of this condition that strengthens the swap case.
> What actually happened is neither arm: a spike found that a proxy could obtain the real objects
> after all, so the object model earns its place by holding the remote's own commits rather than
> by fetching more of a fiction. "Retire the fiction" was completed by removing what made it
> fictional. `docs/evidence/real-git.md`, `docs/roadmaps/39.5-git-is-real.md`

### First: this record's own cost figure was wrong

**"4.8 MB" is installed size, and installed size does not ship.** Asked whether a lighter library
existed, measuring produced numbers that materially weaken the case this record was building.

| Measure                          | Value                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------ |
| Installed on disk                | 4.8 MB — source maps, three build formats, 188 KB of `.d.ts`                   |
| ESM entry (`index.js`)           | 540 KB raw, **123 KB gzip**                                                    |
| The chunk that actually ships it | 256 KB raw, **74 KB gzip**                                                     |
| When it loads                    | Lazily. `git()` is a dynamic import and nothing on the board's path touches it |

`sideEffects: false` is declared and tree-shaking is visibly working — 256 KB of chunk against a
540 KB library, using 17 of roughly 40 operations.

**So the replace case was resting on a number an order of magnitude too large.** The real saving
is 74 KB gzip of JavaScript that never loads unless somebody opens a design's history, in exchange
for deleting `git bundle` and rewriting a tested subsystem. That is a bad trade, and it was not
obviously a bad trade while the figure read 4.8 MB. Recorded here rather than quietly fixed above,
because a wrong cost figure in a decision record is the kind of thing that gets cited.

### And there is no lighter git

Checked rather than assumed. Nothing is a drop-in:

- **LightningFS, ZenFS, Filer** — filesystems, not git. That is the OTHER half, it is 140 KB, it
  already has two consumers, and it stays under every answer.
- **`simple-git`, `nodegit`** — Node only. One shells out to a `git` binary, the other binds
  libgit2 natively. Neither runs in a browser.
- **libgit2 compiled to WASM** — heavier, not lighter, and brings an Emscripten filesystem.

**The only genuinely lighter option is needing less git**, which is the "replace it" option
already on the table rather than a different dependency. There is no third party to buy the
saving from.

### What retiring the fiction means

Two things, both user-visible, neither touching storage:

1. **The oid column goes.** `fb8ed9a` is not the sha that lands — `push.ts` replays commits and
   the remote mints new ones. A column of identifiers that are wrong everywhere except locally is
   the fiction at its sharpest, in front of an audience equipped to notice.
2. **The synthetic root stops rendering as a commit.** `Snapshot of main` authored by `kzkt` is
   not something a person did, and `snapshotMessage` already apologises for it in a body nobody
   reads. What it marks — the state this design was opened at, and the REAL remote sha it was
   opened from — is worth showing. As a base, not as a commit.

Note the inversion: the synthetic commit is the one place a TRUE remote sha is available, because
`markPushed` records it. The row that is least honest as a commit is the one that can carry the
only sha worth printing.

## The experiment — 2026-08-26. Can the sha be made true?

**Asked because retiring a fiction is worse than removing it.** If a local commit's sha were the
sha that lands, the Commits tab would need no surgery and the object model would be doing work
nothing else can. Four checks, in order, and the answer is no — for a structural reason worth
writing down so nobody re-derives it.

### 1. Git hashes the timezone offset

A commit object is `tree`, `parent`, `author`, `committer` and message, and the identity lines
carry an offset:

```
author Guilherme Doval <email> 1787767263 -0300
```

That `-0300` is inside the hashed bytes. Two commits identical but for the offset are two
different shas.

### 2. GitHub's JSON APIs discard it

The same commit, read three ways:

| Source                                 | Author date                                                                  |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| the object itself (`git cat-file`)     | `1787767263 **-0300**`                                                       |
| `GET /git/commits/{sha}`               | `2026-08-26T18:01:03**Z**`                                                   |
| `GET /repos/{o}/{r}/commits/{sha}`     | `2026-08-26T18:01:03**Z**`                                                   |
| `Accept: application/vnd.github.patch` | `… **-0300**` — but a mailbox patch, not an object, and a SERIES for a merge |

The instant survives; the offset does not. **So a commit object cannot be reconstructed
byte-exactly from the REST API**, and therefore neither can its sha. Confirmed by rebuilding one
with `writeCommit` and comparing: no match.

The documentation does not settle it either way — the field is described as
`YYYY-MM-DDTHH:MM:SSZ` while the request example shows `2008-07-09T16:13:30+12:00`. It is
undocumented behaviour, established here by measurement.

### 3. The wire protocol is unreachable from a browser

Which leaves fetching real objects, and that needs git's smart-HTTP:

```
GET https://github.com/git/git.git/info/refs?service=git-upload-pack
Origin: https://example.com
→ HTTP/2 200, and NO access-control-allow-origin
```

Tested against a **public** repository, so this is not an authentication artefact. A browser
cannot read packfiles from github.com without a CORS proxy — which is a server, in the path of
every design read, and Phase 36 deleted every server this project had. `docs/evidence/git-native.md`'s
"bulk object fetch, deferred" is deferred behind an architectural decision rather than behind
effort.

### 4. So the fiction is structural

Local history is rooted in a synthetic commit the remote has never seen. A parent is hashed, so
while that root is a fiction no descendant's sha can match. Making it real requires objects the
browser cannot obtain. **The sha cannot be made true within this architecture.**

> **Falsified 2026-08-27 — the clause, not the measurement. `docs/evidence/real-git.md`.** Everything above
> reproduces exactly: smart-HTTP still serves no `access-control-*`, so a browser still cannot
> read it directly. What went stale is "within this architecture". The objection below was that a
> proxy "is a server… and Phase 36 deleted every server this project had" — Phase 36 deleted the
> DATABASE, and Next is already in the path of every repository-backed design read. Measured: a
> ~60-line route handler, and `isomorphic-git` clones the real repository into IndexedDB in
> **1068 ms** with `main` at GitHub's own sha.
>
> **Decided and built the same day.** `docs/roadmaps/39.5-git-is-real.md` — the working copy is a clone, the
> synthetic root is gone, and the sentence in bold above is false of the app as it stands.

That strengthens the decision rather than reopening it: "keep it, retire the fiction" is not a
preference, it is the only available answer.

### What the experiment found instead — the true sha is already in hand

`repository-binding.ts` pushes and receives `result.landed`, which is **one `{ localOid, sha }`
pair per commit that landed**. It keeps `.at(-1)` and discards the rest.

So the remote sha of every pushed commit is computed on every push and thrown away. That is a
better answer than dropping the oid column:

- a **pushed** commit shows the sha GitHub actually has — true, and linkable to the commit page
- an **unpushed** commit shows nothing, because it genuinely has no remote sha yet
- the **synthetic root** stops rendering as a commit, because nobody wrote it

The fiction goes, and what replaces it is a fact rather than a blank. Storage is the ref
namespace already used for exactly this — `refs/kzkt/remote/<branch>` holds "an oid this
repository does NOT have", and a per-commit pairing is the same idea keyed by local oid.
