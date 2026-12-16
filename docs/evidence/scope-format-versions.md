# Registry migration, investigated — the open item names the wrong file

> **Acted on, 2026-09-06.** Its central finding — that `CliConfig` strips unknown keys
> silently — was fixed in `11ec338`: the schema is a `z.strictObject`, an unknown key refuses
> and names the keys this build reads, and `tests/cli/main.test.ts` pins it. What survives is
> the trigger rather than the task; `CLAUDE.md`'s open item carries it. The rest of the note is
> the evidence, unchanged.

_Investigated 2026-08-30. Evidence, not a decision._

`CLAUDE.md` has carried this for months:

> Registry migration strategy for `schema: "sdc/thing@1"` — **now load-bearing**: the git-native
> arc puts versioned files in user repos, where they live forever. Designed first, in that arc's
> format slice.

**The premise is false for the files it names, and true for a file it does not.** Components,
rules and scenarios never leave the package. `kzkt.config.yaml` does, and it has no version at
all — and it is already losing keys silently, today, on the build we ship.

## 1. What actually lives in a user's repository

| File                           | Version                | Migration                                  | Lives where            |
| ------------------------------ | ---------------------- | ------------------------------------------ | ---------------------- |
| `*.design.yaml`                | `sdc/design@2`         | **Built** — chain, refusal, `migratedFrom` | their repo, forever    |
| `kzkt.config.yaml`             | **none**               | **Impossible** — nothing to migrate from   | their repo, forever    |
| components / rules / scenarios | `sdc/component@1` etc. | none                                       | **inside the package** |
| the starter workflow           | n/a                    | n/a — a GitHub Actions file they own       | their repo             |

## 2. The design format is finished, and better than the open item implies

`design/format/migrate.ts` already carries the whole apparatus: `DESIGN_SCHEMA` at `latest: 2`, a
`migrations` chain keyed by the version each step migrates FROM, `oldestReadable` as a
subtraction over it, `UnsupportedVersionError` for a file this build is too old to read, and
`migratedFrom` on the parse result so a migration is never silent. `docs/reference/FORMAT.md` §8 states the
four rules those implement.

It even handles the one case a chain cannot. `@1 → @2` is not a document migration — `@1` was
three files and `@2` is one — so instead of a step there is an `unreadable` entry carrying a
sentence that tells the reader what to do with the file by hand. The comment beside it draws the
line for the future: _"A version that changes the DOCUMENT gets a migration; this is for the rarer
thing that changes the file layout around it."_

**Nothing to build here.**

## 3. Registry files never leave the package, which is why they have no chain

`packages/kzkt/registry/**` is compiled to `registry/generated.ts` by `scripts/build-registry.ts`
at build time, and the CLI reads `COMPONENT_REGISTRY` and `RULES` off that module —
`cli/main.ts` imports them directly. There is no user-supplied registry, no plugin path, and no
way for a team to author a component or a rule of their own.

So `z.literal("sdc/component@1")` is not a missing migration hinge. It is the right shape for what
these files are: **a self-identification that fails loudly if somebody hand-edits one**, on files
that ship inside the build that reads them. The package version IS the migration boundary, and
`REGISTRY_VERSION` already hashes the component documents for the cache key.

**Nothing to build here either — but the trigger is worth naming**, because it is real and this
project has a product reason to reach it. **Revisit the day a user can author a component or a
rule.** A team's own `payments.stripe` with their own measured numbers, or their own architectural
policy as a rule, is a plausible direction; the moment either ships, these files land in
repositories that outlive the build and everything in §2 has to exist for them too.

## 4. The file that is load-bearing and has no version: `kzkt.config.yaml`

It is in every adopting repository — it is what the README tells people to write — and the CLI
parses it with `CliConfig`, a plain `z.object` whose members are all optional. Measured:

```
CliConfig.parse({ failOn: "warn", requireTimeouts: true, ignroe: ["x"] })
  →  { "failOn": "warn" }
```

**Both the unknown key and the typo'd `ignroe` are silently dropped.** Two failure modes fall out,
and only one of them is about the future:

- **Today, a typo.** Somebody writes `ignroe:` and their suppressions do nothing. The gate blocks
  on everything and says nothing about why. Or they write `failOn` under a misremembered name and
  the default silently applies.
- **Later, a version skew.** A team sets an option a newer `kzkt` understands; an older one in CI
  ignores it, and the gate is weaker than the file says it is.

**This repository has already fixed exactly this failure one level down.** `cli/main.ts` refuses
an `ignore` entry naming a rule no build declares, and says why:

> A typo'd suppression that appears to work is how a gate stops gating.

That reasoning applies to the KEY NAMES with the same force it applies to their contents. The
guard was put on the values and not on the shape holding them.

### And the two cannot be told apart without a version

This is the part that makes it a format question rather than a validation one. An unknown key has
two possible causes — a typo, and a file written by a newer `kzkt` — and the right response
differs: name the typo, versus say "this file was written for a newer kzkt, upgrade". **Nothing in
the file distinguishes them.** That is precisely what `docs/reference/FORMAT.md` §8 rule 2 exists for on the
design side: an unknown newer version must fail BY NAME rather than as a heap of validation
issues, because the reader is somebody whose colleague upgraded first.

So the config needs a version line, and it needs one before the first breaking change rather than
during it.

### Fixed 2026-08-30, and the version line was not needed to do it

`CliConfig` is a `z.strictObject` now, and `loadConfig` turns the refusal into a sentence rather
than a `ZodError`'s JSON:

```
kzkt: kzkt.config.yaml sets `ignroe`, which this build does not read. It reads `failOn`,
`gateProfiles`, `ignore` — an unknown key is a typo, or one that needs a newer kzkt.
```

**A newer file fails the same way, and that is the correct half rather than the cost.** Honouring
what this build understands and ignoring the rest runs a weaker gate than the file asks for,
silently, which is the whole defect. The exit code carries the difference already: `UNUSABLE`
rather than `FOUND` — the TOOL could not do its job, not "your design is wrong".

What is still missing is only the MESSAGE's ability to tell a typo from a future key, which is
what the version line below would buy. The one sentence covers both cases honestly in the
meantime.

## 5. What that implies for the shape

Sketched rather than decided; the numbers below are the constraints, not a design.

- **`schema: sdc/config@1`, and ABSENT MEANS `@1`.** Every config in existence today has no such
  line, and a required field would break all of them on upgrade — which is the one thing a
  migration story must not do on the way in.
- **Unknown keys become an error, not a strip**, with the message chosen by the version: a typo
  when the file claims a version this build knows, and "written for a newer kzkt" when it claims
  one it does not.
- **`CliConfig` is the second `SchemaFileBase`-shaped thing**, and it should probably not grow its
  own private copy of `migrate.ts`. Whether `VersionedSchema` generalises past `SchemaKind =
"design"` is the actual design question, and its own docstring already flags the tension:
  _"There is one kind, because there is one file… a shape that can hold several kinds with one
  member in it is a shape describing a past."_

## 6. What this changes about the open item

`CLAUDE.md`'s entry should stop pointing at `sdc/thing@1` and point at the config, with the
registry question kept behind the trigger in §3. As written it makes a solved problem look open
and an open one look solved — the same shape as a glob that matches nothing, which this repository
already records as a thing to delete rather than leave reassuring.
