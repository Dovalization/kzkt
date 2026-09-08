# Phase 23 — `kzkt check`, and the engine goes out into the world

The solver, the rules and the registry ship as an installable package, and a command
built on them gates a pull request in someone else's CI with no KZKT server involved.
This is the wedge: an architecture diagram that fails the build because it has a retry
storm is a thing no adjacent tool can do, and it needs no account, no credentials and no
network.

## Status

**Scoped 2026-08-19; built 2026-08-20, short of the publish.** Fifth slice of the arc in
`docs/evidence/git-native.md`.

Everything below is built and tested except `npm publish` itself, which needs an account
this repository does not have and is the one step nobody should take on somebody's behalf.
The artefact it would publish exists: `pnpm build:package` bundles it, and running it with
plain `node` from a directory with no KZKT checkout in scope reports a real finding and
exits 1.

**Two things found since, both under "One published package" below.** The manifest published
a library surface that resolved to files the tarball did not contain — fixed, and guarded by
a test that would have caught it. And the tarball still carries no type declarations, which
is the one thing that should block `npm publish` rather than merely accompany it.

**Two sections went stale between scoping and building.** "The ESLint fence already is the
extraction boundary" repeats the `shared/lib` + `shared/utils` claim that Phase 22 checked
and found wrong — only `primitives.ts` had an engine consumer. And "The shape" puts the CLI
in `src/cli/` and calls for a `package.kzkt.json` and a path-manifest `LICENSE-APACHE`; the
CLI is `packages/kzkt/src/cli/`, the manifest is the package's own, and Phase 22 replaced
the path manifest with a directory anyone can point at.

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

**Not the extraction.** Phase 22 already moved the engine into `packages/kzkt/`. This
phase claims the npm name, adds the `bin`, and publishes what is already sitting there.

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

### One published package

`kzkt` on npm — **checked, and the name is free.** One package, not two: the engine is the
main export and the CLI is its `bin`. That keeps one version number covering engine,
registry and rules together, which is precisely what a CI pin needs to mean.

Phase 22 made the boundary structural, so this phase inherits it rather than arguing it. A
bundle test still runs — asserting the published artefact pulls in no `react`, `pixi.js`,
`zustand` or `@prisma/client` — because a directory boundary cannot catch a dependency
added to the package's own `package.json`.

**One manifest doing two jobs was a defect, found 2026-08-25 and fixed.** `exports` mapped
`kzkt/design/design` onto `./src/design/design.ts` — which is what lets the app consume the
package as TypeScript source and is why `pnpm dev` needs no package build — while `files`
ships `dist` and `registry` and no `src`. Both are right for their own job and together they
published a package whose every library entry point resolved to a file that was not in it.
`npx kzkt check` worked throughout, because `bin` points into `dist`; `import { solve } from
"kzkt"` was `ERR_MODULE_NOT_FOUND`.

`publishConfig.exports` narrows the published surface to `.` alone. **Verified by packing
rather than assumed** — pnpm documents `main` and `typings` there and does not mention
`exports` — then installed from the tarball into a directory with no KZKT checkout, where
`parseDesignText` → `solve` → `collectFindings` runs and `npx kzkt check` reports two real
findings and exits 1, from the same install.

Not republishing the 58 subpaths is the decision inside the fix. They would make every
internal module public API on a package whose curated surface is `src/index.ts`, and an
`exports` entry is a promise that costs a major version to withdraw.

`tests/cli/package-manifest.test.ts` is the guard, and it holds the two manifests apart
rather than checking one: the published one must name only shipped paths, the workspace one
must still resolve to source, and a third case asserts the workspace manifest **fails** the
first check — so the guard cannot quietly stop discriminating. Removing `publishConfig`
fails two of its four cases.

**What is still missing is types.** The tarball carries no `.d.ts`, so a TypeScript consumer
importing `kzkt` gets `TS7016` — loud rather than a silent `any`, which is the tolerable
version of wrong, but wrong for a project that is TypeScript-first everywhere else. The
blocker is structural rather than a missing build flag: package source refers to itself as
`kzkt/simulation/output` in 113 places, so `tsc` declaration output carries specifiers that
only resolve if the subpaths this fix deliberately withdrew come back. Declaration
**bundling** is the way out — one `index.d.ts` mirroring what esbuild already does for
runtime — and it needs a tool choice. Blocking on nothing until there is a library consumer;
`npm publish` should not happen without it.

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

### Built, with three amendments

