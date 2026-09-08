# Phase 37 — the git surfaces, and the one that is missing

The history panel reads git, and every other surface that touches git gets the pass it has
never had.

## Status

**Both steps closed 2026-08-26.** The Commits tab exists and a design that is not on this
branch says so. The deferred half below is untouched and still scoped.

**Narrowed to two steps, and the rest is deferred rather than dropped.** This was widened at
its own gate from the arc's "the panel reads git" into a pass over every git surface — and that
widening is still the right diagnosis, just not the right next thing to build. Three reasons,
recorded so the deferral is a decision rather than a drift:

- **A size-L UX pass immediately after a day of demolition is redesign by momentum.** Phases 27
  and 35 removed about 6,700 lines between them; the surfaces have not been used in their new
  shape for a day.
- **Half the deferred work touches surfaces the substrate question might move.**
  `docs/evidence/browser-git.md` (2026-08-26) leaves open whether the working copy stays a git repository
  at all. The commit popover, the workspace row and the local-design route are exactly what
  changes if it does not; the Commits tab is not, because it reads a LIST of
  `{ oid, message, author, timestamp }` and that shape survives either answer.
- **The Commits tab is itself the experiment `docs/evidence/browser-git.md` asks for.** If a local
  history is worth a surface, git earns more of its keep. Building the tab answers that; more
  analysis does not.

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

**Wider than the arc scoped it, deliberately.** `docs/evidence/git-native.md` has this as "the panel
reads git", size M, and `docs/roadmaps/32-the-working-tree.md` made it smaller still — "the git it reads is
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

This is the gate question `docs/roadmaps/33-the-workspace.md` carried here deliberately: merging the LISTS
is the cached index `docs/roadmaps/30-the-provider-port.md` declined, and that argument stands. What is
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

**Three of these were overtaken by Phase 35 the same day, and are marked below rather than
edited away.** The gate is a record of what was decided and why; a decision that events made
moot is more useful with the event written beside it than deleted. Everything unmarked still
stands.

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
`docs/roadmaps/32-the-working-tree.md` refused a third account by name — "two accounts of what happened that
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

### The persisted history stays, and this is where it is written down — **DONE, Phase 35**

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

**Two of the three went at Phase 35, and the third stayed for a reason this section got wrong.**
`history-panel.tsx` and `design_history` are gone. `history-timeline.tsx` is NOT — it reads the
STORE, not the table: `useDesign(state => state.history)` is the session command log, which
survives. It is still this phase's to retire, and now cannot go until the Changes tab exists.

### `/designs` is the one door — **STALE, Phase 35**

Not `/workspace`, which redirects to it: the URL and the name people already have are worth
keeping, and folding is cheaper than moving. It lists what is in this browser and what is in
Postgres, in sections, and waits on no provider — the disk answers instantly and Postgres from
the session.

`/repositories` stays what it is: the provider browser, for connecting and for finding a design
KZKT has never opened. It stops being a place you go to work.

**This is not the merged index `docs/roadmaps/30-the-provider-port.md` declined.** That was one LIST blending
provider repositories with local ones, needing an index cache and webhooks to invalidate it.

**`/designs` no longer exists.** Phase 35 deleted the route with the table behind it, so "fold
`/workspace` into the URL people already have" describes a URL nobody has any more. The QUESTION
survives — two doors, and a menu card pointing at one of them — and the answer will have to be
built rather than folded.

### A local design lives at `/designs/local/[repositoryId]` — **STALE, Phase 35**

Beside `/designs/[id]`, so the two kinds of design are visibly two kinds under one parent — and
Phase 35 collapses them when Postgres goes.

**It collapsed them by deleting the other kind.** There is one kind of design now and it lives
at `/workspace/[repositoryId]`, so the parent this was to sit under is gone and the distinction
it drew no longer exists.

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

**Two steps.** The first is the thing that is missing rather than untidy; the second is a defect
found while verifying Phase 34.

### Step 0 — the panel reads git — **done**

