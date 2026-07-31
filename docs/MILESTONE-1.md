# Milestone 1 — the thing runs

**Goal:** drop a client, an app server and a database on a canvas, turn traffic up, and
watch the database saturate.

That's it. No retries, no rules, no AI, no scenarios. The point of this milestone is to
find out whether the core loop is fun. If watching a bar fill and a node go red isn't
satisfying at this scale, more features won't fix it.

Read `CLAUDE.md` first — the invariants there are not negotiable within this milestone.

**Phase 1.5 happened between steps 1 and 2** — Next.js, accounts, cloud save. It was
driven by career rather than product (`ROADMAP.md` records the reasoning), and it left
this milestone's goal untouched: the question below is still unanswered, and answering
it is still the only thing that matters here.

**Build order is 2 → 3 → 5 → 4 → 6**, not the order they are numbered below. Step 4's
own acceptance criterion is _"select an edge and change its fan-out, and the numbers
move"_, which cannot pass before the step 5 solver exists. Built in written order the
inspector ships twice: once to edit parameters against a static scene, again to display
`Derivation`. Step 3's node face already carries the replica `−/+` stepper, so the solver
can be driven without an inspector. The numbering is left alone because it is referenced
elsewhere.

---

## 1. Registry loading — DONE

Load `registry/components/*.yaml` into a typed `ComponentDef` map.

- `ComponentDef` is a Zod schema in `src/engine/schema.ts`, and the schema is canonical —
  a malformed component fails loudly, not lazily at solve with a NaN three layers away
- Phase 1.5 moved _where_ it fails. `scripts/build-registry.ts` compiles the YAML into a
  typed module and validates it, so a broken file now fails `pnpm build` rather than the
  page. The runtime still re-parses what the build emitted, so the generated module is
  untrusted input rather than a second source of truth
- Rules the shape cannot express are checks on the schema, so they fail at the same
  point: confidence coverage in both directions, and a component declaring no ports
- ~~Resolve `Expr` values with a sandboxed evaluator~~ — cut. Nothing used it and both
  documented examples were already archetype behaviour; whether the hatch should exist
  at all is now an open question in `docs/DESIGN.md` §3, to decide before Phase 2. It
  could not have worked as specified anyway: a formula over `params` depends on a node
  instance, so it is parse-at-load _and_ evaluate-at-solve, not resolve-at-load
- The corpus stays at the three in `registry/components/`. Adding `load_balancer`,
  `worker`, `queue` and `cache` takes it to seven and covers six of the seven
  archetypes — deferred to step 3 or 5, where there is something to see them do.
  (The original list here named `client`, which already exists, and so only reached six)

**Done when:** the registry loads, and a deliberately broken YAML file produces a clear
error naming the file and field. — Met. Fixtures in `tests/fixtures/broken/`, and the
build fails the same way.

## 2. Scene state + commands — DONE

- `Scene` per `src/engine/schema.ts`, held in a Zustand store under `src/store/`
- Every mutation goes through the `Command` union. **No direct state writes anywhere.**
- Command log with undo/redo. Snapshot every N commands
- Autosave to IndexedDB, debounced. **Local first and unconditional** — this is the path
  that has to work signed out, and it is not the cloud path with an account check on it
- New scenes start from `createSeedScene()` in `src/engine/new-scene.ts`, which already
  exists: a single `client` node, because contextual insertion can't place the first one
  and `TrafficClass.source` must name a node

Phase 1.5 built the server half of this ahead of time, which changes what is left rather
than what it does:

- `src/lib/designs.ts` already saves and loads a `Scene` per user, re-parsed with the
  canonical schema on write and scoped by owner inside the query
- `src/engine/content-hash.ts` already produces the content hash, `layout` excluded
- **What is missing is the store**, and the explicit save/open that connects it to the
  actions in `src/app/designs/actions.ts`

Keep the two paths distinct. IndexedDB is the autosave and cloud save is explicit,
last-write-wins, no sync and no CRDT — see `ROADMAP.md` under "Not scheduled".

**Done when:** you can add, move, connect, delete, undo all of it, reload the page, and
find it as you left it — signed out. Then sign in, save, and find it from another browser.

Met, both halves, driven through `window.sceneStore` in the browser because step 3 is what
gives the canvas edit affordances — the reducer, the history and the autosave are all
headless by design, and that dev handle is what proves it. Signed in through a GitHub
OAuth app, created a design, opened it, edited it, saved it, and watched the row's
`contentHash` move.

