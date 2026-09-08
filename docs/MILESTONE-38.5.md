# Milestone 38.5 — one panel for git, and a status bar that only reports

Uncommitted work gets a surface, the edit strip goes, and the status bar keeps its marks and
loses its controls.

**The title is the scope's, and the scope was half wrong.** The status bar acts now: it holds the
git panel and the sync control. Kept as written because a milestone that renames itself to match
the answer hides that there was a question — Step 4 is where the correction lives, and the title
is what it corrected.

## Status

**Closed 2026-08-27.** Two tabs, Issues and History. History is the commit log; git lives in two
status-bar items — `git-controls.tsx` for the branch and the panel, and the sync control beside
it.

**Step 2 reversed itself and Step 4 records why.** The milestone shipped a status bar that only
reports, discovered the principle was too broad, and moved the actions back — to a popover that
is no longer the only door, because the log now has a panel of its own. Read Step 4 before Step
2; the second is the record of a position the first corrected.

**Step 4 kept going after the gate**, which is why it is the longest section here. It began as
"move git back to the bar" and turned into everything that followed from having a working git UI
in front of a real repository: creating a branch, deleting one on both sides, saying where each
branch lives, and one control for the exchange with the remote. Several of those found defects
that only a live push could show; each is recorded where it was found rather than summarised
here.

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

**Read this as Step 2's plan, not as the shipped shape.** Step 4 reversed most of the right-hand
column: the popover came back as `git-controls.tsx`, and the History tab kept only the log. The
table survives because the REASONING it encodes is still the record of why the move happened, and
Step 4 is the record of what the move got wrong. Where they disagree, Step 4 is what is built.

| Thing                     | Before             | After                                      |
| ------------------------- | ------------------ | ------------------------------------------ |
| branch name, `*`, `↑N`    | status bar         | **unchanged** — marks are what it is for   |
| _(`↑N` again, at Step 4)_ | status-bar mark    | the sync item — a mark that can be pressed |
| state label and tone      | status bar         | **unchanged**                              |
| changed-file list         | popover            | History tab, `working-tree.tsx`            |
| commit message + Commit   | popover            | History tab, `working-tree.tsx`            |
| branch switcher, Branch   | popover            | History tab, branch row                    |
| Publish                   | popover            | History tab, a control — not the menu      |
| Download bundle           | popover            | History tab, a `⋯` menu                    |
| the commit log            | Commits tab        | History tab, `commit-log.tsx`              |
| the edit strip, the pin   | Timeline tab       | **gone** — see Step 3                      |
| the popover itself        | 641-line component | **gone**                                   |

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

### Step 4 — git moves to the status bar, and the panel is the log — **added, done**

**Not in the scope, and it reverses Step 2.** The milestone said a status bar reports and does
not act, took the popover apart on that principle, and the principle was too broad. What made
the 641-line component wrong was that it was the ONLY door — the commit log had no panel of its
own, so the popover carried history as well as actions and the panel below it was decorative.

Moving every control into the panel then produced two problems the scope did not predict:

- a control row above the log stated the branch a second time, forty pixels from where the bar
  already said it, and
- a design with nothing uncommitted paid a row for controls it could not use.

**The corrected rule is narrower and is the one worth keeping: the bar must not be the only door
to a surface.** History is now purely the commit log, and `git-controls.tsx` is one status-bar
item whose popover holds branch, remote, and the commit box. What would say this was wrong again
is the panel going quiet: if History stops being where somebody reads what happened, this item
has become the only door a second time and the same growth follows.

`repository-indicator.tsx`, `working-tree.tsx` and `changes-panel.tsx` are gone.

#### The panel's shape, and four things that were tried and are not there

**Press to open, and hover does nothing.** Hover-to-open was right for a panel you READ and wrong
for one you use. It arrived when this had two depths — a summary on hover that grew on press —
and outlived them: the panel is a branch list, a commit form and two dialogs now, and every one
of those needs the pointer to travel from the trigger into the content. That crossing is a gap,
the gap is a `mouseleave`, and the panel only survived it if you had already pressed to pin. So
it flickered, and the things inside could not be reached without knowing to press first. `isPinned`
went with it: one press, one state.

