# Phase 39 — a conflict is two designs you can run

A branch that moved under your work stops being a dead end. Both versions are on the board, both
simulate, and choosing between them is a thing the tool does rather than a thing it declines.

## Status

**Built 2026-08-27, reopened 2026-08-28, and closed 2026-08-30.** Phase 39.5 falsified the
constraint this phase was derived from; the four steps that opened are all built. `findMergeBase`
puts a base on `diverged`, `toChangeset` turns two documents into `Command`s (scoped here as
`changesetFrom`), `replayOnto` derives its edits from the base and falls back to the session log
without one, and `isDisjoint` is step 4's second provable sentence. Everything below stands.

**Built 2026-08-27**, and verified against a real divergence on a private test repository:
the remote moved twice, a local commit was rejected, sync opened the dialog, and replay produced
`Replay 2 edits onto the remote's version` on top of the fast-forward. All six decisions below
survived the build.

**One thing the build changed, and it was a guard rather than a shape.** `replayOntoTheirs` is
offered only when `hasReplayable()` — `rebase` replays the store's PENDING history, and nothing
advances `persistedThrough` on the git path, so that is the session's command log and it is empty
after a reload. Replaying nothing onto theirs IS take-theirs, and would have reported
`0 replayed, 0 dropped` while discarding a version somebody chose to keep.

**Scoped 2026-08-27. Fully decided.** Six questions in two rounds, all settled the
day the scope was written and all settled by reading the code rather than by preference — which is
what turned three of them from choices into findings. Nothing structural is open; see the last
section for the one thing to watch while building.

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
construction. This was established while re-examining the substrate (`docs/evidence/browser-git.md`) and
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

## Three answers to a conflict, and which one the tool recommends

**Three answers, and the tool can say which it recommends.**

1. **Take theirs.** The remote's design becomes the working copy's — `fastForward`.
2. **Keep mine.** Branch here, push it, and leave the remote's line alone.
3. **Replay mine onto theirs.** `store.rebase`, which reports what would not apply.

### What "take theirs" actually destroys — established 2026-08-27

**Less than it sounds, and the difference decides how it is guarded.** `fastForward` writes the
remote's files and then `commit`s, and `commit` parents off HEAD — so **unpushed commits survive as
ancestors** of the new snapshot, and `markPushed` moves the tracking base to it so they are not
replayed on the next push either. What is lost is **uncommitted** work: the file is overwritten
before the commit captures it.

**So it is refused while the tree is dirty rather than confirmed.** The app already refuses to
switch branches with uncommitted work — `branch-list.tsx` disables the row and says _"Commit first
— moving branches rewrites these files, the way git checkout does."_ This is the same rule for the
same reason, and removing the loss beats confirming it. One rule, two places, and no dialog inside
a dialog: the nesting that has bitten this panel twice.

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
cheapest and is the thing `docs/roadmaps/38.5-one-panel-for-git.md` spent a phase learning not to do — a third
account of the same subject reads badly, and this one is not even a persistent subject. Two boards
side by side is what the phase title literally says and is technically open, since
`createInteractionStore` and `createDesignStore` are per-instance factories behind providers — but
it costs two `Application()`s and two WebGL contexts to halve the width of a 192×120 node face.
And a one-board toggle puts the app into a MODE somebody can forget they set.

### Step 2 — the three answers

Each of take/keep/replay as an action from the dialog's footer. Replay reports `dropped` BEFORE it
commits to anything, because an edit that silently does not apply is the destructive failure
that `ROADMAP.md` records under "The destructive half is closed too".

**"Keep mine" pushes — decided 2026-08-27.** The point of keeping is that the work survives
somewhere, and a local-only branch survives in one browser, which Phase 38.5 made the panel say
out loud. Stopping at the branch leaves somebody one step short of the thing they chose, and the
sync control already does the push — this only names the branch first.

