# Scoping — slice 7, "Repo-backed editing"

Dated 2026-08-19. Read-only investigation against the tree at `main` (`54710af`). Nothing in
the repo was changed. Every claim below cites a file and, where it matters, a line.

Source of authority for the direction: `docs/evidence/git-native.md`. This document does not
relitigate it — it reports where the code disagrees with it, and where the code is silent on
something the slice cannot ship without.

---

## 1. What is actually there today

### 1.1 The command log, and its shape

`src/design/history.ts` holds both the `Command` union (fourteen ops, `batch` recursive) and
`HistoryEntry`. `src/design/commands.ts` (660 lines) holds `applyCommand`, which returns
`{ design, dirty, inverse }` — the inverse is computed on the forward apply, which is what
`revert.ts` and `store.ts`'s `reverseTopOf` both consume.

`HistoryEntry` is five fields (`history.ts:98–125`): `logPosition`, `createdAt`, `command`,
`label`, optional `undoesLogPosition`, optional `snapshot`.

**The label is hand-authored per call site, and it is already a human sentence.** Eighteen
dispatch sites, each passing a string:

| Site                                           | Label                                                     |
| ---------------------------------------------- | --------------------------------------------------------- |
| `board/interaction/viewport-controls.ts:144`   | `` `scaled to ${replicas}` ``                             |
| `components/canvas/workspace-header.tsx:198`   | `"renamed design"`                                        |
| `components/canvas/fix-preview.tsx:247`        | `` `applied fix: ${rule.title}` ``                        |
| `components/canvas/board-context-menu.tsx:136` | `plan.label`                                              |
| `design/store.ts:365`                          | `` `${isUndo ? "undid" : "redid"} ${target.editLabel}` `` |
| `design/storage/history.ts:273`                | `` `reverted to ${target}` ``                             |

This is the single most important fact for commit-message drafting: **the drafting problem is
already solved upstream.** `GIT-NATIVE.md:70–71` says a checkpoint's "message [is]
pre-drafted from the command log, since commands are semantic". It is stronger than that —
the commands do not need to be interpreted at all, the labels are the sentences.

There is even a drafter in the tree already: `namedBriefly` in
`components/canvas/design-provider.tsx:94–104` — "a few edit labels, named. Past three the
names stop helping and the count starts to." It formats `["a","b","c"]` as `"a", "b" and "c"`
and `[a,b,c,d,e]` as `"a", "b" and 3 more edits`. That is exactly a commit subject/body
policy, sitting in a React component. It should be promoted to a pure module in `design/`
and shared with the CLI and with slice 8's PR body.

`undoesLogPosition` is the second gift. A checkpoint spanning "scaled to 6" → "undid scaled
to 6" should render neither line; the field is what lets the drafter pair and drop them
rather than inferring it from a `"undid "` prefix. `history-timeline.tsx:66–70` already makes
exactly that argument for its own use of the field.

### 1.2 Command byte sizes — the arc's claim verified

`docs/roadmaps/16-document-history.md:81–83` claims 81 / 97 / 89 / 142 / 314 bytes for
`setReplicas` / `setParam` / `move` / `addNode` / `removeNode`'s inverse batch.

Verified by reconstruction against the real schemas (`design/history.ts:69–96`,
`design/design.ts`) with uuid ids as `crypto.randomUUID()` produces
(`design-provider.tsx:81`):

```
{"op":"setReplicas","nodeId":"<36 chars>","replicas":12}          → 81 bytes  ✓ exact
{"op":"addNode","node":{"id":"<36>","component":"compute.app_server","replicas":1},"layout":{"x":100,"y":200}}
                                                                  → 142 bytes ✓ exact
{"op":"move","nodeId":"<36>","to":{"x":1234,"y":5678}}            → 86–89 bytes ✓
```

**The claim holds.** Consequence for this slice: a git note (or a tracked log file) covering
200 squashed commands is 20–60 KB. That is a non-issue as a blob and a real issue as a
_request_, which §3 gets to.

### 1.3 Persistence cadence today

`src/design/storage/autosave.ts` — `DEBOUNCE_MS = 500` (`:23`). The subscription fires on any
`design`/`workload` identity change, schedules a flush 500 ms later, and the flush hands
`{ design, workload, history: pendingHistory(state), expectedTip: persistedThrough }` to a
caller-supplied `save`. Teardown **flushes rather than cancels** (`:144–147`), and a
subscribe-time check re-schedules work that was already pending (`:141–142`).

`design-provider.tsx:245–323` supplies the sink: `saveDesignAction` for a design scene,
`saveWorkloadAction` when the flush carries no commands (invariant 4 — the workload is the one
change with no command behind it), `saveScenarioProgress` for a scenario.

`design/storage/designs.ts:252–286` is the write: one `$transaction` that re-reads the tip,
refuses on `expectedTip` mismatch (`:268`, returns `"stale"`), updates the `design` column and
calls `appendHistory` in the same transaction. That transaction is `MILESTONE-16.md:75`'s
"written in **one transaction**, so they cannot disagree."

**So today's durability window is 500 ms.** Hold that number; §3 is about how much it grows.

### 1.4 The persisted log — snapshots, window, paging

`src/design/storage/history.ts`:

