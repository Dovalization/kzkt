# Milestone 37 — the git surfaces, and the one that is missing

The history panel reads git, and every other surface that touches git gets the pass it has
never had.

## Status

**Scoped 2026-08-26.** Depends on Phase 33.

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

## What this phase is

Four steps, and the first is the one that is missing rather than untidy.

### Step 0 — the panel reads git

A **Commits** tab in the bottom panel for a repository-backed design, reading
`workspace/storage/history.ts`. Message, author, when, and the short oid. Selecting one shows
what it changed — the design's own diff, which `design-diff.tsx` already draws.

**What it does NOT become is a second Timeline.** `docs/MILESTONE-32.md` settled that the
command log is the session's undo stack and git is the durable record, and this is that split
made visible: Timeline is what you have done since you arrived, Commits is what the repository
holds. Both, side by side, saying different things.

**Acceptance.** A repo-backed design shows its commits, including ones made in an earlier
session. A Postgres design does not grow a tab it cannot fill. The revert already in
`branches.ts` becomes reachable.

### Step 1 — the commit surface, laid out

One popover with a shape rather than a stack: what is about to be committed, the message, the
commit. Everything else — branch, publish, bundle — moves behind a repository menu on the same
status item, because they are things about the REPOSITORY and committing is a thing about the
document.

The branch switcher becomes `ui/select.tsx` and appears whether or not there is a second branch,
because "which branch am I on" is a question with one answer and it should have one place.

**Acceptance.** The commit path is field, list, button — nothing else in the way. Every control
that is not committing is one press away and none of them is on the commit path. No raw
`<select>` survives.

### Step 2 — one door

`/workspace` becomes where designs are, whatever their home: local repositories, repositories
this browser has a copy of, and Postgres designs while they still exist. `/repositories` stays
what it is — the provider browser, for connecting and for finding a design KZKT has never
opened — and stops being a place you go to work.

**This is not the merged index `docs/MILESTONE-30.md` declined.** That was one LIST blending
provider repositories with local ones, needing a cache and webhooks to invalidate it. This is
one PAGE with what is already known on it: the disk answers instantly, Postgres answers from
the session, and neither needs a provider call.

**Acceptance.** One link in the account menu leads to every design somebody has. Nothing on it
waits on a provider.

### Step 3 — the surfaces themselves

The workspace rows get hierarchy and the publish control where "No remote" is stated. The local
design route gets a way back and a title. The provenance marks get somewhere they read as
something. Stories for each, which is how the last two phases found what they found.

**Acceptance.** Every git surface has a story, and axe passes at `error` across all of them.

## What this is not

**Not a redesign of the board.** Nothing here touches the canvas, the inspector or the traffic
bar.

**Not a merged provider index.** See step 2.

**Not multi-repository editing.** One design at a time on a canvas, unchanged.

## Open, to answer at the gate

- **Whether the Timeline survives for a repository-backed design.** It is the session's undo
  stack and it is genuinely useful, but two history-shaped tabs may read as two records of one
  thing — which is exactly what `docs/MILESTONE-32.md` refused to have.
- **What a commit's diff shows.** `design-diff.tsx` compares two `Design`s and a commit is two
  YAML blobs. Parsing both is the honest version and costs a parse per selection.
- **Whether Postgres designs belong on `/workspace` at all**, given that Phase 35 removes them.
  Putting them there is one door now and one deletion later; leaving them out is two doors until
  then.
