# Milestone 38.5 — the Changes tab, and a status bar that only reports

Uncommitted work gets a surface. The status bar keeps its marks and loses its controls.

## Status

**Steps 0–2 built 2026-08-26. Step 3 not started, and one story gap is open.**

The Changes tab exists and every write action has moved to it; `repository-indicator.tsx` is
**246 lines, down from 641**, and nothing in the status bar opens anything. Verified in a browser:
editing lists the changed file, the badge counts it, the message drafts itself, Commit enables,
and the branch selector disables with its guard.

**What is not done.** The Timeline still stands (Step 3), and two Changes-tab states have no
story — see "The story gap" below.

## Why now — the trigger fired

`docs/MILESTONE-37.md` deferred this with a condition rather than a date: _"Three tabs reading
badly is the evidence, and it will be visible within a session of using the Commits tab."_

There are three tabs — **Issues, Timeline, Commits** — and the gate's objection to them was
written before any of it shipped: three is a "third account of the same thing". The gate's shape
was two, split by a real distinction:

| Tab         | What it holds                               |
| ----------- | ------------------------------------------- |
| **Changes** | work in the working tree, not yet committed |
| **Commits** | work that is committed, and what each did   |

The Timeline is the odd one, and it is odd in a way the Commits tab made visible: **it resets on
reload.** On a fresh load it reads "Nothing yet. Change something and this fills in", beside a
Commits tab showing four days of history. Two surfaces claiming to be "what happened", one of
which forgets.

**The Timeline cannot retire before this ships**, which is exactly why it was deferred: retiring
it first would leave uncommitted work with no surface but a `*` in the status bar.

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

| Thing                    | Now                | After                                    |
| ------------------------ | ------------------ | ---------------------------------------- |
| branch name, `*`, `↑N`   | status bar         | **unchanged** — marks are what it is for |
| state label and tone     | status bar         | **unchanged**                            |
| changed-file list        | popover            | Changes tab                              |
| commit message + Commit  | popover            | Changes tab                              |
| branch switcher, Branch  | popover            | Changes tab, branch row                  |
| Publish, Download bundle | popover            | Changes tab, a `⋯` menu                  |
| the popover itself       | 641-line component | **gone**                                 |

**The marks stay because they answer a question from across the room.** `main*` and `↑2` are
readable without opening anything, and `docs/MILESTONE-33.md` argues that is the point of them.
What goes is everything that writes.

## Steps

### Step 0 — the Changes tab exists, reading the same binding — **done**

A `changes-panel.tsx` beside `commits-panel.tsx`, taking `useRepositoryBinding()` exactly as that
one does. Branch row, changed files, message, Commit. No behaviour changes: the same
`repository.commit()` under a different roof.

**Acceptance.** Editing a design shows the changed file in the tab; committing from it does what
committing from the popover did, verified in a browser.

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

### Step 3 — the Timeline retires

Now that uncommitted work has a surface, the session command log is the third account the gate
objected to. Two tabs: Changes and Commits, plus Issues, which is a different question entirely.

**Not a deletion of `history-timeline.tsx` on sight.** It is checked for anything the Commits tab
cannot say — the Timeline solves per entry and shows a traffic factor, and if that survives
scrutiny it belongs in the Commits tab rather than in a tab of its own.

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