**One panel, not two depths**, which is what hover and press used to distinguish. The compact
version that grew on press was removed once the actions moved behind icons: what the expansion
revealed was three full-width buttons, and a line of icons needs no revealing. Removing the depth
is also what left the hover with nothing to do, which took another pass to notice — see above.

**A header, and the state in it.** `PopoverHeader`/`PopoverTitle` rather than a hand-rolled `h2`
of the same size: the primitive is `Popover.Title`, which names the popup via `aria-labelledby`
instead of leaving that to an `aria-label` that can drift from what is on screen.

**The right of the header answers "where does this live".** With a remote, the provider's mark
and the project path, linking out. Without one, the words `Local only`. They are the same
question answered two ways, which is why they share a slot — and the words are what a badge with
a tooltip could not give: a disc alone is a glyph somebody has to have learned.

**The marks are paths this repository owns** — `ui/git-provider-mark.tsx`. `lucide-react` dropped
brand icons at v1 and the packs that still carry them ship three thousand glyphs for the two used
here. The cost is stated where the file is: a mark is a per-provider ASSET and the port is
designed to take adapters, so an unknown provider falls back to `ExternalLink` rather than being
blocked on artwork.

**The repository names itself, when it has a name.** `Repository` above
`Dovalization/test-kzkt-repo` was a label above the thing it labelled — the heading said the
category while the value sat in the corner reserved for STATE, which is not what a project path
is. So the path is the title when there is one, with the provider's mark, linking out. The word
only appears for a design with no repository to name, and `Local only` keeps the right-hand slot
for exactly that case, because it IS state.

**The selected branch in the list is painted, not ticked.** A check in a reserved column cost
every row the width of an icon to mark one of them, and the mark was the smallest thing on the
line.

**And the toast viewport moved out from under the app header.** `top-4` put every toast over the
design's name on the canvas and the page title on `/designs` — the one thing on screen that says
where you are was what the message covered, and `z-60` guaranteed the toast won that overlap. It
clears the canvas's 40px header and 42px traffic bar now and lands on the board.

**The selected branch is a `Badge`, `outline`, with the icon inside it.** It was a bare
`font-mono` string beside a loose `GitBranch`, which gave the one thing the panel is ABOUT the
same weight as the `↑N` next to it and left the icon reading as decoration. `outline` rather than
a fill because it reads as a control rather than a label — and because it matches the bordered
`From` select in the Create branch dialog, so the two places you pick a branch look like the same
kind of thing. `render` rather than a wrapper: `Badge` is a `useRender` component, so it BECOMES
the button instead of nesting one.

**No word for a clean tree.** `Clean` was a line, then an inline label, and neither earned the
space: a `*` on the branch and a list below it already answer "is there anything", and a panel
that states the negative out loud says something every time it has nothing to say.

#### Branch deletion, which the step turned up rather than planned

Switching branches was a `<select>`, and a native option list holds text — so a delete had
nowhere to go. The name became a disclosure over an inline list instead, where a row can carry
both actions.

**Inline rather than a `DropdownMenu`**, because a menu portals to the body and a press inside it
reads as an outside-press to the popover it sits in, closing the panel underneath. That is a real
constraint and it was over-applied once — see below.

`deleteBranch` refuses the branch HEAD is on, the way git does. It does NOT refuse an unmerged
one, which is where it departs from `git branch -d`: a design's branches are not reviewed and
merged the way code's are, so "unmerged" is the ordinary state rather than a warning, and
refusing would make the control useless on exactly the branches somebody wants to tidy. **The
guard lives in the dialog instead**, which is where it belongs — a storage function that refuses
half the branches somebody wants to tidy is not a safer function, only a less useful one.

**The confirm was wrong twice, and both corrections are the record.** It shipped as two presses in
the row, on the argument that a `DestructiveDialog` launched from a popover would be dismissed by
the press that opened it. `PublishDialog` had been doing exactly that from this same panel the
whole time: the popover closes and the dialog stays, which is the right outcome rather than the
predicted failure. The inline confirm was a weaker guard — unlabelled, a pointer-width from the
trash it replaced, gone in a moment — for something that can destroy commits nothing else has.

