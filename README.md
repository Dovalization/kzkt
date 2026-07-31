# System Design Canvas

Assemble a system from typed blocks — app servers, caches, databases, queues,
proxies — connect them, and then **run it**. Turn traffic up and watch what
saturates, what queues, what cascades.

A tool for **real systems, not interview practice**. A **reasoning tool, not a
sizing tool**: good enough to find single points of failure, retry storms and
sync chains that cannot meet a latency budget; not good enough to answer
"twelve instances or fourteen."

Working title. `sdc/` is the committed identifier.

## Status

Phase 0 done. Boots to an empty dark board under a pitched camera — the grid
converges to a real vanishing point — with an inspector sidebar. No solver, no
components on the canvas, no camera controls yet.

Sequencing and status: [`ROADMAP.md`](./ROADMAP.md). Phase 1 in detail:
[`docs/MILESTONE-1.md`](./docs/MILESTONE-1.md). How it is going, bugs included:
[`DEVLOG.md`](./DEVLOG.md).

`src/render/projection.ts` is the camera seam: dependency-free, exact
closed-form inverse, and the only place the world-to-screen convention lives.
Picking will unproject the pointer into a world-space ray and intersect there —
never project candidates into screen space.

## Getting started

```bash
pnpm install
pnpm dev        # vite dev server
pnpm build      # tsc --noEmit && vite build
pnpm typecheck
pnpm lint
pnpm test
```

## Layout

```
src/
  state/         types, store, command reducer       <- the document
  render/        Pixi scene, view builders, geometry <- swappable
  interaction/   pointer/keyboard state machine, camera
  solve/         propagation, fixed point, rules     <- the differentiated part
  persistence/   IndexedDB, share encode/decode
  ui/            React chrome
registry/
  components/    *.yaml   <- the test corpus; keep it valid
  rules/         *.yaml
  scenarios/     *.yaml
docs/            DESIGN.md, SCHEMA.md, MILESTONE-1.md
tests/
```

`src/state/types.ts` is the **canonical schema**. `docs/SCHEMA.md` explains how
it works and why — read it before changing types.

## Layer boundaries are mechanical

`state/` must not import from `render/`, and `solve/` must not import from any
of `render/`, `interaction/`, `persistence/` or `ui/`. Both are enforced by
`no-restricted-imports` in `eslint.config.js`, for alias and relative forms
alike.

This is not style. `solve()` being pure is what makes run history, design diff
and the solve cache possible, and a document that cannot be mutated headlessly
cannot be solved without a renderer. The reference implementation this project
borrows its structure from violates the first rule in five files and pays
exactly that price.

## Documents

| File                  | Authority                                                     |
| --------------------- | ------------------------------------------------------------- |
| `src/state/types.ts`  | **Canonical.** The schema is whatever this file says.         |
| `docs/SCHEMA.md`      | How the schema works and why.                                 |
| `docs/DESIGN.md`      | Product rationale, competitive context, rejected options.     |
| `docs/MILESTONE-1.md` | What to build first.                                          |
| `CLAUDE.md`           | Invariants, stack, conventions, what not to do.               |
| `registry/`           | Real files that parse. Keep them valid — they are the corpus. |

## Open

Name. Registry migration strategy. Canonicalisation spec. Registry validator
CI. Async latency semantics. Whether scenarios survive as onboarding. When cost
modelling lands.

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
