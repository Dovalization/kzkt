# Milestone 31.5 — one file, and a design that is one

Three files become one, layout coordinates stop being noise, and a design stops being a
directory. A format change made now because the format has no users yet and will not stay that
way.

## Status

**Scoped 2026-08-21.** Not started. Inserted before Phase 32, because 32's working tree is
written against whatever the format says and writing it twice is the avoidable version.

## Why now, specifically

`docs/FORMAT.md` is public API and the arc treats it as such — "files in user repos live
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

Grid snapping is a different question, about the board rather than the format, and is not this.

### A design is a file, not a directory

With no sidecars there is nothing for a directory to hold together.

```
before   systems/checkout/design.yaml   + layout.yaml + workload.yaml
after    systems/checkout.design.yaml
```

`docs/FORMAT.md` §3 says a design's identity is its path; that survives, as **the file path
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

### Step 0 — the document

One schema, `layout` last in key order, coordinates rounded at the format boundary. `Design` and
`WorkloadSpec` are untouched — this is `document.ts` and `text.ts` only.

**Acceptance.** A design round-trips: model → text → model, unchanged. Layout emits integers
from float input, and a sub-unit drag produces byte-identical output — asserted, because that is
the property the whole decision rests on.

### Step 1 — the migration

`@1 → @2` through the chain that has never carried one, and the registry corpus migrated by it.

**Acceptance.** A `@1` file parses, migrates and reports `migratedFrom: 1`, which is the first
time `provenance.ts` sees a real value rather than a synthetic one. The corpus is `@2` and
`tests/registry-corpus.test.ts` still guards it.

### Step 2 — a design is a file

Discovery, identity, and the path arithmetic that assumed a directory.

**Acceptance.** `designPathFor("Checkout write path")` is `checkout-write-path.design.yaml`, and
a repository holding both shapes finds only the new one — an old three-file design is not half
discovered.

### Step 3 — collapse what is now redundant

`writeCommit`'s file set, the bootstrap ordering rule, `read-design`/`write-design`, and the
tests that pin behaviour that no longer exists.

**Acceptance.** The deletions are deletions, not adaptations. Anything that survives with its
shape intact should be asked why.

## Done when

- A design is one file, and one file is a design.
- Layout is integers, and a trivial drag changes nothing.
- `@1` migrates to `@2` through the real chain, on the real corpus.
- Invariants 4 and 5 hold exactly as before, in the model, where they were always about.
- `writeCommit` takes files because commits do, not because a design needs three.

## Open, to answer at the gate

- **Whether `.design.yaml` survives contact with a real repository.** It is a double extension,
  which some editors and some tooling handle worse than a single one. Worth checking against a
  YAML language server and a schema mapping before it is in anybody's repository.
- **Whether integers are enough quantisation.** A one-pixel nudge still produces a diff, which is
  correct in principle and may be noise in practice if the board's drag is jittery. Measure on a
  real design before reaching for a grid step, since a grid step is a visible product decision
  and rounding is not.
- **Whether the workload should be able to live apart after all.** One design under several
  workloads — peak, steady, incident — is a real thing somebody will want, and it is expressible
  in one file only as a list. Nothing scopes it; this note exists so that when it is scoped,
  nobody mistakes the merge for a decision that it should not exist.
