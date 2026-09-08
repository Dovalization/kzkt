# Phase 34 — out of Postgres

The designs in the table become designs in git repositories, with their history intact.

## Status

**Built 2026-08-26. Closed 2026-08-30, because its subject no longer exists.** Steps 0 and 1
were done and all four designs replayed; step 2 was a push, and which designs were worth
keeping is the one judgement this phase deliberately did not make for anybody.

The status here read _"needs Postgres alive, which is why it cannot be deferred past Phase
36"_ for four days after Phase 36 removed Postgres, the three databases, the migration step
and the four Prisma packages. **A deadline that has passed is not an open item**, and a script
whose source is gone cannot be run again: `scripts/` has no migration, and `package.json` has
no `prisma` or `pg`. What survives is the finding below — that this was a script rather than a
feature — which is the half worth keeping.

**It is a script, not a feature**, and that is the decision that shaped everything else.
Scoping it assumed a migration screen — a list, a destination per design, a Move button — and
the constraint that removed it is the plainest kind: there is one user, and building a product
surface for an audience of one is building the wrong thing. `scripts/migrate-traffic-segments.ts`
is the precedent, and it is still in the tree.

**Smaller than the arc's L.** The table said "migration, and retarget-on-push"; Phase 33's
publish IS retarget-on-push, so half of it already shipped. What is left is the migration, and
with no UI it is one script and a test.

## What is actually in the table

Read 2026-08-26 against `kzkt_dev`.

| Design                 | Nodes | History entries | Snapshots |
| ---------------------- | ----- | --------------- | --------- |
| `Untitled design`      | 2     | 82              | 9         |
| `KZKT realtime path`   | 5     | 51              | 2         |
| `A2 SECOND`            | 1     | 11              | 1         |
| `Bob's capacity plan`  | 1     | 2               | 2         |
| `The feed, under load` | 2     | 0               | 0         |

Five rows, 146 history entries. **`The feed, under load` is a scenario continuity row** — it
carries a `scenarioId`, which `designs.ts` already excludes from `listDesigns` as "scratch
state for a scenario". Phase 26 settled that an attempt is not durable, so it does not migrate;
it is dropped with the table.

Two of the four that remain are plainly not worth keeping, which is a judgement the person who
made them gets to make at the command line rather than one the script makes for them.

## Decided in the gate interview, 2026-08-26

### Real git, on a real disk

**The destination is not a repository in the browser**, and the constraint that rules it out is
mechanical: a Node script cannot write to IndexedDB. What it turned out to reveal is that the
browser was never the right destination anyway.

A script can make a repository the way anything else makes one — `git init`, write the file,
`git commit` — and then `git push` sends it wherever. That is strictly better than a browser
repository, which is durable in one profile and needs publishing to become durable at all. The
history replays through real `git`, so the commits carry real dates, real authors, and are the
same objects `git log` reads because they are the objects `git log` reads.

**This is the one place the interview's answer no longer applies as given.** "Ask per design"
was answered when a migration screen was on the table, and the choice it offered was local
versus a provider repository. With a script the choice is which designs to migrate at all and
where to push each one, which is the same judgement made in the same order, at a prompt instead
of in a form.

### The history replays as commits

**146 entries become 146 commits**, not one squashed "Migrated from KZKT". The labels are
already human sentences — `scaled it to 6`, `applied fix: retry.without-timeout`, `moved node`
— because Phase 15 made every mutation a `Command` with a hand-authored label and Phase 16
persisted them. Discarding that at the moment it finally becomes a git history would be
throwing away the thing that makes this migration better than an export.

Everything needed is exported already: `applyCommand`, `applyCommands`, the snapshots every
fifty entries, and the base design. `design_history` carries `command`, `label`, `author_id`,
`created_at` and `undoes_log_position` per entry.

**An undo becomes a commit**, and reads as one: `undoes_log_position` is non-null and the label
already says `undid scaled to 6`. That is what happened, and a log that hid it would be a
tidier account of a thing that did not occur.

