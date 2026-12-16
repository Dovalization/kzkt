# KZKT

[![check](https://github.com/Dovalization/kzkt/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/Dovalization/kzkt/actions/workflows/check.yml?query=branch%3Amain)

Assemble a system from ready-made components, connect them, and run it: turn traffic up and watch what
saturates, what queues and what cascades.

![The scenario "Every event, written twice", swept from its own traffic to sixteen times it. At its own traffic, each card is healthy, p99 is 83 ms, 0.1% of requests fail, and both objectives pass. At twice the load, the event store sheds requests first, and a tick on the slider marks that point. The three nodes in front of it fail and show badges in their footers, 7.1% of requests fail, and one objective of two passes. At 8.75 times, the event store saturates at 424%, the p99 of the answered requests is 186 ms, and 76% of requests fail. At sixteen times, the telemetry firehose also saturates with a backlog of 2.0 million, 86% of requests fail, and no objective passes.](./docs/media/traffic-sweep.gif)

## Try it

Open [kzkt.doval.dev](https://kzkt.doval.dev/), start from a blank design or a starter, and turn
the traffic up. You do not need an account.

## Features

- **Build a system from components.** Place app servers, caches, databases, queues, proxies and
  more from a palette, and connect them.
- **Turn traffic up and watch it give way.** Each card shows its load against its capacity, its
  status in words, and the figures behind them, as the load changes. A caller shows what it waits
  on, and a failure moves up the call path.
- **Read the findings, and apply a fix.** A rule names a problem in the design, for example a retry
  with no timeout. Where the rule can prove a fix, you see the figures before and after, and one
  click applies it.
- **Solve a scenario.** A scenario is a design with a problem and objectives. Submit an attempt, and
  the board grades it against the objectives.
- **Import what you run.** Start from a set of Kubernetes manifests, or from an OpenTelemetry trace
  export. A trace gives each service the service times that it measured.
- **Keep designs as files in git.** A design is a file in a repository on GitHub or GitLab. Commit
  it, use branches, and propose a change as a pull request or a merge request from the board.
- **Run it in your browser.** The solver runs in the page, and the browser keeps your designs. You
  need an account only to keep designs private or to push them.

## Run it locally

```bash
pnpm install
cp .env.example .env.local
openssl rand -base64 32      # put the output after AUTH_SECRET= in .env.local
pnpm dev
```

Make `.env.local` before you start the dev server. Without `AUTH_SECRET`, each page answers with
an error. The example sets `DEV_SIGN_IN=1`, so you can sign in locally as any address. There is no
service to start.

You need a GitHub App only to sign in with GitHub or to push to a repository there. A deployment
also needs `WORKSPACE_KEY_SECRET`, which makes the key for the private designs of each account. Keep
that value. If you lose it, nobody can read those designs again. If it changes, each browser shows
a notice that its designs were sealed with an earlier key, and the old value makes them readable again. New
designs work beside them, and the notice offers to remove the ones that cannot be read.

```bash
pnpm check   # format, lint, typecheck, test, style rules and build
pnpm test    # the unit tests, which need nothing installed
```

## The CLI

The engine also runs as a command line tool, `kzkt`, with no account, no credentials and no network.

| Command                     | What it does                                                    |
| --------------------------- | --------------------------------------------------------------- |
| `kzkt check [paths…]`       | Solves each design and reports what the rules say               |
| `kzkt diff <base> [paths…]` | Says what changed against the same paths in a base directory    |
| `kzkt solve [paths…]`       | Solves each design and prints its figures, for a person to read |
| `kzkt explain [id]`         | Says what a finding means. With no id, it lists them            |
| `kzkt fmt [paths…]`         | Writes each design in canonical form                            |
| `kzkt version`              | Prints the versions of the engine, the registry and the rules   |

In a clone of this repository, the command is `pnpm kzkt <command>`. Give `check` a path:
`pnpm kzkt check kzkt designs-template` checks the designs in `kzkt/` and `designs-template/`, as
CI does. With no path, it also reads the test fixtures and the testbeds, and it reports their
findings. With a release file, the command is `node kzkt.mjs <command>`.

Each version tag has a GitHub Release with a standalone `kzkt.mjs` and a package tarball. Nothing
goes to the npm registry. In CI:

```sh
curl -LO https://github.com/Dovalization/kzkt/releases/latest/download/kzkt.mjs
node kzkt.mjs check
```

That gets the latest release. To keep one version, put `download/v<version>` in place of
`latest/download`.

For a new designs repository, copy the folder `designs-template/`. It holds a workflow that does
this, an example design and a `kzkt.config.yaml` file.

The exit code is the result:

- `0`: no finding at or above the threshold.
- `1`: findings, or a design that does not parse.
- `2`: the tool did not do its job, for example because of a bad flag.

A `kzkt.config.yaml` file at the root of the repository sets what fails a build:

- `failOn`: the threshold.
- `ignore`: the rules that do not fail a build.
- `gateProfiles`: the workload profiles that CI solves.

The output of `kzkt solve` is for people, and its layout can change. A program reads
`kzkt check --format sarif`.

In a clone, give pnpm `--silent`, as in `pnpm --silent kzkt check --format sarif kzkt`. Without
it, pnpm writes its own lines to standard output before the result.

## Documentation

- [`docs/README.md`](./docs/README.md): a map of the documents, by folder.
- [`packages/kzkt/README.md`](./packages/kzkt/README.md): the engine and its command line.
- [`docs/reference/MODEL.md`](./docs/reference/MODEL.md): what the solver models and why, and the
  table of its errors (§9).
- [`docs/reference/FORMAT.md`](./docs/reference/FORMAT.md): the design file format, normatively.
- [`docs/adr/`](./docs/adr/): each decision, with the options that lost and why.
- [`docs/case-study/black-friday.md`](./docs/case-study/black-friday.md): a shop sized for its Black Friday
  peak, with the figures sourced, and what gives way first.
- [`docs/how-it-was-built.md`](./docs/how-it-was-built.md): how the project was built with AI coding
  sessions: the workflow, the gates and what they caught.
- [`CONTRIBUTING.md`](./CONTRIBUTING.md): how to install, test and propose a change.

## Licence

Apache-2.0, for every file. See [`LICENSE`](./LICENSE).