A **Commits** tab for a repository-backed design, reading `workspace/storage/history.ts` —
message, author, when, short oid. Selecting one parses its blob and its parent's, diffs them
with `design-diff.tsx`, and solves both against the current workload.

`revertCommit` has existed in `branches.ts` since Phase 32 with no caller. This is where it
becomes reachable.

**Acceptance.** A repo-backed design shows commits made in an earlier session. Selecting one
says what it changed and what that did to the numbers. A Postgres design grows no tab it cannot
fill.

### Step 1 — the defect below — **done**

`readFile` returns `undefined` for an absent path, the way `readFileAt` already does, so "not on
this branch" stops travelling as an exception through a catch that calls every throw a storage
failure. The state it produces says what is true — this design is not on `<branch>` — and offers
`switchTo`, which already exists.

**Acceptance.** Opening a design that is not on the current branch says so and offers the
branches that have it. Nothing reports a write that never happened.

## Deferred, and what brought it back

**Shipped at Phase 38.5, 2026-08-26**, at the trigger this section named for itself. Left below
as written, because the trigger firing within days of being set is the part worth keeping — and
because what 38.5 built is not quite what this section describes: asked what actually separates
Changes from Commits, the honest answer was `git status` versus `git log`, which is a division
inside ONE subject rather than two. So they merged into one **History** panel, working tree above
the commit log, and the Timeline became a section of it. `bottom-panel.tsx` says so at the import.

### ~~The Changes tab, and the popover~~

Branch row, message, changed files, commit, and a `⋯` menu for publish and bundle. The status bar
keeps its marks and loses its controls. `repository-indicator.tsx` stops being 578 lines.

**Cost of deferring it, named.** The gate's two-tab shape — committed work in the log,
uncommitted work in the working tree — arrives with this, so shipping Commits alone leaves three
tabs: Issues, Timeline, Commits. That is the "third account of the same thing" the gate objected
to, temporarily and knowingly. **The Timeline therefore stays** for now: retiring it before
Changes exists would leave uncommitted work with no surface but the status bar's `*`.

**Trigger.** Three tabs reading badly is the evidence, and it will be visible within a session of
using the Commits tab. — **It was.** `docs/roadmaps/38.5-one-panel-for-git.md`

### ~~One door~~ — **done at Phase 38, 2026-08-26**

**Resolved by a phase that was not about it.** This entry said `/workspace` and `/repositories`
were two doors to "my designs" and waited on "whenever the menu is designed". Phase 38 deleted
both routes: `/designs` is the one door, it lists what this browser holds and every server
reachable from it, and the account menu lost its second entry along with the page it pointed at.
`docs/roadmaps/38-one-address-for-a-design.md`

**Left here rather than deleted, because the stale version is the lesson.** This item was already
stale once — written against a `/designs` that Phase 35 had removed — and re-stated in terms of
routes Phase 38 then removed. A deferred item names the code as it was on the day it was
deferred, and every phase after that moves it. The trigger is what stays true; the description
rots. Checked when Phase 38 closed, which is when it should be.

### The surfaces themselves — **partly done at Phase 38**

Hierarchy on a repository row and the actions that resolve what it states; provenance marks that
read as something. Stories for each.

**"A way back and a title on the local-design route" is done.** Phase 38 gave a local design a
repository page above it (`/designs/local/<repositoryId>`), which carries both — and fixed the
defect underneath the request: `DesignLink` rendered a local design as plain text, so it was
reachable exactly once, at the moment it was created.

**Trigger.** After `docs/evidence/browser-git.md` settles, because most of these surfaces are about a
repository and would be redrawn if one stops being a repository.

## The defect Step 1 fixes, found while verifying Phase 34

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

Not fixed when found, deliberately: Phase 34 was being verified, and a repository-binding change
is this phase's subject rather than that one's. It is Step 1 here.

## What this is not

**Not a redesign of the board.** Nothing here touches the canvas, the inspector or the traffic
bar.

**Not a merged provider index.** See the deferred "one door".

