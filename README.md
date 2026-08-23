# System Design Canvas

Assemble a system from typed blocks — app servers, caches, databases, queues,
proxies — connect them, and then **run it**. Turn traffic up and watch what
saturates, what queues, what cascades.

A tool for **real systems, not interview practice**. A **reasoning tool, not a
sizing tool**: good enough to find single points of failure, retry storms and
sync chains that cannot meet a latency budget; not good enough to answer
"twelve instances or fourteen."

Working title. `sdc/` is the committed identifier.

Three words, one hierarchy: a **workload** is what a design carries — a
headline rps plus the **segments** that make it up; each **segment** is one
stream with its own source, rate and kind (read, write, batch, ...); **traffic**
is the domain word for the substance itself and is never a type of its own —
it only ever qualifies something else (a traffic segment, the traffic slider).
A workload contains segments; segments are traffic.

## Status

Phase 0, Phase 1.5, and all six steps of Phase 1 are built.

Drop a client, an app server and a datastore on a pitched dark board, wire them
by dragging out of an output port, and turn the traffic up. Nodes carry their
own status: outline coloured by state, a utilisation bar with the component's
shedding threshold ticked on it, and a `%` + latency readout. Edges flow at a
rate set by throughput. Select any node and the inspector shows the solver's
working — the equation, its named terms, and which upstream edges brought the
load. Pan, zoom and tilt; undo everything; reload and find it as you left it.
Sign in with GitHub to save designs to an account.

At 5.5x on the seed chain the datastore reads 275% behind a red face while the
app server sits amber at 61% — queueing not because it lacks throughput, but
because every worker is blocked on a call to something saturated.

**What is not done is the question the milestone was written to ask.** The loop
runs; whether it is _fun to poke at_ has not been answered, and Phase 2 is gated
on it. Retries, timeouts and the fixed point come after — that is where
cascading failure stops being a feature and starts being emergent.

Sequencing and status: [`ROADMAP.md`](./ROADMAP.md). Phase 1 in detail:
[`docs/MILESTONE-1.md`](./docs/MILESTONE-1.md). How it is going, bugs included:
[`DEVLOG.md`](./DEVLOG.md).

## It works signed out

The canvas loads, runs and saves locally with no account and no network. An
account adds cloud save and nothing else.

That is invariant 12, and it is enforced rather than documented: with no auth
variables configured the app runs and the sign-in button is absent, not disabled.
The registry is compiled into the bundle at build time for the same reason —
putting it behind a server round trip would make the tool depend on one.

`src/board/projection.ts` is the camera seam: dependency-free, exact
closed-form inverse, and the only place the world-to-screen convention lives.
Picking will unproject the pointer into a world-space ray and intersect there —
never project candidates into screen space.

## Getting started

```bash
pnpm install
pnpm dev                 # next dev; compiles registry/*.yaml first
pnpm build               # same, then next build
pnpm check               # format, lint, typecheck, test, style rules, build
```

Everything above works with no configuration. Auth and cloud save are optional —
copy `.env.example` to `.env` and fill it in **completely or not at all**; setting
some of it is the one thing that fails, loudly, at boot.

```bash
pnpm dev:up              # Postgres + Redis in Docker, waits until both are healthy
pnpm exec prisma migrate dev
pnpm test:db             # integration tests, needs the above
pnpm dev:realtime        # the room server, in a second terminal — see below
```

`compose.yaml` serves three databases on one Postgres — `kzkt_dev`, `kzkt_test`
for `pnpm test:db`, and a shadow database for `prisma migrate dev` — plus the
Redis the realtime work uses. `.env.example` already carries the URLs it serves,
so there is nothing to copy out of the terminal. `pnpm dev:down` stops it;
`pnpm dev:reset` throws the data away and re-migrates from empty.

**`pnpm dev:realtime` is a local stand-in for one thing Vercel does and a laptop
cannot.** Presence, cursors and locks are served in production by
`/api/rooms/[designId]`, which upgrades the request with `@vercel/functions` —
and that reads a context the Vercel runtime injects, so the upgrade throws under
`next dev` (and under `vercel dev`, which shells out to it). The script serves
the same rooms on `ws://localhost:3100`, sharing every line of the room logic
with the route; only the upgrade differs. Skip it and the board is
single-player, which is a supported state rather than a broken one.

`pnpm test` is pure and needs nothing. `pnpm test:db` proves that one user cannot
read, overwrite or delete another's designs, and is deliberately not part of
`pnpm check` — CI has no database, and a test that silently skips is worse than
one that is honestly absent.

## Layout

Bounded contexts, one folder each. There is no `server/` folder — Next _is_ the
server, and `import "server-only"` marks that boundary better than a directory
name does.

```
src/
  app/           routes, layouts, server actions    <- global CSS lives here
  components/    ALL React: ui/ (shadcn), canvas/, inspector/, auth/, designs/
  simulation/    solver, rules, workload, output    <- the core
  design/        the document: commands, diff, hash, storage/
  board/         projection, picking, geometry, interaction/
  render/        Pixi — draws a resolved view state, reaches for nothing
  scenario/      problems, SLOs, attempts, the gate
  registry/      ComponentDef + Rule, loader, generated
  shared/        lib/ (vocabulary)  utils/ (liftable)  infra/ (env, db, auth)
registry/
  components/    *.yaml   <- the test corpus; keep it valid
  rules/         *.yaml
  scenarios/     *.yaml
prisma/          schema.prisma + migrations
docs/            strategic-ddd.md, DESIGN.md, SCHEMA.md, MILESTONE-*.md
tests/           pure; tests/components/ renders React; tests/db/ needs a database
```