**The bundle assertion walks the import graph rather than reading the manifest.** The
acceptance says the published artefact pulls in no `react`, `pixi.js`, `zustand` or
`@prisma/client` — and `zustand` **is** a declared dependency of the package, because
`design/store.ts` moved with its context in Phase 22 and `reconcile.ts` genuinely needs it.
A manifest check would have failed and been wrong to. What matters is that the COMMAND never
reaches it, which only a walk from the `bin` can say. `tests/cli/dependencies.test.ts` walks
it, and asserts the opposite too: the engine's own entry DOES reach zustand, so the walk is
measuring something.

**The package is bundled, not shipped as source.** The app consumes TypeScript through the
workspace, and `npx kzkt` cannot: every import in the package is extensionless because a
bundler has always been on the other side of them, and `kzkt/*` self-references resolve
through a tsconfig path that no consumer has. `scripts/build-package.ts` bundles with
esbuild, leaving `yaml` and `zod` external.

**SARIF is asserted structurally rather than against the published schema.** The acceptance
asked for validation, "not merely parses". What is asserted is every member SARIF 2.1.0
requires of what we emit — the version, the `$schema`, one run, a driver name, a defined
`level` on every result, a `uri` on every location, and `region` ABSENT where there is no
line. Full validation needs `ajv` plus a vendored 200KB schema for one test, against a
document produced by one function whose every branch is already covered. Recorded as a
deviation rather than quietly skipped; if a consumer ever rejects our output, that is the
evidence for taking it.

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

**Suppression is rule-level, in a config file, not in the design file.** `kzkt.config.yaml`
at the repo root carries `failOn`, `gateProfiles` and a list of ignored rule ids.

Rule-level only, for now. Per-finding suppression is the thing every linter eventually
grows and the thing every linter's first attempt gets wrong — it needs a justification
field, an expiry story and a review conversation, and the subject it would name is a UUID
that breaks silently when a node is recreated. Real usage says whether the need is truly
per-finding or just per-rule-per-directory, and that is a much cheaper thing to build. The `.config` infix is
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

### Reporters: human, SARIF, GitHub annotations

`--format human|sarif|github`, defaulting to `github` when `GITHUB_ACTIONS` is set and
`human` otherwise.

**The machine-readable format is SARIF**, not a shape of our own. It is the OASIS
static-analysis interchange format, GitHub code scanning ingests it natively, and adopting
it means findings land in a security tab with no integration work — plus every existing
SARIF consumer works on day one. Inventing a JSON shape would have made it API the moment
it shipped, to be carried for a year past the first regret.

The cost is real and accepted: SARIF is built for source ranges, and a KZKT finding names
a graph subject. An edge maps onto a location well enough — Phase 19's positions give it a
block to point at — but a finding about a whole design has no range, and the SARIF idea of
a rule is thinner than ours. If a KZKT-shaped report is needed later it is additive, and
it will be designed against real reports rather than guessed at now.

GitLab's code-quality artifact stays with the GitLab slice, because a format shipped
without a pipeline that runs it is a format nobody has tested.

### The traffic CI gates on is declared, never passed as a flag

No `--traffic` multiplier. `WorkloadSpec` already carries `profiles` — named presets with
their own `rps`, which the app's picker flips between — and `kzkt.config.yaml` names which
of them the gate runs: `gateProfiles: [peak, black-friday]`.

The flag was rejected because a finding quoted without its factor is a misleading finding,
and because the traffic a team gates at should be reviewable like everything else rather
than living in a workflow argument someone edited once. This way the workload file
declares what traffic EXISTS and the config declares what we GATE on, which is the same
data/policy split the rest of the config already follows — and it needs no schema change,
because `profiles` already means exactly this.

A profile that exists only for CI is then just a profile nobody picked in the app.

### An annotation points at the subject the finding is about

A finding about an edge anchors to that edge's block; one about a node to the node's. A
finding about the whole design gets **no line** and annotates at file level, deliberately —
inventing a location for a claim that has none is how line numbers stop being trusted.

Multi-subject findings emit one annotation per subject, matching how the Issues panel
already files them. If GitHub's per-run annotation cap starts truncating real findings,
that is a finding for the gate.

## The modules, and what each one owns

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

### Step 0 — the publishable package

`bin`, `exports`, `RULES_VERSION`, and the dependency assertion over the built artefact.

**Acceptance.** The published bundle pulls in no `react`, `pixi.js`, `zustand` or
`@prisma/client` — asserted, not eyeballed. `kzkt version` prints engine, registry and
rules versions. `pnpm check` still green.

### Step 1 — `kzkt check`, end to end

