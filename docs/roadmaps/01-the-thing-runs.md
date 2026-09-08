# Phase 1 — the thing runs

**Goal:** drop a client, an app server and a database on a canvas, turn traffic up, and
watch the database saturate.

That's it. No retries, no rules, no AI, no scenarios. The point of this milestone is to
find out whether the core loop is fun. If watching a bar fill and a node go red isn't
satisfying at this scale, more features won't fix it.

Read `CLAUDE.md` first — the invariants there are not negotiable within this milestone.

**Phase 1.5 happened between steps 1 and 2** — Next.js, accounts, cloud save. It was
driven by career rather than product (`ROADMAP.md` records the reasoning), and it left
this milestone's goal untouched: the question below is still unanswered, and answering
it is still the only thing that matters here. That remains true now the building is
finished — the loop runs, and whether it is worth running is a separate question.

**All six steps are built.** What is left in this milestone is the check at the end, and
it is deliberately not a build task — see the last section.

**Build order was 2 → 3 → 5 → 4 → 6**, not the order they are numbered below. Step 4's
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
  at all is now an open question in `docs/evidence/design-doc.md` §3, to decide before Phase 2. It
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

## 3. Canvas — DONE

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
— Met, with the node face finished in step 6 rather than here. The bar and the `%`
readout need a solver, which did not exist yet; what landed here was the frame, the
stepper, the ports and the picking. Camera gained tilt alongside pan and zoom.

## 4. Inspector — DONE

React sidebar, right-hand side. **Selection-driven, not node-driven.**

- Node selected → params from the `ComponentDef`, rendered by `ParamSpec.kind`
- **Edge selected → `fanout`, `mode`, `carries`, `share`.** Edges are first-class here;
  most of the failure model will live on them later
- Container selected → label and `kind`
- Writes go through commands, sparse — only touched keys land in `scene.params`
- Canvas pans to keep the selection clear of the panel

**Done when:** you can select an edge and change its fan-out, and the numbers move.
— Met, verified by hand: changing `api → db` fan-out from 1 to 3 moved the store from
2,000 to 6,000 rps, and the node panel showed it live with the derivation behind it.

Params render by `ParamSpec.kind` through a lookup keyed on the union, so adding a kind
makes the file fail to compile rather than silently fall through. Container selection is
still unbuilt — containers are visual grouping only in this milestone — and the canvas
does not yet pan to keep the selection clear of the panel.

**The browser found two bugs no test would have.** The workload names its source node;
the store built one against the seed scene at mount and the restored draft then replaced
the scene underneath it, leaving `source` pointing at a node that no longer existed — so
no traffic entered the graph at all, which reads as a broken solver rather than a broken
reference. And new edges carried `fanout: { byClass: { default: 1 } }`, declaring a class
literally named `default`, which worked only because ours happens to be. Same shape as the
seed-scene component id in step 2: a value that was wrong but indistinguishable from
correct, because the only data exercising it happened to match.

## 5. Forward-pass solver — DONE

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
database is red and the app server is queueing behind it. — Met, and covered by tests.

Two things arrived that were not on this list. Load propagates by iterating to a fixed
point rather than in one topological sweep, because nothing stops someone drawing a
cycle; non-convergence is reported as a finding, not thrown. And latency uses `S/(1−ρ)`
— M/M/1's p99 scaling given the registry states an unloaded p99 — which is flat while
there is headroom and vertical as it runs out. Its assumptions are now named in the code
rather than implicit: one latency number covers both served and shed requests, and past
the ρ=0.985 clamp it is `status` and `queueDepth` carrying the saturation signal.

**Backpressure was claimed before it existed.** Latency resolved across the graph _after_
status was computed, so the concurrency check only ever saw a node's own service time and
the wait on a downstream call never reached it. `concurrency` is per replica, as
`CapacitySpec` says outright, and was used raw. The two masked each other — fix the
ordering alone and the understated limit pushes 1× traffic over the line, breaking "green
at 1×". The app server queueing at 8× had been passing for the wrong reason. The test that
isolates it now runs twenty replicas at 27% utilisation, comfortable by every measure
except that every worker is blocked on a saturated store.

## 6. Traffic controls — DONE

Top bar: play/stop, traffic multiplier, speed multiplier, and a per-class breakdown
readout. Edge dash animation at a rate proportional to throughput — switch to the live
ticker while running.

