# kzkt

The engine of KZKT, and the command line built on it. It reads design files, solves each one at
the traffic that the file declares, and reports what the rules find. It runs in CI with no
account, no credentials and no network.

## Get it

Each release is on the GitHub Releases page of the repository. Nothing goes to the npm registry.
A release has two files:

- `kzkt.mjs`, one file with its dependencies inside. It needs Node and nothing else.
- `kzkt-<version>.tgz`, the package, for a program that imports `kzkt`.

```sh
curl -LO https://github.com/Dovalization/kzkt/releases/latest/download/kzkt.mjs
node kzkt.mjs check
```

That gets the latest release. To keep one version, put `download/v<version>` in place of
`latest/download`.

In a clone of the KZKT repository, the command is `pnpm kzkt <command>`, and it needs no build.
Give `check` a path there: `pnpm kzkt check designs-template` checks the example design in
`designs-template/`, and CI also checks the one in `kzkt/`. With no path, it
also reads the test fixtures and the testbeds, and it reports their issues.

The commands below are written as `kzkt`. Put `node kzkt.mjs` or `pnpm kzkt` in its place.

## The commands

| Command                     | What it does                                                      |
| --------------------------- | ----------------------------------------------------------------- |
| `kzkt check [paths…]`       | Solve each design that it finds, and report what the rules say    |
| `kzkt diff <base> [paths…]` | Say what changed, against the same paths under `<base>`           |
| `kzkt solve [paths…]`       | Solve each design that it finds, and print its figures            |
| `kzkt explain [id]`         | Say what an issue means. With no id, list the issues              |
| `kzkt fmt [paths…]`         | Write each design in its canonical form. `--check` writes nothing |
| `kzkt version`              | Print the versions of the engine, the registry and the rules      |
| `kzkt help [command]`       | Say what a command does. `kzkt <command> --help` does the same    |

`kzkt explain` also takes a title, or a part of an id or of a title. Where more than one issue
matches, it lists them.

`kzkt diff` takes a directory that holds the base version of the tree, not a git ref. It never
fails a build. `kzkt check` is the command with a verdict.

It compares each design and the workload that the file declares, and it says where only the
workload changed. It does not solve the workload profiles: where they change, it says so. It reads
no rules. It says what a change of the `ignore` list of a design switches off, and it reads no
`ignore` list of the config file.

With `--format markdown`, it writes a comment for a pull request. Each design that changed has a
table: the figures of the whole design before and after, then each node whose status changes. A
bold value got worse. A figure that prints the same before and after has no row.

The command reads each path in the tree and under `<base>`. To compare `kzkt/` with the same folder on `main`:

```sh
mkdir -p /tmp/base
git archive main kzkt | tar -x -C /tmp/base
kzkt diff /tmp/base kzkt
```

`kzkt solve` prints text for people, and its layout can change between versions. A program reads
`kzkt check --format sarif`.

In a clone, give pnpm `--silent`, as in
`pnpm --silent kzkt check --format sarif designs-template`. Without it, pnpm writes its own lines
to standard output before the result.

## In CI

The exit codes are the interface:

- **0**: no issue at or above the threshold.
- **1**: issues, or a design that does not parse.
- **2**: the tool did not do its job, for example because of a bad flag or a file from a newer kzkt.

`kzkt.config.yaml`, at the root of the repository, says what fails a build:

```yaml
failOn: error # error, warn or never
rules: # error, warn or note for a rule in this repository
  retry.storm-can-start: error
ignore: # still reported, and no longer fails the build
  - retry.without-timeout
gateProfiles: # the workload profiles of each design that CI solves
  - peak
```

`rules` makes a rule an error, a warning or a note in this repository. `kzkt check` counts the issue
so. Where that changes the issue, it names the config file beside the rule id. A `note` is reported
and never fails a build. Nothing in `rules` hides an issue. A line in `rules` applies from the first
version of a rule, so a new rule at `error` can fail a build at once.

`ignore` takes an id that `kzkt explain` lists, and so does `rules`. Name a rule in one of the two.
Some issues cannot be switched off, for example one whose figures have no end value. For such an id,
`kzkt check` stops and says why.

`kzkt check --format github` writes annotations for GitHub Actions, and `--format sarif` writes a
SARIF file for code scanning.

## As a library

The package exports the solver, the rule matcher, the registry and the design format. Its API
follows semantic versioning. `CHANGELOG.md` lists what each version changes. It says when a rule
fires on more, because a build can then go red with no change to the design.

## Licence

Apache-2.0. See `LICENSE`.

Product names are trademarks of their owners and are used only to identify the products.
