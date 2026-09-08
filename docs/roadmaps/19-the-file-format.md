# Phase 19 — the file format, which is public API

A design becomes a set of files that can live in someone else's repository forever. This
phase writes that format down, builds the serialiser and the parser, and ships the
versioning machinery — before anything reads a repo, because the format is the one
decision in the git-native arc that cannot be taken back.

## Status

**Scoped 2026-08-19. Built 2026-08-19/20 — all five steps done. Gate closed 2026-08-25.** First slice
of the arc in `docs/evidence/git-native.md`. Depended on nothing unshipped.

`docs/reference/FORMAT.md` is the spec. `packages/kzkt/src/design/format/` holds `document.ts`,
`text.ts`, `positions.ts`, `migrate.ts`, `checks.ts`, `errors.ts` and `discover.ts`;
`Design` has lost its `id`; the golden corpus is `tests/format/golden/`.

**Both gate questions are answered below.** Note what has happened to the format since: the
app has read and written it daily since Phase 30, and **Phase 31.5 revised it** — three
files became one and `sdc/design@1` became `@2`, which also collapsed one of §12's six
flagged decisions (sidecars versioning independently) into moot. Read `docs/roadmaps/31.5-one-file.md`
alongside this one; where they disagree about the format, that one is later.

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

**Not a redesign of the `Design` type — with one amendment, decided at scoping.** The type
keeps its shape, except that `Design` stops carrying an `id`; see below. That was scoped as
a non-goal and then argued out of it deliberately, which is the only way a non-goal should
ever move. Anything ELSE the format wants from the type is a finding for the gate, not a
schema edit taken mid-phase.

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
  deployment.yaml               # the manifests this design is about
  service.yaml
  kzkt/
    design.yaml                 # the semantic design
    layout.yaml                 # the sidecar — invariant 5, as a file
    workload.yaml               # the pinned solve input — invariant 4, as a file
```

**A design is a DIRECTORY**, holding three fixed names. The three read as one unit, moving
a design is moving one folder, and the names inside carry no stem to keep in sync with the
folder they sit in. `kzkt/` is what the app creates; nothing requires that name.

The layout split is what makes design review viable at all. Dragging a node changes only
the layout file, so the semantic diff on a PR is **pure architecture** — the "diagram
diffs are unreadable noise" problem that kills every diagram-in-git tool is pre-solved by
a decision made for the solve cache. The file is also `linguist-generated` in
`.gitattributes`, so forges collapse it by default.

Invariants 4 and 5 both become _file separation_, which is the strongest form either has
ever had: you can delete a file and see for yourself that the design still simulates.

**Discovery is content-based, not name-based**: glob `**/design.yaml`, parse each, and
keep the ones whose `schema` is `sdc/design@N`. `design.yaml` is a generic enough name to
collide with something else's, and the schema line is the only thing that can actually
answer whether a file is one of ours. The cost is parsing candidates to reject them, which
is nothing at repo scale and buys a rule with no exceptions.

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

0. **The schema bumps for EVERY addition, and unknown keys are dropped.** What you parse
   is all that exists — no hidden payload riding through a round trip, and no older build
   silently eating a field it did not understand. Migrations are therefore routine and
   mostly trivial rather than rare and dramatic.
1. **A known older version migrates.** Migrations are a chain of pure functions, shipped
   in the parser, and they never disappear.
2. **An unknown NEWER version fails by name** — "this file is `sdc/design@2`; this build
   understands up to `@1`; upgrade `kzkt`." A mysterious Zod failure on an unrecognised
   field is the failure mode to design out, because the reader will be someone whose
   colleague upgraded first.
3. **A migration is never silent.** Reading a v1 file with a v2 parser reports that it
   migrated, so an app can offer to write it back rather than doing so behind the user.

### A document declares the LOWEST version that can read it

Rule 0 above has an obvious and bad consequence, and it is worth writing down how it is
avoided. If the version were a property of the WRITER, then the hosted app — always latest
— would stamp `sdc/design@3` into a repo whose CI is pinned to `kzkt@1`, and our release
would become their outage, on a file our own app produced.

So it is a property of the CONTENT. The schema still bumps for every addition; a
**document** declares the lowest version able to express what it actually contains. Adding
a field at `@3` does not touch a design that does not use it — that design still says
`@1`, and a pinned `kzkt@1` reads it correctly, forever. A build refuses exactly the
documents that genuinely use something it cannot understand, which is the honest failure
rather than an annoying one.

Two consequences to carry. Every field added to the schema records which version
introduced it, and that table is load-bearing — a field whose introducing version is wrong
produces documents older builds cannot read or, worse, ones they read wrongly. And a
design's declared version can go **down** when someone removes the last use of a newer
feature, which reads oddly in a diff and is correct.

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

### The workload ships as the third file

`solve()` takes a `WorkloadSpec`, so a design in a repo that does not carry one is a design
nothing can check. The alternatives were both worse: refusing to check such designs makes
Phase 23's gate unusable until repo-connect lands, and defaulting to an
invented workload grades everyone's architecture against a number they did not choose —
which is the exact species of fiction the positioning exists to refuse.

So invariant 4 becomes file separation. The workload is not part of the design, and now you
can prove it by deleting the file.

### The format is not comment-preserving in v1, and says so out loud

Someone will hand-edit a design, annotate it, and lose the annotation the next time the app
writes that file. The format documents this plainly, and the app **warns before the first
time it overwrites a file it did not write**.

Preserving them means surgical writes — diffing against the parsed document and patching it
through `yaml`'s CST rather than emitting fresh text — which is a large machine, and it
makes the round-trip property much harder to even state: "identity" becomes "identity modulo
the formatting we chose to keep". Phase 19 is the phase everything else waits on, and this
is the fastest way to make it the phase that never lands.

The machinery is not lost work waiting to happen, either. The deploy slice's manifest
patch-out needs surgical writes for **foreign** files — Kubernetes YAML nobody's tool wrote
— which is a genuinely different code path from round-tripping our own. Build it once,
there, against the case that actually requires it.

The consequence to carry forward: **inline `# kzkt-disable` suppression is foreclosed for
v1**, because a suppression the app silently deletes on its next write is worse than no
suppression at all. Phase 23's config file is therefore the only suppression channel, not
merely the preferred one.