Then the dialog shipped without a `confirmPhrase`, on the grounds that a branch is usually
recoverable. **It is not, here.** A design's branches live in ONE browser until somebody pushes
them, so a local branch's commits routinely exist nowhere else, which is exactly the "nothing to
come back to" test the prop documents. The branch name has to be typed, and it is the NAME rather
than a fixed word for the reason `dialog.tsx` gives: `DELETE` becomes muscle memory, and a branch
name cannot be typed without looking at which row you are on.

**Every row keeps its trash, and two of them cannot use it.** Dropping the control for the
current branch left ragged rows and answered nothing; the reason travels as the label on a
disabled, greyed control instead — `Switch to another branch to delete this one`. The second
refusal is the DEFAULT branch, and it closes a break rather than expressing taste: omitting
`?branch=` resolves to `main`, so a repository without one has a default address that opens
nothing. Deleting `main` from another branch was allowed until `whyNotDelete` existed. The trash
is also the one control on that line painted `destructive`, which is the cue read before the
pointer arrives — unlike the dialog behind it.

**Acceptance.** Three tests in `tests/workspace/branches.test.ts`, one of them mutation-checked
against removing the guard. The full flow — trash, typed name, gone, toast — verified in a
browser.

#### Creating a branch stops naming it for you

Branching derived the name from the commit subject and asked nothing. That was right for one
reason and wrong for another: the words somebody has already typed become the branch, which beats
a prompt asking for the same words in a different box — but it is a GUESS, and a guess with no
way to correct it names your work for you. **The first branch anybody made here came out
`update-design`, because that is what an untouched draft says.** It then sat in the repository
with no way to remove it, which is how branch deletion got scoped at all.

So the guess stays and becomes a starting VALUE. `branch-dialog.tsx` opens with it in the field:
open, Return, and it behaves exactly as the button did; type first and it does not.

**Free text, normalised on submit, and the rewrite is shown before it happens.** `toBranchName`
already existed and its own note says refusing on git's behalf teaches nobody anything — so
`Scale Up Cache` is accepted and a line under the field says it will be taken as
`scale-up-cache`. Silently renaming what somebody typed is the other way to be unhelpful.

**And where it starts from is a choice, which turned out to be two behaviours rather than one.**
`git branch --checkout` only moves HEAD — the files on disk are untouched, which is exactly why
branching where you stand carries uncommitted work along. From any other start point the files
have to be rewritten, which is a checkout and needs a clean tree. `createBranch` takes `object`
and then checks out; the dialog says which of the two is about to happen, and the select goes
flat when there is one branch or the tree is dirty rather than offering something that would
fail.

#### Every outcome says so, and one of them could not have

Deleting a branch and removing a repository both end with the row simply not being there — which
is also what a refusal looks like. Both now toast.

**`forgetRepository` returned `void` and could not fail**, which is a worse contract than it
looks: `removeTree` swallows every error on purpose, so the promise resolved whether or not
anything was deleted and the caller's `.catch` toast was unreachable code. It returns whether the
root is actually gone now. `dropBranch` carries its answer out the same way — `deleteBranch`
REFUSES two cases rather than throwing on them, so "resolved" was never the same as "deleted".

**A caution about how this was found.** It was first reported here as a silent no-op observed in
a browser, and that was wrong: the removal works, and a scripted click had hit the confirm button
while it was still disabled — `DestructiveDialog` wants the repository id typed. The unreachable
`.catch` is real and was found by reading the code afterwards. The lesson is the one
`docs/MILESTONE-38.5.md` already records about the story suite: a failure observed through a
harness is a claim about the harness until it is checked.

#### Deleting reaches the remote, and the panel says where a branch lives

**A local delete left the branch on the server**, which the dialog then described
inaccurately: it warned that the branch would go from `github.com` for branches the server had
never heard of. Deleting now removes the remote branch too, and the panel marks which is which.

**Where a branch lives cannot be derived here.** A working copy's branch list is its own refs,
and the tracking ref a new branch inherits from its parent records "based on a commit the remote
has", not "the remote has this branch" — so a branch nobody has pushed looked identical to one
everybody has. `listBranches` joins the port for that one reason, and every row carries a mark:
a cloud for what the remote holds, the header's own disc for what is in this browser only.

**Both states are marked, not just the local one.** An absent mark reads as "not loaded yet" as
easily as "on the remote", and the column was already reserved by the one being marked.

