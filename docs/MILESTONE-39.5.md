# Milestone 39.5 — a branch on the server is a branch you can open

The picker lists what this browser has. A branch that exists only on the remote cannot be seen,
checked out, or deleted from here — and a fresh clone is now the normal starting state.

## Status

**Scoped 2026-08-27. Not built.**

## Why now — the trigger fired, and it was the cleanup that fired it

Recorded as a known gap during Phase 38.5, when it was a curiosity: every branch anybody used had
been made in this browser, so the local list and the useful list were the same list.

**Two things since then made it a defect.** Phase 38.5 taught the panel to say which branches the
remote has — so the app now KNOWS about branches it refuses to show. And removing a repository and
reopening it became an ordinary thing to do: it is the answer to a working copy whose history was
rewritten under it, which is what Phase 39's verification needed. After one of those,
`Dovalization/test-kzkt-repo` had three branches on the server and the picker offered one.

A tool that fetches a list, marks two of its entries, and then displays neither is not incomplete
— it is inconsistent with itself.

## The shape

**The list is the union, and the marks already distinguish them.** `remoteBranches` is on the
snapshot and `branch-list.tsx` already paints a cloud for what the remote holds and the header's
disc for what is only here. A remote-only branch is the third case and needs no third mark: it is
a cloud, because that is exactly what it is.

**Checking one out is a mechanism that already exists.** `arriveAt` handles a branch the working
copy does not have by creating it and writing the remote's bytes as a snapshot commit:

```ts
await createBranch(workspaceId, repositoryId, openedAt);
await fastForward(workspaceId, repositoryId, openedAt, seen);
```

`repository-binding.ts`. The bytes come from `readRemoteDesign`, which Phase 38.5 built for sync.
So switching to a remote-only branch is those two calls with that branch's design — not a new
capability, a second caller for one that shipped three phases ago.

**There is still no merge base**, and this is where that stops being an abstraction: a branch
created this way shares no commit with the remote's version of itself. That is already true of
every branch here and is why `markPushed` records content rather than identity. Nothing new is
owed; it is worth writing down because "check out a remote branch" sounds like it should produce a
tracking relationship, and here it produces a snapshot.

## Steps

### Step 0 — the picker shows what the remote has

The union of `branches` and `remoteBranches`, sorted, with the existing marks. A remote-only entry
switches; it does not offer a delete yet — see Step 2.

**Acceptance.** On a fresh clone of a repository with three branches, the picker lists three.

### Step 1 — switching to one fetches it

`switchTo` learns the case: a name the working copy does not have is `readRemoteDesign` for that
branch, then `createBranch` + `fastForward`. A name it does have is unchanged.

**The dirty-tree rule is unchanged and applies for the same reason**: this writes files, so it is
refused while there is uncommitted work, exactly as switching to a local branch already is.

**Acceptance.** Switching to a branch this browser has never seen puts its design on the board,
and the branch is then an ordinary local branch with a cloud beside it.

### Step 2 — deleting one

`dropBranch` deletes the remote first and then locally, and for a remote-only branch the local
half has nothing to delete — `deleteBranch` answers `false`, which the panel currently reports as
"Could not delete" for an operation that entirely succeeded. The local delete becomes conditional
on there being a local ref.

**Acceptance.** Deleting a remote-only branch removes it from the server and says so.

## What this is not

**Not fetch, and not tracking.** Nothing here makes the local branch follow the remote one
afterwards — it is a snapshot at a moment, which is what every branch in this working copy is. A
real fetch would need the shas to mean something across the boundary, and `docs/BROWSER-GIT.md`
settled that they cannot.

**Not a branch list for the repository page.** This is the picker inside a design's panel.
`/designs/<host>/<path>` is a different surface with a different question.

## Open, to answer at the gate

- **Whether a remote-only branch is offered a delete at all before it has been checked out.**
  Step 2 says yes. The argument against is that deleting something you have never looked at is
  exactly the case a typed phrase exists to slow down, and the phrase is already there — so the
  argument may already be answered.
- **What happens when the remote has a branch the design is not on.** `state === "absent"` is a
  real answer the panel already gives, and switching to such a branch would land there rather than
  failing. Worth confirming it reads sensibly rather than assuming it does.