### The parser retains source positions, before anything reads them

A line and column per value, carried alongside the parsed document.

Nothing in this phase consumes them, which is the whole reason to decide it here. Phase 23
wants annotations that point at `kzkt/design.yaml:47` rather than at the file, and that is
most of the difference between a gate a team leaves on and one they mute. Retaining
positions is cheap while the parser is being written against `yaml`'s Document API and
expensive once the parse path has consumers — and reopening the module every other module
imports, under a later phase's schedule pressure, is how a wide-blast-radius change gets
made badly.

An unused field is the classic thing that rots, so it is held to the same bar as everything
else: the position map is asserted in Phase 19's own tests, against known offsets in a
fixture, rather than waiting for a consumer to discover it drifted.

### A design has no `id`; its path is its identity

The reflex is that a document should name itself. Checking the code says otherwise: there
are already TWO ids, and the one in the document is vestigial. Every route, link, history
entry, collaborator row and permission check keys on the **Postgres row id**; the document's
own `id` is written by `createSeedDesign` and read essentially nowhere. `DesignSummary.id`,
which looks like a counter-example in the design list, is the row id.

The row id disappears with Postgres. So keeping the document field would mean **promoting a
dead field to load-bearing**, and inheriting a failure mode with it: copy a design directory
and you have two files claiming to be one design, which nothing would notice, so the CLI
would owe everyone a duplicate-id check. Two identities that can disagree, and no rule for
which wins.

Path-as-identity has one identity and no such check. A copy is two designs, which is what a
copy is. `git mv` means the design moved, and git's own rename detection carries the history
— the mechanism this whole arc already leans on. Sidecars live in the directory and move
with it. Share links do not need it, because `ShareBundle` embeds the entire document.

`SchemaFileBase` keeps requiring `id` for the registry documents, where ids are genuinely
referenced — `component: cache.redis`, `supersededBy`, `scenarioId`. `Design` stops
inheriting that requirement rather than the base changing under the documents that need it.

### `meta` records a writing version only when it migrated

Nothing on an ordinary write. When the parser migrates a document forward, it records that
it did and from what.

Stamping every write was rejected for a reason the layout split already established:
upgrading KZKT would dirty every design file in the repo with a diff carrying no semantic
content, which is precisely the review noise this format is designed to avoid. Recording
nothing at all was the other candidate, and it loses the one case where the provenance is
genuinely read — "why does this file look different from the one beside it".