**Done when:** dragging the traffic slider makes the graph visibly change state in real
time. — Met, verified in the browser: at 5.5× the store reads 275% with a red face and a
full bar, the app server is amber at 61%, and the bar reports 38.2% shed.

Three places where the obvious reading of a control would be wrong, so each is stated
rather than left to be discovered:

- **Play/pause animates the flow.** It does not start or stop a simulation. The solver is
  steady-state and has no clock, so the numbers are identical either way. Turning the
  traffic off is what the multiplier at 0 is for.
- **Speed scales the render clock only.** Nothing time-shaped reaches `solve()`, which
  would cost its purity for no gain.
- **A class with an absolute rate holds still while the slider moves everything else.**
  Correct — turning up user traffic does not speed up your nightly batch job — but it
  reads as a stuck number, so the breakdown marks it `fixed`.

The dash rate is logarithmic rather than linear. A linear rate has to be calibrated
against an assumed traffic level, and the whole point of the slider is to cross orders of
magnitude; a log rate keeps 200 rps and 200,000 rps both legible and still different.

The node face was finished here rather than in step 3, since the bar and the `%` readout
had nothing to show until the solver existed. `shedAbove` is ticked on the bar's track
from the registry, which is what makes it more than a progress indicator — without it,
85% and 95% both read as "quite full". The offered rps came back off the face: three
numbers overflowed 168 world units at every zoom, and it is one click away in the
inspector next to the derivation that explains it.

---

## Explicitly out of scope

Retries, timeouts, circuit breakers, backpressure, the fixed-point solver, rules and
findings, scenarios and grading, any LLM call, share links, cost modelling, provenance,
ownership, containers beyond visual grouping.

All of it is designed for in `src/engine/schema.ts`. None of it belongs in milestone 1.

Content hashing came off this list early — Phase 1.5 needed it to store a design, so it
lives in `src/engine/content-hash.ts` now. Share links, which were the other reason to
want it, are still out.

Two came off the list during step 5, both as consequences rather than decisions.
**Backpressure** is modelled, because Little's Law falls out of a concurrency limit the
schema already declared, and leaving it out would have meant a node reporting healthy
while every worker sat blocked. And the propagation loop **iterates to a fixed point**,
because a topological sweep needs a DAG and nothing stops someone drawing a cycle. That
is not the Phase 2 fixed-point solver: the retry storm it was named for multiplies
_attempts_ past any capacity, and that needs the retry model. What exists is the bounded
walk that makes a cycle terminate instead of overflowing the stack.

## The check at the end — ANSWERED YES, 2026-08-01

Build a small design and turn the traffic up. If the answer to "is this fun to poke at?"
is no, stop and work out why before building milestone 2. The strategy in `DESIGN.md`
rests entirely on this loop being compelling — everything downstream is elaboration.

**Answered by Guilherme, at the canvas: it's fun.** Milestone 1 is closed and Phase 2 is
unblocked.

Left short on purpose. The value of this gate was that it got asked as a real question
before the answer was assumed, not that the answer arrived with an essay attached — and
the mechanical half was never what was in doubt. That half: the slider moves, the store
goes red before the app server does, the app server goes amber for a reason the derivation
can explain, and nothing stutters.

Worth keeping the shape of this section for the next milestone. The question was written
down before the work started, kept out of the hands of the person who did the work, and
answered separately at the end. A "yes" that was never actually tested is how a project
spends six months elaborating a loop nobody enjoyed.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 1, step 1 — Deleting the feature instead of building it

The step was meant to be three things: load the component YAML, validate it, and
build a sandboxed evaluator for the schema's expression escape hatch. Two of
those happened. The third turned out to be the interesting part.

#### The schema was a promise nothing kept

`src/state/types.ts` was 775 lines of carefully-argued TypeScript, and
TypeScript stops existing at build time. So the one thing that actually read a
component file — the corpus test — did `parse(...) as ComponentDef`, an unchecked
cast, and then re-declared the seven archetypes by hand so it had something to
compare against. A canonical schema, and a copy of it two directories away that
could drift without anyone noticing.

Zod is now canonical. Not for everything, though, and the line is the more
interesting decision. The file already carried a section divider reading
_"Solver output — derived, never persisted"_, and that turns out to be exactly
where validation stops mattering: above it is contributor YAML, IndexedDB and
share links, all genuinely untrusted; below it is what `solve()` returns.
Nothing ever parses a `SolveResult` — purity means results are re-derived rather
than stored — so a schema there would be a runtime object that never runs. It
would also drag a runtime import into `solve/`, the one layer this project most
wants to stay pure and cheap, purely so it could name its own return type.