**And the name is derived from the branch, not from a commit subject — decided 2026-08-27.**
`main` becomes `main-local`, numbered if that exists. The obvious alternative is `toBranchName` on
the draft subject, which is how the Branch button names things — and it is wrong HERE for a
concrete reason: in a conflict the work is already committed, so `draftMessage()` has no pending
commands and the fallback yields `work`, then `work-2`. A name derived from the branch says what
the thing IS: your line of the branch that moved.

`createBranch` checks out, so the working copy ends on `main-local` and `main` is left where the
remote has it. That is the point rather than a side effect.

**Replaying needs an order, and it is the one thing the pieces do not already dictate.** `rebase`
produces a document; a document has to become a commit on a branch. The sequence that follows from
the parts is take-theirs first, then apply what replayed, then commit — which makes "replay" the
composition of the other two answers rather than a third mechanism. Worth writing down because the
alternative (commit the replayed document without taking theirs first) silently drops the remote's
change while claiming to have merged it.

**Acceptance.** A design edited on both sides can be resolved three ways, and the tool says
"replaying changes nothing here" exactly when that is provable.

## What this is not

**Not a merge.** See the constraint. If this ends up with hunks or markers, the scope was misread.

**Not pull requests.** `docs/evidence/git-native.md` has "design and infra in one pull request" as Phase 42,
after 41. This is the thing that makes a PR possible to reason about, not the PR.

**Not multi-file.** A design is one file (`docs/reference/FORMAT.md`). A conflict is between two versions of
that file, which is the whole reason a two-design comparison is sufficient here and would not be
in a source tree.

## Reachable only on divergence — decided 2026-08-27

Nothing opens this dialog but a sync that finds the branch moved. It is a RESOLUTION surface and
all three of its actions assume something has to be reconciled; opened deliberately on a branch
that agrees with its remote, every one of them is greyed and the dialog is a mode that does
nothing.

"Show me what the remote has" is a real want and a different feature — a read-only comparison with
no actions — and it can be scoped when there is evidence somebody wants it rather than a guess
that they might.

## Open, to answer at the gate

Nothing structural. The scope's three questions were decided the day it was written and the three
that replaced them the same day; what is left is copy, and copy is decided against the thing on
screen rather than in a document.

The one to watch while building: **whether the dialog earns its place at all when the difference
is small.** A conflict where the two designs solve identically and every edit replays clean is one
the tool could resolve without asking — and the scope's own rule says it may only say so when that
is provable, which is exactly the case where it is. If that turns out to be most conflicts, the
dialog is the wrong default and the sentence is the whole feature.

---

# Reopened — the merge base exists

**Scoped and built 2026-08-28, after Phase 39.5.** Everything above is built and stays built;
this is a fifth section rather than a rewrite, because nothing in the shape is wrong — the
constraint it was derived from is.

**Verified against a real divergence on a private test repository**, twice. The first
walkthrough is the one the phase exists for: an edit, a local commit, a rejected push, a
**reload**, and then a sync — the case where the third answer used to disappear. The dialog said
_"You both started from `e2a266e`"_, offered the replay, and the commit it pushed —
`8b5d3e8`, parented on the remote's `74b61ad` — held the remote's cache node and this copy's
`replicas: 7`. Both survived, and neither side's work was in a session log any more.

**Two things the walkthrough changed, and both were labels rather than mechanism.** A replayed
edit's label reaches the commit-message DRAFT, so a registry-free namer put
`01e4c4a3-3baf-478e-bb79-4dfda00a58ce ×4 → ×7` in front of somebody — `toChangeset` takes a
namer now, defaulting to id-or-label, and the binding supplies the registry-backed one. And the
dialog's node line led with "0 nodes behave differently" whenever the only thing to report was a
node one side had, then said "1 are only in theirs"; it is a clause per non-zero count.

**One dead end found and not fixed, because it is neither new nor in this scope.** A working copy
whose design file will not parse cannot be recovered from inside the app: `repository-design.tsx`
opens the working copy, reads the file and parses it BEFORE the binding mounts, so the fetch that
would bring a good version from the remote never runs. Reached here only by pushing hand-written
invalid YAML through the provider's API — which is what `kzkt check` in a repository's own CI
exists to prevent — and escaped by opening the OTHER design in the same repository, whose file
parses, which fast-forwards the shared working copy. Worth writing down because the escape is not
discoverable.

