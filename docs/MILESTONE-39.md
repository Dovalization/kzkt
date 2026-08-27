# Milestone 39 — a conflict is two designs you can run

A branch that moved under your work stops being a dead end. Both versions are on the board, both
simulate, and choosing between them is a thing the tool does rather than a thing it declines.

## Status

**Scoped 2026-08-27. Not built.**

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

**The recommendation comes from a diff, not from a preference.** `diffDesigns` between theirs and
the rebase result says whether replaying changed anything the remote did not already have;
`compareSolves` says whether the two versions BEHAVE differently at the current workload. A
conflict where both edited the same node is a different thing from one where they edited opposite
ends of the design, and only the second is safe to replay without reading.

## Steps

### Step 0 — divergence stops being a string

`reconcile`'s refusal becomes a state on the snapshot rather than a `failure` sentence:
the remote's sha, its design, and the fact that both moved. The sentence stays as the fallback for
a copy with no recorded base, which is a different situation and already has its own branch.

**Acceptance.** The panel can distinguish "diverged" from "cannot reach" without parsing text.

### Step 1 — both designs on one surface

A comparison view: their design and mine, each simulable at the current workload, with
`compareSolves` between them. Not a diff of YAML — this app's answer to "what changed" is a board
and a set of figures, and a conflict is the case where that is most obviously the right answer.

**Open: where it lives.** A route (`?conflict`), a dialog, or the bottom panel gaining a third tab
are all plausible and the milestone should not guess. The tab is the cheapest and the most likely
to be wrong — `docs/MILESTONE-38.5.md` spent a phase learning that a third account of the same
thing reads badly.

### Step 2 — the three answers, and the one that is recommended

Each of take/keep/replay as an action, with the diff and the solve comparison saying which is
safe. Replay reports `dropped` before it commits to anything, because an edit that silently does
not apply is the destructive failure `rebasedPatch`'s own comment names.

**Acceptance.** A design edited on both sides can be resolved three ways, and the one the tool
recommends is derived rather than fixed.

## What this is not

**Not a merge.** See the constraint. If this ends up with hunks or markers, the scope was misread.

**Not pull requests.** `docs/GIT-NATIVE.md` has "design and infra in one pull request" as Phase 42,
after 41. This is the thing that makes a PR possible to reason about, not the PR.

**Not multi-file.** A design is one file (`docs/FORMAT.md`). A conflict is between two versions of
that file, which is the whole reason a two-design comparison is sufficient here and would not be
in a source tree.

## Open, to answer at the gate

- **Where the comparison lives.** See Step 1.
- **Whether "recommended" is a claim this tool should make.** `CLAUDE.md` is emphatic that
  overclaiming loses an engineering team permanently. A recommendation derived from a solve
  comparison is defensible; one derived from a heuristic about which edits "look" independent is
  not, and the line between them is the thing to decide with the code in front of us.
- **Whether the local branch created by "keep mine" is offered a push.** It is a local-only branch
  the moment it exists, and Phase 38.5 just made that a thing the panel can say.