Each context owns its schema — there is no barrel. `docs/strategic-ddd.md` names
the contexts, classifies the subdomains and draws the context map;
`docs/SCHEMA.md` explains how the types work and why.

## Context boundaries are mechanical

Every context is pure except at four named seams — `storage/`, `interaction/`,
`store.ts`, `cache.ts` — and `render/` takes a resolved `BoardViewState` and
reaches for nothing: no store, no solve, no registry load.

Enforced by `no-restricted-imports` in `eslint.config.ts`, over **packages as
well as folders**. A context may not import `react`, `pixi.js`, `zustand`,
`@prisma/client`, `idb-keyval` or `node:*`; `zod` is the one exception, because
the schema is Zod. The impure side is what gets marked, so the rule fails
closed — a new file is fenced by default and has to earn its exemption.

This is not style. `solve()` being pure is what makes run history, design diff
and the solve cache possible, and a document that cannot be mutated headlessly
cannot be solved without a renderer. The reference implementation this project
borrows its structure from lets its document reach the renderer and pays exactly
that price.

Two boundaries depend on file _content_ rather than path, so ESLint cannot
express them and `scripts/check-code-style.ts` does instead: a server component
importing the renderer, and a server-only module missing its marker.

## The gate

The engine ships as `kzkt`, and the command built on it fails a pull request that makes an
architecture worse — in your CI, with no account, no credentials and no network.

```sh
npx kzkt check                 # every design in the repo, solved and reported
npx kzkt check infra/          # or just these
npx kzkt fmt --check           # canonical form, terraform fmt's job
npx kzkt version               # engine, registry and rules — a bug report needs all three
```

Exit codes are the interface. **0** nothing at or above the threshold; **1** findings, or a
design that does not parse; **2** the tool could not do its job — bad flags, or a file from
a build newer than yours. That third one matters: a colleague's newer design arriving in an
older CLI must not read as "your design is broken".

`kzkt.config.yaml` at the repo root says what to gate on:

```yaml
failOn: error # error | warn | never
ignore: # still reported, no longer blocking
  - retry.without-timeout
gateProfiles: # which declared workload profiles CI runs
  - peak
```

The traffic is never a flag. The design's `workload:` section declares what traffic exists
and the config declares what you gate on, so a finding is never quoted without the load
that produced it.

This repository gates itself the same way — `.github/workflows/design.yml`, against a design
committed in `kzkt/`.

## Licence

**Two licences, and which one applies follows from the directory.** There is no manifest
to consult and nothing to be told.

| Directory        | Licence        | What it is                                                    |
| ---------------- | -------------- | ------------------------------------------------------------- |
| `packages/kzkt/` | **Apache-2.0** | The engine: solver, rules, registry schema and corpus, format |
| everything else  | **AGPL-3.0**   | The app: routes, canvas, renderer, persistence                |

The split is deliberate rather than a compromise. The engine ships as a CLI that runs in
other people's CI, and a copyleft licence there lands the friction exactly on the thing
adoption depends on — enterprises blanket-ban AGPL in a build pipeline. The app is the
hosted product, where AGPL protects it. `docs/GIT-NATIVE.md` has the argument, including
the two alternatives that were rejected.

**A structural answer to a legal question.** The boundary could have been a build step that
assembles the package from `src/` and a test that proves what ended up in it — which is
enforceable where a directory is not. A directory anyone can point at was chosen anyway,
because "is this file Apache or AGPL?" is a question a lawyer asks about a repository, not
about a bundle.

## Documents

| File                    | Authority                                                     |
| ----------------------- | ------------------------------------------------------------- |
| `docs/strategic-ddd.md` | **Canonical.** Contexts, subdomains, context map, glossary.   |
| `docs/SCHEMA.md`        | How the schema works and why.                                 |
| `docs/DESIGN.md`        | Product rationale, competitive context, rejected options.     |
| `ROADMAP.md`            | Sequencing, status, and what is locked.                       |
| `docs/MILESTONE-1.md`   | What to build first.                                          |
| `CLAUDE.md`             | Invariants, stack, conventions, what not to do.               |
| `code-style.md`         | TypeScript, React and Next conventions. Binding.              |
| `registry/`             | Real files that parse. Keep them valid — they are the corpus. |

## Open

Name. Registry migration strategy. Async latency semantics — async edges sit
outside the caller's budget, which is wrong for request/reply over a queue.
Whether scenarios survive as onboarding. When cost modelling lands.

Two things came off this list rather than being answered by drift.

**Registry validation.** `ComponentDef` is a Zod schema and the rules its shape
cannot express are checks on it, so a malformed component fails the build —
naming the file and the field — rather than in CI.

**The `Expr` escape hatch**, asked and declined at the Phase 2 gate. It stays
removed: nothing in the corpus used it, both documented examples turned out to
be behaviour the archetype already provides, and Phase 2 applies no pressure to
it either. Reinstating is one arm on a union, so the cost of waiting is nil.
Re-ask when a real component cannot be expressed by an archetype plus `affects`
— not on a schedule. `docs/DESIGN.md` §3.

Canonicalisation is narrowed rather than open. `src/design/canonical-form.ts`
settles it for the storage path; agreement across independent implementations is
what remains. Treat that file as a format decision — changing it changes what
every stored design compares as.

## Before writing more

- The `registry/components/*.yaml` seeds here were authored fresh — the
  `examples/` corpus the design docs reference was not part of the handoff. If
  it exists somewhere, prefer it.
- Watch the `Chaos` / `QUICK CHAOS` section of the another project
  walkthrough. It may already cover node-kill and blast radius, which narrows
  the failure-analysis gap this project is betting on.
- `another project` has no LICENSE file, which means all rights
  reserved. The aesthetic and the architectural pattern are fine to learn from;
  the code is not. Reimplement, never copy.
