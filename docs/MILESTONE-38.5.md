# Milestone 38.5 — the Changes tab, and a status bar that only reports

Uncommitted work gets a surface. The status bar keeps its marks and loses its controls.

## Status

**Scoped 2026-08-26.**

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

### Step 0 — the Changes tab exists, reading the same binding

A `changes-panel.tsx` beside `commits-panel.tsx`, taking `useRepositoryBinding()` exactly as that
one does. Branch row, changed files, message, Commit. No behaviour changes: the same
`repository.commit()` under a different roof.

**Acceptance.** Editing a design shows the changed file in the tab; committing from it does what
committing from the popover did, verified in a browser.

### Step 1 — publish and bundle move to a `⋯` menu

Two actions that are neither frequent nor primary, and both currently sit as full-width buttons
in a popover. A menu is what they are.

**`onDownloadBundle` moves as-is.** Its blob-URL-and-synthetic-click is the way it is because
there is no server to fetch from, which is the whole point of an escape hatch — that comment
travels with the code.

### Step 2 — the status bar stops being a trigger

`RepositoryIndicator` loses its `Popover` and becomes what its name says: an indicator. The
branch, the state, the marks, and nothing that writes.

**Acceptance.** `repository-indicator.tsx` is well under half its 641 lines, and nothing in
`status-bar.tsx` opens anything.

### Step 3 — the Timeline retires

Now that uncommitted work has a surface, the session command log is the third account the gate
objected to. Two tabs: Changes and Commits, plus Issues, which is a different question entirely.

**Not a deletion of `history-timeline.tsx` on sight.** It is checked for anything the Commits tab
cannot say — the Timeline solves per entry and shows a traffic factor, and if that survives
scrutiny it belongs in the Commits tab rather than in a tab of its own.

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
