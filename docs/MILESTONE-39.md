# Milestone 39 — a conflict is two designs you can run

A branch that moved under your work stops being a dead end. Both versions are on the board, both
simulate, and choosing between them is a thing the tool does rather than a thing it declines.

## Status

**Scoped 2026-08-27. Not built.** The three questions the scope opened with were decided the same
day, with the code in front of us — see Step 1, "the tool speaks only when the computation settles
it", and Step 2. Three others replaced them and are genuinely open.

## Why now

Phase 38 finished the address and Phase 38.5 finished the controls, and between them they made
divergence REACHABLE — a sync button is a thing somebody presses, so the refusal behind it is a
thing somebody now meets. Today that refusal is one sentence and no exit:

> `main` is at `0f140d1` on the remote and this copy has work of its own. Start a branch to keep
> it.

`repository-binding.ts`, in `reconcile`. It is honest and it is a cul-de-sac: it does not say what
differs, it does not say whether the difference matters, and the only offer is to give up on
agreeing. For a tool whose whole claim is that you can RUN a design to find out whether a change is
safe, refusing to show two versions of one is the wrong end of its own argument.

## The constraint, proved before scoping

**There is no merge base, and there cannot be one.** The working copy's history is snapshots —
`openWorkingCopy` writes a `Snapshot of <branch>` commit — and a push REPLAYS commits through the
provider API, which mints new shas. So the local and remote histories share no commit, by
construction. This was established while re-examining the substrate (`docs/BROWSER-GIT.md`) and
independently again while building the address: nothing compares shas across the boundary, and
`markPushed` records "the local commit whose content the remote has" precisely because identity
cannot.

**So this is not a git merge and must not present itself as one.** No three-way merge, no conflict
markers, no `ours`/`theirs` hunks — those all name a common ancestor that does not exist. What
there is instead is two complete designs, which is a comparison this app is unusually well
equipped to make.

## What already exists, and what has to be built

Four of the five pieces are in the tree. That is the argument for the shape below rather than a
coincidence — the phase is mostly assembly.

| Piece                            | Where                                         | State        |
| -------------------------------- | --------------------------------------------- | ------------ |
| the remote's design, on demand   | `readRemoteDesign` (`repository-actions.ts`)  | built        |
| what differs, semantically       | `diffDesigns` / `isEmptyDiff` (`design/diff`) | built        |
| what the difference DOES         | `compareSolves` (`simulation/solve-diff`)     | built        |
| replay my edits onto theirs      | `store.rebase` / `rebasedPatch`               | built        |
| a surface that shows two at once | —                                             | **to build** |

`store.rebase` is the interesting one. It already answers the exact question a resolution needs —
take a newer document and replay this client's unsaved work onto it, reporting `replayed` and
`dropped` by label — and it has exactly one caller, the Postgres-era recovery in
`design-provider.tsx`. It was built for a problem that no longer exists in that form, and it is the
right mechanism for this one.

## The shape

**Three answers, and the tool can say which it recommends.**

1. **Take theirs.** The remote's design becomes the working copy's. Already possible — it is
   `fastForward`, gated today on there being nothing to lose.
2. **Keep mine.** Branch here and push there instead, which is what the refusal already suggests
   and is the only offer it makes.
3. **Replay mine onto theirs.** `store.rebase`, which reports what would not apply.

### The tool speaks only when the computation settles it — decided 2026-08-27

**One sentence, on one condition: `rebase` drops nothing AND `compareSolves` finds no behavioural
difference.** Then replaying provably changes nothing here and saying so costs nobody anything.
Every other case gets the figures and no advice.

The rejected version is the tempting one: rank all three every time, using which edits "look"
independent — both touched the cache, they touched opposite ends. That is a heuristic dressed as
an answer, on a decision that can lose work, and it is the overclaiming `CLAUDE.md` says loses an
engineering team permanently the first time somebody checks it. **A claim derived from a
computation is defensible; a claim derived from a resemblance is not**, and the difference is
invisible in the UI, which is exactly why the line has to be drawn in the code.