### A migrated document loses its positions, and says so

A migration rewrites values; the positions describe the file as it was. Rather than carry
them approximately, they are **dropped**, and a report about a migrated file annotates at
file level with one note: this design is an older format, run `kzkt fmt` to bring it
current and get line-accurate findings.

A line number that is sometimes wrong is worse than none, because a reader who follows one
to the wrong field stops trusting all of them and has no way to tell which kind they are
looking at. This turns the degraded case into a prompt for the fix that resolves it, and
it keeps `check` strictly read-only — which is what a gate should be.

### The app marks files it did not write, and asks once before overwriting

A design the app knows it did not author carries a visible mark for as long as that is
true; the first write asks, and then stops asking.

A once-per-session confirmation was rejected: one yes would authorise destroying comments
in files the user has not opened yet, which is blanket consent for unrelated damage and
the pattern every other destructive guard in this app deliberately avoids. The standing
mark is the part that matters — a dialog is a thing people dismiss, and the second person
to open the design needs the same signal the first one got.

## The modules, and what each one owns

```
src/design/format/
  document.ts     Design <-> DesignDocument. Pure. The extractable half.
  text.ts         DesignDocument <-> YAML text. Owns `yaml`. Dynamically imported.
  positions.ts    The source position map, alongside the parse.
  discover.ts     Find designs: glob **/design.yaml, keep what the schema line claims.
                  NOT BUILT — see the gate. `node:*` is fenced out of this context.
  migrate.ts      The version chain, and failing by name.
  checks.ts       Secret-shaped keys, non-finite numbers, unknown versions.
  errors.ts       Typed failures — every one names a file and a path.
docs/reference/FORMAT.md    The spec. Public, and outlives this milestone.
tests/format/     Round-trip properties, golden files, migration fixtures.
```

## Steps

### Step 0 — the spec, written down first

`docs/reference/FORMAT.md`: the three files and their names, the id-keyed mapping and why, field
order, the versioning rules, what a consumer may assume and what it may not, and the
compatibility promise. Written BEFORE the code, because a format described by its
implementation is a format nobody else can implement — and the arc's whole premise is
that the CLI and the app become two independent implementations of it.

**Acceptance.** A reader who has never seen the codebase could write a parser from it.
Every rule in "Settled at scoping" above appears there as a rule, not as a rationale.

### Step 1 — `Design` becomes a document

`document.ts`: `toDocument(design)` and `fromDocument(document)`. Id-keyed maps, layout
and workload split out, schema-declaration field order, non-finite numbers refused with
the path that held them. `Design` stops carrying an `id` here, which is the one amendment
to the type this phase makes.

**Acceptance.** Round-trip is identity over the whole registry corpus and every fixture:
`fromDocument(toDocument(d))` deep-equals `d`. Serialisation is deterministic — the same
design twice is byte-identical. Property tests, not examples.

**Done 2026-08-19, with one correction to that criterion.** Deep equality is not available
and asking for it was a small mistake in the scoping: `nodes` is an ARRAY in memory and a
MAP on disk, so the order a caller happened to build the array in is exactly what a
key-sorted mapping cannot carry. What is asserted instead is equality of
`canonicalDesignForm`, which is where this project already says the order of an id-bearing
array is not semantic — the same decision, reused rather than restated. It is stronger in
one direction: a shuffled design produces a byte-identical document, which a deep-equal
over an already-sorted fixture would not have caught. Deep equality DOES hold one level
up, and is asserted there: **the document is a fixed point**, so write → read → write is
byte-stable, which is the property files actually need.

`layout` is compared separately, since the canonical form excludes it. The workload gets
the same treatment for the same reason — `segments` is an id-bearing array too.

### Step 2 — the document becomes text

`text.ts`: emit and parse YAML, dynamically imported. Emission is stable — no anchors, no
flow style for anything a human will read, block scalars where a string has newlines.

**Acceptance.** Text round-trip is identity over the corpus. The parser is Zod-gated, so
a malformed file fails with the file, the path and the reason. Positions are asserted
against known offsets in a fixture — nothing consumes them yet, so nothing else would
notice them drifting. `pnpm build` shows the parser is absent from the initial route
bundles.

**Done 2026-08-19.** All four hold. Three things the work decided that the scoping had
not, and one thing to carry to step 3.