**The browser found a bug the whole suite missed.** Autosave wrote every document to one
key, so opening a cloud design silently overwrote an unsaved anonymous draft — and `/`
then showed the design _as_ your draft. Two documents, one slot, and the second ate the
first: exactly the failure "keep the two paths distinct" was meant to prevent. Fixed with
one slot per document (`sceneSlot`), covered by a regression test that runs two documents
at once, which is the thing no existing test did.

A cloud design's slot is written but not read back on open — the server scene wins,
because that is what was asked for by name. So unsaved local changes to a cloud design
survive a crash but are not surfaced. Choosing between a newer local copy and a newer
server one needs a prompt, and that is not this step.

Four things landed here that were not in the original list:

- `src/engine/scene-integrity.ts` — the invariants the reducer maintains, checked where a
  scene enters the system. `createSeedScene()` named `client` where the registry declares
  `traffic.client`, and every test passed because nothing resolved component ids
- The content hash split in two. `contentHash(scene)` answers _which design is this_;
  `solveKey(scene ⊕ workload ⊕ registry)` answers _have I computed this_ and arrives with
  the solver. Folded together, a design had no identity until someone set a workload, and
  the traffic slider changed what design you were looking at
- A refused autosave is quarantined rather than dropped, so a registry change cannot
  silently eat a local draft
- One autosave slot per document rather than one for "the scene", after the browser
  caught the two paths sharing a key

## 3. Canvas

Pixi v8. Dark, grid background.

- Pan, zoom, marquee select
- Nodes render as rounded rects with: label, replica count with `−/+`, a utilisation
  bar, and `%` + latency readout. That's the whole node face — the replica stepper is
  the only parameter frequent enough to earn permanent space
- Edges as curves with a direction indicator
- **Drag from an output port, release on empty canvas → insertion menu**, sorted by that
  port's `accepts`, with "show all" beneath. This is the primary way nodes get added
- Hit-testing in world space
- Dirty-set rendering while editing; ticker stopped when nothing is moving

**Done when:** building a five-node graph feels good with a mouse and nothing stutters.

## 4. Inspector

React sidebar, right-hand side. **Selection-driven, not node-driven.**

- Node selected → params from the `ComponentDef`, rendered by `ParamSpec.kind`
- **Edge selected → `fanout`, `mode`, `carries`, `share`.** Edges are first-class here;
  most of the failure model will live on them later
- Container selected → label and `kind`
- Writes go through commands, sparse — only touched keys land in `scene.params`
- Canvas pans to keep the selection clear of the panel

**Done when:** you can select an edge and change its fan-out, and the numbers move.

## 5. Forward-pass solver

`solve(SolveInput) → SolveResult`. Pure. Per-class from the start.

```
for each TrafficClass:
  rate = class.rate.share ? workload.rps × share × trafficFactor : class.rate.rps
  inject at class.source
  walk downstream: offered(next) += offered(current) × edge.fanout[class] × edge.share[class]

per node:
  capacity   = replicas × rpsPerReplica          (× shards ÷ (1 + keySkew) for datastores)
  utilisation = Σ offered / capacity
  latency    = serviceTime, degrading as utilisation → 1
  status     = idle | healthy | queueing | saturated | shedding

system p99 = Σ latency along the longest SYNCHRONOUS path
```

- Cache archetype: `offered_to_origin = offered × (1 − hitRate)`, reads only
- Async edges don't contribute to the caller's latency budget (see the open question in
  `CLAUDE.md` — flag it, don't solve it here)
- **Emit a `Derivation` per node.** Equation, named terms, contributing edges. From the
  first version, not later
- Cache results keyed by content hash

**Done when:** a client → app server → NoSQL chain at 1× is green, and at 8× the
database is red and the app server is queueing behind it.

## 6. Traffic controls

Top bar: play/stop, traffic multiplier, speed multiplier, and a per-class breakdown
readout. Edge dash animation at a rate proportional to throughput — switch to the live
ticker while running.

**Done when:** dragging the traffic slider makes the graph visibly change state in real
time.

---

## Explicitly out of scope

Retries, timeouts, circuit breakers, backpressure, the fixed-point solver, rules and
findings, scenarios and grading, any LLM call, share links, cost modelling, provenance,
ownership, containers beyond visual grouping.

All of it is designed for in `src/engine/schema.ts`. None of it belongs in milestone 1.

Content hashing came off this list early — Phase 1.5 needed it to store a design, so it
lives in `src/engine/content-hash.ts` now. Share links, which were the other reason to
want it, are still out.

## The check at the end

Build a small design and turn the traffic up. If the answer to "is this fun to poke at?"
is no, stop and work out why before building milestone 2. The strategy in `DESIGN.md`
rests entirely on this loop being compelling — everything downstream is elaboration.