The document knew where its own seam was. It just hadn't been asked.

#### The two checks that pay for the whole exercise

Some rules a shape cannot express. The old test knew one: every capacity number
must cite a confidence tier, because `rpsPerReplica: 40000` in a pull request is
unreviewable without one.

Writing it as a schema check surfaced the direction nobody had checked — a tier
cited for a field the component _doesn't set_. That one is worse, because it
fails silently and looks like diligence. A `confidence` block mentioning
`hitRate` on a component with no hit rate reads as care and means nothing.

Both now fail at load, which matters more than it sounds: a contributor sees the
message while editing the file, not in a review comment three days later.

#### The feature that didn't survive its own evidence

Then the escape hatch: `Expr`, `{ expr: "50000 * params.shardCount" }`,
evaluated in a sandbox with `params`, `replicas` and `workload` in scope. The
milestone said build a sandboxed evaluator. It was the largest and riskiest
piece of the step — tokeniser, parser, AST, and a sandbox that has to be right
the first time.

Before writing it, three things were worth checking.

**Nothing used it.** Every capacity value in every seed component is a plain
number.

**Both documented examples were already archetype behaviour.** The canonical one,
`"50000 * params.shardCount"` — but the solver spec already computes datastore
capacity as `replicas × rpsPerReplica × shards ÷ (1 + keySkew)`. The second,
`"params.hitRate > 0 ? 200000 : 0"` — but the cache archetype already applies
`offered × (1 − hitRate)`, and the expression is wrong on its own terms anyway. A
cache with a zero hit rate does not have zero capacity.

**`affects` was already the mechanism.** Every param declares which solver field
it feeds. That is how `shardCount` and `keySkew` reach the solver today, and it
is declarative, which is the entire point of the seven-archetype constraint.

> **Errata, 2026-08-01.** The claim above was wrong when written. `affects` was
> declared on every param but consumed nowhere — no code in `engine/` read
> `node.params` at all, so editing a param in the inspector had zero effect on
> the solve. A QA pass caught it; `src/engine/solver/resolve-capacity.ts` is
> what actually makes the paragraph above true now. The evidence for cutting
> `Expr` still holds — the fix was to build the mechanism this entry assumed
> already existed, not to reconsider the decision — but the record should say
> so rather than leave the original claim standing uncorrected.

There was also a specification bug. "Resolve `Expr` values at load" is not
possible: a formula over `params` depends on a node instance, and node instances
don't exist until step 2. Building it honestly means parsing at load _and_
evaluating at solve, spread across two layers.

So it was cut — not deferred quietly, but written up in `DESIGN.md` §3 as an open
question with the evidence, phrased the way it actually needs answering: _if a
component cannot be expressed with an archetype plus `affects`, is that evidence
of a missing expression language, or of a missing archetype?_ `SCHEMA.md` already
argues the second, since a programming language in your data files means
sandboxing, versioning and a contribution bar nobody clears. The counter is real
too — seven archetypes is a bet that seven is enough, and the hatch was the
pressure valve for when it isn't. Decide before Phase 2.

Removing it is free today and expensive later: nothing uses it, and no
contributed files exist in the wild. Reinstating it is one arm on a union, which
is why `NumericValue` is kept as a named alias at all fifteen positions such a
value could occupy even though it is currently just `number`.

The renaming came along with it. `Expr`/`Num` became `Formula`/`NumericValue`
long enough to notice that `Derivation.formula` already existed meaning something
different — the solver's displayed working — and that the two were one rename
apart from reading as the same concept. It is now `Derivation.equation`, which is
more accurate regardless: it contains an `=` and is never evaluated.

#### A bug found by actually looking

Verification said "boots, no console errors." It booted. Resizing the window
threw `app.resize is not a function`, repeatedly.

The temptation was to fix it from memory — probably the v8 `destroy` signature,
or the manual resize listener being redundant now that `resizeTo` exists.
Checking the docs and then the installed types killed both theories.

`Application.destroy` in 8.19 is `destroy(rendererDestroyOptions?, options?)` —
renderer options **first**. The existing `destroy(true, { children: true })` was
already correct, and the published docs showing a `{ removeView: true }`-first
form are a later branch. One "fix" avoided.

