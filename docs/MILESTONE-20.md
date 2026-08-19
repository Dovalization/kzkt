# Milestone 20 — `kzkt check`, and the engine goes out into the world

The solver, the rules and the registry ship as an installable package, and a command
built on them gates a pull request in someone else's CI with no KZKT server involved.
This is the wedge: an architecture diagram that fails the build because it has a retry
storm is a thing no adjacent tool can do, and it needs no account, no credentials and no
network.

## Status

**Scoped 2026-08-19.** Not started. Second slice of the arc in `docs/GIT-NATIVE.md`.

**Depends on Phase 19**, whose blocking decisions were all settled at its scoping
(2026-08-19) rather than left to its gate. Three shape this phase directly: **the workload
ships as a file**, so `solve()` always has one and this phase never invents a number; **the
parser retains source positions**, so an annotation can point at a line; and **the format is
not comment-preserving**, which forecloses inline suppression rather than deferring it.

## Why the CLI comes before anything touches a repository

The instinct is to build the GitHub App first, because that is the visible product. It
would be the wrong order twice over.

**The CLI is useful with no App at all.** A team that exports one design file into their
repo can gate their PRs on it the day this ships. Nothing else in the arc has standalone
value that early.

**And it is the honest test of the open-source decision.** `solve()` is pure — no clock,
no ambient state, no network — and the registry compiles to a typed module. Every one of
those was chosen for other reasons, and together they mean the whole engine can run inside
a stranger's CI, offline, deterministically. Either that is true, in which case shipping it
proves the architecture, or it is not, in which case we want to find out now rather than
after four slices of forge integration.

## What this is not

**Not the forge.** No App, no webhooks, no PR comments, no `solve-diff` in a review. This
phase emits annotations that a CI provider renders; it never talks to a forge API.

**Not the physical extraction.** The four contexts stay where they are in `src/`; the
package is BUILT from them. Moving them into a `packages/` directory is real work with a
large mechanical diff, and this phase proves the boundary holds without paying for it —
see below.

**Not `kzkt fix`.** Phases 12 and 13 can prove a fix and apply it, so a CLI that repairs a
design is a small step from here. It is a step this phase does not take: a tool that edits
your files is a different trust conversation from one that reads them, and the gate should
earn its way in first.

**Not the demolition.** Postgres, Prisma and realtime are all still here.

## Settled at scoping, so the gate does not reopen them

### The ESLint fence already is the extraction boundary

This was checked rather than assumed. `simulation`, `registry`, `design` and `scenario`
import from each other and from `shared` and **from nothing else** — no `board`, no
`render`, no `components`, no `app`. The impure files inside them (`design/store.ts`,
`design/storage/`, `simulation/cache.ts`, `scenario/storage/`) are true leaves: nothing
pure imports them.

So the package is `shared/lib` + `shared/utils` + those four contexts, minus the named
impure side, and the boundary needs no new argument — it is the fence in
`eslint.config.ts`, which has been enforcing exactly this shape for three phases without
anyone calling it a package boundary.

The fence also forbids `node:*` on the pure side, which hands this phase its layering for
free: **the engine cannot read a file.** The CLI is a shell around it that does the I/O,
the same way `scripts/` sits outside `src/` and reads the registry YAML there.

### One published package, built from `src/`, and a test that proves it

`kzkt` on npm — **checked, and the name is free.** One package, not two: the engine is the
main export and the CLI is its `bin`. That keeps one version number covering engine,
registry and rules together, which is precisely what a CI pin needs to mean.

The package is bundled from the existing layout rather than assembled by moving files. The
boundary is then proven mechanically instead of by inspection: **a test asserts the built
bundle contains no module from `app/`, `components/`, `render/` or `board/`, and no
`react`, `pixi.js`, `zustand` or `@prisma/client`.** If the boundary ever breaks, the
build says so; nobody has to notice it in review.

### Version stamping, and the second version the registry always knew it would need

Every `kzkt check` run prints the engine version, the registry version and the **rules
version**, and every machine-readable report carries all three. Without that, a CI failure
is ambiguous in the one way that matters — did their design get worse, or did our rules
get stricter?

`REGISTRY_VERSION` cannot serve on its own, and the reason is already written down in
`registry/loader.ts`: it hashes component documents **only**, deliberately, because rules
cannot change a number and folding them in would invalidate every cached solve over a typo
in a `message`. That comment ends with the instruction this phase follows — _"If findings
are ever cached in their own right they need their own version, not a share of this one."_
Findings are now an API. They get their own version.

### The command surface is small on purpose

- **`kzkt check [paths…]`** — the gate. With no paths, discovers designs the way Phase 19
  defines it: glob `**/design.yaml`, keep what the schema line claims.
- **`kzkt fmt [paths…]`** — rewrite in canonical form, `--check` to verify. Nearly free
  once Phase 19 exists, and it is what stops a repo's design files drifting into
  hand-formatted variants that diff noisily forever. `terraform fmt`'s job.
- **`kzkt version`** — the three versions, because a bug report without them is a guess.

That is the whole surface. `explain`, `diff`, `solve --json` and `fix` are all plausible
and all deferred; a first release with three commands that work is worth more than six
that are half-answered.

### Exit codes distinguish "your design" from "our tool"

- **0** — nothing at or above the threshold.
- **1** — findings at the threshold, or a design that does not parse, or fails integrity.
  The user's file is the problem, and the message says which file and which field.
- **2** — the tool could not do its job: bad flags, unreadable path, or a design declaring
  a schema version newer than this build understands.

The third is the one that is easy to get wrong. A colleague's newer file arriving in an
older CLI must not read as "your design is broken" — Phase 19 makes it fail by name, and
this phase gives that failure its own exit code so a pipeline can tell the difference.

