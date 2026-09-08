# Phase 22 — the engine moves into a package of its own

The four pure contexts and the shared vocabulary relocate to `packages/kzkt/`. Nothing
changes behaviour. The point is that after this, "everything under `packages/kzkt/` is
Apache-2.0" is a sentence anyone can verify by looking, rather than a path manifest they
have to be told to trust.

## Status

**Scoped 2026-08-19; amended and shipped 2026-08-20.** Fourth slice of the arc in
`docs/evidence/git-native.md`. Depended on Phase 19, because moving `design/format/` after it exists
is one move and moving it before would be two.

**The scoping's boundary was wrong in three places and the amendment is below.** Three
questions were also filed for the gate that are inputs to step 0 rather than things the
work teaches — the failure `docs/roadmaps/19-the-file-format.md`'s postscript names. They are answered
here.

## Why this is a phase and not a step

It was scoped as part of the CLI phase, where the package would have been BUILT from
`src/` and the boundary proven by a test over the bundle. That works, and it was the
recommendation. It was overruled at scoping for a reason that survives the argument:
**the licence boundary is a legal question, and a legal question deserves a structural
answer rather than a tested one.** A directory anyone can point at beats a manifest
listing six globs, even though the manifest is enforceable and the directory is not.

Separating it also makes both diffs reviewable. A move touching every import in the app
— plus tsconfig paths, vitest projects, Storybook stubs and the ESLint fences — is
exactly the kind of change that must be readable as _one_ thing: files moved, behaviour
identical. Landing it inside a phase that also ships a CLI, a licence split and a publish
would make both halves harder to review and the failure harder to attribute.

The honest cost, on the record: **this phase delivers nothing a user can see**, and it
delays the wedge by however long it takes.

## What moves, and what does not

The boundary is not a new judgement. It is the ESLint fence, which has been enforcing
this exact shape for three phases without anyone calling it a package boundary — and it
was verified rather than recalled: `simulation`, `registry`, `design` and `scenario`
import from each other and from `shared`, and from nothing else. The impure files inside
them are true leaves; nothing pure imports them.

**Moves** — `simulation`, `registry`, `scenario` minus `storage/`, `design` minus
`storage/`, `shared/lib/primitives.ts`, and the `registry/` YAML corpus.

**Stays** — `app`, `components`, `render`, `board`, `shared/infra`, the rest of
`shared/lib`, `shared/utils`, and both `storage/` folders.

`board/` is the one that looks like it should move and does not. It is pure and fenced,
but it is canvas geometry — projection, picking, layout — and nothing in the package
imports it. A CLI has no camera.

### Amendment 1 — purity is not the licence boundary

The scoping said "`shared/lib`, `shared/utils`" move, resting on the ESLint fence: those
folders are pure, and the fence has been enforcing that for three phases. **The fence
proves purity, and purity is not the question.** A package is defined by what its contents
serve, and the check that settles it is who imports them.

Of the seven modules, exactly one has a consumer inside a moving context: `primitives.ts`,
imported by all four. `colours.ts`, `component-icons.ts`, `format.ts` and `initials.ts` are
imported only by `components`, `render`, `board` and the stories; `cn.ts` is `clsx` and
`tailwind-merge` for React class names; `result.ts` is the Server Action shape. An engine
has no class names and no Server Actions.

So `primitives.ts` moves alone, to `packages/kzkt/src/primitives.ts` — a single file at the
package root, which is what CLAUDE.md already calls it: "the shared kernel: the vocabulary
every context is built from. Four things and no more."

This also answers the gate question about `shared/` splitting. It does not split. Six of
its seven files stay exactly where they are, and the app's `shared/` keeps its meaning.

### Amendment 2 — `storage/` cannot move, and step 1 already said so

The scoping moved the impure leaves with their contexts, on the reasoning that a file being
in the directory and not being in the `exports` map are different facts. That holds for
`design/store.ts` and `simulation/cache.ts`, and **it does not hold for `storage/`**.

`design/storage/` and `scenario/storage/` import `@prisma/client` and
`@/shared/infra/prisma`, which stays in the app. Moving them puts an app import inside the
package — which is exactly what **this milestone's own step 1 requires to fail the build**.
The two halves of the scoping contradict each other, and the acceptance criterion is the
half that is right: an Apache-licensed engine that depends on the app's Prisma singleton is
not a package, it is a subdirectory.

They are rehomed to `src/storage/design/` and `src/storage/scenario/` rather than left
behind under a name the package now owns.

`store.ts` and `cache.ts` do move. `zustand/vanilla` is a dependency the engine can carry,
`reconcile.ts` genuinely depends on `store.ts`, and a memo table is not app infrastructure.

### Amendment 3 — the registry corpus moves, which is what its own worry asked for

The gate asked whether the YAML corpus should move, worrying that "a package whose rules
nobody can read is the thing the open-source decision was made to avoid."

That worry argues for moving it IN. The licence split gives Apache-2.0 to "the engine, CLI,
schema and registry", and step 2's acceptance is that the licence of any file follows from
its directory. A corpus at the repo root is AGPL by that rule, which contradicts the arc.
`registry/` becomes `packages/kzkt/registry/`, and `scripts/build-registry.ts` reads and
writes there.