Discovery, parse (Phase 19's), `findIntegrityProblems`, `solve`, `collectFindings`, human
output, exit codes.

**Acceptance.** Run against the golden files Phase 19 committed, it reports the findings
the app reports for the same designs — asserted against the app's own path, so the two
cannot drift. Two runs produce byte-identical output. A malformed file exits 1 naming file
and field; a `@2` file exits 2 naming both versions.

### Step 2 — the reporters

`--format sarif|github`. Annotations anchor to the subject's block; whole-design findings
annotate at file level; multi-subject findings emit one per subject.

**Acceptance.** SARIF output validates against the schema — not merely parses. Annotations
land on the right block, asserted against Phase 19's position fixtures. A migrated file
annotates at file level and says to run `kzkt fmt`. Golden-file tests per reporter.

### Step 3 — config and thresholds

`kzkt.config.yaml`, `--fail-on`, rule-level ignores, `gateProfiles`.

**Acceptance.** A repo with one ignored rule exits 0 while still reporting the finding as
an annotation. An unknown rule id in `ignore` is an error, not a silent no-op — a typo'd
suppression that appears to work is how a gate stops gating. `gateProfiles` runs the check
once per named profile, and every report says which profile produced it.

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

- **Whether SARIF alone is enough.** It is built for source ranges and a finding names a
  graph subject, so some of what a finding knows — its derivation, its subjects, the
  numbers behind it — has nowhere natural to go. If real reports lose something readers
  need, a KZKT-shaped report joins it rather than replaces it.
- **Whether the annotation cap bites.** One annotation per subject is right until a busy
  design in a large PR hits GitHub's per-run limit and real findings start being truncated
  silently. The fallback — collapse to one annotation per finding — is worse reporting, so
  the trigger for taking it should be evidence rather than caution.
- ~~**What `check` does when `gateProfiles` names a profile the workload does not
  declare.**~~ — **answered in the build (2026-08-20), recorded 2026-08-25: it fails.**
  `ConfiguredProfileMissing` names the profile, the file, and both remedies, and `main.ts`
  groups it with `UsageError` so it exits **2** rather than 1. That is the stronger half of
  the decision: a gate that silently skipped a renamed profile would go green while checking
  nothing, and exit 1 would have blamed the design for a mistake in the config. Consistent
  with the unknown-ignored-rule decision, as the question predicted. The friendliness the
  alternative offered a repo mid-rename is real and is paid once, loudly.
- **Whether the human reporter should print derivations.** The solver emits one per node and
  the CLI is where a reader has no inspector to open. Printing them is genuinely useful and
  genuinely enormous on a terminal.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 23 — `kzkt check`, and the engine goes out into the world

**Built 2026-08-20, short of the publish.** Full breakdown in `docs/roadmaps/23-kzkt-check.md`.

The wedge. `kzkt check` discovers designs in a repository, solves them and reports what the
rules say — with no account, no credentials and no network. Three commands (`check`, `fmt`,
`version`), three reporters (human, SARIF, GitHub annotations), a config file, and 62 tests.
This repository now gates its own pull requests on a design committed in it.

**The one assertion worth naming is the one that would have been wrong.** The acceptance
said the published artefact pulls in no `zustand` — and zustand IS a declared dependency,
since `design/store.ts` moved with its context in Phase 22. A manifest check would have
failed and been right to fail by its own terms and wrong about the thing that matters. What
matters is that the COMMAND never reaches it, which only a walk from the `bin` can say. The
test walks it, and asserts the converse too, so it is measuring something.

**Findings got their own version**, which `registry/loader.ts` predicted years of comments
ago: `REGISTRY_VERSION` hashes components only, deliberately, so a rule edit does not
invalidate every cached solve. Findings are now API — `kzkt check` fails somebody's build on
them — and the first question a red pipeline raises is whether the design got worse or the
rules got stricter. `RULES_VERSION` answers it, and every report carries all three.

**Phase 19's gate question about `discover.ts` is answered**: it lands here, as the pure
half, because this is the first phase that walks a tree. The rule is ours — which paths are
designs, what sits beside each — and the walking is the caller's, since a forge adapter reads
over HTTP and the context is fenced against `node:*` anyway. That fence, chosen so the
registry could be bundled rather than served, turns out to be this phase's layering: **the
engine cannot read a file**, so the split between it and its command line is structural.

The maximal fixture changed to make this possible. It was parseable and not VALID — it named
ports no component declares — so `findIntegrityProblems` refused the one file that states
every field. A fixture the tool rejects is a fixture half the suites cannot use.

What is not done is `npm publish`: it needs an account this repository does not have, and it
is the one step nobody should take on somebody's behalf. The artefact exists — plain `node`
running the bundle from a directory with no KZKT checkout reports a real finding and exits 1.