**The remote goes first, so a refusal leaves both sides intact.** The other order leaves a branch
on the server with no local ref naming it, which is the state nobody can act on from here. And
the network is skipped entirely for a branch the remote does not have — `absent` already made the
round trip harmless, but tidying up local work should not depend on being online.

**One defect fell out of building it, and its shape is the lesson.** `refreshRemoteBranches` sat
between the two deletes so the dialog's warning would be current. It is a DISPLAY read, and when
it threw it rejected `dropBranch` before the local half ran: the branch went from the server,
stayed in the browser, and the toast said the delete had failed. Half of a destructive action,
reported as none of it. It is last and unawaited now, and wrapped in `try` rather than `.catch`
— a Server Action can fail at the CALL rather than in the promise, and `.catch` never sees that
one. That surfaced as thirty-four unhandled rejections in the suite rather than a failing test.

~~**Known gap:** the picker lists LOCAL branches, so a branch that exists only on the remote does
not appear at all.~~ — **promoted to Phase 39.5 on 2026-08-27.** A curiosity while every branch
anybody used had been made in this browser, and a defect once this step taught the panel which
branches the remote HOLDS: the app now knows about branches it refuses to show. Removing a
repository and reopening it becoming ordinary is what made somebody meet it.

**Then the phase that would fix it was replaced the same day.** `docs/MILESTONE-39.5.md` is "git
is real" now, and a fetch returns every ref — so this stops being a thing to build and becomes a
thing that falls out. `docs/evidence/real-git.md` has why.

#### Pushing becomes its own status-bar item, the way an editor does it

**Push is the one git action with a NUMBER attached** — how much work exists here and nowhere
else — and a number that answers a question from across the room is what `docs/MILESTONE-33.md`
says the marks are for. It spent a while as `↑3` beside the branch inside the popover, which said
the figure and hid the control that acts on it two clicks away; then briefly as both, an `↑3` on
the bar and a Push row in the panel, which is the same thing twice with only one of them
pressable.

So the mark and the action are one item, next to the branch: the branch says where you are, and
this says how much of it is only here. Absent at zero rather than reading `0↑` — a control that
cannot do anything is not a control, and a zero on a status bar is a thing to read past forever.

**There is no `↓` count, and that is a refusal rather than an omission.** _(And an answer arrived
the same day: with a real fetch it is `git.log` between two refs — `docs/MILESTONE-39.5.md`.)_ Incoming commits are
never counted here: `behind` is derived from a push the remote REJECTED, not from comparing refs.
Printing `0↓` beside a real `7↑` would be a figure nobody checked sitting next to one that was,
which is the overclaiming `CLAUDE.md` rules out. It needs a provider comparison and a refresh
cadence, and a stale `0↓` would be worse than none.

**Then pull got the fetch it was missing, and the two controls became one.** `pull` took bytes
somebody already had — fine while the page was the only caller, and exactly why pulling could not
be a button. `readRemoteDesign` is that fetch, and `sync` on the binding is the same reconcile
behind a request.

Push and pull shipped as separate arrows for about an hour, and that was one item too many. They
are not two decisions: what a person wants is for this copy and the remote to AGREE, and which
direction that takes is a fact about the state rather than a choice worth offering — reading the
bar meant working out which arrow applied. One control now, taking first and sending second,
which is git's own order and the only safe one: pushing onto a branch that has moved is what gets
rejected, and taking first is what makes the send a fast-forward.

**And pushing a branch the remote had never seen turned out to be broken**, which only a live
push could show. `undefined` from the client means "the remote has nothing of this line", and
that is a repository being published for the first time when the repository is EMPTY and a BRANCH
nobody has pushed when it is not — the two took one path, and the second 404s, because the
bootstrap writes through the Contents API onto a branch that is not there. `forkPoint` separates
them: a non-empty repository answers with its default branch's head, which is a commit the remote
definitely has and the only fork point available when the client kept no record of one. The graph
then shows the branch forking from the default rather than from wherever it truly did, which is
accepted — every replayed commit carries whole files rather than a diff, so the content is right
either way and only the shape is approximate.

A `refused` take stops there rather than pushing anyway — the branch moved AND there is work
here, which is what the send would be rejected for as well. And every outcome says something,
because three of them look identical on screen: already current, took the newer version, and
refused because there is work here are all "the button flickered" without a word.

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