### Amendment 4 — two entries in "Stays" no longer exist

`realtime` went in Phase 20, as that phase predicted. `shared/ui` was never a directory.

### The package is `packages/kzkt/`, and refers to itself by name

The gate asked what it is called on disk, noting that `packages/kzkt/` reads oddly inside a
repo also called kzkt. It stays, because the alternative costs more than the oddity: a
directory matching the npm name is what every tool assumes, and **the package refers to
itself by name too**, so `kzkt/simulation/workload` is one spelling that works inside the
package and outside it. A second internal alias would be a second spelling for one import.

## Settled at scoping

### The fence moves with the code, and gets simpler

Today `eslint.config.ts` marks the impure side by exclusion, deliberately, so a new file
is fenced by default. After the move, a package boundary does most of that work: the
package cannot import from the app because the app is not a dependency of it. The fence
stays for the impure leaves INSIDE the package, which a directory boundary cannot express.

### The impure leaves move with their contexts

`design/store.ts`, `design/storage/`, `simulation/cache.ts` and `scenario/storage/` sit
inside contexts that are moving, and they are not part of the published surface. They move
too, and the package's `exports` map simply does not name them — a file being in the
directory and not being part of the API are different facts, and the exports map is where
the second one belongs.

`scenario/storage/` may not survive at all: attempts become session-only in the demolition
slices. This phase moves what exists rather than anticipating that.

### One package, published later

`packages/kzkt/` exists after this phase and is published in the next one. Creating the
directory, the `package.json` and the licence is this phase's work; claiming the npm name
and shipping a `bin` is Phase 23's.

## Steps

### Step 0 — the move

Relocate the six directories. Update tsconfig paths, vitest projects, the Storybook stubs,
`scripts/build-registry.ts`'s output path, and every import in the app.

**Acceptance.** `pnpm check`, `pnpm test`, `pnpm test:db` and `pnpm test:stories` all green
with **zero** behavioural diff. Reviewed as one commit whose message is "files moved".

### Step 1 — the package manifest and the fences

`packages/kzkt/package.json` with its `exports` map, the workspace wiring, and the ESLint
fence relocated to guard the impure leaves inside the package.

**Acceptance.** The app imports the package by name, not by relative path. A deliberate
violation — an app import added inside the package — fails the build, checked the same day
the fence moves, per the convention that a glob matching nothing enforces nothing.

### Step 2 — the licence

`packages/kzkt/LICENSE` (Apache-2.0), the root `LICENSE` (AGPL-3.0), and the README
section explaining which is which and why.

**Acceptance.** Someone can determine the licence of any file by which directory it is in.
No path manifest anywhere.

## Open, to answer at the gate

- **Whether `shared/` should split rather than move whole.** `shared/lib` and
  `shared/utils` move; `shared/infra` and `shared/ui` stay. That leaves one name meaning
  two things in two places, and either the halves get distinct names or the app keeps a
  `shared/` that is mostly gone.
- **Whether the registry YAML corpus moves too.** `registry/` at the repo root is the
  contributor-facing corpus and the build input. It is data rather than code, and the
  package needs its compiled output rather than its source — but a package whose rules
  nobody can read is the thing the open-source decision was made to avoid.
- **What the package is called on disk.** `packages/kzkt/` matches the npm name and reads
  oddly inside a repo also called kzkt.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 22 — the engine moves into a package of its own

**Shipped 2026-08-20.** Full breakdown in `docs/roadmaps/22-the-engine-moves-into-a-package.md`.

`simulation`, `registry`, `scenario`, `design` and the registry corpus relocate to
`packages/kzkt/`, which carries Apache-2.0 while the root carries AGPL-3.0. After this,
"which licence covers this file" is answered by which directory it is in — no manifest, no
build step to consult. 560 imports across 184 files, and the test counts are identical
either side: 1312, 194, 74.

**The scoping's boundary was wrong, and the mistake is worth keeping.** It said `shared/lib`
and `shared/utils` move, resting on the ESLint fence — those folders are pure, and the fence
has enforced that for three phases. **The fence proves purity, and purity is not the
question.** Of seven modules, exactly one has a consumer inside a moving context:
`primitives.ts`. `cn.ts` is `clsx` for React class names; `result.ts` is the Server Action
shape; `colours`, `format`, `initials` and `component-icons` are read only by the frame. An
engine has no class names.

**`storage/` could not move, and the milestone already said so in its own step 1.** Those
folders import `@prisma/client` and the app's Prisma singleton, and step 1's acceptance is
that an app import inside the package fails the build. The two halves of the scoping
contradicted each other; the acceptance criterion is the half that was right. They are
`src/storage/design/` and `src/storage/scenario/` now.

Three questions were filed for the gate and all three were inputs to step 0 — the failure
`docs/roadmaps/19-the-file-format.md`'s postscript named, made again. Answered in the milestone.

The fence moved with the code and was checked the same day by a deliberate violation, per
the standing convention. Two repo-wide rules had to learn the new shape: vitest's `node`
project was collecting `zod`'s own test suite out of `packages/kzkt/node_modules`, and the
comment-path rule found twelve comments pointing at moved files — which is exactly what it
is for.
