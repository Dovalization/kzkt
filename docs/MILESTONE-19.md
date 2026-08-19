# Milestone 19 — the file format, which is public API

A design becomes a set of files that can live in someone else's repository forever. This
phase writes that format down, builds the serialiser and the parser, and ships the
versioning machinery — before anything reads a repo, because the format is the one
decision in the git-native arc that cannot be taken back.

## Status

**Scoped 2026-08-19.** Not started. First slice of the arc in `docs/GIT-NATIVE.md`.
Depends on nothing unshipped.

## Why this is first, and why it is not a small phase

Every other slice consumes it. The CLI parses it, the CI gate solves what it parsed, the
forge adapters read and write it, PR review diffs it, the conflict assistant merges it.
More to the point: the moment one design file exists in one user's repository, the format
is a compatibility obligation. A field named wrong is a field named wrong for years.

The tempting mistake is to treat this as "serialise the `Design` type to YAML." The
`Design` type is an in-memory shape tuned for a solver and a Zustand store. A file format
is tuned for **git**: for text merge, for review, for a human opening it in an editor at
two in the morning. Those want different things, and where they disagree the file wins.

## What this is not

**Not the CLI.** No `kzkt check`, no exit codes, no annotations — that is the next slice,
and it is the one that needs this to exist.

**Not git, and not a forge.** Nothing reads a repository here. The format is exercised
against the filesystem in tests and against nothing at all in the app.

**Not the demolition.** Postgres, Prisma, realtime and the magic link are all still here
when this closes. Designs still live in the database; this phase adds a second
representation that nothing yet depends on.

**Not a change to the `Design` type.** `design.ts` is untouched. If the format needs a
shape the type cannot express, that is a finding for the gate, not a schema edit taken
mid-phase.

## Settled at scoping, so the gate does not reopen them

### The file is derived from the canonical form's structure, not its key order

`canonicalDesignForm` already answers "are these the same design": recursive key sort,
`layout` excluded, id-bearing arrays sorted, non-finite numbers refused. Two of those four
carry over, one is the whole point, and one must not.

- **`layout` excluded** — carries over, as a separate FILE rather than an omission.
- **Id-bearing arrays sorted** — carries over, and becomes something stronger: sorted
  arrays become **maps keyed by id**.
- **Non-finite numbers refused** — carries over unchanged.
- **Recursive key sort** — **does not carry over.** Alphabetical keys put `carries` above
  `fanout` above `from`, which is unreadable and reviews badly. The file uses **schema
  declaration order**, which is the order a person would write the fields in.

So the two functions stay separate and both stay deterministic: `canonicalJson` for "is
this the same", the serialiser for "what does this look like on disk". Determinism is what
the file needs from canonicalisation; alphabetisation is not.

### Id-keyed maps, because that is what makes git able to merge a design

`nodes` and `edges` are arrays of id-bearing objects in memory and **maps keyed by id** on
disk, with the id not repeated in the value:

```yaml
nodes:
  a3f2b1c8-...:
    component: service.app
    replicas: 3
    params:
      rpsPerReplica: 800
```

This is the single decision that makes plain `git merge` mostly-correct with no custom
driver, and it is only safe because of two invariants that were decided for other reasons:

- **Sparse params (invariant 3)** — two branches touching different params of one node
  produce disjoint diffs. A document with resolved defaults written in would conflict on
  every line of every node anyone touched.
- **Ids are UUIDs** — two branches each adding a node cannot collide on a key, and
  position does not exist to disagree about.

`groups[].children` and `tags` stay ordered arrays of strings. They have no key to sort on,
`canonicalise` already leaves them alone, and their order may mean something.

### Three files, and the layout file is the one that earns its keep

```
infra/checkout/
  checkout.kzkt.yaml            # the semantic design
  checkout.kzkt.layout.yaml     # the sidecar — invariant 5, as a file
  checkout.kzkt.workload.yaml   # the pinned solve input — invariant 4, as a file
```

