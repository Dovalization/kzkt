# Milestone 31.5 — one file, and coordinates that mean something

Three files become one, layout coordinates stop being noise, and a design stops being a
directory. A format change made now because the format has no users yet and will not stay that
way.

## Status

**Scoped 2026-08-21. Built 2026-08-23.** Inserted before Phase 32, because 32's working tree
is written against whatever the format says and writing it twice is the avoidable version.

## Why now, specifically

`docs/reference/FORMAT.md` is public API and the arc treats it as such — "files in user repos live
forever; an old CLI meeting a newer file fails by name". That is exactly why this is cheap
**today** and expensive in a month:

- nothing outside this repository has a `design.yaml`
- `sdc/design@1` has no users
- `kzkt/designs-starter` does not exist yet
- the one real design in the world is in a throwaway test repository

In three months this is a migration with a version bump and a support story. Right now it is an
edit.

## What changes

### One file, and the split was answering the wrong question

`design.yaml`, `layout.yaml` and `workload.yaml` become **one document**. The reason given for
three was that they are "three invariants made physical" — and two of those three do not need a
file to be true.

**Invariant 4 (the workload is an input, not part of the design) is about the MODEL.**
`WorkloadSpec` is not a field on `Design`, and it stays that way: the file holds two documents,
`fromDesignDocument` still produces a `Design` with no workload in it, and the workload comes out
separately. A file is a container. Using a model invariant to justify a file boundary was a
category error.

**Invariant 5 (deleting the layout leaves a valid design) is likewise about the model**, and
stays expressible: no `layout:` key is the same statement as no `layout.yaml`.

### Layout coordinates are quantised, and this is the load-bearing part

The real objection to co-locating layout was never co-location. It was that
**`LayoutHint.x`/`.y` are unquantised floats** — `z.number()`, written from a drag that moves by
raw world delta with no snapping — so a node nudged by a pixel emits `x: 128.34719` and every
drag churns the diff with noise.

So: **layout coordinates are rounded to integers on write.** At the FORMAT boundary, not in the
model — `toLayoutDocument` rounds, the board keeps its floats, and dragging stays smooth. A
reload moves a node by less than a pixel, which nobody sees.

That is what makes one file acceptable rather than merely tolerable:

- a drag that ends in the same unit produces **no diff at all**
- the values read like something a person would have typed
- a deliberate nudge still produces a diff, which is correct — it was a change

### Nodes snap to the grid, and the grid stops lying

Rounding at the format boundary is a safety net. **Snapping on the board is the mechanism**, and
it is the better half of the same idea: a drag that ends in the same cell produces no change at
all, rather than a change that gets rounded away.

It is also an honesty fix. **The board already draws a grid** — `GRID_MINOR_STEP = 48`, major
every fifth line — and nodes float freely over it. A visible grid that nothing aligns to is a
grid that is lying about what it is.

**The step is a user preference, chosen from a ladder rather than typed**: `12 · 24 · 48 · 96`,
defaulting to **48**, the minor grid that is already on screen. The ladder is not decoration —
each step divides the next, so somebody working at 96 lands on coordinates somebody at 12 also
accepts. **Two people on one design with different steps therefore never fight**, which a free
numeric field would not give.

The preference is UI state, not Design data: it decides how the board behaves, not what a design
is, and `CLAUDE.md`'s carve-out for "which panel is open, theme, and the like" is exactly its
shape.

**No free placement.** A modifier drops to the finest step rather than turning snapping off —
free placement is what produced `x: 128.34719`, and the whole point is that a coordinate should
be a number somebody could have chosen.

**Existing coordinates snap once, in the migration.** Not on load — a design that re-snapped
every time it was opened would rewrite layouts nobody touched. `@1 → @2` is the one moment where
rewriting every coordinate is expected, so it happens there and never again.

### One grid constant, because there are already two

`48` exists twice today: `GRID_MINOR_STEP` in `render/board-layer.ts` and `GROUP_PADDING` in
`board/layout.ts`, whose comment says plainly that it is "kept in step by eye rather than a
shared import" because `board/` cannot import from `render/`.

Snapping would make three. So the constant moves **into `board/`**, where the fence allows what
is needed: `render/` may import from `board/` and already does — `projection`, `edge-geometry`.
The direction that is forbidden is the one the comment was about.

One constant, three readers, and a by-eye coupling that has been waiting for a reason to go.

### A design is a file, not a directory

With no sidecars there is nothing for a directory to hold together.

```
before   systems/checkout/design.yaml   + layout.yaml + workload.yaml
after    systems/checkout.design.yaml
```

`docs/reference/FORMAT.md` §3 says a design's identity is its path; that survives, as **the file path
without its extension** — `systems/checkout.design.yaml` is the design `systems/checkout`.
Renaming the file moves the design and git's rename detection carries the history, exactly as
before.

