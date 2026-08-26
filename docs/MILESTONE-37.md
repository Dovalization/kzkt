# Milestone 37 — the git surfaces, and the one that is missing

The history panel reads git, and every other surface that touches git gets the pass it has
never had.

## Status

**Scoped 2026-08-26. Waits for Phase 35** — see below.

**Sequencing decided at the gate: this runs AFTER the migration, not before it.** Scoping it
surfaced that a quarter of the phase existed only because a design has two possible homes, and
Phase 35 removes one of them. Step 2 reconciles `/designs` (Postgres) with `/workspace` (this
browser); once designs have left the table there is one kind of design, one door, and one
history, and the reconciling is not work anybody has to do.

The cost is accepted and named: **the git UX stays as it is through two size-L phases.** It
works — Phase 33 verified every path against a real repository — it is just not designed. That
is a better thing to carry for two phases than a surface built around a home that is being
deleted, and a section written to be deleted is the more expensive mistake.

What does NOT change is anything below. The interview settled the shape; only when it gets
built moved.

**Wider than the arc scoped it, deliberately.** `docs/GIT-NATIVE.md` has this as "the panel
reads git", size M, and `docs/MILESTONE-32.md` made it smaller still — "the git it reads is
local". That is still the phase's core and it is now about a quarter of it. The rest is a
decision taken at the gate: the git surfaces work and none of them was ever designed. They
arrived one phase at a time, each appending to whatever was there, and the result reads like
what it is.

**The one thing that is missing rather than untidy**: a repository-backed design has no history
panel at all. `/designs/[id]` passes `history`; the repository route does not. You can commit,
push, branch and revert, and never see any of it.

## What is actually there, surface by surface

Read against the tree at `cd56964`. Every claim cites a file.

### The bottom panel has no git in it

`app/repositories/design/…/page.tsx` renders `<Workspace>` with `account`, `scene`, `readOnly`
and `provenance` — and no `history`. `workspace-header.tsx` takes the prop and renders nothing
without it, so **the panel a repo-backed design shows is Issues and a Timeline of the SESSION's
command log**, which dies with the tab.

The git log is right there: `workspace/storage/history.ts` exports `commits`, which
`bundle.test.ts` already proves is what `git log` reads. Nothing consumes it.

`history-timeline.tsx` (361 lines) and `history-panel.tsx` (389) are both about the Postgres
path — the command log, its authors, and an owner revert that is itself a `Command`. Neither is
wrong; neither is about a repository.

### The commit popover is six controls in a column

`repository-indicator.tsx` is 578 lines and holds, in order: a subject field, a body field, a
branch `<select>`, the changed-file list, **Commit**, **Push N commits**, **Start a branch**,
**Publish to a repository**, **Download bundle** — each with its own paragraph of explanation.

It grew by appending. Phase 31 put a commit form in a header button; 32 added branches and the
bundle; 33 added push, publish and the file list. Nothing was ever laid out; each phase put its
control at the bottom.

Three specific things, beyond the shape:

- **The branch switcher is a bare `<select>`** with a hand-written class string
  (`repository-indicator.tsx:291`), not `ui/select.tsx`. It is the only raw select in the app.
- **It only appears with more than one branch.** With one, nothing in the popover says which
  branch you are on except the sentence above the fields.
- **Every control carries a paragraph.** Five explanations in a 320px column, all at once,
  most of them true only sometimes.

### There are three doors to "my designs"

`/designs` is Postgres. `/repositories` is the provider browser — two clicks to a design.
`/workspace` is what this browser holds. A person looking for a design has to know which
question they are asking before they can ask it.

This is the gate question `docs/MILESTONE-33.md` carried here deliberately: merging the LISTS
is the cached index `docs/MILESTONE-30.md` declined, and that argument stands. What is
unresolved is the doors, which is a different question.

### The workspace surface is a flat list

`workspace-list.tsx` rows are a name, a branch, some marks and a line of design links. No
hierarchy, no grouping, and the remove control is a bare trash glyph at the far edge.

**Publishing is not on it**, though "No remote" is — the loud state is stated on a surface with
no control that resolves it, and the control lives in a popover two clicks away inside the
design.

### `/workspace/[repositoryId]` has no way back

The first canvas with no server render, so it opens on "Opening <name>…" and then the board.
No title in the tab until it resolves, and nothing in the header links back to the workspace.

### The provenance marks have no context