- `SNAPSHOT_INTERVAL = 50` (`:24`), and **its snapshot convention is the opposite of the
  store's** — a persisted snapshot is the design BEFORE its own entry, so position 1 can
  express "the design as created" (`:13–23`). `store.ts:217–243` documents the mirror.
  Position 1 always carries one (`:333`).
- `WINDOW_SIZE = 200` (`:31`) — what a client is seeded with. `historyWindow` (`:156–183`)
  returns `{ base, entries, total }`, resolving `base` by `designAtPosition(designId, from-1)`
  so the persisted convention never escapes the file.
- `listHistory` (`:192–208`) pages backwards from the tip, `take` defaults 50.
- `commandsSince` (`:215–223`) is deliberately unbounded — what a revert has to undo.
- `revertPlan` (`:256–277`) is owner-gated **in storage, not in the action**, because
  `auth.ts` is stubbed in tests (`:250–253`, and the user's own memory note says the same).

Prisma model `DesignHistoryEntry` (`prisma/schema.prisma:188–207`): `@@unique([designId,
logPosition])`, `@@index([authorId])`, `author` FK `SetNull`, `design` FK `Cascade`.

### 1.5 The two history surfaces are NOT one surface

This matters and `GIT-NATIVE.md:140` names only one of them.

| Surface            | File                                     | Reads                                                                                                                 | Mounts                                  |
| ------------------ | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| **History panel**  | `components/canvas/history-panel.tsx`    | Postgres, via `designHistoryPage` / `listHistory`; server-seeded `initialEntries` from `app/designs/[id]/page.tsx:83` | Dialog in the header                    |
| **Timeline strip** | `components/canvas/history-timeline.tsx` | the **in-memory store** — `base`, `basePosition`, `history` — and re-solves each point with `designAt`                | Tab in `bottom-panel.tsx:79` (Phase 18) |

The panel is a database reader; the strip is a pure function of the store's log and re-derives
its numbers with `solve()` because `solve()` is pure (`history-timeline.tsx:19–24`). Switching
the panel to git log does _nothing_ to the strip — but changing what the store's `history`
contains changes the strip completely. `MAX_POINTS = 24` (`:57`); if the store's log becomes
checkpoints rather than commands, the strip becomes 24 checkpoints, which is a different
affordance from the one `DESIGN.md` item 4 argues for.

### 1.6 Revert

`src/design/revert.ts` is 29 lines. It builds the forward `batch` of everything since the
target and asks `applyCommand` for its inverse (`:27–28`). Never dispatched forward; it exists
only as the argument. The result is an ordinary `Command`, dispatched by the client
(`history-panel.tsx:178`) through the normal save path — "Nothing here writes."

### 1.7 The replay machinery — where it actually lives

**This is the most important correction to the brief.** The task says to find the
reconnect/replay code in `src/realtime/`. It is not there.

`src/design/reconcile.ts` (357 lines) is the whole of it, and it is **pure** — it imports
`./commands`, `./store` (types only), and nothing else. `grep` for importers returns exactly
one: `src/design/store.ts:14–21`. **Nothing in `src/realtime/` imports it.**

The trigger is not a socket either. It is a failed write:

```
design-provider.tsx:300   if (result.statusCode === 409) { router.refresh(); }
design-provider.tsx:174   useEffect → serverTip > persistedThrough → store.rebase(...)
design-provider.tsx:192   dropped.length > 0 → error toast naming what could not be reapplied
design-provider.tsx:198   replayed.length > 0 → info toast "This design changed somewhere else"
```

`rebasedPatch` (`reconcile.ts:144–212`) is the function the arc wants: seed to the server's
document, replay each unsaved command on top, renumber from the server's tip
(`:174` — "Numbered from the tip the server actually has, not from the position this entry
used to hold"), collect `replayed` and `dropped` labels, and a dropped command does not stop
the ones behind it (`:136–139`).

**The toast copy is already written for the git case**: _"This design changed somewhere else,
and … no longer applies to it."_ That is the branch-moved-externally message verbatim.

What survives demolition, precisely:

| Symbol                                                                                                                                                                               | File:line                     | Fate                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | ---------------------------------------------------------------------------------- |
| `rebasedPatch`                                                                                                                                                                       | `reconcile.ts:144`            | **survives whole** — this is the slice's refresh                                   |
| `reseededPatch`                                                                                                                                                                      | `reconcile.ts:74`             | survives; trim the `pendingRemote`/`localRefs`/`lastPersisted` resets              |
| `designAt`                                                                                                                                                                           | `store.ts:228`                | survives                                                                           |
| `pendingHistory`                                                                                                                                                                     | `store.ts:619`                | survives                                                                           |
| the `DesignProvider` rebase effect                                                                                                                                                   | `design-provider.tsx:174–205` | survives; the gate changes from `serverTip > persistedThrough` to a SHA comparison |
| `confirmedPatch`                                                                                                                                                                     | `reconcile.ts:290`            | **dies** — keyed entirely on `localRefs`/`pendingRemote`                           |
| `rollbackPatch`                                                                                                                                                                      | `reconcile.ts:218`            | **dies** — driven by lock denial (`store.ts:529`)                                  |
| `persistedPatch`                                                                                                                                                                     | `reconcile.ts:32`             | **half dies** — the ref pairing goes, the `persistedThrough` advance must stay     |
| `locks`, `selfConnectionId`, `pendingRemote`, `localRefs`, `lastPersisted`, `applyRemotePreview`, `confirmRemote`, `setLocks`, `rollbackDenied`, the `held-by-another` rejection arm | `store.ts:95–178`             | die with slice 4                                                                   |

Net: **the replay is nearly free for this slice, and the risk sits entirely in what replaces
`logPosition`** (§1.8), not in the replay itself.

### 1.8 Everything that assumes a monotonic, dense `logPosition`

Eight files. This is the slice's hidden cost.

| Assumption                                                                                 | Where                                                                                                                          |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| positions are dense and consecutive from `basePosition+1`, so a position is an array index | `store.ts:232` (`designAt` slice), `store.ts:350` (undo indexes `history[pos - basePosition - 1]`, with the comment saying so) |
| next position is tip + 1                                                                   | `store.ts:301`                                                                                                                 |
| local positions are provisional and shift when a remote entry lands beneath them           | `reconcile.ts:174`, `reconcile.ts:317–350` (`renumber`)                                                                        |
| the log must stay dense or `designAt` cannot slice it                                      | `store.ts:154–160`, `reconcile.ts:224–226`                                                                                     |
| a position identifies one entry for the document's life                                    | `history.ts:99–104`, `@@unique([designId, logPosition])`                                                                       |
| range queries over positions                                                               | `storage/history.ts:125`, `:140`, `:171`, `:200`, `:217`                                                                       |
| the tip is the concurrency token                                                           | `designs.ts:268` (`expectedTip`), `autosave.ts:39`                                                                             |
| a position is a React key, a revert target and a paging cursor                             | `history-panel.tsx:220`, `:169`, `:152`                                                                                        |
| a position is a pinnable point on the strip                                                | `history-timeline.tsx:62`                                                                                                      |

`MILESTONE-16.md:108–126` records that `logPosition` was _made_ document-lifetime and backed
by the unique constraint specifically so two sequential editors collide visibly. **Git gives
that back for free** — the branch tip SHA is the collision detector, and it is stronger.
So the recommendation is: keep `logPosition` as a **session-local ordinal** (which is what
Phase 15 had, before Phase 16 promoted it), let the **commit SHA be the durable identity**, and
delete the unique constraint with the table. That keeps `designAt`, `undo` and the strip
working untouched, and it is a genuine simplification rather than a translation.

---

## 2. The two tempos — the real mechanism

### 2.1 The budget is 500/hour, not 5,000

The brief assumes "~5,000/hour per installation". That is the **primary** limit and it is not
the binding one.

Verified against `docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api`
(fetched 2026-08-19):

- Primary, GitHub App installation token: **5,000 requests/hour** minimum, scaling to 12,500
  by repo/user count; 15,000 on Enterprise Cloud.
- Secondary: **"No more than 80 content-generating requests per minute and no more than 500
  content-generating requests per hour."** Also: 100 concurrent requests, 900 points/minute
  for REST (GET = 1 point, POST/PATCH/PUT/DELETE = 5), 90 s CPU per 60 s.

A commit is a content-generating request. So the ceiling is **500 commits/hour at best**, and
"at best" assumes one request per commit.

### 2.2 Requests per commit, by mechanism

| Mechanism                                         | Requests/commit | Multi-file? | Notes                                                                                                                                                                                              |
| ------------------------------------------------- | --------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contents API `PUT /repos/{o}/{r}/contents/{path}` | 1 **per file**  | no          | a design directory is 3 files → 3 commits or 3 requests                                                                                                                                            |
| Git Data API (blobs → tree → commit → ref)        | 4–6             | yes         | the only route that can force-update a ref                                                                                                                                                         |
| GraphQL `createCommitOnBranch`                    | **1**           | yes         | `expectedHeadOid` gives optimistic concurrency for free; produces a verified commit. _Verify the exact input shape and size cap at build time — this was not confirmed from docs in this session._ |

**Sustained ceilings**: `createCommitOnBranch` → one commit per 7.2 s. Git Data API → one per
30–43 s. Contents API → unusable (three commits per save).

### 2.3 Therefore: debounce, append, squash. Not amend.

The arc's phrasing (`GIT-NATIVE.md:68–71`) leaves "amend a WIP tip" open. **Amend is the wrong
answer and it is wrong for a counter-intuitive reason: it costs more, not less.** There is no
amend on the API — you rebuild the commit against the WIP tip's _parent_ and force-update the
ref, which is Git Data API territory (4–6 requests) instead of `createCommitOnBranch`'s one.
Amend buys a clean history, and the arc already buys that another way: "squashes the WIP
beneath it" (`:71`).

So the mechanism is three moving parts:

1. **A long debounce with a hard floor.** Not 500 ms. A WIP commit lands on idle (say 10 s of
   no edits) _or_ on a floor timer (say every 30 s of continuous editing), whichever comes
   first, with a per-installation token bucket in front of it so two open tabs cannot together
   outrun the budget. The 500 ms autosave debounce stays as the _client-side_ coalescing tempo
   — it is what decides when the working state is stable — but it no longer triggers a write.
2. **Append, via `createCommitOnBranch`, one request, all three files.**
3. **Squash at checkpoint, and it is cheap.** The checkpoint commit reuses the WIP tip's
   _existing tree SHA_ — no blobs to upload — so it is: create commit (parent = pre-WIP base,
   tree = WIP tip's tree) + force-update ref = **2 requests**. Force-updating is only legal
   because the branch belongs to this session and nobody else has it, which is what
   branch-per-session is _for_ (§2.5).

A fourth part is a rate cut that falls straight out of the format decision: **a layout-only
change should not earn its own WIP commit.** `GIT-NATIVE.md:53–54` already quarantines drag
churn into `layout.yaml` so reviewers can collapse it; the same reasoning says a drag does not
need durability at commit tempo. Semantic changes (`design.yaml`) trigger; layout rides along
on the next one, or on the floor timer.

### 2.4 The durability regression, and the invariant that blocks the fix

Today: **500 ms**. Under any of the above: **10–30 s**. That is a 20–60× regression in how much
work a crashed tab loses, on a tool whose autosave story is currently "your changes are not
being saved" as a toast (`design-provider.tsx:118–127`).

The obvious mitigation — hold the sub-checkpoint command tail somewhere durable — is blocked.
`GIT-NATIVE.md:45` scopes the surviving KV to "App refresh tokens, webhook dedupe, and a
rebuildable designs-index cache"; a command tail is none of those and it _is_ Design data.
`GIT-NATIVE.md:118–124` states invariant 12 v3 as "**no Design data in any KZKT store**".

Invariant 12 as written in `CLAUDE.md` does carve out ephemeral single-flow storage, with a
named test: _"would this storage let someone use the tool across a reload without ever having
an account?"_ A command tail keyed to a forge session branch fails that test in the user's
favour — you cannot reach it without an account, and it dies when the branch does. But that is
the _v2_ carve-out, and v3 as drafted has no such clause. **This needs an explicit ruling, not
an inference.** It is listed in §5.

### 2.5 What branch-per-session means for a single-user tool

With multiplayer deleted the concurrency argument for a working branch is gone, so it has to
earn its place on other grounds. It does, on four:

1. **Force-push legality.** The checkpoint squash rewrites the ref. That is safe on a branch
   nobody else has and unacceptable on one anybody reviews. `GIT-NATIVE.md:71` mandates the
   squash and never says the branch must be unshared — the two decisions are coupled and only
   one is written down.
2. **Argo does not converge on half-typed state.** `GIT-NATIVE.md:32` puts deployment on a
   GitOps watcher. WIP commits at 30-second tempo landing on a watched branch would be a
   continuous reconcile loop against a design somebody is mid-edit. The working branch is what
   stops that, and it makes slice 7 a _prerequisite_ for slice 10 rather than merely earlier
   in the list.
3. **A PR needs a source branch** (slice 8).
4. **"Moved underneath me" becomes rare and bounded.** On your own session branch the only
   writer is you-elsewhere — a second tab, the CLI, a local `git push`. That is a much smaller
   space of outcomes than "any collaborator".

**But "per session" is probably the wrong noun.** A session is a tab; a design edit spans tabs
and days. Literal branch-per-session cuts a new ref on every reload and leaves a trail of
abandoned refs with unmerged checkpoints in the user's repo — which is exactly the
"forge-pollution" failure `GIT-NATIVE.md:174–175` names as the trigger for drafts shape B.
The shape that actually works is **one working branch per design per user**, resumed on reopen
(`kzkt/<user>/<design-slug>`), with the session being what _attaches_ to it. That is a naming
decision the arc has not made and this slice cannot avoid making.

### 2.6 The refresh trigger — the cheap version already exists

`GIT-NATIVE.md:141` says "webhook-driven refresh". A webhook lands on a serverless function
that has no idea which tabs are open, and `GIT-NATIVE.md:46` deletes the WebSocket route and
Redis in slice 4. So "webhook-driven" implies re-introducing a server→client push channel.

There is a cheaper trigger that is already built and already the right shape: **the failed
write.** `createCommitOnBranch`'s `expectedHeadOid` is `expectedTip` (`designs.ts:268`) with a
better token. When it fails, the branch moved; read the new tip, `rebase()` onto it, toast.
That is `design-provider.tsx:300 → :174 → reconcile.ts:144` with the transport swapped, and it
needs no push channel at all.

A poll is the second-cheapest: `GET /repos/{o}/{r}/git/ref/heads/<branch>` is 1 point; at 30 s
that is 120 requests/hour per open design against a 5,000/hour primary budget, and it touches
the content-generating limit not at all.

**Recommendation: make the write-conflict path the mechanism, the poll the freshness
optimisation, and the webhook an optimisation of the poll — explicitly optional.** That
collapses most of phase C's risk and removes the pressure to un-delete slice 4's route.

---

## 3. The git-notes question — answered honestly, and it is a hole

`GIT-NATIVE.md:79–81`:

> **History translates.** Git log is the checkpoint history; Phase 16's fine-grained
> command log attaches per-commit as git notes (`refs/notes/kzkt`) — portable,
> survives clones.

Four findings, in descending severity.

### 3.1 Notes are writable via the API — this part is fine

`POST /repos/{owner}/{repo}/git/refs` documents the `ref` rule as: _"The name of the fully
qualified reference (ie: refs/heads/master). If it doesn't start with 'refs' and have at least
two slashes, it will be rejected."_ (`docs.github.com/en/rest/git/refs`, fetched 2026-08-19.)
`refs/notes/kzkt` satisfies that. The blob/tree/commit endpoints are namespace-agnostic. So
notes _can_ be written.

But **there is no notes API** — you assemble the notes commit by hand: read the current notes
tree, add a blob at the target commit's SHA path, write the tree, write a commit whose parent
is the previous notes commit, update the ref. That is **4–5 content-generating requests per
checkpoint**, against the 500/hour budget of §2.1, roughly tripling a checkpoint's cost (2 →
6–7). And `createCommitOnBranch` cannot be used for it: it commits to a _branch_.

Second-order: `refs/notes/kzkt` is a **single ref shared by every branch and every session**.
Two tabs checkpointing concurrently race on it, and the ref update is fast-forward-only unless
forced, so the loser must re-read and retry. Low probability for one user, non-zero for two
tabs, and it is a serialisation point that the per-branch design otherwise avoids entirely.

### 3.2 "Survives clones" is false as written

`refs/notes/*` is **not** in git's default fetch refspec. `git clone` fetches
`+refs/heads/*:refs/remotes/origin/*` and nothing else. Notes arrive only if the user runs
`git fetch origin 'refs/notes/*:refs/notes/*'` or configures the refspec.

`GIT-NATIVE.md:81` claims "portable, survives clones". **It does not, without configuration
the arc has not specified.** For a tool whose whole pitch is "your designs are files in your
repo", a history that silently does not come with the clone is the wrong failure.

### 3.3 GitHub does not display notes, and never has since 2014

GitHub dropped notes rendering from commit pages around 2014 and has not restored it. There is
no notes view, no notes API, no annotation on the commit page.

This contradicts the arc's own reasoning two lines further down. `GIT-NATIVE.md:82–84`:

> **Comments are forge review comments.** … One comment store, theirs.

The principle is _put the artefact where the forge already shows it_. Notes are the one place
the forge shows nothing. The doc applies the principle to comments and violates it for the
command log on the adjacent line, without noticing.

### 3.4 GitLab has no notes support — and slice 9 is the GitLab adapter

`GIT-NATIVE.md:86–88`:

> **The forge port exists from day one.** GitHub adapter first … GitLab second …
> **Design to the intersection, decorate per-forge**.

Git notes are precisely _not_ in the intersection. GitLab has no notes display; the request is
a long-standing open issue (`gitlab-org/gitlab-foss#13899`, filed for Accurev-converted repos
in `refs/notes/accurev`). So slice 9 arrives with the fine-grained command log either
unreadable on GitLab or reimplemented differently there — which is the per-forge _decoration_
of a _core_ capability, exactly inverting the rule.

### 3.5 The alternative the arc has not considered

Put the command log **in the tree**, as a tracked file — e.g. `.kzkt/log/<checkpoint>.jsonl`,
or a single append-only `.kzkt/log.jsonl` per branch.

|                                  | git notes                  | tracked `.kzkt/log/`                                                                                     |
| -------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------- |
| requests per checkpoint          | +4–5                       | **+0** (one more `fileChanges` addition in the same `createCommitOnBranch`)                              |
| survives `git clone`             | no, needs refspec          | **yes, unconditionally**                                                                                 |
| visible on GitHub                | no                         | **yes**                                                                                                  |
| visible on GitLab                | no                         | **yes**                                                                                                  |
| in the forge port's intersection | no                         | **yes**                                                                                                  |
| concurrency                      | one shared ref, serialises | **per-branch, no shared ref**                                                                            |
| pollutes the review diff         | no                         | yes — mitigated the way `layout.yaml` is (`GIT-NATIVE.md:53–54`), by living in a path reviewers collapse |
| rewritable by a squash           | independent of the branch  | rewritten with the branch, which is _correct_ — the log describes the commits                            |

The only column notes win is review-diff cleanliness, and the arc has already accepted a
precedent for solving that with a collapsible path. **Recommendation: the tracked-file route,
with notes demoted to an optional export.** This is the single highest-value change to the arc
that this slice's investigation produced, and it should be decided at this slice's gate rather
than inherited.

---

## 4. Phase decomposition

Three phases. A and B are sequential on the write side; C is the read side and the refresh.

---

### Phase 22 — "a session edits on a branch"

**Scope.** Opening a design attaches it to a working branch in the connected repo, cut from
the design's current tip, and the store's persistence sink stops being `saveDesign` and
becomes a commit writer. `startAutosave`'s 500 ms debounce stays as the client-side
coalescing tempo but no longer triggers a write; a rate-budgeted WIP writer commits
`design.yaml`, `layout.yaml` and `workload.yaml` together in one `createCommitOnBranch` on
idle-or-floor, with a per-installation token bucket in front of it and a layout-only change
declining to trigger on its own. `expectedTip` becomes `expectedHeadOid`; `logPosition` is
demoted from a document-lifetime identity to a session-local ordinal, and the branch tip SHA
becomes the concurrency token. The write-conflict path — `expectedHeadOid` rejected → read the
new tip → `store.rebase()` → the existing toasts — lands here, because it is the same code
path as the 409 recovery and comes nearly free (`reconcile.ts:144`,
`design-provider.tsx:174–205`, `:300`). No checkpoints, no message drafting, no command-log
attachment, no webhook; the history panel is not touched and keeps reading whatever slice 5
left it reading.

**Why separately landable.** It is the persistence swap alone, and it is observable on its own
terms: a design opens, is edited, and the branch tip moves in the user's repo, visible on the
forge without KZKT. Nothing about naming, reviewing or reading history changes. If B and C
slipped, the work would still be durable in git — which is the whole point of the arc.

**Dependencies.** Slice 1 (the format) — hard: there is nothing to commit until the three-file
serialization exists. Slice 6 (repo connect + drafts) — hard: no repo, no token, no
installation. Slice 5 (Demolition II) — hard, or two sinks race for one document. Slice 4
(Demolition I) — hard for `store.ts`/`reconcile.ts`, which cannot be re-founded on a SHA while
`localRefs`/`pendingRemote` still index by position. **Not** slice 3 (CLI): the app does not
shell out to `kzkt check`.

**Size: L.** It replaces the entire `saveDesign` contract, rewrites `persistedThrough` and
`expectedTip` in terms of a SHA, and touches `store.ts`, `reconcile.ts`, `autosave.ts`,
`design-provider.tsx`, `designs.ts`, `scenes.ts`, `app/designs/[id]/page.tsx`. The part with
no precedent anywhere in the codebase is the rate budget — a token bucket that has to be
per-installation and survive across tabs, on a stack that just deleted its only shared store
except a thin KV. The `logPosition` demotion touches the eight sites in §1.8.

**Unblocks.** Everything else in this slice; slice 8 (PRs need a source branch); slice 10
(GitOps convergence must not watch a branch receiving WIP commits, so this is a prerequisite,
not merely earlier).

---

### Phase 23 — "a checkpoint is a commit somebody wrote"

**Scope.** An explicit checkpoint control takes a name and produces one authored commit whose
message is pre-drafted from the labels of the commands since the last checkpoint —
`namedBriefly` (`design-provider.tsx:94–104`) promoted out of the component into a pure
`design/checkpoint-message.ts`, undo/redo pairs collapsed via `undoesLogPosition`, revert
labels (`"reverted to …"`) kept verbatim as their own line. The WIP commits beneath are
squashed by writing one commit over the WIP tip's _existing_ tree and force-updating the
session ref — 2 requests, no blob uploads. And the fine-grained command log for the squashed
range is attached; **where** it is attached is this phase's gate decision, per §3, with the
recommendation being a tracked `.kzkt/log/` file rather than `refs/notes/kzkt`.

**Why separately landable.** Phase 22 already gives durability, so this adds authorship and
legibility on top of work that is already safe. Shipping it late costs a messy branch history,
not data. It also has an unusual property: the drafter is _pure and testable against today's
Postgres log_, so it can be written and verified before phase 22 lands at all.

**Dependencies.** Phase 22 — hard. Slice 2 (the `packages/kzkt/` move) — soft, and only if the
drafter is to be shared with the CLI and with slice 8's PR body, which it should be. The
log-location decision depends on nothing and should be taken first.

**Size: M.** The squash is two API calls with a tree SHA already in hand. The drafter is pure,
has a working prototype in the tree, and its hardest case (`undoesLogPosition` pairing) is
already solved in `history-timeline.tsx`. The risk is concentrated in one decision, not spread
across the code.

**Unblocks.** Phase 24 (the panel needs commits to read). Slice 8, whose PR body is the same
drafter over a wider range.

---

### Phase 24 — "the panel reads git"

**Scope.** `designHistoryPage` stops querying Postgres and starts listing commits on the
working branch — checkpoints from `git log`, the fine-grained entries from the attached
command log — with authorship coming from the commit author rather than a `User` row. Revert
becomes "revert to this commit": still an ordinary forward `Command` batch built by
`revert.ts` from the commands between, not `git revert`. `history-timeline.tsx` is re-pointed
at whatever the store's log now contains, and the question of whether its 24 points are
commands or checkpoints is settled here rather than discovered. The freshness leg lands:
a ref-SHA poll (and optionally a webhook) drives the same `store.rebase()` that phase 22 wired
to the write conflict, so an externally-moved branch is noticed without waiting for the next
save.

**Why separately landable — with one constraint.** It is purely the read side, and the write
side is complete without it. **But `GIT-NATIVE.md:183–186` binds it:** _"When the history panel
switches to git log — resolved: with repo-backed editing. One switch rather than a transitional
period."_ So phase 24 may land as its own commit but **may not slip past this slice's
release**. Between 22 and 24 the panel is reading a table whose writer is gone, which is
exactly the transitional period the decision forbids.

**Dependencies.** Phases 22 and 23 — hard. Slice 6's sync-state UI (dirty/clean, ahead/behind)
— hard, and it is a _shared surface_, not just a dependency: "the branch moved underneath you"
IS the ahead/behind indicator changing, and building a second one would be two answers to one
question. Slice 5 must have removed `DesignHistoryEntry` or this phase re-points a reader at a
table that still has a writer.

**Size: M–L.** The panel rewrite is contained — one component, one Server Action, one storage
module deleted. `revert.ts` itself does not change. The L-ward pull is the disclosure change
(§5) and the timeline-strip question, both of which are product decisions surfacing inside an
implementation phase. If the refresh leg has to be push-based, add an S phase for the
transport; the poll-first recommendation is what keeps this at M–L.

---

## 5. Parallelism

**Can run alongside this slice:**

- **Slice 3 (CLI + CI gate).** Different surface entirely; shares only the format and the pure
  contexts. The one coupling is the checkpoint-message drafter, which slice 3 would want for
  `kzkt log` — and it is pure, so it can be built in either and imported by the other.
- **Slice 9's read half (GitLab).** The forge port's _read_ operations can be ported against
  phase 22's interface as soon as that interface exists. Its _write_ half cannot, because it
  needs GitLab's answer to `createCommitOnBranch` (there is no direct equivalent; the Commits
  API's `actions[]` array is the analogue) and to the command-log location (§3.4).
- **Any registry, rules or solver work.** Nothing here touches `simulation/`.

**Cannot run alongside:**

- **Slice 8 (PRs).** Needs phase 22's branch and phase 23's drafter. Starting it early means
  building against an interface that phase 22 is still moving.
- **Slice 4 and 5 (demolition).** Not merely dependencies — phase 22 _rewrites the same
  functions_ those slices trim (`reconcile.ts`, `store.ts`). Overlapping them produces two
  incompatible edits to `persistedPatch` and `confirmedPatch`.
- **Slice 6.** Phase 24 shares its sync-state UI.
- **Anything else touching `design/store.ts`.** Phase 22 re-founds it on a SHA; that file is
  the slice's hot spot and should have one author at a time.

**Within the slice:** 22 → 23 → 24 is sequential on the write side. Two things escape:
the checkpoint-message drafter (pure, buildable against today's log, before 22), and the
command-log location decision (a gate, taken before 23 and ideally before 22, since it changes
what a WIP commit's tree contains).

---

## 6. Contradictions with `docs/evidence/git-native.md`

Ordered by how much they cost to discover late.

**1. Git notes do not survive a clone.** `GIT-NATIVE.md:81` — _"portable, survives clones"_.
`refs/notes/*` is not in git's default fetch refspec; a clone gets no notes without
`git fetch origin 'refs/notes/*:refs/notes/*'` or a configured refspec, which the arc does not
specify anywhere. **The claim is false as written.**

**2. Git notes are invisible on GitHub, and the arc's own principle says not to use them.**
GitHub dropped notes rendering in 2014; there is no notes view and no notes API endpoint.
`GIT-NATIVE.md:82–84` argues two lines later that comments belong in the forge because
_"One comment store, theirs"_ — the same principle argues against notes for the command log,
and the doc applies it in one place and violates it in the next.

**3. Git notes are not in the forge-port intersection, and slice 9 is GitLab.**
`GIT-NATIVE.md:86–88` — _"Design to the intersection, decorate per-forge."_ GitLab has no
notes support (`gitlab-org/gitlab-foss#13899`, open for years). Notes make the _core_ history
mechanism a per-forge decoration, inverting the stated rule. See §3.5 for the tracked-file
alternative, which costs zero extra requests and is visible on both forges.

**4. The commit budget is 500/hour, not 5,000.** GitHub's secondary rate limits are _"no more
than 80 content-generating requests per minute and no more than 500 content-generating
requests per hour"_ — 10× tighter than the primary limit the arc's tempo reasoning assumes.
Every commit is at least one such request; the Git Data API route is 4–6. Sustained ceiling:
one commit per 7.2 s at best, per 30–43 s via Git Data. `GIT-NATIVE.md:68–71`'s "debounced
auto-WIP commits as durability" is viable, but only at tens of seconds, not at the 500 ms
`autosave.ts:23` currently runs at. A notes write per checkpoint (§3.1) spends 4–5 of the same
budget.

**5. The webhook refresh needs a delivery channel that slice 4 deletes.**
`GIT-NATIVE.md:46` deletes _"the realtime route, the local realtime server, and Redis with
them"_. `GIT-NATIVE.md:141` requires _"the webhook-driven refresh when a branch moves under an
open session."_ A webhook lands on the server; nothing carries it to the open tab. Either the
name is wrong (it is a poll, or a write-conflict recovery) or slice 4's deletion list needs a
stated exception for an SSE route. §2.6 recommends the former, which is also nearly free.

**6. Durability regresses 20–60×, and invariant 12 v3 blocks the obvious fix.**
`GIT-NATIVE.md:68` — _"Truth in git, working state ephemeral"_ — never says how ephemeral, and
today's answer is 500 ms (`autosave.ts:23`). Under commit tempo it becomes 10–30 s. The
mitigation (a durable command tail) is Design data, and `GIT-NATIVE.md:45` scopes the surviving
KV to tokens, webhook dedupe and a rebuildable index, while `:118–124` states v3 as _"no Design
data in any KZKT store"_. `CLAUDE.md`'s v2 text has an ephemeral-storage carve-out with a
usable test; v3 as drafted does not carry it forward. **This needs a ruling, not an
inference.**

**7. The checkpoint squash requires an unshared branch, and only one half of that is written
down.** `GIT-NATIVE.md:71` mandates that a checkpoint _"squashes the WIP beneath it"_. Via the
API that is a force ref update — safe on a session branch, unacceptable on a shared one. The
doc lists branch-per-session in the sequence (`:164`) but never connects it to the squash, so
the two decisions look independent and are not.

**8. "Phase 16 survives, translated" names one of its two surfaces.**
`GIT-NATIVE.md:140` — _"git log for checkpoints, git notes for the command log, the panel
reading both."_ There is a second reader: `history-timeline.tsx`, a tab in Phase 18's bottom
panel, which reads the _in-memory_ store and re-solves 24 points with `designAt`. It is
untouched by a panel switch and completely changed by what the store's log holds. Unmentioned.

**9. Revert and `git revert` are asserted equivalent and are not quite.**
`GIT-NATIVE.md:18` — _"Phase 16's revert is `git revert`"_. Phase 16's revert is **one** batch
whose inverse is computed against a replayed design (`revert.ts:27–28`,
`storage/history.ts:274`); `git revert` produces one revert commit per reverted commit and
resolves per-patch. Both are legitimate; they produce different histories and different failure
modes. The arc treats the resemblance as an identity.

**10. Authorship disclosure is silently reduced.** `MILESTONE-16.md:96–104` withholds author
names below the `editor` role, _in the query_, so a public design never publishes who edited
it. Git commits carry author name and email to **anyone who can read the repo**, and the arc
replaces access control with forge repo access (`GIT-NATIVE.md:136–137`). That is a real
reduction in a property Phase 16 deliberately engineered, and it is not acknowledged.

---

## 7. Open questions this slice forces

Ordered by how early they must be answered.

1. **Where does the fine-grained command log live?** Notes, or a tracked `.kzkt/log/` file, or
   the commit body. Blocks phase 23 and shapes phase 22's tree. §3.5 recommends the file.
2. **Is a "session" a tab, or a working branch per design per user that outlives reloads?**
   Literal branch-per-session cuts a ref per reload and leaves abandoned refs holding unmerged
   checkpoints — the forge-pollution failure `GIT-NATIVE.md:174–175` names. Blocks phase 22.
3. **How much unsaved work may a crash lose, and where does the tail live?** Nothing (accept
   10–30 s), browser storage (needs an invariant 12 v3 carve-out), or a KV exception (needs the
   same). Blocks phase 22's WIP tempo.
4. **Does `logPosition` survive as a session-local ordinal, or die in favour of the commit
   SHA?** Eight files depend on the answer (§1.8). Recommendation: survive as session-local,
   which is what Phase 15 had before Phase 16 promoted it — git gives back the property the
   promotion was for.
5. **Does a layout-only change earn a commit?** The file split says quarantine it; the rate
   budget says do not spend a commit on it. They point opposite ways and the arc has not
   chosen.
6. **Branch lifecycle.** Who deletes a working branch, when, and what happens to one abandoned
   with unmerged checkpoints? Two tabs on one design — same branch (conflict per commit) or two
   (divergent)?
7. **Commit authorship.** Committed as the user (needs an email; GitHub issues `noreply`
   addresses and the user may not have granted email scope) or as the App with a
   `Co-authored-by:` trailer? And what replaces Phase 16's below-`editor` name withholding
   (contradiction 10)?
8. **What does the UI do when the rate budget is exhausted mid-session?** Refuse edits (breaks
   invariant 6's spirit), keep editing with a visible "not committed since …" state (the
   honest option, and it is the same affordance as `warnAutosaveFailed`), or degrade the tempo
   silently.
9. **Does the timeline strip show commands or checkpoints?** `MAX_POINTS = 24`
   (`history-timeline.tsx:57`) and the strip's whole argument (`:19–41`) assume a point is an
   edit. Contradiction 8.
10. **Are attempts and scenarios excluded from all of this?** `design-provider.tsx:313–320`
    already gives a scenario a log-free sink, and `GIT-NATIVE.md:179–182` makes attempts
    session-only. Confirm the working-branch machinery never attaches to a `"scenario"` scene —
    it would otherwise auto-provision a branch per practice problem.
11. **Is `createCommitOnBranch`'s contract as assumed?** Multi-file `fileChanges`,
    `expectedHeadOid`, one request, and its size cap. Not confirmed from documentation in this
    session; §2.2's whole request budget rests on it. Verify before phase 22 is estimated.

---

## 8. Cited files

```
docs/evidence/git-native.md                              the binding direction
docs/roadmaps/15-undo-becomes-an-inverse-command.md, -16.md, -17.md, -18.md    what is being translated
src/design/history.ts                           Command union, HistoryEntry
src/design/commands.ts                          applyCommand → { design, dirty, inverse }
src/design/store.ts                             the log, designAt, undo, logPosition arithmetic
src/design/reconcile.ts                         THE REPLAY — pure, no realtime dependency
src/design/revert.ts                            revert as one inverse batch
src/design/storage/history.ts                   snapshots, window, paging, revertPlan
src/design/storage/designs.ts:252–286           the one transaction, expectedTip
src/design/storage/autosave.ts:23               DEBOUNCE_MS = 500
src/components/canvas/design-provider.tsx       the 409 → refresh → rebase path; namedBriefly
src/components/canvas/history-panel.tsx         reads Postgres
src/components/canvas/history-timeline.tsx      reads the store — the second, unnamed surface
src/components/canvas/bottom-panel.tsx:79       where the strip mounts
src/app/designs/[id]/page.tsx:83                where the panel is seeded
src/app/designs/actions.ts                      saveDesign, designHistoryPage, revertCommandFor
src/realtime/                                   does NOT contain the replay
prisma/schema.prisma:188–207                    DesignHistoryEntry
```

External, fetched 2026-08-19:
`docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api` (secondary limits),
`docs.github.com/en/rest/git/refs` (the `ref` validation rule),
`gitlab.com/gitlab-org/gitlab-foss/-/issues/13899` (GitLab notes support).
