<p align="center">
  <picture> <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/{{REPOSITORY}}/{{TAG}}/public/brand/kzkt-wordmark-on-dark.svg"> <img src="https://raw.githubusercontent.com/{{REPOSITORY}}/{{TAG}}/public/brand/kzkt-wordmark-on-light.svg" width="200" alt="KZKT"> </picture>
</p>

Version {{VERSION}} of the `kzkt` engine and its command line tool. It is the same engine that runs the board at [kzkt.doval.dev](https://kzkt.doval.dev): it solves a design file, says what saturates, what queues and what cascades, and fails a build on the issues you choose. It needs Node and nothing else: no account, no credentials, no network.

<img src="https://raw.githubusercontent.com/{{REPOSITORY}}/{{TAG}}/docs/media/readme/check-finding.png" width="832" alt="A terminal. One command raises the traffic of shop.design.yaml, the example of designs-template, from 400 to 8500 requests a second. kzkt check then reports one error and one warning, and exits with code 1.">

## Run it

```sh
curl -LO https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/kzkt.mjs
node kzkt.mjs check
```

| Command                     | What it does                                                    |
| --------------------------- | --------------------------------------------------------------- |
| `kzkt check [paths…]`       | Solves each design and reports what the rules say               |
| `kzkt diff <base> [paths…]` | Says what changed against the same paths in a base directory    |
| `kzkt solve [paths…]`       | Solves each design and prints its figures, for a person to read |
| `kzkt explain [id]`         | Says what an issue means. With no id, it lists them             |
| `kzkt fmt [paths…]`         | Writes each design in canonical form                            |
| `kzkt version`              | Prints the versions of the engine, the registry and the rules   |

The exit code is the result: `0` no issue at or above the threshold, `1` issues or a design that does not parse, `2` the tool did not do its job. A program reads `kzkt check --format sarif`.

For a new designs repository, copy [`designs-template/`](https://github.com/{{REPOSITORY}}/tree/{{TAG}}/designs-template): a workflow that runs this release in CI, an example design and a `kzkt.config.yaml`.

## Use it as a package

```sh
npm install https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/kzkt-{{VERSION}}.tgz
```

```ts
import { solve } from "kzkt";
```

The package has one entry point. It exports `solve`, the rule pipeline, the design format and the registry. Nothing goes to the npm registry.

## What is in it

- **The rules, components and scenarios of the registry**, compiled into the file. A rule reports, for example, retries with no timeout, a retry storm, a consumer that cannot keep up, or one replica holding state. `kzkt explain` lists them all.
- **A closed-form queueing model** (Kingman on Erlang-C, with a fixed point for retries). Its error is measured against an event simulation, and the table is in [MODEL.md §9](https://github.com/{{REPOSITORY}}/blob/{{TAG}}/docs/reference/MODEL.md#9-what-the-event-simulation-measures). What it still gets wrong is listed in [§8](https://github.com/{{REPOSITORY}}/blob/{{TAG}}/docs/reference/MODEL.md#8-known-defects-and-open-decisions).
- **SARIF output**, so GitHub code scanning shows each issue in the design file, on its line where it has one.
- **`kzkt diff`** says what a pull request does to a design's figures: p99, errors, throughput, and each node that moved.
- **The design format `kzkt/design@1`**, specified in [FORMAT.md](https://github.com/{{REPOSITORY}}/blob/{{TAG}}/docs/reference/FORMAT.md). Each figure can say what it rests on (`measured`, `derived` or `assumed`), and `observed` keeps what production shows beside it.

Tested on Node 24. What changed in this version is in [CHANGELOG.md](https://github.com/{{REPOSITORY}}/blob/{{TAG}}/packages/kzkt/CHANGELOG.md).

## Check the download

GitHub shows the sha256 of each file below. `node kzkt.mjs version` prints `{{VERSION_LINE}}`.

Each file has a build provenance attestation, signed by the release workflow. To check it:

```sh
gh attestation verify kzkt.mjs --repo {{REPOSITORY}}
```