The layout split is what makes design review viable at all. Dragging a node changes only
the layout file, so the semantic diff on a PR is **pure architecture** — the "diagram
diffs are unreadable noise" problem that kills every diagram-in-git tool is pre-solved by
a decision made for the solve cache. The file is also `linguist-generated` in
`.gitattributes`, so forges collapse it by default.

Invariants 4 and 5 both become _file separation_, which is the strongest form either has
ever had: you can delete a file and see for yourself that the design still simulates.

Glob discovery is `**/*.kzkt.yaml`, which matches designs and not sidecars, because a
sidecar's last-but-one segment is `layout` or `workload` rather than `kzkt`.

### The pure core does not know what YAML is

Two modules, and the seam between them is the one `scripts/build-registry.ts` already
argued for — the parsed document is the honest midpoint between text and typed value.

- **`design/format/document.ts`** — `Design` ↔ `DesignDocument`, both plain JS values.
  Pure, no dependency on `yaml`, testable with no I/O, and the half that gets extracted
  into the Apache-licensed package.
- **`design/format/text.ts`** — `DesignDocument` ↔ YAML text. Thin, owns the `yaml`
  dependency, and is dynamically imported so the ~40KB parser does not ship to every page
  load — the same treatment `import-form.tsx` already gives it.

### The design file pins no registry version

A design is sparse, so it needs the registry to be interpretable — and the reflex is to
have the file pin the registry it was written against. That is the wrong layer.

In CI the version that matters is **the CLI's**, and it is pinned where every other tool
version is pinned: the workflow file. `npx kzkt@1.4.0 check` is reproducible; a design
pinning its own registry would mean designs going stale in place, and every file in the
repo needing an edit to adopt an improved default — which is exactly what invariant 3
exists to avoid.

The file may **record** the version that last wrote it, under `meta`, as provenance for a
human reading a bug report. Nothing reads it, and the gate should confirm that.

### Versioning, and failing by name

`schema: sdc/design@1` already exists on the type and becomes load-bearing. Three rules:

1. **A known older version migrates.** Migrations are a chain of pure functions, shipped
   in the parser, and they never disappear.
2. **An unknown NEWER version fails by name** — "this file is `sdc/design@2`; this build
   understands up to `@1`; upgrade `kzkt`." A mysterious Zod failure on an unrecognised
   field is the failure mode to design out, because the reader will be someone whose
   colleague upgraded first.
3. **A migration is never silent.** Reading a v1 file with a v2 parser reports that it
   migrated, so an app can offer to write it back rather than doing so behind the user.

This closes the `sdc/thing@1` entry in `CLAUDE.md`'s open list, which was dormant for
eighteen phases precisely because nothing had ever stored a file anywhere it could outlive
the build that wrote it.

### Nothing in the format may hold a secret

Files land in repositories that may be public. Text params already never reach the solver
(invariant 10), which means the schema has no field whose PURPOSE is a credential — so the
check is cheap and honest: **a param key that names a secret is refused at parse and at
write**, by name, listing the key. `password`, `secret`, `token`, `apiKey`, `credential`
and friends.

Deliberately a check on KEYS, not a scan of values. A value scanner is a heuristic that
will both miss things and cry wolf, and shipping one would imply a guarantee the format
cannot make. The honest claim is "there is nowhere here that a secret belongs", and the
check enforces exactly that claim and no more.

## The shape

```
src/design/format/
  document.ts     Design <-> DesignDocument. Pure. The extractable half.
  text.ts         DesignDocument <-> YAML text. Owns `yaml`. Dynamically imported.
  migrate.ts      The version chain, and failing by name.
  checks.ts       Secret-shaped keys, non-finite numbers, unknown versions.
  errors.ts       Typed failures — every one names a file and a path.
docs/FORMAT.md    The spec. Public, and outlives this milestone.
tests/format/     Round-trip properties, golden files, migration fixtures.
```