**Emission is pinned harder than "no flow style".** The scoping said stable; what stable
has to mean is that TWO libraries agree, since the arc's premise is that the CLI and the
app implement one format. `yaml` writes the string `yes` unquoted — correct under YAML
1.2's core schema, and read as `true` by the YAML 1.1 readers that are most of them
outside JavaScript. So the quoting rule is ours (`docs/reference/FORMAT.md` §4.7) and enforced per
scalar, rather than inherited from whatever the library thinks is necessary. A block
scalar is likewise only reachable when no line needs whitespace it cannot keep: a trailing
space inside one survives the round trip and breaks §4.1, so it falls through to quoting.

**`-0` normalises here, not in `document.ts`.** In memory `-0 === 0` and `JSON.stringify`
writes both as `0`, so the distinction is unobservable until something emits text — and
`yaml` does emit `-0`.

**The non-finite refusal runs before Zod, and it is the same function the writer uses.**
YAML spells `.inf` and `.nan`, so a file can carry one — and Zod refuses it with "expected
number, received number", which is true and useless. Running `refuseNonFiniteNumbers` on
the parsed value first makes §4.5's "at parse and at write" one mechanism rather than two
that can disagree.

**The bundle claim is real rather than vacuous, but only by inheritance.** The chunk
holding the parser is 106KB and appears in ZERO page manifests — it is reached through
`import-form.tsx`'s dynamic `import()` and nothing else. `text.ts` is not imported by
anything yet, so it adds nothing either way; what the build confirms today is that the
mechanism works and nothing regressed. The claim becomes load-bearing when a route reads
a design from a repository, and the thing that keeps it true is that `yaml` stops at
`text.ts`. That is stated in the module and NOT enforced by the fence: `no-restricted-imports`
replaces rather than merges, so fencing `yaml` out of `document.ts` alone would silently
drop the pure-side fence from that file. Phase 22 enforces it by actually extracting.

**For step 3:** a parse failure reports the FIRST Zod issue with a count of the rest, and
`FormatError` carries one path. That is right for a thrown error and wrong for a CI gate,
which wants every problem at once. The type that carries them belongs with the reporter
that needs it (`docs/roadmaps/23-kzkt-check.md`), not invented here against no caller.

### Step 3 — versioning and migration

`migrate.ts`: the chain, the newer-version refusal, and the migration report. Ships with a
v1 that needs no migration and a **deliberately exercised** fixture proving the machinery
runs — a synthetic `@0` that migrates to `@1`, so the chain is not first tested on the day
it first matters.

**Acceptance.** An unknown newer version fails naming both versions and never reaches Zod.
The `@0` fixture migrates and reports it did. A test asserts that the set of shipped
migrations is contiguous from the oldest supported version.

**Done 2026-08-19.** All three hold. Four things worth carrying forward.

**The chain is a VALUE, which is what makes it exercisable.** `migrateToLatest` takes the
versioned schema as an argument rather than reading a module-level table, so the synthetic
`@0` runs the production code path instead of a rehearsal of it. That is also why
`parseVersionedText` is exported beside the three named wrappers: every shipped schema is
at `@1` with an empty chain, so §8.4's dropped position map is unreachable through them,
and a rule nothing can reach is a rule nothing has checked. The first version of that test
asserted the position/`migratedFrom` correlation on a document that had NOT been migrated,
which passes whatever the parser does — a vacuous test, caught by asking what it would
take to make it fail.

**The order in the parser is load-bearing and now stated where it is.** Syntax, then the
non-finite walk, then the version, then Zod. The version has to precede Zod (rule 2); the
walk has to precede the version, so the path it names is a path into the file the reader is
looking at rather than into whatever a migration turned it into.

**Three refusals the scoping did not ask for, all of them files that are not ours.** A
missing `schema` line, a line that is not an identifier, and — the one that will actually
happen — a `workload.yaml` copied over a `design.yaml`, which is a KZKT document of the
wrong kind. Discovery (§2) cannot prevent that, since it keys on the schema line of
`design.yaml` and the sidecars are found by position.

