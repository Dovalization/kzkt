# CLAUDE.md

## What this is

A canvas where you assemble a system from typed blocks — app servers, caches, databases,
queues, proxies — connect them, and then **run it**. Turn traffic up and watch what
saturates, what queues, what cascades.

It is a tool for **real systems**, not interview practice. That wedge is occupied by a
free competitor. Copy, defaults and examples should read like a tool for a team that
runs something, not a study aid.

It is a **reasoning tool, not a sizing tool**. Good enough to find structural problems —
single points of failure, retry storms, sync chains that can't meet a latency budget —
and not good enough to answer "twelve instances or fourteen." Never let the UI imply
otherwise. Overclaiming loses an engineering team permanently the first time they check
a number against reality.

## Documents

| File                  | Authority                                                         |
| --------------------- | ----------------------------------------------------------------- |
| `src/state/schema.ts` | **Canonical.** The schema is whatever this file says.             |
| `docs/SCHEMA.md`      | How the schema works and why. Read before changing the types.     |
| `docs/DESIGN.md`      | Product rationale, competitive context, rejected options.         |
| `ROADMAP.md`          | **Sequencing and status.** Phases, and what is locked.            |
| `DEVLOG.md`           | Narrative log, one entry per phase. Written as it happens.        |
| `docs/MILESTONE-1.md` | Phase 1 in detail — tasks and acceptance criteria.                |
| `registry/`           | Real files that parse. Keep them valid — they're the test corpus. |
| `code-style.md`       | TypeScript and React conventions, carried over from arch-type.    |
| `docs/pixi-notes.md`  | Pixi v8 traps found here. Not an API reference — use `context7`.  |

`docs/DESIGN.md` records decisions **and the reasoning behind them**, including options that
were considered and rejected. If something looks arbitrary, the rationale is in there —
check before changing it. Don't relitigate settled decisions without saying so
explicitly.

## Invariants

These are cheap to honour now and expensive to retrofit. Violating one is not a style
disagreement, it's rework.

1. **`solve()` is pure.** Same input, same output. No clock, no ambient state, no
   unseeded RNG. Run history, diff and the solve cache all depend on this.
2. **Load propagates as a per-class vector**, never a scalar — from the very first
   commit. Scalar→vector is the one retrofit that touches every line of the solver.
3. **Scene params are sparse.** Only what the user touched. Never write a resolved
   default into a scene.
4. **Workload is not part of the Scene.** It's a pinned input to `solve()`.
5. **Layout is a sidecar.** Deleting `scene.layout` entirely must leave a valid,
   simulable scene. No renderer state in the semantic model — no sprite coords, no
   pixel offsets, no z-order.
6. **Every scene is always simulable.** No required fields, no validation gates, no
   "configure this node before continuing." Incompleteness lowers confidence, never
   availability.
7. **`accepts` ranks, never forbids.** It sorts the insertion menu. It must not block a
   connection. Questionable topologies get a Rule finding, not a hard stop.
8. **All mutations are serialisable `Command`s.** Undo, diff and run history are one
   mechanism. An ad-hoc inverse-operation stack gets you undo and then two rewrites.
9. **Component behaviour is archetype-driven.** Contributors set numbers; they never
   write behaviour. Adding an eighth archetype is an engine change and should be rare.
10. **Text params never reach the solver.** They're for the language layer. Keeping that
    boundary sharp is what stops LLM plausibility leaking into the numbers.
11. **The content hash covers the canonical semantic form, `layout` excluded.** Moving a
    node must not change a design's identity.
12. **The deterministic engine runs client-side.** Only LLM narration needs a server. The
    tool works fully offline; AI is an enhancement, never a dependency.

## Stack

- TypeScript, Vite
- **PixiJS v8** for the canvas, **React** for the chrome (inspector, panels, findings)
- No backend in v1. IndexedDB for persistence, compressed URL for sharing
- YAML for component/rule/scenario files
- Dark spatial vector aesthetic — grid background, tilted group planes, chrome that
  collapses to a contextual bar. Not isometric, not pixel art.
- **Pitched camera, not flat top-down.** _(DECIDED.)_ The board plane is z = 0 in a 3D
  world, projected through a pinhole camera pitched down at it — the grid converges to a
  real vanishing point, and `height` lifts nodes and group planes off the plane. All of
  it goes through `src/render/projection.ts`, which is dependency-free with an exact
  closed-form inverse. That inverse is what makes world-space picking possible: unproject
  the pointer into a world-space ray and intersect there, never project N candidates into
  screen space.