**`created_at` becomes the commit date.** A migrated history that all lands at the moment of
migration is a history in name only.

### It leaves the rows where they are

The script reads and never deletes. Phase 35 drops the tables, after somebody has looked at the
repositories and agreed they are right. A migration that removes its own source before anybody
has checked the destination is the one that cannot be rerun.

## The script, and what it replays

```
scripts/
  migrate-designs-to-git.ts    read Postgres, replay into a repository on disk
```

Roughly: for each design named on the command line, resolve its base design and replay its
entries in `log_position` order, writing the file and committing after each one. `git` itself
is invoked for `init`, `add`, `commit` and nothing else — the script builds the content and
lets git be git.

## Steps

### Step 0 — replay one design, and check it against the app — **done**

`Bob's capacity plan`, two entries, because its whole history fits on a screen. Three commits:
`Add design: Bob's capacity plan`, `Scaled to 3`, `Scaled to 6`, and the diff between the last
two is one line — `replicas: 3` to `replicas: 6`.

**Acceptance met.** `git log` reads the labels somebody wrote. The final tree parses back to
the row's `design` column through `canonicalDesignForm`, which `planMigration` checks itself
before it writes anything.

### Step 1 — the rest, including the one with 82 entries — **done**

`Untitled design` exercises all three of the awkward cases: nine snapshots, three undo entries
and a revert. It comes out as 83 commits reading `Undid scaled to 6`, `Reverted to scaled to
5`, `Grouped 2 nodes` — the sentences somebody wrote, in the order they wrote them.

**Acceptance met.** All four designs' final trees equal their rows. `A2 SECOND` is eleven
consecutive `Renamed design` commits, which is what it is. A design with no history gets one
commit whose body says why there is only one — and the only row in that state is the scenario
attempt, which is refused by name rather than migrated.

### Step 2 — push what is worth keeping — **decided, and deliberately not pushed**

**One of the four is worth a remote: `KZKT realtime path`.** Five nodes, a read/write workload
and an async edge, and the only one that fires a rule with nothing broken by hand. It is held
at `~/Developer/kzkt-designs/kzkt-realtime-path`, 52 commits, no origin — a repository waiting
for one rather than a copy of anything.

**Not pushed, because the app cannot yet be the thing that checks it.** A migrated design should
be opened from its provider repository and read on the board before its history goes somewhere
permanent, and the surface that shows a history is Phase 37. Pushing first would put commits on
a remote on the strength of `git log` alone.

**Nothing is deleted by that decision.** All four rows are still in the table and the script is
deterministic, so any of them can be replayed again in one command. Phase 35 is where "which of
these do we keep" becomes irreversible, and it asks again there rather than inheriting an answer
given to a different question.

**The waiting has a trap in it, and Phase 35 is where it springs.** Step 2's acceptance names
the Commits tab, which is Phase 37; Phase 37 waits for Phase 35; and Phase 35 drops the tables.
Read literally that orders the deletion of the source before anything has checked the
destination — the one thing this milestone's status note says not to do.

It resolves because the acceptance is two claims and only one of them needs a new surface. **Is
the design on the board the design that was in the table** is answerable today: a repository-
backed design renders on the board now, and has since Phase 31. Only **is its history legible**
needs the Commits tab, and `git log` answers that meanwhile. So the gate on Phase 35 is the
first claim, checked in the app, on a design that has been pushed — and pushing is therefore a
prerequisite of Phase 35 rather than of Phase 37.

## What this is not

**Not a UI.** See the status note.

**Not a deletion.** Phase 35 drops the tables; this only reads.

**Not retarget-on-push.** Phase 33's publish already is that, and a design migrated by this
script is an ordinary repository-backed design when it arrives.

## Answered at the gate, 2026-08-26

### `meta.writtenBy` says nothing, because the commits say it instead

**Nothing is stamped into the file.** `docs/reference/FORMAT.md` §5.2 reserves `writtenBy` and
`migratedFrom` for a SCHEMA migration (§8.4) — `sdc/design@1 → @2` — and these designs never
changed format. A file claiming one would make the two provenances indistinguishable to the
reader the stamp exists for, which is worse than not answering.

