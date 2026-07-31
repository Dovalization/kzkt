# Milestone 1 — the thing runs

**Goal:** drop a client, an app server and a database on a canvas, turn traffic up, and
watch the database saturate.

That's it. No retries, no rules, no AI, no scenarios, no persistence beyond a local
autosave. The point of this milestone is to find out whether the core loop is fun. If
watching a bar fill and a node go red isn't satisfying at this scale, more features
won't fix it.

Read `CLAUDE.md` first — the invariants there are not negotiable within this milestone.

---

## 1. Registry loading

Load `registry/components/*.yaml` into a typed `ComponentDef` map at startup.

- Validate against `src/state/types.ts` — a malformed component fails loudly at load, not lazily
  at solve
- Resolve `Expr` values with a sandboxed evaluator: `params`, `replicas`, `workload` in
  scope, nothing else. No loops, no calls, no property assignment
- Start with the three in `registry/components/`. Add `client`, `load_balancer`,
  `worker`, `queue` — seven total is enough to build something interesting

**Done when:** the registry loads, and a deliberately broken YAML file produces a clear
error naming the file and field.

## 2. Scene state + commands

- `Scene` per `src/state/types.ts`, held in a store (nanostores or Zustand — pick one, it doesn't
  matter much at this size)
- Every mutation goes through the `Command` union. **No direct state writes anywhere.**
- Command log with undo/redo. Snapshot every N commands
- Autosave to IndexedDB, debounced
- New scenes seed a single `client` node — contextual insertion can't place the first
  one, and `TrafficClass.source` must name a node

**Done when:** you can add, move, connect, delete, undo all of it, reload the page, and
find it as you left it.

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
- **Emit a `Derivation` per node.** Formula, named terms, contributing edges. From the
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
findings, scenarios and grading, any LLM call, share links, content hashing, cost
modelling, provenance, ownership, containers beyond visual grouping.

All of it is designed for in `src/state/types.ts`. None of it belongs in milestone 1.

## The check at the end

Build a small design and turn the traffic up. If the answer to "is this fun to poke at?"
is no, stop and work out why before building milestone 2. The strategy in `DESIGN.md`
rests entirely on this loop being compelling — everything downstream is elaboration.