`ResizePlugin` does attach its own window listener — but it only resizes the
renderer. It never draws, because normally the ticker would, and this app stops
the ticker by design. So the manual listener is load-bearing after all. Second
"fix" avoided.

The actual cause was ours. `createScene` is async and strict mode runs the effect
twice, so the first run's promise can resolve _after_ the second has taken over
and park an already-destroyed scene in the ref. Application plugins tear their
methods down on destroy — `ResizePlugin` literally sets its own `resize` to null —
so calling into it throws rather than quietly doing nothing.

The same two-halves shape as the frame-after-teardown bug in Phase 0: fix the
cause with a per-run cancellation flag, and guard the call site anyway. Both
traps are now in `pixi-notes.md`, along with the reminder that cost the least to
learn and would have cost the most to skip — read the installed `.d.ts`, not
just the docs site.

#### Where this leaves things

The registry loads and validates at boot, a broken file names itself and its
field, and the riskiest code in the step was never written because the evidence
said not to write it. Step 2 is the scene store and the command log.

### Phase 1, step 6 — The slider, and the question it exists to ask

Milestone 1 is six steps and the last one is a top bar. That framing undersells it: every
step before this built something that could only be checked against a test, and this is
the one where you drag a control and find out whether any of it was worth doing.

`trafficFactor` had been wired end to end into `solve()` since step 5 and pinned at 1,
because nothing set it. The whole solver had been running against a constant.

#### Three controls that could each be read wrong

Play/pause is the one that invites the wrong reading. The solver is steady-state — no
clock, no timestep, no integration — so pausing cannot stop a simulation, because there
isn't one running. What it stops is the dashes moving. The numbers are identical either
way, and a button labelled "stop" over a board still reading 275% would be a lie about
what the tool does. It says Pause, its tooltip says "freeze the flow animation", and
turning the traffic off is what the multiplier at 0 is for.

Speed has the same shape: it scales the render clock and reaches nothing the solver sees.
Letting time into `solve()` would cost purity — the property that makes run history cheap
and a diff meaningful — in exchange for a dial that looks more impressive.

The third only shows up with two traffic classes. A share scales with the slider and an
absolute rate does not, which is correct behaviour rather than a simplification: turning
up user traffic does not speed up your nightly batch job. It still reads as a stuck
number, so the breakdown marks it `fixed`.

#### The rule that had to move before the bar could quote it

The breakdown above the canvas states the same numbers the solver injects. Written twice,
those drift the moment either grows a case, and the symptom is a breakdown that does not
add up to the total beside it — with both halves individually plausible, which is the
version nobody reports.

So `classEntryRates` moved into `engine/workload` and the solver now consumes it. The
test that makes the refactor worth anything asserts the two agree, per class and per
source. Pinning the solver at 1× fails it, along with five existing solver tests.

#### A log scale, because the slider crosses orders of magnitude

Dash speed proportional to throughput sounds like multiplication. It isn't, quite: a
linear rate has to be calibrated against some assumed traffic level, and a graph an order
of magnitude away from it is then either frozen or strobing. The slider's entire purpose
is to move across orders of magnitude, so a linear rate is wrong by construction. A log
rate keeps 200 rps and 200,000 rps both legible and still visibly different.

The clamp on top of it is not cosmetic either. Past roughly 140 px/s at this dash period
the pattern aliases against a 60Hz frame and appears to run backwards — a wagon-wheel
effect that would read as traffic flowing the wrong way down an edge.

#### What the node face could not say until now

Step 3 specified a face with a utilisation bar and a `%` readout, and built neither,
because there was no solver to read. Both landed here.

The tick on the bar is the part worth keeping. A bar alone makes 85% and 95% both read as
"quite full"; with the component's own `shedAbove` marked on the track, one of them is
visibly past the line the registry drew and the other is not. It comes from the registry
rather than from current load, which is exactly what makes it useful — it stays put while
the fill moves past it.

Two things came back off the face after looking at it. The offered rps made three numbers
where 168 world units fit two, and overflowed at every zoom. And a client was reporting
`0%`, because a component with no throughput ceiling has nothing to be a fraction of —
next to a client passing 8,000 rps that reads as "doing nothing" rather than "not the kind
of thing that saturates". Capacity-less nodes now show latency alone.

#### A checker fix, and the distinction it clarified