Where these commits came from is a fact about the COMMITS, so it lives in them, and git already
has the field: **the author is the person who made the edit and the committer is the script.**
That is what `git am` and `git rebase` use the split for. `git log --format=fuller` says
`kzkt <migration@kzkt.invalid>` on every one of them, forever, at no cost to a diff — and the
root commit carries `KZKT-Design-Id:` as a trailer, so the row can still be found while the
table exists.

### The script goes when the tables go

Both of them. `migrate-traffic-segments.ts` reads `designs.design` and `designs.workload`, and
this one reads `designs` and `design_history`; Phase 35 removes all four, and a script that
reads a table that does not exist is a file that reads as usable and is not. They are deleted
in the same commit as the schema.

### A design that does not replay stops, and is left where it is

**Two ways to fail and one answer.** A command that no longer applies to the shape it names,
and a replay that ends anywhere but the design in the table — the second is the acceptance
criterion turned into a gate. Either one prints the log position and writes nothing.

Falling back to a single snapshot commit was the alternative and is the worse one: a repository
with one commit in it looks complete, and the record is the whole reason this beats an export.
The design stays in the table, unmigrated, which is where a person can go and look.

## What the run found

**All four replay, exactly.** Every design's log, folded from position 1's snapshot, produces
the design in the `design` column, compared through `canonicalDesignForm` — and every migrated
file parses back through `parseDesignText` to the same form. `pnpm kzkt check` reads all four
repositories; `KZKT realtime path` even fires `cache.on-write-path`.

**Seven of `Untitled design`'s 82 commits have an empty diff, and they are right to be there.**
Every one is a drag of less than half a pixel. §4 of the format rounds `x` and `y` to integers,
so a sub-pixel move is a real edit the file cannot express — the entry is what happened, and
`--allow-empty` keeps `git log` and `design_history` at one commit per entry. A count that
silently disagreed with the table would hide a difference nobody could then find.

**The workload is written into every commit, unchanged.** It is not part of the `Design`
(invariant 4) and no history entry touches it, so there is no record of when it changed. A
constant claims nothing; introducing it in the last commit would invent an edit that did not
happen.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 34 — out of Postgres

One user collapsed most of this phase. It was scoped as a migration screen — a list, a
destination per design, a Move button — and the constraint that removed it is the plainest kind:
building a product surface for an audience of one is building the wrong thing. It is a script.

Two things fell out of that. **Half of the phase had already shipped**, because the arc's table
said "migration, and retarget-on-push" and Phase 33's publish IS retarget-on-push. And **the
destination stopped being a repository in the browser**, for a mechanical reason that turned out
to reveal a better one: a Node script cannot write to IndexedDB. A script makes a repository the
way anything does — `git init`, write, commit — and `git push` sends it wherever. That is
strictly better than a copy durable in one profile that needs publishing to become durable at
all.

#### 146 rows become 146 commits

The labels were already human sentences. Phase 15 made every mutation a `Command` with a
hand-authored one and Phase 16 persisted them, so `design_history` holds `scaled to 6`,
`undid scaled to 6`, `reverted to scaled to 5`, `grouped 2 nodes` — the log a tool whose undo
stack was a set of snapshots could never have written. Squashing that into one "Migrated from
KZKT" at the moment it finally becomes a git history would throw away the only thing that makes
this better than an export.

`created_at` becomes the commit date, because a migrated history that all lands at the moment of
migration is a history in name only. `Bob's capacity plan` comes out as three commits and the
diff between the last two is one line: `replicas: 3` to `replicas: 6`.

#### Where the provenance went, and why not into the file

The open question was what a replayed design's `meta.writtenBy` should say. The answer is
nothing. `docs/reference/FORMAT.md` §5.2 reserves it for a SCHEMA migration, and these designs never
changed format; a file claiming one would make the two provenances indistinguishable to the
reader the stamp exists for.