## Steps

### Step 0 — the spec, written down first

`docs/FORMAT.md`: the three files and their names, the id-keyed mapping and why, field
order, the versioning rules, what a consumer may assume and what it may not, and the
compatibility promise. Written BEFORE the code, because a format described by its
implementation is a format nobody else can implement — and the arc's whole premise is
that the CLI and the app become two independent implementations of it.

**Acceptance.** A reader who has never seen the codebase could write a parser from it.
Every rule in "Settled at scoping" above appears there as a rule, not as a rationale.

### Step 1 — `Design` becomes a document

`document.ts`: `toDocument(design)` and `fromDocument(document)`. Id-keyed maps, layout
and workload split out, schema-declaration field order, non-finite numbers refused with
the path that held them.

**Acceptance.** Round-trip is identity over the whole registry corpus and every fixture:
`fromDocument(toDocument(d))` deep-equals `d`. Serialisation is deterministic — the same
design twice is byte-identical. Property tests, not examples.

### Step 2 — the document becomes text

`text.ts`: emit and parse YAML, dynamically imported. Emission is stable — no anchors, no
flow style for anything a human will read, block scalars where a string has newlines.

**Acceptance.** Text round-trip is identity over the corpus. The parser is Zod-gated, so
a malformed file fails with the file, the path and the reason. `pnpm build` shows the
parser is absent from the initial route bundles.

### Step 3 — versioning and migration

`migrate.ts`: the chain, the newer-version refusal, and the migration report. Ships with a
v1 that needs no migration and a **deliberately exercised** fixture proving the machinery
runs — a synthetic `@0` that migrates to `@1`, so the chain is not first tested on the day
it first matters.

**Acceptance.** An unknown newer version fails naming both versions and never reaches Zod.
The `@0` fixture migrates and reports it did. A test asserts that the set of shipped
migrations is contiguous from the oldest supported version.

### Step 4 — the checks, and the corpus

`checks.ts` plus golden files. Every scenario in `registry/scenarios` gets its seed design
written out under `tests/format/golden/`, committed, and compared on every run — so a
change to the format is a visible diff in review rather than a silent re-encoding.

**Acceptance.** Secret-shaped keys are refused on both paths, naming the key. Golden files
are byte-stable across runs and across machines. `pnpm check`, `pnpm test`,
`pnpm test:stories` green.

## Open, to answer at the gate

- **The file names.** `checkout.kzkt.yaml` and its two siblings is the proposal, and it is
  permanent in a way little else here is. The alternative shape — a directory per design
  holding `design.yaml`, `layout.yaml`, `workload.yaml` — reads better in a tree and worse
  in a repo where a design sits beside the manifests it describes.
- **Whether a design keeps its `id` once a path identifies it.** `SchemaFileBase` requires
  one, the database needs one, and in a repo it is redundant with the filename — but it is
  also what makes a design survive being renamed or moved, and what the layout file keys
  against. Leaning keep; the gate should say so out loud.
- **What happens to comments a human wrote in the file.** Someone will hand-edit a design
  and annotate it, then open it in the app, and today's answer is that the comment is
  gone. `yaml`'s CST API can preserve them through a targeted edit, but not through a
  full round trip via `Design`. Either the app writes surgically (expensive, and the same
  machinery the deploy slice's manifest patch-out needs, so possibly worth it once) or the
  format documents that it is not comment-preserving and the app warns before its first
  overwrite.
- **Whether `workload` ships as a file in this phase.** Invariant 4 says it is not part of
  the design, and everything above treats it as a third document — but nothing in the app
  currently persists a workload per design outside the database, so this may be scope that
  belongs with repo-connect instead.
- **Whether `meta` records the writing version at all.** Provenance nobody reads is a field
  that rots. The argument for it is bug reports; the argument against is invariant 3's
  spirit — do not write into a document what you do not need from it.
