# Designs

The system designs of this team, as files. KZKT opens each `*.design.yaml` file on its board, and
`kzkt check` runs on each pull request.

## What is in this repository

| File                                                     | What it does                                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [shop.design.yaml](shop.design.yaml)                     | An example design. Change it, or replace it with a design of your system                   |
| [kzkt.config.yaml](kzkt.config.yaml)                     | What the gate fails on, and the rules that it does not fail on                             |
| [.github/workflows/kzkt.yml](.github/workflows/kzkt.yml) | The gate: `kzkt check` and `kzkt fmt --check` on each push to `main` and each pull request |

The gate needs at least one design. With no design, `kzkt check` stops with "No designs found".

## The gate

The workflow downloads `kzkt.mjs` from a release of KZKT and runs it with Node. It needs no account
and no package registry. It uses the release v0.3.0, and it works when that release exists.
To use a newer release, change `KZKT_VERSION` in the workflow file.

To run the same check on your computer, download `kzkt.mjs` from the same release, then:

```sh
node kzkt.mjs check
node kzkt.mjs fmt --check
```

## Open a design on the board

Install the KZKT app on this repository on GitHub, then open it from the list of designs in KZKT.
