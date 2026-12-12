# KZKT

Assemble a system from typed blocks — app servers, caches, databases, queues,
proxies — connect them, and then **run it**. Turn traffic up and watch what
saturates, what queues, what cascades.

Read "Kaskat". Design files carry the `kzkt/` prefix, as in `kzkt/design@1`, and registry
files carry it too, as in `kzkt/component@1`. A file from before that line, with an `sdc/`
prefix, is refused: `docs/reference/FORMAT.md` §8.5 says how to convert one by hand.

A tool for **real systems, not interview practice**. It **sizes to the accuracy
of the numbers you give it**: on the bundled component defaults it reasons —
single points of failure, retry storms, which hop gives way first, and none of
those need an accurate absolute. Give it your own measured figures and the same
arithmetic sizes.

Where it still falls short, it says so rather than rounding up. At wide
parallelism and high load, the queueing approximation can read the median up to
14% low, in the unsafe direction. It can read the p99 up to 26% high.
`docs/reference/MODEL.md` §8 lists each known error. A hop costs nothing until
you price it, so a design that has not been told where its services sit is
modelled as one rack. And a fleet grows with the load only where you say it
does; otherwise it sheds, which is what a fixed fleet really does.

Overclaiming loses an engineering team permanently the first time they check a
number against reality.

> [!NOTE]
> Not released. The engine is not on npm yet, so the `npx kzkt` commands below
> describe the shipped interface rather than something you can run today.

## The canvas

![The ingest telemetry scenario swept from its own traffic to sixteen times it. The event store gives way first, at twice the load. At the top the board marks the event store and the telemetry firehose as saturated, and 86% of requests fail. p99 goes from 83 ms to 186 ms, with a peak of 533 ms at three times the load, where the ingest API queues.](./docs/media/traffic-sweep.gif)

Turn the traffic up and the board answers. Outlines go amber and then red,
utilisation climbs past a component's shedding threshold, and the headline p99
and error rate move with them — one design at every multiple of its own load, in
about five seconds. The sweep marks where each node gives way on the traffic
slider itself, so the distance between where you are and where it breaks is a
distance you can drag to.

That picture is the whole pitch, and it needs no install and no account to
understand. Everything below is what happens after it.

**Square-on camera: pan and zoom, never rotate or tilt.** The board plane is
viewed along its perpendicular, so scale is uniform and two identical nodes draw
at the same size wherever they sit — which is the point for a tool whose job is
comparing nodes at a glance. A pitched camera was built first and reversed;
`ROADMAP.md` has the argument.

Nodes carry their own status — outline coloured by state, a utilisation bar with
the component's shedding threshold ticked on it, latency and error readouts.
Select one and the inspector shows the solver's working: the equation, its named
terms, and which upstream edges brought the load. Nodes snap to the grid they
are drawn over, at a step you choose.

**An account is required to keep a design.** A visitor with no account can start
a design, import a file or open a scenario. The browser tab keeps that work
until the tab closes. `proxy.ts` gates every other route. `CLAUDE.md` invariant
12 and ADR-046 record the rule.

**And a design lives in a git repository.** Not a row in a database this project
runs: a real repository, with objects, refs and an index. One in your browser,
one at a Git provider, or the same one in both places, which is a clone and its
origin rather than two copies anything has to keep in step. Postgres held every
design until Phase 36 and holds none now.

## Designs are files, in your repository

A design is one file — `<name>.design.yaml` — holding the architecture, the
traffic it is asked to carry, and where the nodes sit. It lives next to the code
it describes, so a design change meets the same pull request, the same
reviewers and the same CI as everything else.

```yaml
schema: kzkt/design@1
title: Checkout write path
nodes:
  client:
    componentId: client
    replicas: 1
  orders:
    componentId: app-server
    replicas: 4
  records:
    componentId: nosql-store
    replicas: 2
edges:
  client-orders:
    from:
      nodeId: client
    to:
      nodeId: orders
    mode: sync
    fanout: 1
  orders-records:
    from:
      nodeId: orders
    to:
      nodeId: records
    mode: sync
    fanout: 3
    retry:
      attempts: 3
workload:
  rps: 1200
  requestClasses:
    orders:
      label: Orders
      entryNodeId: client
      traffic:
        share: 1
      kind: write
```

That is a complete design, in canonical form, and `kzkt check` has something to
say about it — `orders-records` retries with no timeout, so a slow datastore is
retried after an unbounded wait. Block style throughout and no flow mappings is
the format's own rule, not a preference: `kzkt fmt` writes exactly this.

[`docs/reference/FORMAT.md`](./docs/reference/FORMAT.md) is the format, normatively. It is public
API: files in this format live in repositories that outlive the build that wrote
them, so a field named wrong is named wrong for years.

## The gate

The engine ships as `kzkt`, and the command built on it fails a pull request
that makes an architecture worse — in your CI, with no account, no credentials
and no network.

```sh
npx kzkt check                 # every design in the repo, solved and reported
npx kzkt check infra/          # or just these
npx kzkt fmt --check           # canonical form, terraform fmt's job
npx kzkt version               # engine, registry and rules — a bug report needs all three
```

Exit codes are the interface. **0** nothing at or above the threshold; **1**
findings, or a design that does not parse; **2** the tool could not do its job —
bad flags, or a file from a build newer than yours. That third one matters: a
colleague's newer design arriving in an older CLI must not read as "your design
is broken".

`kzkt.config.yaml` at the repo root says what to gate on:

```yaml
failOn: error # error | warn | never
ignore: # still reported, no longer blocking
  - retry.without-timeout
gateProfiles: # which declared workload profiles CI runs
  - peak
```

