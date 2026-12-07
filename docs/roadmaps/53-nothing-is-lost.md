# Phase 53 — nothing is lost

**Status:** closed 2026-09-15.

**Goal:** the work in this browser survives a reload, a conflict and every answer in the
conflict dialog. Where the app cannot keep something, it says so before the click, not
after.

> A design is a file in a repository, and the repository is real. Git never loses a
> commit by accident. The app must not lose one either.

## Why now

The product audit put trust first (`docs/evidence/scope-product-audit.md`, "Triage, on
2026-09-14"). Eight observations describe work that goes, or an answer that the app gives
about the wrong thing. Two of them lose data. A reload less than 500 ms after a write
opens a local design as "No branch main", in a loop (A84). "Take theirs" deletes the
commit that the dialog told the reviewer to make, and says nothing (A67).

The other six sit around the same dialog and the same repository page. The dialog does
not close, and its one enabled answer pushes a branch that nobody asked for (A65). The
refusal names commits that do not exist (A66).

The draft commit message lists the parent's changes again (A35). The repository page cannot fetch (A39). `kzkt fmt --check <path>`
rewrites the file (A16). A production build over plain HTTP reads no connection (A81).

## What the investigation found, before the first change

The audit named the probable cause of A84 and did not test it. The library confirms it.
`PromisifiedFS._wrap` in `@isomorphic-git/lightning-fs` saves the file index 500 ms after
the last write, through a debounce. The only other save is a deactivation 500 ms after
the last operation. A reload before then keeps the file data in IndexedDB and drops the
index that names it.

So the newest files are orphans, and the newest commit with them.
**A design written in that window is lost, not delayed.** `fs.promises.flush()` is public
and the app never calls it.

The loop has a second cause, in `local-design.tsx`. A failed `ensureOnBranch` becomes
"missing", and "missing" replaces the address with itself. The effect runs again on the
same address.

The conflict dialog has no test for two of its three answers. No test calls `takeTheirs`
or `keepMine`, and no test covers `resetToRemoteBranch`. The replay answer resets the
tree to the remote before it knows that the remote's text parses. When it does not parse,
the reset stays and the dialog stays open.

## Decisions taken on the way in

1. **A flush after every write that a reload can lose.** The storage seams that write —
   the working tree, a commit, a branch, a fetch, a clone — flush the index before they
   return. The cost is one write of the index per operation, and it is the price of a
   durable file.
2. **"Take theirs" keeps the local commit on a local backup branch**, named like
   `main-mine-3f2a1c9`, and does not push it. The dialog names the branch, and offers to
   push it or delete it. Replay keeps the same branch, because it resets the same way.
3. **The dialog can always close.** With uncommitted work, it offers to commit first, then
   choose. "Keep mine" does not push a branch by itself any more.
4. **A change to layout alone opens no dialog.** Layout is a sidecar (invariant 5). A copy
   whose only uncommitted change is a move takes the remote's version and keeps the move.
5. **A draft commit message lists the changes since the parent commit**, and merges repeated
   clicks: "Payments ×2 → ×4".
6. **If A84 loses a design, recovery is part of phase 53.** The index is gone and the
   data is not. A recovery that reads the orphan objects is in scope if a user lost a
   design. Recovery is out of scope if only a test can reach the loss.

## The steps

| Step | Subject                                                                                    | Status |
| ---- | ------------------------------------------------------------------------------------------ | ------ |
| 0    | The record, and the roadmap row                                                            | done   |
| 1    | A84: a test that leaves at once, the flush, and a failed open that says what failed        | done   |
| 2    | A67: "Take theirs" and replay keep the local commit on a backup branch, and say so         | done   |
| 3    | A65, A66: the dialog closes, offers to commit first, and the refusal names the right thing | done   |
| 4    | A layout-only change opens no dialog                                                       | done   |
| 5    | A35: the draft lists the changes since the parent commit                                   | done   |
| 6    | A39: a fetch control on the repository page                                                | done   |
| 7    | A16: `kzkt fmt --check <path>` reports and writes nothing                                  | done   |
| 8    | A81: the cookie name follows the address, not `NODE_ENV`                                   | done   |
| 9    | The browser check, and the R4.2 and R4.3 journeys                                          | done   |

## Done when

- Each of the eight observations has a test that fails before its step and passes after.
- The 2-second wait after the seed in `tests/perf/measure.ts` is gone, and the perf suite
  still opens every design after a reload.
- The R4.2 and R4.3 journeys hold.
- No answer in the conflict dialog can delete a commit.

## What the build found

- **An edit survives the window, and a commit does not.** LightningFS keeps the inode of a
  file that it rewrites, so a stale index still finds the new bytes of the design file. A
  commit writes new files, its objects, and those have no place in the stale index. After
  the loss the board opened on the edit and said "Uncommitted", as if the commit never
  happened. The audit saw "No branch main" because an import writes a new repository, and
  every file of it is new.
- **A reload does not reach the window on the dev server.** Chrome keeps the old page alive
  until the new response commits, and the dev server answers in more than 500 ms, so the
  debounce fires first. The production build answers faster, which is why the audit saw
  the loss there. The journey leaves for a blank page instead, which ends the old page at
  once, the way a closed tab does. That case lost the commit in 2 runs of 3 before the
  flush, and in 0 of 3 after it.
- **The unit test reads the index from IndexedDB.** The store itself proves `flushWorkspace`.
  The name of a written file is absent from the saved index before the call, and present
  after it. A second LightningFS instance cannot show it, because the first holds
  a lock until it deactivates, and deactivation saves the index.
- **The attempt store has the same debounce**, so `writeAttempt` and `clearAttempt` flush
  too.
- **The backup is a second dialog, not a toast.** A toast times out with the offer in it,
  and the git panel lists a branch without the reason for it. After "Take theirs" or a
  replay, the dialog names `<branch>-mine-<sha>` and offers "Push it" or "Delete it". Closing
  it keeps the branch. The backup has no name collision to handle, because the sha is in
  the name, and `keepBranchAt` accepts a branch that already holds the commit.
- **A version this build cannot read is not one to take.** The dialog said that keeping
  yours loses nothing, and still enabled the other two answers. Now it disables them. When the parse fails after the reset, the replay answer finishes as
  take-theirs. The dialog then does not stay over a tree it no longer describes.
- **The commit form sits inside the dialog.** The dialog covers the git panel, which holds
  the only commit form, so "commit first" needed a form the dialog does not cover. The same
  `CommitForm` renders in the dialog over uncommitted work. After the commit, the two
  answers that overwrite files become available, and the backup branch then keeps the
  commit. The commit still tries a push, which the remote refuses, and the refusal is
  harmless: the dialog is already open on the same divergence.
- **A closed dialog stays closed by identity.** `reconcile` publishes a new `diverged`
  object each time it runs, so the dialog remembers which object it closed over. A
  re-render keeps it closed, and the sync control, which reconciles again, opens it again.
  The git button says "Branch moved" in the meantime.
- **"Keep mine" pushes nothing now.** Phase 39 pushed the new branch so that the work
  survived outside one browser. The audit found that push was the one exit of a dialog that
  could not close (A65). The branch is local until the git button pushes it, and the toast
  says so.
- **The refusal reads the snapshot.** One sentence covered uncommitted work and commits of
  its own, and named commits that did not exist (A66). `refusedBecause` picks the sentence
  from `changes`.
- **A move is a sidecar difference, and `reconcile` reads it as one.** The two files, at
  HEAD and on disk, compare through `canonicalDesignForm`, which leaves out `layout` and
  `routes`, and through the workload. When they agree, the copy takes the remote's version
  and loads it under its own sidecars, so the move stays as uncommitted work. The whole
  sidecar comes across, so a move on each side keeps this copy's positions.
- **The draft comes from the diff against HEAD, not from the command log.** The log had
  two faults, and one change removes both. Nothing on the git path advanced the persisted
  marker, so a commit on a branch listed the parent's changes again. A run of clicks was a
  line per click. A diff against the design at HEAD lists the net change, in the
  words of the commit log: "Payments ×2 → ×4". The
  workload is not in the design, so one line, "changed the traffic", says when it moved.
- **A pull for a clone with no board.** `reconcile` in the binding is the only pull the app
  had, and it needs a design on the board. `updateFromRemote` in `workspace.ts` is the
  same guard with no board. It fetches, then moves the branch onto the remote's when the
  tree is clean and the remote holds every local commit. The repository page gets a "Fetch" button
  that calls it and lists again. A design page calls it once when the file is not there,
  before it says so, which is the link case the audit hit.
- **The argument parser knew which flag takes no value, on one side only.** The parser read a
  path after any flag as the flag's value, except after `--check`. But every flag took the
  next token as its value, `--check` included. One set now names the two flags that
  take a value, and both sides read it.
- **Auth.js names the cookie from the address, and the app named it from the build.**
  `createActionURL` in `@auth/core` reads `AUTH_URL`, then the forwarded protocol, and
  assumes HTTPS when neither says. `hasSecureSessionCookie` is that rule, with a test for
  each branch. A production build on plain HTTP reads its connections again.
- **The flush made a story collision visible.** Two "Creates" stories, in `NewDesign` and
  `NewDesignButton`, used one workspace id and each expected its own design to be the only
  one there. They passed because two LightningFS instances over one store are two caches
  of one disk, and neither saw the other's write inside the test. With the index on disk
  after each write, they see each other, and one fails. The stories get their own
  workspaces. The hazard is the one `filesystem.ts` names, and the flush made it a test
  failure instead of a bug that reproduces once a week.
- **No journey can reach the conflict dialog.** The journeys run on local designs, and a
  conflict needs a remote. The binding tests cover the three answers. The browser
  check of step 9 walked the dialog by hand against the private audit repository, with three pushes from a
  clone. R4.2 and R4.3 hold on that walk, and `JOURNEYS.md` §6 says so.
- **The browser check found two more defects.** A second press of the sync control said
  "Already up to date" while the dialog reopened, because `sync` answered "refused" only
  when the failure text changed. It answers "diverged" from the state now, and the git
  button shows no toast over a dialog that says the same thing. And a JSX line break took
  the space after the branch name in the backup dialog.
- **The copy changed after the walk.** The product owner read the dialog on the board and
  asked for a pass. The lead sentence names the repository's branch before the sha, and
  the figures say "Taking theirs, at this traffic". The uncommitted sentence says why a
  commit comes first, and the backup dialog offers "Keep it here" beside push and delete. The
  title is "Conflict on main": the word people know, on the branch it is about.
- **"Delete it" asks for the branch name first**, the way the branch list's trash does. The
  loss is the same: a commit that exists in one browser and nowhere else. The
  side names stay "theirs" and "mine", which are git's.
- **The 2-second wait in `tests/perf/measure.ts` is gone.** The open measures at 25 and
  100 nodes ran on the production build with no wait. They opened the design after the
  seed 7 times of 7. Before the flush, the same reload failed 3 times of 3 in the audit.
