# System Design Canvas roadmap

Assemble a system from typed blocks, connect them, and run traffic through it to
find structural failures. A reasoning tool for real systems — not a sizing tool,
and not interview prep.

This file owns **sequencing and status**. `docs/DESIGN.md` owns the reasoning
behind the order; where the two touch, the rationale lives there and the state
lives here. Open questions are tracked in `CLAUDE.md` under "Open, deliberately"
and expanded in `docs/DESIGN.md` §9 — not duplicated here.

Phases 1 and 2 are the differentiated part. Everything after is table stakes.

## Design decisions (locked)

Locked means settled with reasoning recorded, not merely current. Reopening one
is a decision, not a preference — see `docs/DESIGN.md` before relitigating.

- **Real systems, not interview prep.** The practice-with-AI-feedback wedge is
  occupied by a free product with a working simulator. Scenarios survive as
  onboarding and solver fixtures; the wedge is abandoned.
- **A reasoning tool, not a sizing tool.** Good enough to find single points of
  failure, retry storms and impossible latency budgets. Not good enough to say
  twelve instances or fourteen — and the UI must never imply otherwise.
- **Seven archetypes.** `client`, `proxy`, `service`, `datastore`, `cache`,
  `queue`, `stream`. Contributors set numbers, never behaviour. An eighth is an
  engine change and should be rare.
- **Load propagates as a per-class vector**, from the first commit. Scalar to
  vector is the one retrofit that touches every line of the solver.
- **`solve()` is pure.** No clock, no ambient state, no unseeded RNG. Run
  history, design diff and the solve cache all depend on it.
- **Scene params are sparse**, and **workload is not part of the Scene** — it is
  a pinned input to `solve()`.
- **All mutations are serialisable commands.** Undo, diff and run history are
  one mechanism, not three.
- **`accepts` ranks, never forbids.** It sorts the insertion menu; it cannot
  block a connection. Gates contradict always-simulable.
- **Inspector is a sidebar, selection-driven** — nodes, edges and containers.
  Never a modal: you cannot occlude the system while someone pokes it.
- **Drag-from-port is the primary insertion affordance**, with `/` as the
  accelerator and the full palette closed by default.
- **Capacity numbers carry a confidence tier.** Motivated by contribution
  review — `rpsPerReplica: 40000` in a PR is unreviewable without one.
- **Share links are a dense export with a content hash** over the canonical
  semantic form, `layout` excluded.
- **Dark spatial vector, pitched camera.** The board plane is z = 0 projected
  through a camera pitched down at it. The aesthetic being borrowed is earned by
  that camera; taking it flat would take the half that does not work.
- **Layer boundaries are mechanical.** `state/` cannot import `render/`;
  `solve/` cannot import `render/`, `interaction/`, `persistence/` or `ui/`;
  neither can import `registry/`. Enforced by eslint, not by discipline.
- **The schema is canonical, and it is Zod** for everything parsed from outside
  the process. Solver output stays plain interfaces — nothing parses it, and it
  is emitted per node per solve. A rule the shape cannot express belongs on the
  schema as a check, so it fails at load rather than in CI.

## Phases

### Phase 0 — Scaffold (done)

Vite + TypeScript strict + PixiJS v8 + React 19 + Zustand + Vitest. Full source
layout, registry directories, three seed component definitions, and the layer
boundaries enforced from the first commit rather than added later.

The pitched-camera projection landed here rather than in Phase 1, because every
view derives its screen geometry from the projector — retrofitting that onto a
transform-based renderer is a rewrite, not a refactor.

Boots to an empty dark board whose grid converges to a real vanishing point.

### Phase 1 — The thing runs (in progress)

**Goal:** drop a client, an app server and a database on a canvas, turn traffic
up, and watch the database saturate. No retries, no rules, no AI, no scenarios.
Full task breakdown and acceptance criteria in `docs/MILESTONE-1.md`.

| Step                                                 | State |
| ---------------------------------------------------- | ----- |
| 1. Registry loading                                  | done  |
| 2. Scene state and commands                          | next  |
| 3. Canvas — pan, zoom, marquee, insertion menu       |       |
| 4. Inspector — nodes _and_ edges                     |       |
| 5. Forward-pass solver, per-class, with `Derivation` |       |
| 6. Traffic controls                                  |       |

**The check at the end is the whole bet.** Build a small design, turn the
traffic up, and ask whether it is fun to poke at. If the answer is no, stop and
work out why before Phase 2 — everything downstream is elaboration on this loop
being compelling.

### Phase 2 — Retries, timeouts, and the fixed point

Where propagation stops being a forward pass. Offered load depends on downstream
failure rate; downstream failure rate depends on offered load, so it iterates to
a fixed point. Three things then fall out of the algorithm rather than being
built as features: cascading failure is emergent, non-convergence _is_ the retry
storm, and circuit breakers become legible because a breaker is what caps the
iteration.

This is the most differentiated work in the project.

### Phase 3 — Rules and the matcher

Six rules, not sixty. Severity-ranked, collapsed by default, plus explicit
interrogation modes — what breaks if this dies, where is my bottleneck at 10x,
compare this to before I added the queue.

### Phase 4 — Scenarios, beats, and grading

The cold-start demo and onboarding path, plus solver test fixtures. Practice
mode takes workload and SLOs from the Scenario; team mode takes them from the
Scene. Mode is a session concern and must never leak into the document format.

### Phase 5 — Circuit breakers, fallbacks, cost

Cost is the axis a free competitor does not have: 53 replicas is a very
different decision at a given monthly spend.

## Not scheduled

Deliberately unsequenced until earlier phases settle — listing them here so they
are not mistaken for oversights.

- Team mode and the ownership layer — the paid version, and the least explored
- Import from a repo, IaC or OTel — shapes the roadmap story more than the code
- LLM narration and grading. Explains and grades only; it never touches numbers
- ~~Registry validator CI~~ — landed early, as schema checks rather than a
  separate script. A contributor now sees the failure at load, not in review
- Open-sourcing the schema as a format others build on
