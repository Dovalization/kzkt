# Milestone 34 — out of Postgres

The designs in the table become designs in git repositories, with their history intact.

## Status

**Scoped 2026-08-26.** Depends on Phase 31; **needs Postgres alive**, which is why it cannot
be deferred past Phase 36.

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

## The shape

```
scripts/
  migrate-designs-to-git.ts    read Postgres, replay into a repository on disk
```

Roughly: for each design named on the command line, resolve its base design and replay its
entries in `log_position` order, writing the file and committing after each one. `git` itself
is invoked for `init`, `add`, `commit` and nothing else — the script builds the content and
lets git be git.

## Steps

### Step 0 — replay one design, and check it against the app

The design with two entries first, because it is the one whose whole history fits on a screen.
Replay it, open the resulting repository in the app, and confirm the design on the board is the
design that was in the table.

**Acceptance.** `git log` reads the labels somebody wrote. The final tree parses to a `Design`
that equals the row's `design` column, compared through `canonicalDesignForm` rather than by
eye.

### Step 1 — the rest, including the one with 82 entries

Snapshots, undo entries, and a base position that is not zero. `Untitled design` is the case
that exercises all three.

**Acceptance.** Every migrated design's final tree equals its row. A design with no history at
all gets one commit and says so in its message.

### Step 2 — push what is worth keeping

The person who made them decides which. The script stops at a repository on disk; `git push`
is the next command and it is git's, not ours.

**Acceptance.** A migrated design opens in the app from its provider repository, with its
history in the Commits tab — which is Phase 37, so until then, from `git log`.

## What this is not

**Not a UI.** See the status note.

**Not a deletion.** Phase 35 drops the tables; this only reads.

**Not retarget-on-push.** Phase 33's publish already is that, and a design migrated by this
script is an ordinary repository-backed design when it arrives.

## Open, to answer at the gate

- **What a replayed design's `meta.writtenBy` says.** `docs/FORMAT.md` §5.2 forbids stamping it
  on an ordinary write; a migration is not an ordinary write, and a reader finding these
  commits later has no other way to know where they came from.
- **Whether the script survives the phase.** `migrate-traffic-segments.ts` is still in the tree
  from an earlier one. Keeping it until the tables go costs nothing; keeping it after is a
  script that reads two tables that do not exist.
- **What happens to a design whose history does not replay cleanly** — a command that no longer
  applies to the shape it names. Stopping is the honest answer and it leaves the design
  unmigrated; falling back to a single snapshot commit keeps it and loses the record.