`ProvenanceNote` renders "Written by X" / "Migrated from vN" badges at the right-hand end of
the status bar, beside `@sha`, with nothing saying what they are about.

## Decided in the gate interview, 2026-08-26

Seven answers, and together they make one shape rather than seven fixes: **the bottom panel is
where git is read and written, and the status bar is an indicator.** Everything below follows
from that.

### Committing moves to a Changes tab

The popover was 320px wide, which is why every control there carries a paragraph instead of
room. The bottom panel already has tabs and the board's full width.

The status bar stops being a control at all. Every item on it opens the tab — the branch, the
arrow, the counts — and what it shows is state.

### Everything git-writing lives in that tab

Not split across a branch picker on the status bar and a menu in the panel: one place. A branch
row at the top, the message and the changed files below it, and a `⋯` menu carrying the
repository-level actions — publish, bundle.

The branch switcher becomes `ui/select.tsx` and appears whether or not there is a second
branch, because "which branch am I on" is a question with one answer and it should have one
place. The app's only raw `<select>` goes with it.

### The Timeline goes, and Commits is the history

**Asked as "do both survive" and answered, then reversed within the same conversation — the
reversal is the better answer and this is the record of it.** Both-tabs was chosen first; what
settled it was noticing there are already exactly two states and git names them:

> Work that is committed is in the log. Work that is not is in the working tree.

A Timeline of the session's command log is a third account of the same thing, and
`docs/MILESTONE-32.md` refused a third account by name — "two accounts of what happened that
have to agree, which is the sync-bug factory one layer down". Uncommitted edits already have a
surface, and it is the Changes tab.

**Undo does not go.** The command log stays exactly what Phase 32 made it — the session's undo
stack, on the keyboard, dying with the tab — and it still drafts commit messages, which is only
possible because commands are semantic. What goes is a VIEW of it.

**Postgres designs keep their Timeline** until Phase 35 removes them. It reads `design_history`,
which is Phase 16's persisted, authored log, and deleting a working surface one phase before the
table under it goes is a phase early. So the panel is `Issues · Changes · Commits` for a
repository-backed design and `Issues · Timeline` for a Postgres one — which is the same rule
that already decides whether a status bar renders at all.

### The persisted history stays, and this is where it is written down

Asked immediately after the Timeline went, and it is the right question: if git names the two
states, what is `design_history` doing? Phase 16's persisted, authored log, its paging, and the
owner revert that is itself a `Command` — 750 lines across `history-panel.tsx` and
`history-timeline.tsx`, reached from a header button.

**It is not a git surface, and that is the answer.** It reads a Postgres table, for designs that
live in Postgres, and the route for a repository-backed design already does not pass it. So
there is nothing here for this phase to make consistent: it is already absent everywhere git is.

**It goes with the table it reads, at Phase 35.** Deleting it now takes the only history the
only designs that have one have — Postgres designs still work, and they have no commits to show
instead. That is a working feature removed a phase early for tidiness.

Worth noting rather than leaving implicit: **the reason Phase 16 gave for persisting it is
itself slated for removal.** "A shared document with no record of who changed it is a different
product from a private scratchpad" — and sharing retires at Phase 27. By the time 35 arrives,
the authored half has already lost its argument, which makes the deletion cheaper to reason
about than it looks now.

So the deletion list for 35/36 gains three concrete entries: `history-panel.tsx`,
`history-timeline.tsx`, and `design_history` with `revertToPosition`.

### `/designs` is the one door

Not `/workspace`, which redirects to it: the URL and the name people already have are worth
keeping, and folding is cheaper than moving. It lists what is in this browser and what is in
Postgres, in sections, and waits on no provider — the disk answers instantly and Postgres from
the session.

`/repositories` stays what it is: the provider browser, for connecting and for finding a design
KZKT has never opened. It stops being a place you go to work.

**This is not the merged index `docs/MILESTONE-30.md` declined.** That was one LIST blending
provider repositories with local ones, needing an index cache and webhooks to invalidate it.

### A local design lives at `/designs/local/[repositoryId]`

Beside `/designs/[id]`, so the two kinds of design are visibly two kinds under one parent — and
Phase 35 collapses them when Postgres goes.

### A commit's diff is structural AND solved

Two parses and two solves per selection, which is cheap: `solve()` is pure and memoised, and a
design is small. It shows what changed and what that DID — `orders replicas 2 → 6`, then
`p99 172ms → 41ms`.

