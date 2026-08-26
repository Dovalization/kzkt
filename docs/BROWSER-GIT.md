# Git in the browser, re-examined

A re-examination record, 2026-08-26, against `main` at `8992efd`.

**This relitigates a settled decision, and says so deliberately.** `docs/GIT-NATIVE.md` chose
`isomorphic-git` over LightningFS at Phase 32 and argued the case; `CLAUDE.md`'s stack section
and invariant 12's amendment both rest on it. `CLAUDE.md` also says not to relitigate settled
decisions "without saying so explicitly" — this is the saying-so.

**Nothing here is decided.** It is evidence, an argument, and a recommendation, in the form
`docs/GIT-NATIVE.md` used: a record that examines and points, with the call left to a gate.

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

`docs/MILESTONE-32.md` states the consequence plainly and accepts it: "**a replayed history gets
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
   browser's storage". Found 2026-08-26; recorded in `docs/MILESTONE-37.md`.
4. **Two tabs on one repository lose each other's commits.** LightningFS holds a cross-tab Web
   Lock, so the filesystem cannot corrupt — but `commit()` is a sequence, not an atom.
   `docs/scoping/scope-browser-storage.md` §1.

Items 1 and 2 are in `CLAUDE.md` as traps that "cost real time here and are in no
documentation." None of the four is expressible in a design where "what changed" is `a !== b`.

## The counterweights, fairly

**Branches shipped and are in use.** `sale-prep-2026` and `try-a-smaller-client-tier` are in the
live workspace right now. That is a real feature — though N named `pending` lists is also a real
feature.

**The bundle needs real git.** Nothing else produces something `git clone` accepts.

**It works.** Phases 32 and 33 verified every path against a real repository, and Phase 34's
migrated design opens from its provider today.

**Phase 39's merge sounds like it needs git — and does not, yet.** `docs/MILESTONE-32.md`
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
this warning in `docs/scoping/scope-demolition-2.md` §3 is about `designs.user_id`, a column
Phase 35 deleted; this is the live replacement and no document names it.

Worse than the original in one way: the old trap had a fix, a script run before the switch. **A
Node script cannot write to IndexedDB** — Phase 34 established that — so this has to be handled
in the browser, or the id has to stay stable.

That is a Phase 36 question and independent of everything above. Simplifying the substrate would
not remove it; both stores would still be keyed by account.