**§8.2's machinery is deliberately absent, and this is the decision rather than an
oversight.** A document declares the LOWEST version that can read it, which needs a table
of which version introduced each field. At `@1` that table has no rows: every field is
`@1`, so every document is `@1`, and `toDesignDocument`'s literal `sdc/design@1` is already
what the rule requires. Building the table now means designing its shape — a field path? a
predicate? — against zero evidence, and the day it stops being trivial is a day already
spent editing the schema, the writer and the chain together, so it is in-context work
rather than a retrofit. This is not the `@0` case: the chain is machinery whose ABSENCE
bites, where this is a computation that is correct as a constant until there is something
to compute.

### Step 4 — the checks, and the corpus

`checks.ts` plus golden files. Every scenario in `registry/scenarios` gets its seed design
written out under `tests/format/golden/`, committed, and compared on every run — so a
change to the format is a visible diff in review rather than a silent re-encoding.

**Acceptance.** Secret-shaped keys are refused on both paths, naming the key. Golden files
are byte-stable across runs and across machines. `pnpm check`, `pnpm test`,
`pnpm test:stories` green.

**Done 2026-08-20.** All three hold, and the interesting half of this step was the word
list.

**The secret check needed two tiers, and the corpus is why.** `docs/reference/FORMAT.md` shipped a
single substring list containing `token` and — implicitly, through `apikey` — the shape of
`key`. Implementing it against the registry found `keySkew`, a real param on `cache.redis`,
and the obvious near-miss beside it: `tokenBucketSize` is what a rate limiter would declare,
`authorizationTimeoutMs` is what a payments design would. All three are refused by a
substring match and none of them is a credential. **A refusal blocks a save**, so a false
positive here is not a warning anybody can dismiss — it is a design that cannot be stored,
which is the failure invariant 6 exists to prevent. So the list is now "contains" for the
words that are never innocent as a part and "equals" for the four that are ordinary as a
part and suspicious alone. `refuses no param the corpus declares` is the regression test,
and it fails if a word is added that breaks a shipped component.

`auth0` went from the list. It was arbitrary — a company name that reached a spec because
it looked like it belonged near `auth`.

**The refusals moved to `checks.ts`, which is what the phase's own shape said.**
`refuseNonFiniteNumbers` had been living in `document.ts` since step 1. Both take plain
structures rather than the document types, so `document.ts` and `text.ts` reach them with
no cycle.

**The golden corpus is a directory per design**, matching §1's own claim that a design is a
directory — and `feed.read-path` has no `layout.yaml`, which is that claim proved against
the corpus rather than asserted. Generation and comparison are the same code, behind
`UPDATE_GOLDEN=1`: a separate script would be a second implementation of the thing under
test. `maximal/` is the file that earns the most, being the only one stating every optional
field.

## Open, to answer at the gate

### ~~A profile's segment override can name nothing to override~~ — answered 2026-08-25

**`id` is required on a profile's segment override, and the refusal is gone.** The schema
was the wrong shape, not the format: an override naming no segment is meaningless in
memory as well as on disk, so the type should turn it away rather than the writer. It is
`TrafficSegment.partial().required({ id: true })` now.

Three things went with it, all of them unreachable the moment the type said so: the throw
in `document.ts`'s `profileValue`, its `FormatError` import, and the skip in `check.ts`'s
`withProfile` that dropped an id-less override rather than guessing. The test that pinned
the refusal now pins the schema instead, at `profiles.0.segments.0.id`.

Safe to take late because nothing authors one: no UI writes profiles, no code constructs an
override, and a file cannot express the problem — the id is the KEY under
`workload.profiles`, and `workloadFrom` reads it straight back off that key. The only way
to build one was by hand, in memory, which is exactly what the type now prevents.

The question as it stood:

_(Raised by step 1, 2026-08-19 — the first entry here, and the kind this section is for:
the code raised it.)_

`WorkloadSpec` types `profiles[].segments` as `TrafficSegment.partial()`, which makes `id`
optional. An override with no `id` names no segment, so there is no key to file it under
and no way to apply it either — it is meaningless in memory as well as on disk, which
suggests the schema is wrong rather than the format.

`toWorkloadDocument` refuses it, naming the profile and the index. That is the honest
behaviour for a writer and it leaves the schema alone, per this milestone's own rule that
anything the format wants from the type is a finding rather than an edit taken mid-phase.
The gate decides whether `id` becomes required on a profile's segment override, at which
point the refusal becomes unreachable and goes.

### ~~`discover.ts` is in this phase's shape and in none of its steps~~ — settled in practice