**Rendering has two modes.** Dirty-set, render-on-demand while editing (ticker stopped);
live ticker while simulating. Get this in early — retrofitting it is unpleasant.

## Layout

```
src/
  state/         schema, store, command reducer    ← the document
  registry/      load + validate registry/*.yaml
  render/        Pixi scene, view builders, geometry ← swappable
  interaction/   pointer/keyboard state machine, camera
  solve/         propagation, fixed point, rules   ← the differentiated part
  persistence/   IndexedDB, share encode/decode
  ui/            React chrome
registry/
  components/    *.yaml
  rules/         *.yaml
  scenarios/     *.yaml
```

`state/` must not import from `render/`. That's the renderer-agnostic invariant made
mechanical — **already enforced** by `no-restricted-imports` in `eslint.config.js`, for
alias and relative forms alike. `solve/` is fenced the same way against `render/`,
`interaction/`, `persistence/` and `ui/`, because invariant 1 says it is pure.

Both are also fenced against `src/registry/`. Loading is one-directional: `registry/`
depends on the schema, the schema never depends on the loader, and the solver receives
`ComponentDef`s as arguments rather than fetching them.

The reference implementation violates the first rule in five files, and as a result its
document cannot be mutated headlessly and no mutation is testable without Pixi. Do not
"temporarily" disable these rules.

## Conventions

- Hit-testing in world space, not through Pixi's event tree
- Before touching the renderer, read `docs/pixi-notes.md` — v8 traps that cost real time
  here and are in no documentation. Use `context7` for Pixi API questions; that file
  deliberately does not duplicate the API surface
- No `any` in `state/` or `solve/`. `strict: true`
- Zod is canonical for anything parsed from outside the process — registry YAML,
  IndexedDB, share links. Below the `Solver output` divider in `src/state/schema.ts`
  nothing is ever parsed, so those stay plain interfaces: they erase at build time,
  keeping `solve/` free of a runtime import. Schema and inferred type share a name
  (`const ComponentDef` / `type ComponentDef`); no `Schema` suffix
- A rule the shape cannot express belongs on the schema as a check, not in a test. It
  then fails at load, where a contributor sees it, rather than only in CI
- The solver emits a `Derivation` per node from the start — equation, named terms,
  contributing edges. Not just the final number. Retrofitting means re-running
  instrumented, by which point trace and computation have drifted apart
- Prefer editing `registry/` over inventing new fixtures; it's the corpus, and
  `tests/registry-corpus.test.ts` guards it. The one exception is deliberately
  malformed files, which live in `tests/fixtures/broken/` — a corpus that fails to
  load is not a corpus. Note the `examples/` folder the design docs
  refer to was not part of the handoff — the three seed components were authored fresh
- Component summaries use the `doesNot` field honestly. "A cache does NOT help writes"
  teaches more per word than three paragraphs of definition

## Do not

- Do not add a "configure before you can run" step anywhere
- Do not put node properties in a modal. Sidebar, selection-driven, nodes _and_ edges
- Do not build discrete-event simulation. Closed-form propagation plus a fixed point
- Do not copy code from `another project` — no LICENSE, all rights reserved.
  The aesthetic and the architectural pattern are fine; the code is not
- Do not let the LLM layer compute or adjust numbers. It explains and grades only
- Do not hardcode components, rules or scenarios. Everything loads from `registry/`

## Open, deliberately

Don't resolve these silently — flag them.

- Project name
- **Whether the `Expr` escape hatch should exist at all.** Removed rather than
  implemented — nothing used it and both documented examples were already archetype
  behaviour. The real question is whether a component that needs a formula is evidence
  of a missing expression language or of a missing archetype. `docs/DESIGN.md` §3;
  decide before Phase 2
- Whether the original `examples/` corpus exists anywhere; the seeds are stand-ins
- Registry migration strategy for `schema: "sdc/thing@1"`
- Canonicalisation spec: key ordering, number normalisation, float handling
- Registry validator: `confidence` coverage can't be type-enforced, needs CI
- Async latency semantics — async edges currently sit outside the caller's budget
  entirely, which is wrong for request/reply-over-a-queue
- Whether scenarios survive as onboarding material
- Whether cost modelling lands day one or after the solver settles
