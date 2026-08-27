# Milestone 38.5 — one panel for git, and a status bar that only reports

Uncommitted work gets a surface, the edit strip goes, and the status bar keeps its marks and
loses its controls.

## Status

**Closed 2026-08-27.** Two tabs, Issues and History. `repository-indicator.tsx` is **246 lines,
down from 641** and nothing in the status bar opens anything.

**The scope's own shape did not survive the build, and the milestone records both.** It planned a
Changes tab beside a Commits tab and a deleted Timeline. What shipped is ONE panel — working tree,
commit box, commit log — because asking what separated Changes from Commits produced an answer
that argued for merging them. See Step 3.

One story gap is open — see "The story gap" below.

## Why now — the trigger fired

`docs/MILESTONE-37.md` deferred this with a condition rather than a date: _"Three tabs reading
badly is the evidence, and it will be visible within a session of using the Commits tab."_

There were three tabs — **Issues, Timeline, Commits** — and the gate's objection to them was
written before any of it shipped: three is a "third account of the same thing".

The Timeline was the odd one, and odd in a way only the Commits tab could reveal: **it resets on
reload.** On a fresh load it read "Nothing yet. Change something and this fills in", beside a
Commits tab showing four days of authored history. Two surfaces claiming to be what happened, one
of which forgets.

**It could not retire before uncommitted work had a surface**, which is exactly why it was
deferred: doing it first would have left the working tree with nothing but a `*` in the status
bar.

What it retired INTO changed during the build. The gate's shape was two tabs split on committed
versus uncommitted; the shipped shape is one, because that split turned out to be a division
inside a single subject rather than two subjects. Step 3 has the argument.

## The other half — a status bar that reports

`repository-indicator.tsx` is **641 lines** and was 578 when this was deferred. It is a
`Popover` whose trigger is a status-bar item and whose content is the entire git UI:

- the branch switcher, with a "commit first" guard on every entry
- a commit message, as subject and details
- the changed-file list
- Commit (which commits **and** pushes)
- Branch
- Publish, for a repository with no remote
- Download bundle

**A status bar is a place that says how things stand.** Putting every write action behind one of
its items makes the bar the primary interface and the panel decorative, which is backwards — and
it is the reason the component grew: there is nowhere else for a control to go.

## What moves, and what does not

| Thing                   | Before             | After                                    |
| ----------------------- | ------------------ | ---------------------------------------- |
| branch name, `*`, `↑N`  | status bar         | **unchanged** — marks are what it is for |
| state label and tone    | status bar         | **unchanged**                            |
| changed-file list       | popover            | History tab, `working-tree.tsx`          |
| commit message + Commit | popover            | History tab, `working-tree.tsx`          |
| branch switcher, Branch | popover            | History tab, branch row                  |
| Publish                 | popover            | History tab, a control — not the menu    |
| Download bundle         | popover            | History tab, a `⋯` menu                  |
| the commit log          | Commits tab        | History tab, `commit-log.tsx`            |
| the edit strip, the pin | Timeline tab       | **gone** — see Step 3                    |
| the popover itself      | 641-line component | **gone**                                 |

**The marks stay because they answer a question from across the room.** `main*` and `↑2` are
readable without opening anything, and `docs/MILESTONE-33.md` argues that is the point of them.
What goes is everything that writes.

## Steps

### Step 0 — the working tree gets a surface — **done**

Built as `changes-panel.tsx` beside `commits-panel.tsx`, taking `useRepositoryBinding()` exactly
as that one does. Branch row, changed files, message, Commit. No behaviour changes: the same
`repository.commit()` under a different roof.

**Renamed at Step 3** to `working-tree.tsx`, exporting `WorkingTree`, once it stopped being a tab
and became a section — `git status` is what it shows, and that is the word for it. `CommitLog` is
its pair.

**Acceptance.** Editing a design lists the changed file; committing does what committing from the
popover did, verified in a browser.

### Step 1 — bundle moves to a `⋯` menu; publish does not — **done, amended**

The scope said both. **Publish stayed a control**, for two reasons found while building it.

The mechanical one: `DropdownMenuItem render={<PublishDialog />}` asks a menu item to merge its
props into a Dialog root, and the story suite stopped producing output at all rather than
failing — a hang, not an error.

The better one is that the scope had it wrong. For a repository with no remote, publishing is
**the** action, and the menu is for what is neither frequent nor primary. The bundle is exactly
that and is the only thing in it.

**`onDownloadBundle` moves as-is.** Its blob-URL-and-synthetic-click is the way it is because
there is no server to fetch from, which is the whole point of an escape hatch — that comment
travels with the code.