## The constraint, falsified

`## The constraint, proved before scoping` is now false, and it was proved false by the phase that
came after it rather than by an argument. It rested on two facts about the substrate, and Phase
39.5 removed both:

- The working copy's history was snapshots — `openWorkingCopy` wrote a `Snapshot of <branch>`
  commit. **It clones now.** That string appears nowhere in the tree.
- A push REPLAYED commits through the provider API and minted new shas. **It sends a packfile
  now.** The oid this browser computed is the oid the remote holds.

So the two histories share commits by construction, which is the exact negation of what that
section established, and `reconcile` already depends on it: the fast-forward test is
`mine.some((entry) => entry.oid === theirs)`, an ancestry question that could not be asked before.
**`git.findMergeBase({ oids: [mine, theirs] })` returns a commit.**

**The second half of that section survives, and it never depended on the first.** _"So this is not
a git merge and must not present itself as one."_ The reason has changed and the rule has not:
a design file is `canonicalDesignForm` rendered by a writer, and nobody opens it in a text editor —
so `git.merge` with `abortOnConflict: false` would put `<<<<<<<` markers into a YAML file that then
does not parse, and the design would stop being a design in order to describe a disagreement about
itself. `mergeDriver` is available and is not the shape either: it hands back `mergedText`, and text
is the level this document is wrong at. **The merge base is used; `git.merge` is not.**

## What it is actually for, and it is not a fourth button

The dialog compares `mine` against `theirs` and can therefore only report how two documents differ.
With a base there are two diffs — `diffDesigns(base, mine)` and `diffDesigns(base, theirs)` — and
the difference between one diff and two is the difference between _what differs_ and _who changed
what_. Three things follow, and only the first is the reason to build it.

**1. Replay stops depending on the tab, which is the point.** `replayOntoTheirs` is offered only
when `hasReplayable()`, and the build note above says why: `rebase` replays the store's PENDING
history, which is the session's command log. Arriving at a conflict almost always means a reload,
and a reload empties it — so the third answer is usually not on offer, and the dirty-tree migration
walkthrough on 2026-08-27 caught the dialog promising it in prose while the button was hidden.
**A changeset derived from the base comes out of the repository rather than out of memory.** It
survives the reload because it is not being remembered.

**2. The heuristic this phase rejected becomes a computation.** `## The tool speaks only when the
computation settles it` rejected ranking the answers by which edits _look_ independent — "both
touched the cache, they touched opposite ends" — on the grounds that _a claim derived from a
computation is defensible; a claim derived from a resemblance is not_. That stands, and the base is
what moves the claim across the line: whether two changesets touch disjoint elements is a set
intersection over ids, not a resemblance. The existing sentence is unchanged and this is a second
one, not a replacement.

**3. The dialog can attribute.** "You raised `db` to 3 replicas; they put a cache in front of
`api`" instead of "these differ in two places." Strictly more information and no automatic
mutation, which makes it the half that is safe to ship first.

**No fourth answer.** "Merge" is not a new mechanism — this phase already established that replay
is _"the composition of the other two answers rather than a third"_, and a base makes that
composition AVAILABLE rather than adding to it. What may change is the label, and a label is copy,
decided against the thing on screen.

## Steps

### Step 1 — the base rides in beside theirs

`reconcile` calls `findMergeBase` and reads the base's bytes with `readFileAt` — the same call one
line above already uses for `theirs`, and for the same reason: **the fetch that moved the tracking
ref brought the objects**, so this is local and costs no request.

`diverged` gains `base: { sha, text }`, optional. Two cases leave it absent, and both are real:

- **No base at all**, which after 39.5 means unrelated histories — and that is exactly the
  `reason: "migrated"` case, where a pre-39.5 working copy this browser invented is replaced by a
  clone. The old constraint's world survives precisely where it is still true, and it already has
  its own copy in the dialog.