The traffic is never a flag. The design's `workload:` section declares what
traffic exists and the config declares what you gate on, so a finding is never
quoted without the load that produced it.

This repository gates itself the same way —
[`.github/workflows/design.yml`](./.github/workflows/design.yml), against a real
design committed in `kzkt/`.

## Licence

**Apache-2.0, for every file.** See [`LICENSE`](./LICENSE). The engine in
`packages/kzkt/` carries its own copy because it ships alone, as the CLI.

The app was AGPL-3.0 until 2026-12-07, when KZKT stopped being planned as a
hosted product. ADR-041 has the decision, and ADR-016 the split it replaced.

## Running it

```bash
pnpm install
pnpm dev                 # next dev; compiles the registry first
```

**There is no service to start.** A Postgres in Docker and a migration step
stood between those two lines until Phase 36; a design is a file in a git
repository now, and the one in your browser is IndexedDB, which needs nothing
installed. `pnpm dev:up` and `compose.yaml` are gone rather than kept as a
convenience — a container nothing reads is a thing a new contributor starts,
waits for, and learns nothing from.

Copy `.env.example` to `.env.local` and set `AUTH_SECRET`. With
`DEV_SIGN_IN=1`, which the example already sets, that is enough to sign in
locally as any address. A GitHub App is needed only to sign in with GitHub or
push to a repository there, and a deployment always needs one. A deployment
also needs `WORKSPACE_KEY_SECRET`, which derives the key of each account's local
designs. Keep that value: if it is lost, those designs cannot be read again.

```bash
pnpm check               # format, lint, typecheck, test, style rules, build
pnpm test                # pure; needs nothing
pnpm test:stories        # every story rendered in Chromium, with axe
```

`test:stories` is deliberately outside `pnpm check` — it needs a Playwright
browser on disk, and a test that silently skips is worse than one that is
honestly absent. CI runs `pnpm check`; `test:stories` runs before each push, in
`.husky/pre-push`, and not in CI (ADR-043). `test:db` was the other one and went
with the database it named.

## Architecture

**Two trees: the engine the CLI ships, and the app.** The app depends on the
package; nothing goes the other way, and an ESLint fence proves it.

```
packages/kzkt/                                     ← the engine, imported as `kzkt/…`
  registry/      components/ rules/ scenarios/ — *.yaml, compiled at build time
  src/
    simulation/  solver, rules, workload, output — the core
    design/      the document: commands, diff, history, format
    scenario/    scenarios, SLOs, attempts, the gate
    registry/    ComponentDefinition, Rule, loader
    cli/         check, fmt, version — the ONE place allowed to touch a disk
src/                                               ← the app
  app/           routes, layouts, server actions
  components/    ALL React, by feature
  board/         projection, camera, picking, geometry, interaction
  git-provider/  the port: identity, repositories, trees, commits
  render/        Pixi — draws a resolved BoardViewState and nothing else
  scenario/      a scenario, its SLOs, and an attempt at one
  workspace/     git in the browser — repository, working tree, history
  shared/        lib/ (vocabulary)  utils/ (liftable)  infra/ (env, auth)
  stories/       Storybook — and every story also runs as a test
```

**Every context is pure except at four named seams** — `storage/`,
`interaction/`, `store.ts`, `cache.ts` — and `render/` takes a resolved
`BoardViewState` and reaches for nothing: no store, no solve, no registry load.

Enforced by `no-restricted-imports` in `eslint.config.ts`, over **packages as
well as folders**. A context may not import `react`, `pixi.js`, `zustand` or
`node:*`; `zod` is the one exception, because the schema is Zod. The impure side is what gets marked, so the rule fails closed — a new file
is fenced by default and has to earn its exemption.

This is not style. `solve()` being pure is what makes run history, design diff
and the solve cache possible, and a document that cannot be mutated headlessly
cannot be solved without a renderer. Two boundaries depend on file _content_
rather than path, so ESLint cannot express them and
`scripts/check-code-style.ts` does instead.

### The vocabulary

Three words, one hierarchy: a **workload** is what a design carries — a headline
rps plus the **segments** that make it up; each **segment** is one stream with
its own source, rate and kind (read, write, batch, …); **traffic** is the domain
word for the substance itself and is never a type of its own — it only ever
qualifies something else (a traffic segment, the traffic slider). A workload
contains segments; segments are traffic.

## Documents

| File                              | Authority                                                     |
| --------------------------------- | ------------------------------------------------------------- |
| `docs/reference/FORMAT.md`        | **The file format, normatively.** Public API.                 |
| `docs/reference/strategic-ddd.md` | **Canonical for structure.** Contexts, subdomains, glossary.  |
| `docs/reference/SCHEMA.md`        | How the schema works and why. Read before changing the types. |
| `docs/adr/`                       | Every decision, one per file, with what lost and why.         |
| `docs/evidence/`                  | What was measured, and the measurements that changed a plan.  |
| `ROADMAP.md`                      | **Sequencing and status.** Phases, and what is locked.        |
| `docs/roadmaps/`                  | One record per phase, and the interludes between them.        |
| `CLAUDE.md`                       | Invariants, stack, conventions, what not to do.               |
| `code-style.md`                   | TypeScript, React and Next conventions. Binding.              |
| `packages/kzkt/registry/`         | Real files that parse. Keep them valid — they are the corpus. |

`docs/adr/` records decisions **and the reasoning behind them**, including
options considered and rejected. If something looks arbitrary, the rationale is
in there — check before changing it.