Git already has the field. **The author is the person who made the edit and the committer is the
script** — which is what `git am` and `git rebase` use the split for. `git log --format=fuller`
says `kzkt <migration@kzkt.invalid>` on all 146 of them, forever, at no cost to a diff.

#### Seven commits with an empty diff, and they are right

`Untitled design` replays into 83 commits and seven of them change no bytes. Every one is a drag
of less than half a pixel: the format rounds `x` and `y` to integers, so a sub-pixel move is a
real edit the file cannot express. `--allow-empty` keeps `git log` and `design_history` at one
commit per entry, because a count that silently disagreed with the table would hide a difference
nobody could then find.

#### It refuses rather than approximating

Two ways to fail and one answer. A command that no longer applies to the shape it names, and a
replay that ends anywhere but the design in the table — the second is the acceptance criterion
turned into a gate, checked before anything is written. Either one prints the log position and
writes nothing.

Falling back to a single snapshot commit was the alternative and is worse: a repository with one
commit in it looks complete, and the record is the whole reason this beats an export. The design
stays in the table, which is where somebody can go and look. Nothing hit either arm — all four
designs replay exactly, and every migrated file parses back to its row and runs through
`pnpm kzkt check`.

The script reads and never deletes. Phase 35 drops the tables, after somebody has looked at the
repositories and agreed they are right — and takes both migration scripts with them, since one
that reads a table that does not exist is a file that reads as usable and is not.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 34 — out of Postgres

**Built 2026-08-26. Closed 2026-08-30, because its subject went at Phase 36** — Postgres, the
three databases, the migration step and the four Prisma packages, and with them the thing this
script read from. A deadline that has passed is not an open item. Full breakdown in
`docs/roadmaps/34-out-of-postgres.md`. The
designs in the table become designs in git repositories, with their history intact. All four
replay exactly. One is worth a remote — `KZKT realtime path` — and it is held on disk rather
than pushed, because a migrated design should be READ on the board before its history goes
somewhere permanent, and the surface that shows a history is Phase 37. Nothing is deleted by
waiting: the rows are still there and the script is deterministic.

**It is a script, not a feature**, and the constraint that decided it is the plainest kind:
there is one user, and building a product surface for an audience of one is building the wrong
thing. `scripts/migrate-traffic-segments.ts` is the precedent.

**Smaller than the arc's L.** The table said "migration, and retarget-on-push", and Phase 33's
publish IS retarget-on-push — so half of it already shipped.

**Real git, on a real disk.** A Node script cannot write to IndexedDB, which rules out a
browser repository and then turns out to reveal that the browser was never the right
destination: `git init`, write, commit, and `git push` sends it wherever. Strictly better than a
copy that is durable in one profile and needs publishing to become durable at all.

**146 history entries become 146 commits.** The labels are already human sentences, because
Phase 15 made every mutation a `Command` with a hand-authored one and Phase 16 persisted them;
discarding that at the moment it finally becomes a git history would throw away the thing that
makes this better than an export. `created_at` becomes the commit date, and an undo becomes a
commit that says it undid something, because that is what happened.

**Nothing is stamped into the file, because git already has the field.** `docs/reference/FORMAT.md` §5.2
reserves `meta.writtenBy` for a schema migration and these designs never changed format, so the
provenance goes where it is a fact about — the commits. The author is the person who made the
edit; the committer is the script, which is what `git am` and `git rebase` use the split for.

It reads and never deletes. Phase 35 drops the tables, after somebody has looked at the
repositories and agreed they are right — and takes both migration scripts with them, since one
that reads a table that does not exist is a file that reads as usable and is not.

**Which makes one thing a prerequisite of Phase 35 rather than of Phase 37: the kept design has
to be pushed and opened on the board first.** Step 2's acceptance names the Commits tab, Phase
37 waits for Phase 35, and Phase 35 is the deletion — read literally that checks the destination
after removing the source. It resolves because the acceptance is two claims: whether the design
on the board is the design that was in the table is answerable today, and only whether its
history is legible needs a new surface. `git log` answers the second meanwhile.