- **Several bases** (criss-cross). Recursive merge across them is real git work that a
  single-file document does not earn. Treated as none.

**Acceptance.** A diverged branch carries a base sha; a migrated one carries none, and the dialog
is byte-identical to today in that case.

### Step 2 — a changeset is what a diff becomes

`changesetFrom(base, after): Command[]`, in `packages/kzkt/src/design/`, beside `diff.ts` and
`reconcile.ts`. The diff says WHICH elements moved and the two documents say WHAT they became —
`nodesAdded` carries ids, so the node is read out of `after`; `edgesChanged` carries an `EdgePatch`,
which is already `patchEdge`'s payload.

**Commands rather than a document splice**, per invariant 8: the result then goes through
`applyCommand`, so `integrity.ts` and the eviction rules run, the merge is undoable, and it shows
up in history as edits rather than as an arrival.

**The acceptance is a property, and the diff already earns it.** `diffDesigns` is documented and
tested as complete with respect to `canonicalDesignForm` — if two designs differ, it reports
something. So: **applying `changesetFrom(base, after)` to `base` reproduces `after` in canonical
form**, for any pair. If that property fails, the diff is incomplete somewhere and the test says
where.

**One case the ids alone will not catch**, written down because it is the one that will bite:
`removeNode` cascades — it takes the edges and group memberships that referred to the node. So my
`removeNode X` replayed onto a `theirs` that added an edge to `X` is a conflict even though the two
changesets name different elements. **A cascade that reaches something the other side added is a
conflict**; the keys are the cheap check and this is the one the cheap check misses.

### Step 3 — replay derives from the base

`replayOntoTheirs` takes its commands from `changesetFrom(base, mine)` when a base is present, and
falls back to the session log when it is not. `hasReplayable()` becomes true whenever there is a
base — which is what closes the gap in step 1's guard rather than widening it, since the fallback
is exactly today's behaviour.

`dropped` keeps its meaning and gets a better one: an entry that does not apply is now attributable
to an element rather than to a command label.

**Acceptance.** Reload the tab, meet a divergence, and replay is offered and reports real counts.
That is the case the build note above says is currently unreachable.

### Step 4 — the second provable sentence

Disjoint changesets — no shared conflict key, no cascade reaching the other side — let the tool say
so. Same bar as the first sentence and the same silence everywhere else: `## The tool speaks only
when the computation settles it` is the rule, and this adds a case to it rather than relaxing it.

**Acceptance.** Two edits to different nodes get the sentence; two edits to the same param do not,
and neither says anything about which to pick.

## What this is still not

**Still not a git merge.** No `git.merge`, no `mergeDriver`, no markers, no hunks. The reason moved
from "there is no ancestor" to "the file has no reader who could resolve a marker", and the rule
did not move at all.

**Still not multi-file.** Unchanged and for the unchanged reason: a design is one file.

## Correction to the table above