### Errors fail, warnings annotate, and both are configurable

`--fail-on error|warn|never`, defaulting to `error`. Warnings still appear as annotations
at the default, which is the behaviour that makes the gate adoptable: a team turns it on,
sees everything, and blocks only on what they agreed to block on.

**Suppression lives in a config file, not in the design file.** `kzkt.config.yaml` at the
repo root carries `failOn` and a list of ignored rule ids. The `.config` infix is
deliberate: a bare `kzkt.yaml` sitting near the `kzkt/` directories Phase 19 creates is
ambiguity nobody needs.

The tempting alternative — an ESLint-style `# kzkt-disable retry.without-timeout` comment
in the design YAML — is **foreclosed rather than deferred**: Phase 19 settled that the
format is not comment-preserving in v1, so the app would silently delete such a suppression
on its next write, which is worse than having none at all. Inline suppression becomes
possible only if surgical writes arrive with the deploy slice's manifest patch-out.

Rule-level ignores only. Per-finding suppression ("this specific edge, and here is why")
is the thing every linter eventually grows and the thing that needs a justification field,
an expiry story and a review conversation. Named at the gate, not built here.

### Reporters: human, JSON, GitHub. GitLab arrives with its adapter

`--format human|json|github`, defaulting to `github` when `GITHUB_ACTIONS` is set and
`human` otherwise. JSON is the stable one — versioned, documented, and what anyone
integrating anything should target. GitLab's code-quality artifact is perhaps twenty lines
and is still deferred to the GitLab slice, because a format shipped without a pipeline
that runs it is a format nobody has tested.

## The shape

```
src/cli/                    Outside the fence: this half is allowed to touch the disk.
  main.ts                   Argument parsing, exit codes.
  check.ts                  Discover, parse, solve, collect, report.
  fmt.ts
  config.ts                 kzkt.config.yaml, Zod-parsed like everything from outside.
  reporters/                human.ts  json.ts  github.ts
src/registry/loader.ts      Gains RULES_VERSION beside REGISTRY_VERSION.
package.kzkt.json           The published manifest: bin, exports, files.
scripts/build-package.ts    Bundles the engine + CLI; the boundary test runs on its output.
LICENSE-APACHE              With the path manifest naming what it covers.
.github/workflows/          KZKT gating a design of its own.
```

## Steps

### Step 0 — the package, and the proof that the boundary holds

Build entry, `package.kzkt.json`, `RULES_VERSION`, and the bundle test.

**Acceptance.** The built bundle contains nothing from `app/`, `components/`, `render/` or
`board/` and none of the forbidden packages — asserted, not eyeballed. `kzkt version`
prints three versions. `pnpm check` still green.

### Step 1 — `kzkt check`, end to end

Discovery, parse (Phase 19's), `findIntegrityProblems`, `solve`, `collectFindings`, human
output, exit codes.

**Acceptance.** Run against the golden files Phase 19 committed, it reports the findings
the app reports for the same designs — asserted against the app's own path, so the two
cannot drift. Two runs produce byte-identical output. A malformed file exits 1 naming file
and field; a `@2` file exits 2 naming both versions.

### Step 2 — the reporters

`--format json|github`, with the JSON shape versioned and documented.

**Acceptance.** GitHub annotations point at the right file and, where a finding names a
subject that came from a known line, the right line. The JSON carries all three versions.
Golden-file tests per reporter.

### Step 3 — config and thresholds

`kzkt.config.yaml`, `--fail-on`, rule-level ignores.

**Acceptance.** A repo with one ignored rule exits 0 while still reporting the finding as
an annotation. An unknown rule id in `ignore` is an error, not a silent no-op — a typo'd
suppression that appears to work is how a gate stops gating.

### Step 4 — `kzkt fmt`

Rewrite in canonical form; `--check` for CI.

**Acceptance.** `fmt` is idempotent, and `fmt --check` passes on everything `fmt` wrote.

### Step 5 — publish, license, and gate ourselves

`LICENSE-APACHE` with its path manifest, AGPL at the root, the README section explaining
the split, and a workflow in this repo running `kzkt check` against a design committed
here.

**Acceptance.** `npx kzkt@<version> check` works from a clean directory with no KZKT
checkout. Our own PRs are gated by it. The README says plainly which files are under which
licence.

## Open, to answer at the gate

- **Whether the physical extraction should have happened here after all.** The licence
  boundary reads better as a directory than as a path manifest, and "everything under
  `packages/kzkt/` is Apache" is a sentence anyone can verify. The counter is that a
  bundle test proves the same thing mechanically and costs no churn. If the manifest reads
  badly in review, that is the answer.
- ~~**What the CLI does with a design that has no workload file.**~~ — resolved by Phase
  19's scoping: every design carries one, so the question does not arise.
- **Whether `check` should accept a traffic multiplier.** Gating at 2× declared load is a
  genuinely useful thing to ask for and one flag away — and it is also a number a team
  will argue about, in a tool whose claim is that it does not size things.
- **Whether findings should be attributable to a line.** No longer "can we" — Phase 19
  retains source positions for exactly this. What is left is whether a finding's SUBJECT
  resolves to a useful line: a rule about an edge names the edge, and the edge's block is a
  fair answer, but a rule about a whole design has no line and should not invent one.
- **Per-finding suppression.** Foreclosed inline, but a config file could still address one
  finding on one subject rather than a whole rule — and that is the version that needs a
  justification field, an expiry story and a review conversation.
- **What the JSON reporter promises.** Calling it stable makes it API on the day it ships;
  calling it unstable means nobody builds on it. Probably version it and say so.