`scalesWithTraffic` tripped PR003, which wants boolean names to read as predicates. Its
verb list holds `shows`, `allows` and `enables` but not `scales`.

This looked exactly like the whitelist-standing-in-for-a-shape proxy the checker has been
caught on six times, so the first fix generalised it to the structure: a word ending in
`s` before a capital. That was wrong, and wrong in an instructive way. English marks a
plural noun and a third-person verb identically, so `portsOf` matched, `isBooleanCallName`
read `portsOf(node, side)` as boolean-returning, and a `string[]` local became a false
positive in a rule path the change was not aimed at. Adding the bare `scale` alongside
`scales` did the same thing to `scaleAt`, twice.

The distinction worth keeping: those six proxies each had a real structural fact
underneath that the rule was declining to look at — whether a comment restates the line
below it, whether a file declares `success:`. "Is this word a verb" has no such fact. It
is lexical, so a list is the honest encoding, and its failure mode is the safe one. An
unlisted verb reports loudly and costs one line; a loose structural test goes quiet on
whole families of name, and silence is the harder failure to notice.

Filing it under the exceptions set was the other option and would have been worse. That
set is for names which are not predicates but are idiomatic anyway — `checked`,
`disabled`, `open`, mirroring DOM and UI primitives. A correctly-shaped predicate recorded
there is a permitted violation, which leaves the rule still wrong for the next one.

#### Where this leaves things

Every step of Milestone 1 is built. At 5.5× the store reads 275% behind a red face and a
full bar, the app server is amber at 61%, the top bar reports 38.2% shed, and the
derivation behind any of those numbers is one click away.

What is left is the check the milestone was written around: build a small design, turn the
traffic up, and decide whether it is fun to poke at. That one is deliberately not written
here. The person who just spent a session making the numbers move is the worst-placed
observer of whether watching them move is interesting, and a "yes" that was never actually
tested is how a project spends six months elaborating a loop nobody enjoyed.

#### The answer

**It's fun.** Answered at the canvas on 2026-08-01, and Milestone 1 closes on it.

Two words is the whole entry, and that is the right length. The point of the gate was
never to produce a verdict worth quoting — it was to make the question survive being
asked at the end of a session that had every incentive to assume it. Written down before
the work started, kept out of the hands of whoever did the work, answered separately.

Worth keeping that shape. The cheapest way to spend six months elaborating a loop nobody
enjoys is to never phrase the question as one that could come back no.

Phase 2 is unblocked: retries, timeouts, and the fixed point.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 1 — The thing runs (done)

**Goal:** drop a client, an app server and a database on a canvas, turn traffic
up, and watch the database saturate. No retries, no rules, no AI, no scenarios.
Full task breakdown and acceptance criteria in `docs/roadmaps/01-the-thing-runs.md`.

| Step                                                   | State |
| ------------------------------------------------------ | ----- |
| 1. Registry loading                                    | done  |
| 2. Scene state and commands                            | done  |
| 3. Canvas — pan, zoom, marquee, insertion menu         | done  |
| 4. Inspector — nodes _and_ edges                       | done  |
| 5. Forward-pass solver, per-segment, with `Derivation` | done  |
| 6. Traffic controls                                    | done  |

Built in the order 2 → 3 → 5 → 4 → 6. Step 4's acceptance criterion is _"select
an edge and change its fan-out, and the numbers move"_, which cannot pass before
the solver exists; the numbering is left alone because it is referenced
elsewhere.

**Phase 1 is closed.** All six steps built, and the check that closes it answered
yes on 2026-08-01 — see "The check between Phase 1 and Phase 2" below.

## The check between Phase 1 and Phase 2 — ANSWERED YES, 2026-08-01

**This was the whole bet.** Build a small design, turn the traffic up, and ask
whether it is fun to poke at. If the answer had been no, the instruction was to
stop and work out why before Phase 2, because everything downstream is
elaboration on this loop being compelling.

Answered by Guilherme, at the canvas: **it's fun.** Phase 2 is unblocked.

Recorded verbatim and short rather than written up, because the value of this
gate is that it was asked before the answer was assumed — not that the answer
came with an essay. The mechanical half was never the question and was already
met: at 5.5x the store reads 275% behind a red face, the app server is amber at
61%, the bar reports 38.2% shed, and nothing stutters.

Promoted out of the Phase 1.5 notes, where it read as a closing aside. It was a
gate, and it was the only thing standing between a built Phase 1 and the most
differentiated work in the project.