### Step 2 — the status bar stops being a trigger — **done**

`RepositoryIndicator` lost its `Popover` and became what its name says. The branch, the state, the
marks, and nothing that writes — including the push its own `↑N` used to perform.

**Acceptance, met.** **246 lines, from 641.** Every mark is a `<span>` rather than a `<button>`,
which `StatusItem` already distinguished by whether it was handed an `onClick`.

**One redundancy fell out.** `TravelState` read `isPushing || state === "pushing"`, and the left
half was always dead: `toLocalRepositoryState` derives `pushing` from the same `isPushing` the
binding publishes. It was invisible while the component owned a local flag, and became impossible
once pushing moved.

### Step 3 — the Timeline retires, and Changes and Commits become one — **done**

**The audit the step asked for was run, made a case for keeping the strip, and the case was
wrong.** It found two things the commit log has no equivalent for: per-edit granularity, and the
PIN — `comparisonPosition`, read only by `design-diff.tsx`, the only way to compare an arbitrary
earlier state against the current one.

What answered it was the model rather than the feature. **Git is what this tool borrowed, and git
has two subjects: the working tree, and the commits behind it.** An individual keystroke is
neither. A surface that made one a comparable point was a third account of the same thing after
all — exactly what the gate said before any of it existed. The commands survive as the undo and
redo mechanism (invariant 8); they stopped being a surface.

**And the two tabs merged**, which is a stronger answer to the gate's objection than splitting
was. Asked what the difference between Changes and Commits actually is, the honest answer —
`git status` versus `git log` — is a division inside one subject, not two subjects. One tab
telling one story is fewer accounts than two.

Deleted: `history-timeline.tsx`, its story, `DesignDiff` and its story, and
`comparisonPosition`/`setComparisonPosition` from `board/store.ts` and the story harness.
`describeChanges` survived as `describe-changes.ts` — a plain module, which is what it always was:
no React, no hooks, no store.

**Acceptance.** Two tabs, Issues and History. History is the working tree, the commit box, and the
log, in that order. Verified in a browser on a local design.

## The story gap, and what was ruled out

**Two states of the Changes tab have no story: a dirty working tree, and committing one.** Both
need an edit to reach a FILE, and reaching one from a story is unsolved.

- **Dispatching once is lost.** The first edits land before the working copy is open and never
  reach a file, which is why `StatusBar.stories.tsx` re-dispatches inside a `waitFor`.
- **And the window is wider than it looks.** `CommitsPanel.stories.tsx` hit the same race from the
  other side: the store is satisfied immediately, the working-copy write lands after it, and in
  between the tab is open, Commit is on screen and `changes` is still empty — so it is disabled,
  and clicking fails on `pointer-events: none` rather than on anything that reads as a race. The
  fix there is to wait for the button to be ENABLED rather than present, which is probably the
  right shape for the two missing stories too.
- **Re-dispatching with the panel mounted hangs the suite** rather than failing it — every
  dispatch is an autosave and an IndexedDB write, and the backlog never drains. True at
  `waitFor`'s default fifty-millisecond poll and at two dispatches a second alike.
- **The same loop against `StatusBar` alone works**, which is what makes the panel being mounted
  the difference rather than the dispatching.

**A caution about the diagnosis.** Much of this was investigated while the machine was at a load
average above 20, from repeatedly killing and restarting the suite — and at that load the whole
story suite hangs **on `main` with these changes stashed**, and three `tests/workspace/` cases
time out at 606 seconds. So "it hangs" was measured under conditions that make everything hang.
The per-file results are trustworthy; the whole-suite ones from that window are not, and the two
dropped stories deserve a second attempt on a quiet machine before anyone concludes they cannot
work.

What is uncovered meanwhile: the changed-file list, Commit, and the Push that follows a failed
one. All three were verified in a browser; none is pinned.

## What this is not

**Not a redesign of the canvas.** The bottom panel, its tabs and the status bar's marks are
unchanged in shape; what moves is which of them owns the write actions.

**Not a change to what a commit does.** `Commit` commits and pushes, deliberately —
`repository-indicator.tsx` records the argument and it travels unchanged.

## Open, to answer at the gate

- **Whether Issues belongs beside Changes and Commits at all.** It answers a different question
  from both, and the gate's "two-tab shape" was about the other two. Three tabs may be right when
  one of them is not about git.
- **What the Timeline's per-entry solve is worth**, and whether it moves into the Commits tab
  rather than being deleted with it.