Discovery stays **name-prefiltered and content-decided**, which was always the rule: glob
`**/*.design.yaml`, read the `schema` line, keep what claims to be ours. `.kzkt.yaml` was the
considered alternative and is rejected for reading as branding where `.design.yaml` reads as
what it is.

### The version goes to `sdc/design@2`, on purpose

`@1` could simply be redefined — nobody has a file. Bumping instead, for a reason that is about
the machinery rather than about the format:

**`migrate.ts` has a version chain and it has never carried a real migration.** Phase 19 built
it and tested it against a synthetic `@0`. Phase 30 built the provenance reader that marks a
migrated file, and it has never seen one. **The first real migration should happen while the
stakes are zero**, not when somebody's repository is at risk — and this is the only moment that
will ever be true.

So `@1 → @2` ships as a real migration, the corpus is migrated by it, and `migratedFrom` gets
its first genuine value.

> **AMENDED at build, 2026-08-23. There is no `@1 → @2` migration, because there cannot be
> one.** A migration transforms one parsed value; `@1` was three FILES, and no transform of a
> design document can fold in two files it was never handed. The reason the bump exists is
> therefore the OTHER half, which is unaffected and stronger: an `@1` file parses cleanly as a
> `@2` with its layout and workload silently gone, and §8.1 rule 2 exists to turn exactly that
> into a named refusal.
>
> What shipped instead is `VersionedSchema.unreadable` — a note keyed by a version the chain
> cannot carry, folded into the refusal so it says what the file needs rather than only which
> versions exist. The one entry is `@1`. `docs/reference/FORMAT.md` §8.3 and §11 record the exception,
> including that it breaks the compatibility promise and that the promise therefore begins at
> `@2`.
>
> The consequence for the chain: it is still untested by a real step, and will be until a
> version changes the DOCUMENT. That is a worse position than this milestone expected to be in
> and it is the honest one — a migration written to have written one would have been a no-op
> that dropped two sections.

## What is lost, stated rather than waved away

**`linguist-generated` collapse.** A `.gitattributes` line could mark `layout.yaml` generated so
providers fold it in review by default. That works at file granularity and there is no
partial-file equivalent. With quantisation the layout mostly stops changing, so what is being
given up is the collapsing of something that rarely appears — but it is a real loss on the
designs that genuinely do get rearranged a lot.

**The option to `.gitignore` layout.** Somebody could have chosen to keep coordinates local and
let every clone compute its own. That choice disappears for everyone.

Both were weighed against what one file buys below, and the trade was taken deliberately.

## What it makes smaller

More than a format change usually does, because three of these are things built this week:

- **`writeCommit` stops needing a file set.** The atomicity argument — three files land together
  or a reader sees a layout referencing nodes that do not exist — was about three files. One
  file, one write, no argument.
- **The empty-repository bootstrap loses its ordering rule.** Phase 30 found that GitHub cannot
  create a first commit through the Git Data API, so the first design lands via the Contents API
  — one file — and the sidecars follow. With one file that is simply the commit, and
  `designFiles`' load-bearing ordering comment goes with it.
- **Discovery reads one file per design** rather than one per candidate directory, and the
  "sidecars in the same directory, and nowhere else" rule disappears from the spec and the
  implementation.
- **The URL shortens** to `?design=systems/checkout`, which was the complaint that started this.
- **Phase 32 is written against one file**, so a working tree holds one document per design
  rather than a directory to keep consistent.

## Steps

### Step 0 — one grid constant, and snapping

`GRID_STEP` moves into `board/`, `render/board-layer.ts` and `board/layout.ts` read it, and a
drag lands on a multiple of the chosen step.

**Acceptance.** Two drags ending in the same cell produce the same coordinate — asserted,
because it is the property everything below rests on. The step ladder is closed: a value that is
not on it cannot be chosen, so the divides-the-next guarantee cannot be broken by a preference.

### Step 1 — the document

One schema, `layout` last in key order, coordinates rounded at the format boundary. `Design` and
`WorkloadSpec` are untouched — this is `document.ts` and `text.ts` only.

**Acceptance.** A design round-trips: model → text → model, unchanged. Layout emits integers
from float input, and a sub-unit drag produces byte-identical output — asserted, because that is
the property the whole decision rests on.

### Step 2 — the migration ~~through the chain~~, and the refusal instead

**Rescoped at build.** See the amendment above: `@1 → @2` is not expressible as a document
migration. `@1` fails by name, with a refusal that names the remedy.

**Acceptance.** A `@1` file is refused, and the refusal says what to do with it — asserted
against the real parser, not the synthetic chain. `unreadable` may only name versions below
`oldestReadable`, so a note about a version the chain later CARRIES fails a test rather than
rotting. `kzkt/checkout/` — this repository's own gated design, and the only real `@1` in
existence — is one file, and `.github/workflows/design.yml` still passes on it.