Note what this costs and why it is worth it: in most conflicts the tool WILL know something useful
and stay quiet. That is the trade — the one case it speaks in, it is right.

## Steps

### Step 0 — divergence stops being a string

`reconcile`'s refusal becomes a state on the snapshot rather than a `failure` sentence:
the remote's sha, its design, and the fact that both moved. The sentence stays as the fallback for
a copy with no recorded base, which is a different situation and already has its own branch.

**Acceptance.** The panel can distinguish "diverged" from "cannot reach" without parsing text.

### Step 1 — the comparison is a dialog, following `fix-preview` — decided 2026-08-27

**`fix-preview.tsx` already does this shape**, which is what settled it: it applies a candidate
command, solves both designs, and renders `compareSolves` as `Reading` rows in a `Dialog` with the
action in the footer. A conflict is the same question with a different source for the second
design, so it is the same surface.

- `fix-preview.tsx:233` — `solves: compareSolves(solution, after)`
- `fix-preview.tsx:282` — the readings
- `fix-preview.tsx:314` — the act-from-the-footer shape

**Both designs are runnable without a second board.** That is what makes the dialog sufficient
rather than a compromise: `solve()` is pure and cheap, so "run it" is a call, not a canvas. The
figures ARE the run.

**What was rejected, and why the cheap option was the wrong one.** A third bottom-panel tab is
cheapest and is the thing `docs/MILESTONE-38.5.md` spent a phase learning not to do — a third
account of the same subject reads badly, and this one is not even a persistent subject. Two boards
side by side is what the phase title literally says and is technically open, since
`createInteractionStore` and `createDesignStore` are per-instance factories behind providers — but
it costs two `Application()`s and two WebGL contexts to halve the width of a 192×120 node face.
And a one-board toggle puts the app into a MODE somebody can forget they set.

### Step 2 — the three answers

Each of take/keep/replay as an action from the dialog's footer. Replay reports `dropped` BEFORE it
commits to anything, because an edit that silently does not apply is the destructive failure
`rebasedPatch`'s own comment names.

**"Keep mine" pushes — decided 2026-08-27.** The point of keeping is that the work survives
somewhere, and a local-only branch survives in one browser, which Phase 38.5 made the panel say
out loud. Stopping at the branch leaves somebody one step short of the thing they chose, and the
sync control already does the push — this only names the branch first.

**Acceptance.** A design edited on both sides can be resolved three ways, and the tool says
"replaying changes nothing here" exactly when that is provable.

## What this is not

**Not a merge.** See the constraint. If this ends up with hunks or markers, the scope was misread.

**Not pull requests.** `docs/GIT-NATIVE.md` has "design and infra in one pull request" as Phase 42,
after 41. This is the thing that makes a PR possible to reason about, not the PR.

**Not multi-file.** A design is one file (`docs/FORMAT.md`). A conflict is between two versions of
that file, which is the whole reason a two-design comparison is sufficient here and would not be
in a source tree.

## Open, to answer at the gate

The three the scope opened with are decided above. These replaced them, and two are consequences
of those decisions rather than leftovers.

- **Whether "take theirs" needs a destructive guard.** It discards local commits, and a local
  commit nobody pushed exists nowhere else — which is the exact test `git-controls.tsx` uses to
  justify a typed phrase on branch deletion. The same reasoning points the same way here, and the
  reason not to decide it now is that the dialog is ALREADY a confirmation: a second one inside it
  may read as a tool that cannot make up its mind. Decide with it on screen.
- **What "keep mine" calls the branch.** `toBranchName` exists and derives from the commit
  subject, which is how `BranchDialog` fills its field. Whether a conflict should reuse that, ask,
  or take something derived from the branch it forked from is a naming question best answered
  against a real one.
- **Whether the dialog is reachable deliberately**, or only when a sync finds divergence. It is
  the only comparison surface in the app, and "show me what the remote has" is a reasonable thing
  to want before anything has gone wrong.