**The first of the three options won, by being built.** `discover.ts` lives in the format
context as the pure half — given a listing of paths and their contents, which are designs —
and it has callers now rather than none: the CLI walks a tree with it (Phase 23) and
`read-design.ts` reads a repository with it (Phase 30), eight import sites in total.

Recorded rather than decided: nobody chose at a gate, the phases that needed it simply used
it where it was. Written down here 2026-08-25 so the shape stops looking unresolved.

The question as it stood:

_(Raised while closing step 4, 2026-08-20.)_

"The shape" above lists `discover.ts` — glob `**/design.yaml`, keep what the schema line
claims. No step asks for it and no acceptance criterion mentions it, so it was never
sequenced. It is also **not buildable where the shape puts it**: `src/design/**` is fenced
against `node:*`, so nothing in this context can walk a directory, and a forge adapter reads
a tree over HTTP rather than off a disk anyway.

What survives is the half that is genuinely ours: given a listing of paths and their
contents, decide which are designs and pair each with its sidecars. That is pure, it is
`docs/reference/FORMAT.md` §2, and it has no caller until Phase 23 walks a working tree or Phase 30
reads a repository.

Three ways to settle it, and the gate should pick one rather than leaving the module in a
shape it can never take: build the pure half here against no caller; move §2's
implementation to whichever of 23 or 30 lands first; or delete the module from the shape and
let §2 stay a rule that two implementations follow. The spec is written either way, which is
the part that had to happen in this phase.

Nothing else, deliberately — and that is worth a sentence rather than an empty heading.

This phase was scoped with five questions filed for the gate, four of which were inputs to
step 0 rather than things you learn by building; they were settled at scoping. A second
pass settled the four that replaced them. What remains open about the format is genuinely
downstream: how a rule's subject resolves to a line lives with the reporter that needs it
(`docs/roadmaps/23-kzkt-check.md`), and whether the registry corpus ships beside the engine lives
with the move (`docs/roadmaps/22-the-engine-moves-into-a-package.md`).

If this phase produces a question, it will be one the code raised, and it belongs here
when it does. A gate section that has to invent something to hold is worse than one that
says the questions were answered.

## Postscript — why the gate emptied

Both rounds hit the same failure and it is worth naming, because the next milestone will
be scoped by someone who can make it again. **"Open, to answer at the gate" is for
questions whose answer is produced by doing the work.** File naming, file count, comment
policy and document identity are not those — they are decisions the work is downstream of,
and filing them for the gate meant step 0 could not have been started.

The tell is simple: if step 0 cannot begin until the question is answered, it was never a
gate question.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 19 — the file format, which is public API

**Built 2026-08-19/20, at the gate.** Full breakdown in `docs/roadmaps/19-the-file-format.md`; the format
itself is `docs/reference/FORMAT.md`, which outlives the milestone and is the thing to read before
changing what a file says.

A design becomes three files in a directory — `design.yaml`, `layout.yaml`, `workload.yaml` —
with id-bearing arrays written as **maps keyed by id**, which is the one decision that lets
plain `git merge` be mostly-correct with no custom driver. It is only safe because of two
things decided for other reasons: sparse params (invariant 3) make two branches touching one
node produce disjoint diffs, and ids are UUIDs so two branches adding a node cannot collide.
Invariants 4 and 5 become file separation, which is the strongest form either has had — you
can delete a file and watch the design still simulate.

`Design` lost its `id`, the one amendment to the type. It was already dead: every route, link,
history entry and permission check keys on the Postgres row id. Keeping it would have promoted
a dead field to load-bearing and brought a failure mode with it — copy a design directory and
two documents claim to be one design.

Three things the work decided that the scoping had not. **Emission is pinned harder than
"stable"**, because stable has to mean two libraries agree: `yaml` writes the string `yes`
unquoted, which a YAML 1.1 reader — most of them outside JavaScript — reads as `true`. **Key
order is code-unit, not `localeCompare`**, which is locale-sensitive and so cannot be a file
rule. And **the secret-key check needed two tiers**: a substring match on `key` refuses
`keySkew`, a real param on a shipped component, and a refusal blocks a save.

Six decisions the spec took beyond the milestone are listed in `docs/reference/FORMAT.md` §12. Two
questions are open at the gate — a profile's segment override that names nothing, and where
`discover.ts` belongs, since `src/design/**` is fenced against `node:*` and cannot walk a
directory at all.