**Not multi-repository editing.** One design at a time on a canvas, unchanged.

**Not the popover, the doors, or the surfaces pass.** All three are scoped above and deferred,
with what would bring each back written beside it.

## Answered while building, 2026-08-26

**A commit with nothing before it shows its numbers and no delta.** A repository's first commit
is not a change to anything, and rendering a whole design as additions buries the one useful
reading — where the numbers started. It says so instead, and still solves.

**No cache of its own is wanted.** `solve()` is memoised by input, so selecting a commit twice
costs nothing and a second cache would be a second answer to a question already settled.

## Two defects the build found

**A panel keyed on `state` never re-read.** A repository opens `saved` and stays `saved` while
its working copy is created, so the log was read once, empty, and never again. The binding
publishes `head` now — `refresh` was already resolving it to decide what is unpushed. A story
caught it.

**A commit that predates the design left the panel on "Reading it…" for ever.** A repository
holds many designs, so a blob can simply be absent, and the first version returned silently into
a permanent loading state. `Reading` is three arms now — read, absent, unreadable — and the
absent one says what is true. Found in a browser, on the repository Phase 34's migration merged.

Both are the same family as Step 1's own defect: absence travelling as a non-answer.

## Open, to answer at the gate

- **What a commit with no parent diffs against.** The first commit of a repository has nothing
  before it, and a design's whole content is not a change to anything. Showing it as "everything
  added" is one answer and showing nothing is another.
- **Whether solving a commit is worth caching across selections.** `solve()` is memoised by
  input, so scrolling a log re-solves each parent once — cheap, and still N solves for N
  commits looked at.
- ~~**What the Changes tab shows for a design with no repository.**~~ **Answered by Phase 35:
  there is no such design.** Every design has a working tree now, so the tab is never absent and
  the reason a reader could not see does not need explaining. The status bar's own conditional
  goes the same way — `useRepositoryBinding` answering `null` was invariant 12's interim clause,
  and the clause has no second home left to gate on.

  The first two above are Step 0's, and are the only ones this narrowed phase has to answer.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 37 (part) — the panel reads git

Narrowed to two steps before a line was written, and the narrowing is the decision worth
recording. This phase was widened at its own gate from the arc's "the panel reads git" into a
pass over every git surface — still the right diagnosis, but the wrong next thing to build after
two demolition phases removed 6,700 lines. A size-L UX pass straight after that is redesign by
momentum, and half of it touches surfaces `docs/evidence/browser-git.md` leaves open.

The Commits tab is not one of those, which is why it survived the cut: it reads a LIST of
`{ oid, message, author, timestamp }`, and a working copy that stopped being a git repository
would produce the same shape. It is also the experiment that record asks for — if a local history
is worth a surface, git earns more of its keep.

#### The thing that was missing rather than untidy

`workspace/storage/history.ts` has exported `commits` since Phase 32 with nothing reading it. You
could commit, push, branch and revert, and never see any of it.

Selecting one says what it changed AND what that did: the structural diff through
`describeChanges` — exported rather than duplicated, so there is one vocabulary for "what
changed" — and both sides solved. A message says what somebody meant, a diff says what moved,
and the numbers say whether it helped. No other surface can answer all three.

Both of the phase's open questions were answered on screen rather than in advance. A commit with
nothing before it says so and shows where the numbers started, because a first commit is not a
change to anything and rendering a design as additions buries the useful reading. And no cache of
its own is wanted, because `solve()` is already memoised by input.

#### Three defects, all the same shape

A **story** caught the first: the panel re-read its log on `snapshot.state`, and a repository
opens `saved` and stays `saved` while its working copy is created — so it read an empty log once
and never looked again. The binding publishes `head` now, which `refresh` was already resolving.

The **browser** caught the second: a commit that predates the design left the panel on
"Reading it…" for ever. A repository holds many designs, so a blob can simply be absent, and the
first version returned silently into a permanent loading state.