The half about coordinates moved with it. **Existing coordinates are not snapped**, because
there is no migration to snap them in and re-snapping on load would rewrite layouts nobody
touched. The starter layouts in `packages/kzkt/registry/scenarios/` are off-grid as a result,
so the first drag of a starter node moves it up to half a step. Open below.

### Step 3 — a design is a file

Discovery, identity, and the path arithmetic that assumed a directory.

**Acceptance.** `designPathFor("Checkout write path")` is `checkout-write-path.design.yaml`, and
a repository holding both shapes finds only the new one — an old three-file design is not half
discovered.

**Built.** `DESIGN_FILE_NAME` became `DESIGN_EXTENSION` plus `isDesignPath`, `designNameFrom`
and `designPathFrom`, and the last two are exact inverses because that is what lets the URL
carry a design's identity rather than its file: `?design=systems/checkout` where it was
`?path=systems%2Fcheckout%2Fdesign.yaml`, which is the complaint that started this milestone.
`directoryOf` went with the directory. **A file named exactly `.design.yaml` is refused**, which
is not defensive noise: it would name the design `""`, and two of them in one repository would
be one design.

### Step 4 — collapse what is now redundant

`writeCommit`'s file set, the bootstrap ordering rule, `read-design`/`write-design`, and the
tests that pin behaviour that no longer exists.

**Acceptance.** The deletions are deletions, not adaptations. Anything that survives with its
shape intact should be asked why.

**Built, and one of them survived the question.** `writeCommit` keeps its file set: it was
justified by three files landing together and is justified now by a commit carrying a tree —
a rename, a delete, a design beside a `.gitattributes`. What went is everything that was
about the design specifically: the ordering rule in `designFiles` (now `designFile`, which
returns ONE and lets the caller wrap it), the bootstrap's second commit, `openDesign`'s three
concurrent reads.

Two things collapsed that were not on the list and turned out to be wrong rather than merely
redundant. **`FormatError` stopped naming the file** — the format layer is handed text and
knows no path, so the file it named was a constant every caller printed again in front of a
path it actually knew, and the one consumer that read the FIELD rather than the message put
that constant into a SARIF location, pointing a stranger's annotation at the repository root.
And **`kzkt fmt` had to be given the workload back explicitly**, because `fromDesignDocument`
leaves it behind by design; a rewrite that forgot would have deleted somebody's traffic and
called it formatting. The idempotence test could not see it — a file with no workload is
canonical too — so it has its own.

## Done when

- A design is one file, and one file is a design.
- A node lands on the grid it is drawn over, at a step somebody chose.
- A drag that ends in the same cell changes nothing at all.
- `48` is one constant with three readers rather than two values kept in step by eye.
- `@1` fails by name, and the refusal says what the file needs.
- Invariants 4 and 5 hold exactly as before, in the model, where they were always about.
- `writeCommit` takes files because commits do, not because a design needs three.

## Open, to answer at the gate

- **Whether `.design.yaml` survives contact with a real repository.** It is a double extension,
  which some editors and some tooling handle worse than a single one. Worth checking against a
  YAML language server and a schema mapping before it is in anybody's repository.
- ~~**Whether 48 is too coarse to feel good.**~~ — **answered 2026-08-24: the default is 24.**
  The gate note was right about the geometry and the answer nearly went wrong on it anyway. The
  tempting case for 24 is that it fits the card where 48 does not — `192 = 8 × 24`,
  `120 = 5 × 24` — and it is false, because a card is CENTRED on its coordinate: what would have
  to land on a line is the half-dimension, 96 and 60. Every step on the ladder divides 96; only
  `12` divides 60. **No usable step puts a card's top and bottom edges on lines**, so the note's
  own "which nobody is looking for" stands and the alignment argument is not available to either
  value.

  Chosen on the two things that survive it. A minimum move of an eighth of a card rather than a
  quarter, which is the feel question the note said to settle by dragging. And **`board/layout.ts`'s
  two paddings become whole numbers of cells** — `GROUP_PADDING` two, `SELECTION_PADDING` one,
  both keeping the pixel values they had. At 48 they would be a cell and a half-cell, which is how
  they got into trouble in the first place: step 0 wrote `GROUP_PADDING = GRID_STEP` and
  `SELECTION_PADDING = 24`, one the constant and one a literal, true only while the grid was 48.

- ~~**Whether the starter layouts should be moved onto the grid.**~~ — **done 2026-08-24.** 260
  became **240**, which is `FALLBACK_SPACING`, so a node the board placed and a node somebody
  authored finally land on the same lattice. `checkout.fan-out` is `-360 · -120 · 120 · 360` and
  `ingest.write-path` is `-240 · 0 · 240`; the gap between cards is 48 where it was 68.
- **Whether the workload should be able to live apart after all.** One design under several
  workloads — peak, steady, incident — is a real thing somebody will want, and it is expressible
  in one file only as a list. Nothing scopes it; this note exists so that when it is scoped,
  nobody mistakes the merge for a decision that it should not exist.
