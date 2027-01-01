<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/kzkt-wordmark-on-dark.svg">
    <img src="public/brand/kzkt-wordmark-on-light.svg" width="200" alt="KZKT">
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/Dovalization/kzkt/actions/workflows/check.yml?query=branch%3Amain"><img src="https://github.com/Dovalization/kzkt/actions/workflows/check.yml/badge.svg?branch=main" alt="check"></a>
</p>

Assemble a system from ready-made components, connect them, and run it: turn traffic up and watch what
saturates, what queues and what cascades.

![Animation of the board running the scenario "Every event, written twice" as the traffic rises to sixteen times its own: the event store breaks first, and the nodes in front of it fail with it.](./docs/media/traffic-sweep.gif)

## Try it

Open [kzkt.doval.dev](https://kzkt.doval.dev/), start from a blank design or a starter, and turn
the traffic up. You do not need an account.

## Features

- **Build a system from components.** Place app servers, caches, databases, queues, proxies and
  more from a palette, and connect them.
- **Turn traffic up and watch what breaks.** Each card shows its load against its capacity, its
  status in words, and the figures behind them, as the load changes. A caller shows what it waits
  on, and a failure moves up the call path.

  <img src="docs/media/readme/what-breaks-first.jpg" width="587" alt="The Traffic details panel for the Black Friday case study, beside the board where checkout calls the payment provider. The payment provider reaches its rate limit first, at 6.75 times the traffic. The cart store, the load balancer and the storefront API follow.">

- **Read the issues, and apply a fix.** A rule names a problem in the design, for example a retry
  with no timeout. Where the rule can prove a fix, you see the figures before and after, and one
  click applies it.

  <img src="docs/media/readme/fix-preview.jpg" width="624" alt="The fix preview for &quot;Data on one replica&quot;: a second event store replica takes the errors from 7.1% to 0.1%, and the served rate from 11k to 12k requests a second.">

- **Solve a scenario.** A scenario is a design with a problem and objectives. Submit an attempt, and
  the board grades it against the objectives.
- **Import what you run.** Start from a set of Kubernetes manifests, or from an OpenTelemetry trace
  export. A trace gives each service the service times that it measured.
- **Keep designs as files in git.** A design is a file in a repository on GitHub. Commit it, use
  branches, and propose a change as a pull request from the board.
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
| `kzkt explain [id]`         | Says what an issue means. With no id, it lists them             |
| `kzkt fmt [paths…]`         | Writes each design in canonical form                            |
| `kzkt version`              | Prints the versions of the engine, the registry and the rules   |

<img src="docs/media/readme/check-finding.png" width="832" alt="A terminal. One command raises the traffic of shop.design.yaml, the example of designs-template, from 400 to 8500 requests a second. kzkt check then reports one error and one warning, and exits with code 1.">

In a clone of this repository, the command is `pnpm kzkt <command>`. Give `check` a path:
`pnpm kzkt check designs-template` checks the example design in `designs-template/`, and CI also
checks the one in `kzkt/`. With no path, it also reads the test fixtures and the testbeds, and it
reports their issues. With a release file, the command is `node kzkt.mjs <command>`.

Each version tag has a GitHub Release with a standalone `kzkt.mjs` and a package tarball. Nothing
goes to the npm registry. In CI:

```sh
curl -LO https://github.com/Dovalization/kzkt/releases/latest/download/kzkt.mjs
node kzkt.mjs check
```

That gets the latest release. To keep one version, put `download/v<version>` in place of
`latest/download`.

For a new designs repository, copy the folder `designs-template/`. It holds a workflow that does
this, an example design and a `kzkt.config.yaml` file. On a pull request, the workflow writes one
comment that says what the change does to each design, and it puts each issue on the line of the
design that causes it:

<img src="docs/media/readme/pull-request-annotation.png" alt="The Files changed view of a pull request that adds a payment provider to shop.design.yaml, with a call that retries three times and has no timeout. kzkt's check marks the line of the new call with the error Retries with no timeout.">

The exit code is the result:

- `0`: no issue at or above the threshold.
- `1`: issues, or a design that does not parse.
- `2`: the tool did not do its job, for example because of a bad flag.

A `kzkt.config.yaml` file at the root of the repository sets what fails a build:

- `failOn`: the threshold.
- `rules`: makes a rule an error, a warning or a note in this repository.
- `ignore`: the rules that do not fail a build.
- `gateProfiles`: the workload profiles that CI solves.

The output of `kzkt solve` is for people, and its layout can change. A program reads
`kzkt check --format sarif`.

In a clone, give pnpm `--silent`, as in
`pnpm --silent kzkt check --format sarif designs-template`. Without it, pnpm writes its own lines
to standard output before the result.

## Documentation

- [`docs/README.md`](./docs/README.md): a map of the documents, by folder.
- [`packages/kzkt/README.md`](./packages/kzkt/README.md): the engine and its command line.
- [`docs/reference/MODEL.md`](./docs/reference/MODEL.md): what the solver models and why, and the
  table of its errors (§9).
- [`docs/reference/FORMAT.md`](./docs/reference/FORMAT.md): the design file format, normatively.
- [`docs/adr/`](./docs/adr/): each decision, with the options that lost and why.
- [`docs/case-study/black-friday.md`](./docs/case-study/black-friday.md): a shop sized for its Black Friday
  peak, with the figures sourced, and what breaks first.
- [`docs/how-it-was-built.md`](./docs/how-it-was-built.md): how the project was built with AI coding
  sessions: the workflow, the gates and what they caught.
- [`CONTRIBUTING.md`](./CONTRIBUTING.md): how to install, test and propose a change.

## Licence

Apache-2.0, for every file. See [`LICENSE`](./LICENSE).

Product names are trademarks of their owners and are used only to identify the products.