`## What already exists, and what has to be built` names `readRemoteDesign` in
`repository-actions.ts`, and Phase 39.5 deleted that module along with the rest of the read-through
port. The remote's design is read out of the clone now — `readFileAt(workspaceId, repositoryId,
sha, designPath)` — which is the same row with a better answer: it is local, it needs no provider
call, and it is how the base will be read too.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 39 — a conflict is two designs you can run

Verified against a real divergence rather than a fixture: the remote moved twice, a local commit
was rejected, sync opened the dialog, and replay produced `Replay 2 edits onto the remote's
version` on top of the fast-forward. All six of the scope's decisions survived the build.

#### The one change the build made was a guard, not a shape

`replayOntoTheirs` is offered only when `hasReplayable()`. `rebase` replays the store's PENDING
history, and nothing advances `persistedThrough` on the git path — so that history is the session's
command log, and it is empty after a reload. Replaying nothing onto theirs IS take-theirs. Without
the guard the dialog would have reported `0 replayed, 0 dropped` and discarded a version somebody
had just chosen to keep, which is the worst available combination: a destructive outcome wearing a
reassuring receipt.

#### One type, two identities, and the fix was to stop passing the type

The dialog needed a `Design` from the working copy and a `Design` from the store, and TypeScript
called them "two different types with this name". Both were the same declaration reached two ways —
once through `packages/kzkt`'s `exports`, once through the tsconfig path map — which is a shape the
compiler is right to refuse and a `as` cast would have silenced.

What resolved it was noticing the dialog did not need the value. `conflictAnswers` takes VERBS now
— `reloadFromDisk`, `replayOnto` — so the designs never cross the boundary and the identity
question never gets asked. The narrower interface was the better one on its own merits, which is
usually how these go: the type error was reporting a coupling rather than a configuration problem.

### Phase 39, reopened — the merge base that could not exist

This record has a section called **"The constraint, proved before scoping"**. It says there is
no merge base and there cannot be one, and it was right when it was written: the working copy's
history was snapshots and a push REPLAYED commits through the provider API under new shas, so
the two lines shared no commit by construction. Everything the phase built follows from that —
two whole designs rather than a merge, three answers rather than hunks.

Phase 39.5 falsified it four days later. The working copy clones and the push sends a packfile, so
the histories share commits; `reconcile` already leans on this, because its fast-forward test is
`mine.some((entry) => entry.oid === theirs)` — an ancestry question that could not previously be
asked. `git.findMergeBase` returns a commit.

**The interesting part is which half of the constraint survived.** "So this is not a git merge and
must not present itself as one" reads like a consequence of "there is no ancestor", and it is not.
A design file is `canonicalDesignForm` rendered by a writer; nobody opens it in a text editor. So
`git.merge` with `abortOnConflict: false` would put `<<<<<<<` into a YAML file that then does not
parse, and the design would stop being a design in order to describe a disagreement about itself.
`mergeDriver` is available and is the same mistake one layer in: it hands back `mergedText`, and
text is the level this document is wrong at. **The base is used; `git.merge` is not.**

#### The headline is not a new answer

The obvious thing to build with a merge base is a fourth button. That would have been wrong twice
over — the phase already established that replay is _"the composition of the other two answers
rather than a third mechanism"_, and a base makes that composition AVAILABLE rather than adding to
it.

What it actually fixes is a guard the original build added and wrote down honestly:

> `replayOntoTheirs` is offered only when `hasReplayable()` — `rebase` replays the store's PENDING
> history, and nothing advances `persistedThrough` on the git path, so that is the session's
> command log and it is empty after a reload.

Arriving at a conflict almost always MEANS a reload. So the third answer was usually not on offer,
and the dirty-tree walkthrough the day before had already caught the dialog promising it in prose
while the button was hidden. A changeset derived from the base comes out of the repository rather
than out of memory: it survives the reload by not being remembered.

The second thing it buys is narrower and more satisfying. The phase rejected ranking the answers
by which edits _look_ independent — "both touched the cache, they touched opposite ends" — on the
rule that **a claim derived from a computation is defensible; a claim derived from a resemblance is
not**. With a base, "different elements" is a set intersection over ids. The rejected heuristic
becomes a computation, and the rule that rejected it is what lets it back in.

#### `toChangeset`, and the order that is the whole subtlety

A changeset is a diff read as edits: `diffDesigns` says WHICH elements moved, the two documents say
what they became. Commands rather than a document splice, per invariant 8, so the integrity rules
run and a merge lands in the timeline as edits.

Ordering is where the bodies are. `removeNode` cascades — it takes the edges that referred to the
node — so a node removed before an explicit `removeEdge` leaves that command with nothing to
remove, and a dropped command in a merge is work silently lost. Edges before nodes among the
removals; nodes before anything that names one.

The acceptance is a property, and `diffDesigns` already earns it: it is documented and tested as
complete with respect to `canonicalDesignForm`. So **applying `toChangeset(base, after)` to `base`
must reproduce `after` in canonical form**, for every command arm that moves it — keyed by op, so a
new arm is a missing key rather than a forgotten line. All twenty-five cases passed first run,
which is the diff's completeness property paying for itself rather than luck.

The one case ids cannot see is the cascade from the other side: my `removeNode X` replayed onto a
`theirs` that added an edge to `X` is a conflict even though the two changesets name different
elements throughout. That is why `isDisjoint` takes designs rather than two key sets.

#### What a real divergence found that 1655 tests did not

The mechanism was green — including a binding test with a real IndexedDB clone, real git objects
and a real merge base, whose two halves each die under mutation. So the walkthrough on
a private test repository was for the parts a test cannot see.

It worked on the first try, which was not the interesting outcome. An edit, a local commit, a
rejected push, a **reload**, a sync: the dialog said _"You both started from `e2a266e`"_, offered
the replay, and pushed `8b5d3e8` on top of the remote's `74b61ad` holding both the remote's cache
node and this copy's `replicas: 7`.

The interesting outcome was the commit-message DRAFT on the next edit:

> `01e4c4a3-3baf-478e-bb79-4dfda00a58ce ×4 → ×7`

A replayed edit's label does not stay in a toast — it becomes a history entry, and the draft
message is built from history entry labels. `toChangeset` lives in the package, so it had no
registry and fell back to `node.label ?? id`; a node is unlabelled until somebody renames one, so
that fallback is the common case rather than the rare one. `describe-changes.ts` had this written
down four phases ago — _"Node ids are useless on their own"_ — about a different surface.

The fix is the shape the engine already uses for definitions: `toChangeset` takes a NAMER, the way
`solve` and `ruleContext` take components, and the binding supplies the registry-backed one.

A second, smaller one came from the same screen. The node line read _"0 nodes behave differently, 1
are only in theirs and 0 only in yours."_ — a leading clause about nothing, and a plural verb on
one. It is a clause per non-zero count now.

#### The dead end, written down rather than fixed

Recovering the walkthrough took longer than running it, because a mid-test push of hand-written
YAML with `from: <id>` instead of `from: { node: <id> }` put an unparseable design on the remote,
and taking it left the working copy pinned there.

**There is no route back from inside the app.** `repository-design.tsx` opens the working copy,
reads the file and parses it BEFORE the binding mounts — and the binding is what fetches. So a
working copy holding a bad commit cannot reach a remote that has since been fixed. The escape was
to open the OTHER design in the same repository, whose file parses, which mounts a binding, which
fetches, which fast-forwards the shared working copy.

Not new, not caused by anything here, and genuinely hard to reach — `kzkt check` in a repository's
own CI exists to keep invalid files out. It is in the milestone because the escape is not something
anybody would find.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

**Built 2026-08-27, reopened 2026-08-28, rebuilt, and closed 2026-08-30** — all four steps of
the reopened section are in the tree: `findMergeBase`, `toChangeset`, replay from the base, and
`isDisjoint` for the second provable sentence. The constraint below — "there is no merge base
and there cannot be" — was falsified by Phase 39.5, which is the phase that came after it: the
working copy clones instead of snapshotting and the push sends a packfile instead of replaying,
so the two histories share commits and `findMergeBase` returns one. The last section above has
the four steps and what a real divergence changed about them, and the headline is not a new
answer. **It is that replay stops depending on the tab** — `replayOntoTheirs` replays the
SESSION's command log, a reload empties it, and meeting a conflict almost always means a
reload, so the third answer is usually not on offer. A changeset derived from the base comes
out of the repository rather than out of memory. Second, it converts the heuristic this phase
rejected into a computation: whether two changesets touch disjoint elements is a set
intersection over ids, not a resemblance. **The half that survives falsification is the half
that never depended on it** — this is still not a git merge, because a design file has no
reader who could resolve a conflict marker, and markers would stop it parsing at all.

**Verified on a real repository, and the walkthrough changed two labels.** An edit, a local commit,
a rejected push, a RELOAD and a sync — the case where the third answer used to disappear — replayed
onto the remote's version and pushed a commit holding both sides' work. A replayed edit's label
reaches the commit-message draft, so `toChangeset` takes a namer rather than printing a uuid at
somebody; and the dialog's node line is a clause per non-zero count instead of "0 nodes behave
differently, 1 are only in theirs". A working copy whose file will not parse is still a dead end —
the parse happens before the binding that could fetch a good version mounts — which is not new and
is written down where it was found.

**Built 2026-08-27.** The build changed one guard, `hasReplayable()`, because replaying an
empty history onto theirs IS take-theirs and would have said `0 replayed, 0 dropped` while
discarding a version somebody chose to keep. The spine's next after 38, and reachable now for a
reason 38.5 created: a sync button is a thing somebody presses, so the refusal behind it is a
thing somebody meets. Today that refusal is one sentence and no exit — it does not say what
differs, whether the difference matters, or offer anything but giving up on agreeing.

**The constraint was proved before the scope.** There is no merge base and there cannot be: the
working copy's history is snapshots, a push REPLAYS commits through the provider API and mints new
shas, so the two histories share no commit by construction. **So this is not a git merge and must
not present itself as one** — no three-way, no markers, no `ours`/`theirs`, all of which name an
ancestor that does not exist. Two complete designs instead, which is a comparison this app is
unusually well equipped to make.

**Four of the five pieces are already in the tree**, which is the argument for the shape rather
than a coincidence: `readRemoteDesign` for their bytes, `diffDesigns` for what differs,
`compareSolves` for what the difference DOES, and `store.rebase` — which already replays this
client's edits onto a newer document and reports what dropped, has exactly one caller, and was
built for a problem that no longer exists in that form.

**Three decisions taken the same day, with the code in front of us.** The comparison is a DIALOG,
because `fix-preview.tsx` already solves two designs and renders `compareSolves` as readings with
the action in the footer — and both designs are runnable without a second board, since `solve()`
is pure and cheap, so the figures ARE the run. Two boards is technically open (both stores are
per-instance factories) and costs two WebGL contexts to halve the width of a 192×120 node face; a
third bottom-panel tab is what 38.5 spent a phase learning not to build.

**The tool speaks only when the computation settles it**: one sentence, on the condition that
`rebase` drops nothing AND `compareSolves` finds no behavioural difference. Every other case gets
the figures and no advice. The rejected version ranks all three every time using which edits
"look" independent — a heuristic dressed as an answer, on a decision that can lose work. **A claim
derived from a computation is defensible; one derived from a resemblance is not**, and the
difference is invisible in the UI, which is why the line is drawn in the code. It costs the cases
where the tool knows something useful and stays quiet; the trade is that when it speaks it is
right.

And **"keep mine" pushes**, because the point of keeping is that the work survives somewhere — a
local-only branch survives in one browser, which 38.5 made the panel say out loud.

**A second round settled the three that replaced them, and one was a finding rather than a
choice.** "Take theirs" destroys less than it sounds: `fastForward` commits on top of HEAD, so
unpushed COMMITS survive as ancestors and `markPushed` stops them being replayed — what is lost is
UNCOMMITTED work. So it is refused while the tree is dirty rather than confirmed, which is the rule
branch-switching already follows, in the same words. Removing the loss beats confirming it, and it
avoids a dialog inside a dialog.

"Keep mine" names the branch from the branch — `main` → `main-local` — because in a conflict the
work is already committed, so the commit-subject rule the Branch button uses has nothing to derive
from and yields `work`. And the dialog opens **only** on divergence: all three of its actions
assume something to reconcile, so a deliberate "compare with remote" would be a mode where every
one of them is greyed. That is a different, read-only feature, scopeable when there is evidence
rather than a guess.

Later, "keep mine" stopped pushing (audit A65). The push was the one exit of a dialog that could not
close, and it made a branch on the remote that nobody asked for. The git button offers the push, and
says that the branch is local until then.