**This reinstates something Phase 19 deleted, and the reason it was deleted does not apply.**
`DesignDiff.impact` went because it "typed a solved before/after that nothing ever wrote" — the
complaint was a field with no writer, not the idea. Something writes it now, and it is the one
answer to "what did this commit do" that no other tool can give. `ROADMAP.md`, "Not scheduled",
records the deletion; this records why it comes back.

## What this phase is

Four steps, and the first is the one that is missing rather than untidy.

### Step 0 — the panel reads git

A **Commits** tab for a repository-backed design, reading `workspace/storage/history.ts` —
message, author, when, short oid. Selecting one parses its blob and its parent's, diffs them
with `design-diff.tsx`, and solves both against the current workload.

`revertCommit` has existed in `branches.ts` since Phase 32 with no caller. This is where it
becomes reachable.

**Acceptance.** A repo-backed design shows commits made in an earlier session. Selecting one
says what it changed and what that did to the numbers. A Postgres design grows no tab it cannot
fill.

### Step 1 — the Changes tab, and the popover goes

Branch row, message, changed files, commit — plus a `⋯` menu for publish and bundle. The status
bar keeps its marks and loses its controls: every item opens the tab.

The Timeline tab goes for repository-backed designs, and `history-timeline.tsx` stays exactly as
it is for Postgres ones.

**Acceptance.** The commit path is branch, message, files, button, with nothing else on it. No
raw `<select>` survives. `repository-indicator.tsx` is no longer 578 lines.

### Step 2 — one door

`/designs` lists everything: repositories in this browser, and Postgres designs while they
exist. `/workspace` redirects. `/workspace/[repositoryId]` becomes `/designs/local/…`.

**Acceptance.** One link leads to every design somebody has, and nothing on it waits on a
provider.

### Step 3 — the surfaces themselves

The row for a repository gets hierarchy and the actions that resolve what it states. The local
design route gets a way back and a title. The provenance marks get somewhere they read as
something. Stories for each.

**Acceptance.** Every git surface has a story, and axe passes at `error` across all of them.

## A defect found while verifying Phase 34, 2026-08-26

**Opening a design that is not on the branch the working copy happens to be on reports
"Could not write to this browser's storage".** Nothing was written; a file was read and was
not there.

Found by pushing a migrated design to `main` of a repository whose local working copy was
still on a leftover branch that predates it. `ready` opens the copy, `reconcile` returns early
because HEAD is not on the branch the page names — correct, that is the Phase 33 defect-4 fix
doing its job — and then `readFile` throws `ENOENT` for a design that genuinely is not on this
branch. `repository-binding.ts`'s `enqueue` catch turns every throw into
`lastPush: "unreachable"` plus a storage sentence, which was written for a quota failure and is
wrong for this one. The status bar then says **Cannot reach the repository** about a repository
it reached fine.

**The board is correct throughout**, which is what makes this a surface defect rather than a
data one: the design on screen comes from the server's read of the remote, so the right design
renders while the chrome reports a failure about it.

Two things it wants, and both are this phase's:

- **`readFile` returning `undefined` for an absent path**, the way `readFileAt` already does,
  so "not on this branch" stops travelling as an exception.
- **A state for it.** "This design is not on `<branch>`" with the branches that do have it is a
  real answer; `unreachable` is a guess. `switchTo` already exists, so the offer is a control
  rather than a sentence.

Not fixed when found, deliberately: Phase 34 was being verified, and a repository-binding
change is this phase's subject rather than that one's.

## What this is not

**Not a redesign of the board.** Nothing here touches the canvas, the inspector or the traffic
bar.

**Not a merged provider index.** See step 2.

**Not multi-repository editing.** One design at a time on a canvas, unchanged.

## Open, to answer at the gate

- **What a commit with no parent diffs against.** The first commit of a repository has nothing
  before it, and a design's whole content is not a change to anything. Showing it as "everything
  added" is one answer and showing nothing is another.
- **Whether solving a commit is worth caching across selections.** `solve()` is memoised by
  input, so scrolling a log re-solves each parent once — cheap, and still N solves for N
  commits looked at.
- **What the Changes tab shows for a design with no repository.** A Postgres design has no
  working tree, so the tab is absent — but it is absent for a reason a reader cannot see, and
  the same is true of the whole status bar.
