# Milestone 22 — the engine moves into a package of its own

The four pure contexts and the shared vocabulary relocate to `packages/kzkt/`. Nothing
changes behaviour. The point is that after this, "everything under `packages/kzkt/` is
Apache-2.0" is a sentence anyone can verify by looking, rather than a path manifest they
have to be told to trust.

## Status

**Scoped 2026-08-19.** Not started. Fourth slice of the arc in `docs/GIT-NATIVE.md`.
Depends on Phase 19, because moving `design/format/` after it exists is one move and
moving it before would be two.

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

**Moves** — `shared/lib`, `shared/utils`, `simulation`, `registry`, `design`, `scenario`,
minus the named impure side.

**Stays** — `app`, `components`, `render`, `board`, `realtime`, `shared/infra`,
`shared/ui`, and every `storage/`, `interaction/`, `store.ts` and `cache.ts`.

`board/` is the one that looks like it should move and does not. It is pure and fenced,
but it is canvas geometry — projection, picking, layout — and nothing in the package
imports it. A CLI has no camera.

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
and shipping a `bin` is Phase 21's.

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