And the third was Step 1's own subject, found while verifying Phase 34: opening a design on a
branch that does not hold it reported **"Could not write to this browser's storage"** — about a
file that was read and was not there. `readFile` throws; `enqueue`'s catch calls every throw a
storage failure.

All three are absence travelling as a non-answer. `readFile` returns `undefined` now, the way
`readFileAt` always did, and absence is a state that beats every other in the precedence —
"uncommitted" beside a missing file sends somebody to commit something that does not exist. The
popover offers the branches that DO hold it as buttons, because `switchTo` already existed and an
offer beats a sentence naming where to go.

#### The cost of narrowing, named

Three tabs — Issues, Timeline, Commits — is exactly the "third account of the same thing" the
gate objected to. The two-tab shape arrives with the Changes tab, which is deferred, so the
Timeline stays: retiring it first would leave uncommitted work with no surface but the status
bar's `*`. The trigger for building Changes is three tabs reading badly, and that will be visible
within a session.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 37 — the git surfaces, and the one that is missing

**Both steps closed 2026-08-26; the deferred half shipped at Phase 38.5 four days later**, at
the trigger this phase set for itself. Full breakdown in `docs/roadmaps/37-the-git-surfaces.md`.
A repository-backed design has a Commits tab — message, author, when, short oid, and selecting
one says what it changed and what that did to the numbers. And a design that is not on the branch
HEAD is on says so, and offers the branches that hold it, instead of reporting a storage failure
for a file that was read and was not there.

**Two steps, and the rest deferred rather than dropped.** The Commits tab a repository-backed
design has never had, and the defect that reports "could not write to this browser's storage"
when a file was read and was not there. The popover redesign, the doors and the surfaces pass are
scoped and waiting, each with what would bring it back written beside it — because a size-L UX
pass straight after two demolition phases is redesign by momentum, and because half of it touches
surfaces `docs/evidence/browser-git.md` leaves open. The Commits tab does not: it reads a list of
`{ oid, message, author, timestamp }`, which survives either answer, and it is itself the
experiment that record asks for.

**It runs after the migration rather than before it**, decided at the gate once scoping showed
that a quarter of the phase existed only because a design has two possible homes — and Phase 35
removes one. After it there is one kind of design, one door and one history, and the reconciling
is not work anybody has to do. The cost is accepted: the git UX stays as it is through two
size-L phases. It works and is merely undesigned, which is cheaper to carry than a surface built
around a home that is being deleted.

**Wider than the arc scoped it**, and the widening is the decision: `docs/evidence/git-native.md` has this as "the panel reads git",
size M, and that is still its core and now about a quarter of it. The rest is that the git
surfaces work and none of them was ever designed — they arrived one phase at a time, each
appending to whatever was there.

**One thing is missing rather than untidy.** A repository-backed design has no history panel at
all: `/designs/[id]` passes `history` and the repository route does not, so you can commit,
push, branch and revert and never see any of it. `commits` has existed since Phase 32 with
nothing reading it.

The rest is a pass: a commit popover that is six controls in a column with a paragraph each and
the app's only raw `<select>` in it; three doors to "my designs" that require knowing which
question you are asking before you can ask it; a workspace surface that states "No remote"
loudly on a page with no control that resolves it.

**Scoped in a gate interview, and the answers make one shape rather than seven fixes: the
bottom panel is where git is read and written, and the status bar is an indicator.** Committing
moves to a Changes tab beside Issues and Commits; the status bar keeps its marks and loses its
controls. **The Timeline goes** — git already names exactly two states, committed and not, and a
session log is a third account of the same thing, which `docs/roadmaps/32-the-working-tree.md` refused by name.
Undo is untouched; what goes is a view of it. `/designs` becomes the one door and `/workspace`
redirects to it. A commit's diff is structural AND solved, which reinstates what Phase 19
deleted — that went because nothing wrote it, and something writes it now.

The persisted `design_history` stays, and goes at Phase 35 with the table it reads: it is not a
git surface, and deleting it now would take the only history the only designs that have one
have.
