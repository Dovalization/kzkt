# System Design Canvas devlog

A running log of building a browser tool that lets you assemble a system from
typed blocks and then run traffic through it. Written as the project happens,
one entry per phase, including the bugs — not a clean after-the-fact tutorial.

The sequence lives in [ROADMAP.md](./ROADMAP.md); the reasoning behind it in
[docs/evidence/design-doc.md](./docs/evidence/design-doc.md).

---

## Phase 0 — A design with no code, and the decisions that shape everything

This project started backwards. Not with a prototype, but with a finished design
package and nothing built: a schema, a milestone plan, a competitive analysis,
and a set of invariants. The first real work was reading it critically rather
than implementing it obediently.

### The pivot that made it interesting

The design had already turned over once before any code existed. The original
pitch was interview practice — build a system, get AI feedback. Then System
another project turned out to already do that, free, with a working simulator: live
traffic multipliers, per-node utilisation, `QUEUEING` to `BOTTLENECK` states,
SLO checking, two AI judges that debate to consensus, and a genuine hot-partition
model where scaling to 53 replicas still shows a bottleneck.

The honest reading was that the wedge was gone. The design says so plainly and
strikes the old positioning through rather than quietly deleting it, which is
the part worth keeping: _"this positioning was based on the belief that another project
didn't simulate. It does. Retracted."_

What survives is narrower and better. Not a study aid — a tool for interrogating
systems you actually run. And explicitly a **reasoning tool, not a sizing tool**:
good enough to find a retry storm, not good enough to say twelve instances or
fourteen. The design is blunt about why that boundary matters. Overclaim once,
someone checks a number against production, finds it off by 40%, and never opens
the tool again.

### Reading the reference, and finding two things wrong

The architecture was borrowed from another project, a browser diagram canvas built on
the same rendering library. It has no LICENSE file, which means all rights
reserved — fine to read and learn from, not to copy. So the exercise was
deliberately one of understanding technique, not lifting code.

Two claims in our own design turned out to be wrong, and both were worth more
than the reading itself.

**"Structure borrowed from another project, which got it right."** Half true. The
six-directory split is sound. The dependency direction is not: their `state/`
imports `render/` in five files, because every mutation calls into the scene
inline before bumping a revision counter. The consequence is that their document
cannot be mutated without a renderer present — undo needs a live scene, and no
mutation is testable headlessly.

For us that is disqualifying, because the entire value proposition is a pure
solver. A design you cannot solve without a canvas is not a design, it is a
drawing. The fix they did not take is small: those inline renderer calls _are_ a
dirty-set, just delivered by direct call instead of by message.

So this became the first thing enforced in the repo, before any feature code —
an eslint rule blocking `state/` from importing `render/`, in both alias and
relative form, with `solve/` fenced the same way against everything with side
effects. Making it mechanical on day one costs about twenty lines. Retrofitting
it costs a rewrite.

**"We need to diverge on the ticker."** The design said another project renders
on-demand from a dirty set, that this is wrong the moment simulation runs, and
that we would need both modes and should decide early because it is painful to
retrofit.

They already do both. They stop the ticker _and_ disable the library's event
system entirely, then drive frames themselves: a scheduling flag collapses any
burst into one animation frame, and the frame callback re-arms itself only while
an animation predicate holds — theirs being "is any visible edge animated?".
Editing is fully on-demand; anything animated makes the loop self-sustaining.

Swap the predicate for "is traffic running?" and the requirement is met by the
same mechanism. That is a rare kind of finding: reading the reference _removed_
designed-for work instead of adding it.

### The decision the design had not actually made

The art direction ruled out isometric and pixel art and settled on "dark spatial
vector, grid background, tilted group planes." Reading the reference exposed a
gap: in another project those tilted planes are _literal_ — elevated floors under a
perspective camera pitched down at a ground plane, with the grid converging to a
real vanishing point. It is not a flat 2D canvas at all.

That matters more than it sounds. The whole visual vocabulary — the glow, the
extruded nodes, the rim halos, the depth fade — is _earned_ by that camera.
Every effect encodes spatial information: the halo sits on a top face, the fade
means distance. Import that vocabulary into a flat top-down tool and it reads as
decoration, which is precisely the failure mode where a systems tool looks like
a screensaver.

So: pitched camera. Taking the aesthetic without the camera would have meant
taking the half that does not work.

### Building the projection

The camera became `src/render/projection.ts` — dependency-free, with a
closed-form exact inverse rather than an iterative one, and a `roundTripError`
helper so that "project then unproject is the identity" is asserted rather than
believed. Sixteen tests cover the ground plane, elevation, yaw, shallow and
top-down pitch, zoom extremes, off-centre focus, the horizon, and the degenerate
pitch-zero edge.

Two consequences fell out immediately. Zoom had to become a **dolly** — moving
the camera at constant focal length rather than widening the lens — because
otherwise the vanishing line drifts and the board appears to fold while zooming.
And the world container has to stay at identity forever, since no single
transform expresses a perspective projection; every view derives its own screen
geometry instead.

Writing the first draft, I put a comment above the focal-length calculation
claiming zoom was a dolly that pins the horizon. The code did the opposite. The
test I wrote to cover it asserted the horizon _moves_, with a comment
contradicting its own name. Three artifacts, two of them wrong, agreeing with
nothing. The fix was to change the model to match the documented intent rather
than soften the comment — camera distance is now derived from zoom, and the
horizon is genuinely pinned.

### Three bugs the tests could not see

The projection tests all passed. The render was still wrong.

**The grid sheared.** Instead of a symmetric fan converging on one vanishing
point, every line leaned the same way. The cause was feeding `renderer.width` —
device pixels — to something expecting drawing-space dimensions. With a
resolution of 2, the projection centre landed at half its correct position, so
the visible board was an off-centre crop of the fan. Nothing threw. Both numbers
looked plausible. The unit tests could not catch it because they take an
explicit screen size and never touch the renderer.

**The board reached past the lens.** Once centred, the near edge still fanned
into noise. The camera sits behind the focus by `distance * cos(pitch)` — about
800 units — and the board reached 2400 units toward the viewer, putting its near
edge at depth 24 where the scale factor hits 58x. Board extent is now
asymmetric, 700 near and 2600 far, which is what you want to look at under a
pitched camera anyway.

**A frame fired after teardown.** React's strict double-mount meant an animation
frame scheduled by the first mount ran after the app was destroyed, reading
`width` off a null renderer. Fixing it needs both halves — cancel the pending
handle, _and_ guard the frame already executing — and it is not a development-only
concern. Any component that unmounts a canvas hits the same race in production;
strict mode just makes it fire every single time instead of occasionally.

All four traps are now in `docs/reference/pixi-notes.md`, which deliberately does not
duplicate the API surface. That belongs to the docs server, which will stay
current when a hand-written file would rot.

### The corpus test that earned its place immediately

The design references an `examples/` folder as the test corpus. It was not in
the handoff — not in the folder, not in the archive. So three seed component
definitions were authored fresh against the canonical types, with a test
asserting they parse, use known archetypes, declare ports, and cite a confidence
tier for every capacity number. That last check exists because the type system
genuinely cannot enforce it, and an open registry that accepts uncited numbers
becomes unreliable.

It failed on the first run. My own `nosql-store.yaml` listed `worker` as an
accepted archetype. There is no `worker` archetype — a worker is a `service`
with different numbers. Which is exactly the mistake the seven-archetype
constraint exists to prevent, made by the person who had just finished writing
up why the constraint matters.

### Where this leaves things

An empty dark board under a pitched camera, a projection module with an asserted
inverse, layer boundaries that fail the build rather than a code review, and a
corpus that is checked rather than trusted. No solver, no nodes, no interaction.

Phase 1 is the one that matters: drop a client, an app server and a database on
the canvas, turn the traffic up, and find out whether watching a database
saturate is actually fun to poke at. Everything downstream is elaboration on
that being true.

---

## Phase 1, step 1 — Deleting the feature instead of building it

The step was meant to be three things: load the component YAML, validate it, and
build a sandboxed evaluator for the schema's expression escape hatch. Two of
those happened. The third turned out to be the interesting part.

### The schema was a promise nothing kept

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

### The two checks that pay for the whole exercise

Some rules a shape cannot express. The old test knew one: every capacity number
must cite a confidence tier, because `rpsPerReplica: 40000` in a pull request is
unreviewable without one.

Writing it as a schema check surfaced the direction nobody had checked — a tier
cited for a field the component _doesn't set_. That one is worse, because it
fails silently and looks like diligence. A `confidence` block mentioning
`hitRate` on a component with no hit rate reads as care and means nothing.

Both now fail at load, which matters more than it sounds: a contributor sees the
message while editing the file, not in a review comment three days later.

### The feature that didn't survive its own evidence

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

### A bug found by actually looking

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

### Where this leaves things

The registry loads and validates at boot, a broken file names itself and its
field, and the riskiest code in the step was never written because the evidence
said not to write it. Step 2 is the scene store and the command log.

## Phase 1.5 — Moving the whole thing for a reason that isn't the product

The honest framing first: this phase does not advance the bet. Phase 1 exists to
answer whether watching a database saturate is fun to poke at, and that question
is exactly as unanswered now as it was before. The driver was the job search — a
browser-only canvas demonstrates frontend and architecture reasoning and no
backend, no auth, no data layer.

It landed between steps 1 and 2 rather than after Phase 1, because step 2 is the
persistence step. That is the one piece worth building once against the real
target instead of twice.

### The invariant that decided the shape

Invariant 12 said the engine runs client-side and the tool works offline. The
easy version of this migration quietly breaks it: put the registry behind an API
route, put the canvas behind a session, and every one of those is a small
reasonable decision that adds up to a different product.

So the rule became: with no auth variables configured, the app runs and the
sign-in button is **absent**. Not disabled, not erroring — absent. `env.ts`
treats "no auth at all" as a supported configuration rather than throwing, which
also means a fresh clone runs `pnpm dev` without first registering an OAuth app.

That decision propagated further than expected. The registry could not be read
from the filesystem at request time, because that is a server round trip on the
path that has to work offline — so it became a build-time codegen step, which
had the side benefit of moving validation from page load to `pnpm build`.

I got the grouping wrong the first time and found it by using it: `DATABASE_URL`
was bundled into the all-or-nothing auth group, which made the normal setup order
impossible. You need a database URL to run `prisma migrate`, and the rule
demanded OAuth credentials first. The dependency only runs one way — auth needs a
database, a database does not need auth.

### `import.meta.glob` and three Vite-isms in one line

The registry loader was `import.meta.glob("../../registry/components/*.yaml",
{ eager: true, query: "?raw" })` — a Vite transform, a raw-text import, and a
path outside `src/`, none of which Next has an equivalent for.

The interesting part was deciding what the generated module should contain. Raw
text means shipping a YAML parser to the browser. Zod output means the build
validates one representation and the app consumes another, silently baking in
every default and transform. Emitting the _parsed document_ is the honest
midpoint: no parser in the bundle, and the browser still runs the same Zod gate
over it, so the generated file stays untrusted input rather than becoming a
second source of truth.

### The split that builds clean and fails on deploy

`proxy.ts` — Next 16's middleware — runs on the edge runtime, and Prisma does
not. So `auth.config.ts` holds providers only and `auth.ts` adds the adapter.

axm re-exports `auth` straight from its adapter-carrying module and is fine,
because its adapter is Upstash Redis, which is edge-safe. Copying that shape here
would have worked locally and failed on the first deploy. This is the second time
this session that following a sibling project's pattern would have been wrong for
a reason invisible at the call site.

### Ownership is a query, not a check

The bit worth getting right in cloud save is not authentication, it is
authorization. Every repository function takes `userId` and every query filters
on it — not defaulted, not optional, so a caller cannot forget it and compile.

Single-row writes go through `updateMany`/`deleteMany` rather than
`update`/`delete`. The singular forms require a _unique_ where clause, so
"and it belongs to them" is not expressible: you would fetch by id, check
ownership in application code, then write, leaving a window between the check and
the write. The `*Many` variants take a compound filter, so the check and the
write are the same statement.

Other users' rows return 404, never 403. A 403 confirms the row exists, which
turns a list of guessed ids into an enumeration oracle.

Seven integration tests cover this against real Postgres, deliberately not
mocked — a mocked Prisma only asserts the shape of a where clause, which is a
test of the mock. Then I deleted the ownership filter and watched the read test
fail, because a passing authorization test proves nothing until you have seen it
fail.

### What the tooling caught, and what it got wrong

Porting arch-type's style checker in the same session turned out to be
load-bearing. It flagged three real things in code written an hour earlier: two
inline JSX callbacks, and an `as unknown as Prisma.InputJsonValue` that I
replaced with a JSON round trip — which actually _checks_ the thing the assertion
was asserting.

It was also wrong twice, in opposite directions. `RC004` demanded React Hook Form
for a `<form action={serverAction}>` containing one button and no fields; the rule
matched any `<form` at all, while `code-style.md` scopes it to _real_ forms. And
`CS004` fired on `export function ok` — it guards against a competing Result
convention and cannot see that this one returns the right shape. I fixed the
first rule and renamed the function for the second, on the grounds that the name
was what signalled the wrong convention.

The strict tsconfig earned its keep too: `user.id` is optional in Auth.js's own
types, and my JWT callback dropped it silently. Every ownership check in the next
phase would have compared against `undefined`.

### Where this leaves things

Same place as before, plus a server. The canvas still boots to an empty board,
the solver still does not exist, and the question at the end of Milestone 1 is
still the one that matters. Step 2 is the scene store — and it now has a
persistence layer, a content hash and a seed scene already waiting for it.

---

## Phase 1, step 6 — The slider, and the question it exists to ask

Milestone 1 is six steps and the last one is a top bar. That framing undersells it: every
step before this built something that could only be checked against a test, and this is
the one where you drag a control and find out whether any of it was worth doing.

`trafficFactor` had been wired end to end into `solve()` since step 5 and pinned at 1,
because nothing set it. The whole solver had been running against a constant.

### Three controls that could each be read wrong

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

### The rule that had to move before the bar could quote it

The breakdown above the canvas states the same numbers the solver injects. Written twice,
those drift the moment either grows a case, and the symptom is a breakdown that does not
add up to the total beside it — with both halves individually plausible, which is the
version nobody reports.

So `classEntryRates` moved into `engine/workload` and the solver now consumes it. The
test that makes the refactor worth anything asserts the two agree, per class and per
source. Pinning the solver at 1× fails it, along with five existing solver tests.

### A log scale, because the slider crosses orders of magnitude

Dash speed proportional to throughput sounds like multiplication. It isn't, quite: a
linear rate has to be calibrated against some assumed traffic level, and a graph an order
of magnitude away from it is then either frozen or strobing. The slider's entire purpose
is to move across orders of magnitude, so a linear rate is wrong by construction. A log
rate keeps 200 rps and 200,000 rps both legible and still visibly different.

The clamp on top of it is not cosmetic either. Past roughly 140 px/s at this dash period
the pattern aliases against a 60Hz frame and appears to run backwards — a wagon-wheel
effect that would read as traffic flowing the wrong way down an edge.

### What the node face could not say until now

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

### A checker fix, and the distinction it clarified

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

### Where this leaves things

Every step of Milestone 1 is built. At 5.5× the store reads 275% behind a red face and a
full bar, the app server is amber at 61%, the top bar reports 38.2% shed, and the
derivation behind any of those numbers is one click away.

What is left is the check the milestone was written around: build a small design, turn the
traffic up, and decide whether it is fun to poke at. That one is deliberately not written
here. The person who just spent a session making the numbers move is the worst-placed
observer of whether watching them move is interesting, and a "yes" that was never actually
tested is how a project spends six months elaborating a loop nobody enjoyed.

### The answer

**It's fun.** Answered at the canvas on 2026-08-01, and Milestone 1 closes on it.

Two words is the whole entry, and that is the right length. The point of the gate was
never to produce a verdict worth quoting — it was to make the question survive being
asked at the end of a session that had every incentive to assume it. Written down before
the work started, kept out of the hands of whoever did the work, answered separately.

Worth keeping that shape. The cheapest way to spend six months elaborating a loop nobody
enjoys is to never phrase the question as one that could come back no.

Phase 2 is unblocked: retries, timeouts, and the fixed point.

---

## Phase 2 — Retries, timeouts, and the fixed point

A QA pass came first, and it found something worse than a style nit: `ParamSpec.affects`
was declared on every param, the inspector wrote `node.params` faithfully, and nothing in
`engine/` ever read it back. Shard count, key skew, service time, concurrency — every slider
in the inspector was decorative. `DEVLOG.md` itself had asserted the opposite, back at the
`Expr` decision: "`affects` was already the mechanism." It was not, and the record now says
so where it said the wrong thing.

The fix is `engine/solver/resolve-capacity.ts` — one function, walked in registry-declared
order so resolution stays deterministic, folding each number param onto the registry's
`CapacitySpec` through whichever `SolverField` it declares. One case wasn't a rename:
`errorRate` maps to `baseErrorRate`, not a same-named key nobody reads — the exact failure
shape of the bug being fixed, if the mapping had been generic. And one needed an actual
modelling decision instead of a lookup. The only param that feeds `serviceTimeMs` is labelled
"Service time (p50)"; the solver only ever reads `.p99`. Writing the override onto `p50` alone
would have moved a field nothing consumes and left the answer exactly where the registry
default put it — the same bug, renamed. `p99` scales by the same ratio the param moves `p50`,
so the curve's shape is preserved rather than left to drift for free.

### The fixed point, rebuilt around one state variable

Milestone 2 turned out to already have its design written — `docs/roadmaps/02-retries.md`, steps 1b
through 7, formulas and acceptance criteria included, sitting unbuilt. The instruction that
mattered most going in: pin today's numbers before touching anything. `tests/solver-parity.test.ts`
did that — the chain at five traffic factors, a cache scene, a capped cycle, six decimal places
— and it is the reason every step after could be checked by running the suite rather than by
argument.

`propagate` now iterates over `offered` alone; everything else — served, latency, failure rate,
timeout rate, attempt multiplier — is derived fresh each round in `resolve.ts`'s post-order
walk. Latency and failure are computed together, in one recursive call, because a node's
failure rate needs its children's latency and its own residual failure feeds the caller one
level up — sequencing them as two passes would need a second walk with a circular dependency
between them. Latency stays class-blind on purpose: the schema has no per-class `latencyMs`,
and giving the walk one would break the parity suite the moment any edge used `carries`, with
no retry or timeout anywhere in the scene.

The seam retries actually circulate through is `attemptMultiplier`, applied to each edge's
forwarded load, sourced from the target's failure rate that same round. Shedding and retrying
turned out to be two multipliers at different stages, not one combined factor: shedding happens
once, at the source, before an edge is even considered — admission control, "I refuse to try."
Retrying happens at the edge, on top of whatever already got shed — "I tried, it didn't land, I
try again." Because a shedding node's own failure rate feeds every caller's retry multiplier,
its rejections cause more retried load to land back on it next round. That closing loop is the
whole model.

The relative convergence predicate needed a magnitude, and the one chosen — `0.0001`, with a
floor at `0.001` rps — was picked so its crossover against the old flat `0.5` threshold sits at
exactly 5,000 rps, matching the parity suite's own stated tradeoff on the nose rather than
approximately. Damping starts at `α = 1` (no damping at all) and only engages on a detected sign
flip in a node's round-over-round delta — the one non-monotonicity the model has, per-class
fan-out interacting with proportional shedding. It never actually engaged on any fixture built
this session; the `α === 1` fast path exists specifically so a scene that never oscillates stays
bit-for-bit identical to the undamped arithmetic, because `before + 1×(after−before)` is not
always the same float as `after`.

Two bugs the milestone doc named in advance turned out to be real. `contributorsTo` and
`edgeStates` both omitted the forwarded fraction a cache applies, so an edge leaving a
`hitRate: 0.9` cache reported ten times the load that actually flowed — fixed by extracting
`edgeContribution` as the one place fan-out, share, and forwarding multiply, used by the round,
the derivation, and the edge readout alike. The one sanctioned parity literal that changed
(`cache-db`'s `baseRps`, `6000` → `599.9999999999999`) is exactly that fix landing, and it now
agrees with the node-level number that was already correct.

### Errors that actually cascade, and a storm that has to converge to be found

Wiring `residualFailure` into `NodeState.errorRate` turned out to already be sitting in the walk
— `failureByNodeClass` was computing the right number since the iteration rewrite; the step was
mostly deciding it was allowed to leave the boundary step 2 had deliberately drawn around it.
Verified live: a saturated store with no retry policy anywhere in the scene still drives its
caller's error rate from its own base rate up to 75%, because `residualFailure` flows upward
regardless of whether anything is being retried.

The design docs' own headline claim didn't survive contact with the arithmetic. `DESIGN.md` and
`SCHEMA.md` both said non-convergence _is_ the retry storm. It isn't — `attemptMultiplier` is
bounded by the attempt budget and `served` is bounded by capacity, so a cycle containing
anything with a ceiling is bounded too. A retry storm converges, to a terrible fixed point.
`solve()` now reports one of four outcomes instead of a converged boolean — `settled`, `growing`,
`oscillating`, `unfinished` — and `solve.retry-storm` fires on amplification at a _settled_
solution, into an already-saturated node, not on `converged: false`. Both docs now say so.

The old divergence reducer had a real bug hiding behind the one scene ever built to trigger it:
it picked the worst node by `offered / capacity.effectiveRps`, which is `0` for every
capacity-less node — so the one scene with no ceiling anywhere in the loop always found
`amplification: 0` on every node and named nothing. `subjects: []` on a finding whose entire
job is to name a node. Fixed by falling back to the largest offered total, reporting its
round-over-round growth as the amplification instead.

### The trade, watched happening

Fan-out multiplies load but not latency — three parallel calls don't take three times as long
— but it does multiply failure: a request needing three responses fails if any one does,
`1 − (1 − residual)^fanout`, not the bare residual. And a retried request's wait is
`attempts × min(targetLatency, timeout)`, which produces the trade the milestone exists to make
visible: a tight timeout _lowers_ a caller's p99 while _raising_ its error rate, because giving
up early costs less time and more correctness. Confirmed with the app actually running, not just
the suite — added a 5ms timeout to a saturated edge and watched p99 drop from 6600ms to 3015ms
while shed rate climbed from 74% to 75%, the findings strip carrying a live `solve.retry-storm`
chip the whole time.

The edge panel's new `retry.attempts` and `timeoutMs` controls deliberately did not copy
`setFanout`'s existing habit of writing a scalar and silently collapsing whatever per-class
values were already there. A small `mergeByClass` helper writes into one class's slot without
touching the others — `fanout` still has the old habit, left alone, since fixing it was not
this milestone's job.

One display bug surfaced live and stayed out of scope: a skewed shard's derivation panel shows
`hottestShardShare` as "1 percent" instead of "100 percent" — a term-formatting issue in the
inspector, invisible until this session because `keySkew` never reached the solver before
`resolveCapacity` existed to carry it there. Noted, not fixed here.

The answer this phase was built around — does the amplification read as _legible_, can you see
that a store is at 400% because the app server in front of it is trying three times, not just
that it's at 400% — was checked the same way Milestone 1's was: at the canvas, traffic turned up,
watching the numbers move. They do.

Phase 3 is unblocked: rules and the matcher.

---

## Phase 3 — Rules, and asking the board questions

The rule format had been written in Phase 0 and never touched since. `Rule`, `Matcher`,
`NodePredicate`, `EdgePredicate` — complete Zod schemas, ~80 lines, imported by nothing.
`registry/rules/` was an empty folder the build script already walked. So this phase was
mostly not invention. It was deciding what the format meant, connecting it, and discovering
what a design goes wrong about when nobody has run it.

### The pattern the whole phase kept finding

Five things had been declared and never driven, and every one of them was wrong in a way
nothing could have noticed.

`Rule.title` had nowhere to go — `Finding` carried `message` and `explain` and no title, so
mapping one to the other would have dropped a field silently. `Derivation.contributors` had
carried the comment "Clickable in the UI" since the first solver and was not clickable.
`Matcher.path` was an arm no rule wanted, removed on the same evidence-first basis as `Expr`
and replaced by `from`/`to` on `EdgePredicate` — which is the fixed three-step shape every
candidate rule actually wanted, at the one position it wanted it.

The worst was `statusFor`'s `down` branch. It has returned `down` for a node with capacity
and no replicas since Milestone 1, and nothing had ever produced such a node — so when the
counterfactual finally did, it turned out **a node the solver reported as dead was serving
100% of its load**. `Capacity.effectiveRps` is `0` both for a client, which declares no
`rpsPerReplica` and is a traffic source, and for a node scaled to zero replicas, which is
dead; `servedFrom`'s guard was `effectiveRps > 0` and read both as "no ceiling". A
declared-and-never-driven branch agreeing with the rest of the model turns out to be a
coincidence. `tests/solver-parity.test.ts` did not move a digit when it was fixed — the only
behaviour that changed had never been coherent.

### Absence is not emptiness

Three times, in three different files, the honest answer was the same distinction.

`hasTimeout` reads emptiness rather than falsiness, because a timeout of `0` is still a
timeout and reading it as absent would make the one rule about missing timeouts miss the
tightest one anybody could set. `none` needed a structural notion of which side of the graph
its inner matcher was _about_ — a node matcher's edge set is empty, and the complement of
empty is everything, so `none: { of: <a node matcher> }` would have matched every edge in the
scene. And `checkSupersession` shipped with a walk that seeded its visited set with the
starting rule, which blocks the one edge that closes a cycle: every cycle read as acyclic and
the check passed everything. A guard that silently never fires is worse than no guard.

### The plan was wrong twice, and writing the test is what found it

`docs/roadmaps/03-rules.md` claimed single-pass `supersededBy` _avoids_ the cycle problem a fixed
point would have. It does not — two rules each saying "the other one covers it" suppress each
other under either scheme, and the problem they were both written to report goes unreported.
Single-pass buys termination and nothing else. The guard moved to where rules enter the
process, for the same reason duplicate ids are rejected there: it needs every rule at once, so
it cannot live on the schema.

And the blast radius was designed around "per-node status transitions", which would have
shipped an empty answer for the case the feature exists to explain. **A hard-down dependency
fails fast.** Its latency collapses to its own service time, so callers are never blocked,
their occupancy never rises, and `status` does not move at all — the app server sits at
`Healthy` while losing 99.9% of its requests. The same property shows up in the headline:
killing the store makes p99 go _down_ by 4ms, which is correct and worth being willing to say.

### Six rules, tested against their own closing question before they were written

The milestone's closing check asks whether a finding says anything the board did not already
say. Applying it to the draft slate _before_ authoring changed two of the six.

`client.direct-to-datastore` was cut: the board draws the edge and the user drew it on purpose,
so the rule amounted to noticing a deliberate decision. Its replacement is Milestone 1's own
hard case — twenty replicas at 27% utilisation with every worker blocked on a saturated store,
where the board shows amber beside a low number and reads as a contradiction.

`datastore.hot-partition` was written against a proxy, which `code-style.md` forbids by name.
Fixing that needed `NodePredicate` widened, because it exposed exactly one of the six numbers
`NodeState` reports: the rule language could see less than the user could. That widening is
what made the replacement rule possible at all — `status` is not a number, and _queueing at
27%_ has no numeric threshold because the number in question is low.

The proxy diagnosis then turned out to be wrong in an interesting way. `hottestShardUtilisation`
is not independent information — it is _algebraically identical_ to `utilisation`, the same
expression written twice. Matching it would have been matching `utilisation` under a name that
implied otherwise, which is worse than the proxy it was meant to replace because it reads as
precision. The rule matches `keySkew` with `utilisation` after all, and on inspection that is
not a proxy: adding shards drops `utilisation`, so it does stop firing when the design is
repaired.

### Two things about the model, recorded rather than fixed

`hottestShardUtilisation` duplicates `utilisation` exactly, and has since Milestone 1.

And **`keySkew` does not defeat scaling**, though `capacity.ts` calls it "the parameter that
makes 'just add replicas' visibly fail to fix a hot key" and `nosql-store.yaml` promises the
same in its `doesNot`. Neither holds: `effectiveRps` scales linearly with `replicas` at any
skew, so a skewed store at 140% drops to 47% on three replicas. Adding _shards_ does behave as
advertised. The rule's copy is written to what the model does rather than what the docs claim,
and the model is left alone — making replicas ineffective under skew moves numbers, and this
milestone's identity constraint forbids that.

### Two rules of the repo's own that bit, and one goal that did not survive

`FindingsProvider` needs the whole scene, tripped ST001, and the easy fix was a second entry on
`WHOLE_SCENE_SUBSCRIBERS` — an exemption list with exactly one entry, which `code-style.md`
identifies as where a rule quietly stops meaning what it says. Instead `SolutionProvider` now
hands out the scene it _solved_ alongside the answer, so the exemption list stays at one and
the pairing gets stronger: no reader can put a fresh scene beside a stale result. RC008 caught
the findings panel's file shape twice over.

The plan wanted the traffic sweep memoised on `solveKey`, "which finally gets a consumer
outside a test". It does not. `useMemo` over the provider's already-memoised input gives the
same caching by reference, and `solveKey` is a content hash for a cache that must survive a
change of object identity — nothing here does. Retiring a TODO by finding somewhere to use an
API is the API equivalent of a rule that matches nothing.

### The guard needed a guard

Most of the suite landed alongside its own step, so step 10 was an audit — and the audit found
the false-positive guard was enforced by convention. A hand-written `describe` per rule means a
seventh rule added without one ships untested while the file still reads as complete: exactly
the defect the rules themselves are written to avoid. It is a table checked against
`loadRuleRegistry()` now, verified by dropping a seventh rule in and watching the suite fail,
because a fence nobody has seen bite is a comment.

408 tests, up from 292. Every exported function in `engine/rules/` and
`engine/counterfactual.ts` is covered. Two gaps recorded rather than skipped: there are no
component tests anywhere in this repo and this phase did not start the practice, and
`solve.oscillates` / `solve.still-settling` still have no direct assertion, carried from
Milestone 2 because both need a scene where damping engages and none of Phase 2's fixtures ever
did.

### The answer

The question this phase was built around — does a finding say anything the board did not
already say, or is it decoration — was checked the way the last two were: at the canvas, with
a design that has a real problem, reading what came back.

**It's legible.** Phase 3 is closed.

Phase 3.5 is next: design diff and run history, split out of this phase because "compare this
to before I added the queue" is a different machine from a counterfactual solve. The substrate
is already built and unused — `sceneAt()` reconstructs the scene at any cursor, `SceneDiff` is
fully typed with a solved `impact` block, and `solve()` is pure, so re-solving an earlier
snapshot is exact rather than approximate.

## Interlude — the second math audit, where the model catches up with its own documentation

Two sessions of solver work between phases, both shaped by the same test: does the number the
board shows mean what the words beside it say. The first pass (recorded in
`tests/solver-parity.test.ts`'s header) fixed what the model said about retries, shedding and
occupancy. This one went after the places where the model contradicted **itself** — its own
comments, its own registry copy, its own sibling fields.

### One distribution instead of a different assumption per call site

The registry states a p50 and a p99 per component, and the walk carries both — so every
question about the shape between and beyond them now goes through one log-normal fitted to
that pair, in `solver/quantiles.ts`: the p95, the mean, the chance of exceeding a timeout, and
the cost of waiting for the slowest of N parallel calls. Before, each of those had its own
assumption (a bare constant, an exponential, nothing at all), and the registry's own pairs —
45/12, 18/3, 4/1 — are three different tail shapes that a single constant flattens. Degenerate
pairs keep the old exponential, and both models agree at the one point the registry actually
states: a timeout at the p99 fires one percent of the time.

### The contradictions, each now resolved in favour of the words

- **Shedding claimed to bound latency and didn't.** `servedFraction`'s comment says a shedder
  refuses work "to keep latency bounded", and the congestion factor divided OFFERED by
  capacity, charging the survivors the full clamp anyway. Congestion runs on the served rate
  now, so a shedder plateaus at its own declared threshold.
- **`queueDepth` claimed a bound the latency ignored.** A bounded queue cannot hold more wait
  than its own drain time, so the saturation plateau is now `serviceTime + queueDepth ÷
serviceRate` — a number the contributor stated — rather than the end of the display clamp.
  Identical latency at 2× and 4× is what a full bounded queue does; what grows is loss.
- **The registry promised replicas don't cure a hot partition, and they did.** Phase 3's log
  recorded this as "the model is left alone" because moving numbers was forbidden then. Moved
  now, deliberately: a shard is a unit of serialisation, so an even key reaches at most
  `shardCount × rpsPerReplica` — replicas help until the hot leader has a machine to itself,
  then stop. Shards, which cancelled out of the formula at zero skew, become the lever that
  raises the ceiling.
- **A cache saved the database and appeared to buy no latency.** The walk charged every
  request the store's wait on both tracks. A child's wait now counts toward the q-quantile
  only when enough requests reach it (`forwardedFraction × share > 1 − q`), so the store stays
  in the p99 — 15% miss, far more than 1% — and leaves the p50, because the median request is
  a hit. Failure residuals weight by the same reach: a dead store fails the reads that touch
  it, not the ones its cache absorbed.
- **Fan-out multiplied load and failure but not the wait.** A caller needing N responses waits
  for the slowest; the wait is the target's pair requantiled at `q^(1/N)`. Zero widening for a
  zero-width pair, because N deterministic calls finish together.
- **Little's Law was fed a p99.** `L = λW` is a statement about the mean, and occupancy was
  overstated by the width of the tail — ~4.6× under the model's own fit. `queueing` now fires
  when workers are actually occupied, and the fixtures that relied on the inflation now pin
  concurrency down to where a blocked node is genuinely blocked.
- **The headline availability measured something else.** `(Σoffered − Σserved)/Σoffered` over
  every node is hop-weighted shedding: it counted a request once per hop and never saw
  `baseErrorRate` or timeouts, so a chain with visible entry failure headlined 100.0%. The
  headline is now the walked failure at the entry points — the same quantity the node panel
  shows, at the boundary "availability" means.

Plus three that cost nothing visible today: convergence tests the undamped residual, so ε
means the same thing when damping is engaged; oscillation detection is per (node, class),
because the model's one oscillation source can flip two classes in antiphase under a flat
total; and `NodeState.latencyMs` is the worst class's walk rather than the first-declared
one's, since `carries` and per-class timeouts make latency genuinely per-class.

### The rule that could finally say what it meant

`datastore.hot-partition` matched "over its ceiling AND fine on an even key", which goes
quiet the moment the store would be over anyway — at exactly the loads where skew does the
most damage. The matcher deliberately has no arithmetic, so the ratio became a solved field:
`NodeState.skewPenalty`, how many times over an even key would out-serve this one. The rule
now says "over its ceiling and skew costs half again", which keeps firing when skew compounds
an overload, cannot fire on an even key, and cannot fire on a store that is merely
leader-bound.

Every deliberate number move is recorded with its reason in the parity header, as before.
Still open, and recorded rather than hidden: async latency semantics, queue overflow feeding
back into `served` (the drain-time plateau reports fullness but rejection is a fixed-point
change), and `mergeByClass` dropping a uniform scalar default — invisible until a second
traffic class exists.

## Interlude — the second traffic class, and the bugs that were waiting for it

Invariant 2 says load propagates as a per-class vector **from the very first commit**,
because scalar-to-vector is the one retrofit that touches every line of the solver. That
cost was paid in Phase 0. It then ran with N = 1 for three phases, because
`createDefaultWorkload` declared one class and nothing in the UI could add a second.

So this round was not really about building a class editor. The editor is a form. It was
about what a form makes reachable.

### The decision that shaped the rest

The rule waiting since Phase 3 was `cache.on-write-path`, drafted as _an edge whose
`carries` names a write class_. That spelling cannot work: `TrafficClass.id` is an open
set a scenario invents, so a rule saying `carries: "write"` matches a workload that
happened to call it that and misses `writes`, `mutations` and `checkout`.

The same gap sat one layer down in the model. `forwardedFraction` returned `1 − hitRate`
for a cache regardless of class, and `hitRate` is a scalar the registry cannot make
per-class — a component definition is workload-agnostic and cannot name a class id some
scene invents. So the first write class would have been absorbed at the read hit rate,
and the rule quoting `cache.yaml`'s _"Does NOT help writes"_ would have fired on a board
whose numbers said the opposite.

`TrafficClass.kind`, a closed `read | write` pair, makes both well-founded at once. Not a
label — the one thing about a class that changes an archetype's behaviour. `"batch"` and
`"analytics"` are not missing values; they say where traffic comes from, which `source`
and `rate` already answer. Optional, and absent means read, so every workload in
existence keeps meaning exactly what it meant.

### The persistence hole nobody had noticed

Three bugs, all invisible while the workload was always the default, all silent data loss
the moment a class became authorable. `startAutosave` wrote `state.scene` alone, so a
local draft had nowhere to put a workload. `SceneProvider` built a fresh default even when
opening a saved design, so the `workload` column was written and never read back. And
`saveScene` took `existing.workload` specifically so a scene save could not wipe one —
which meant no edited workload could ever reach the column at all.

Found by reading the save path before building on it, not by losing anything.

### Three collapses that were only ever correct with one class

- **A cache absorbed writes.** Above.
- **`mergeByClass` dropped a uniform scalar.** An edge declaring `fanout: 3`, edited for
  reads, left writes falling back to 1. Reproduced in the browser within a minute of the
  editor existing. It moved out of the panel into `by-class.ts`, beside the `forClass`
  whose fallback semantics it has to respect — and the scalar is now materialised across
  the declared classes rather than kept as `default`, because `default` makes clearing
  one class impossible: `forClass` reads an absent key AS the default, so removing one
  would restore the value the removal meant to take away. The old comment called that
  "right for fan-out and wrong for timeout". It is one rule, not two, once the scalar is
  spread instead of hidden behind a fallback.
- **Little's Law used the totals.** Occupancy paired the TOTAL served rate with the WORST
  class's wait. `L = Σ λ_c W_c`; a one-term sum is exactly the old product, so nothing in
  the parity file moved, and with a slow minority class the two forms differ by 2×.

That last property is the one worth naming: **every number move this round is gated
behind a field that no existing document sets.** All 466 tests passed untouched at each
step, and the parity header records the moves anyway, because "nothing moved" and "the
change is inert" look identical from the outside and only one of them is true.

### Left open, deliberately

`system.p99` is a maximum over entry points AND classes, so a nightly batch at half a
percent of the load owns the headline. The walk already knows the right shape of answer —
it gates a child out of a quantile when its reach falls under 1−q — and applying the same
gate here needs a rule for when no class clears the bar, and puts a second step-change
into a number people read at a glance. Overstating a tail is the safe direction for a tool
whose whole claim is that it does not overclaim, so it stays a maximum, with what that
means written where the number is computed.

### A deferral that turned out to describe nothing

"Queue overflow feeding back into `served`" was carried as open by the second math audit
above, by `queueDepthOf`'s own comment, and by every handoff since. Read against the code
it is not a gap. `servedFraction` caps served at `effectiveRps × shedAbove`, and
`shedAbove` defaults to `1` — so every node with a ceiling already refuses what it cannot
serve, queue or no queue. The "second admission-control stage" the comment deferred to
would have been a no-op.

The division of labour was complete rather than half-built: `shedAbove` bounds the served
RATE, `queueDepth` bounds the WAIT through the drain-time plateau. What a bounded queue
would add beyond those is absorbing a BURST, and a closed-form steady-state model has no
bursts — against a persistent excess a finite buffer fills and the reject rate settles at
λ − μ, which is what the code computes.

Pinned rather than argued: a 100,000-deep queue in front of a 1,000-rps service, offered
8,000, serves exactly 1,000. The audit entry above is left as it was written, because it
recorded what was believed at the time and the log is written as it happens — but the
comment that misled three sessions of planning is gone.

Worth naming as its own lesson: this cost more than the correction did. A deferral is a
claim about the code, and this one was never checked against it — it was inherited,
restated, and used to scope work that would have been building against a gap that was not
there.

Also still open, carried forward: async latency semantics. 489 tests, up from 466.

## Phase 3.5 — Design diff and run history, and four things that were not what they looked like

Two committed items from `docs/evidence/design-doc.md`'s UX-as-capability list: _design diff — two
topologies, one pinned workload, side by side_, and _run history — six changes ago p99 was
340ms; here's how it moved_. The phase existed because Phase 3 could not carry them:
_what breaks if this dies_ and _where does it give way_ are one machine with two presets,
and this is a different one.

### The decision the rest hung on

The two items point in different directions and it is easy to miss. "One pinned workload"
is a claim about today's traffic model applied to an older design. "p99 **was** 340ms" is
a claim about what the board showed at the time. They give different numbers and answer
different questions, and only one of them can be the timeline.

**Attributable, and the argument that settled it was not the cheaper implementation.** A
faithful reading needs `trafficFactor` and a `WorkloadSpec` on every `HistoryEntry`, which
reopens the decision — taken earlier the same day — that the workload is not part of the
log. It also produces a number nobody can check: a strip reading 340ms beside a board
reading 80ms, because the slider has moved since.

The attributable reading earns itself in a way the argument did not predict. Because every
point is re-solved at the current slider position, dragging the slider re-ranks the entire
history at once. The same six edits, read in the browser:

```
at 1×    80ms →  99 → 207 → 224 → 102 →  91 →  73    errors flat at 0.1%
at 8×   343ms/69% → 343/98.9% → 354/100% → … → 200ms/0.1%
```

At 1× the edits barely mattered. At 8× the session went from a design failing two requests
in three to one that copes. That is the same history telling two different true stories,
and it falls out of pinning the workload rather than recording it.

### "The substrate is already built and unused" — half true

Worth correcting rather than quietly fixing, because the claim shaped the estimate.
`sceneAt` existed and was module-private with exactly one caller, so what it did at an
arbitrary cursor was implied by one walk backwards and never asserted — including across
a snapshot boundary, which is where reading `snapshot` as the wrong side puts every
replayed scene one command behind. `SceneDiff` was a fully typed interface with no
implementation anywhere. One of the two was built.

### The property that found the hole

`diffScenes` is tested for completeness against `canonicalSceneForm` rather than field by
field: **if two scenes hash differently, the diff reports something.** That is the property
that matters, because "no changes" is the answer the whole feature exists to give, and a
diff contradicting the thing that decides design identity is worse than no diff.

It immediately found something nobody would have remembered. `setContainer` has been a
working, tested command since Phase 0 — no UI reaches it, but the reducer does — so a
`SceneDiff` without container coverage was blind to a reachable edit. `containersAdded`,
`containersRemoved` and `containersChanged` exist because the property said so, and the
fence was verified by deleting the coverage and watching it fail.

### A measurement that contradicted its own justification

The solve cache was scoped on the reasoning that "a timeline over N points is N solves per
slider frame". `solveKey` had been sitting unused since Phase 2 waiting for exactly this,
which is the shape of story that builds the wrong thing, so it got measured first: a solve
costs 0.14ms at 6 nodes, 0.36ms at 13 and 1.7ms at 31.

The justification was wrong. `trafficFactor` is part of the cache key — it has to be, or
the cache answers at the wrong load — so **every frame of a drag is a new key and a
guaranteed miss.** A cache does nothing for the slider. What it does buy is the edit path,
which is the more common one: change the design and every point behind you is unchanged,
so an eight-point timeline is eight hits and one real solve. The slider problem is real —
~800ms of work per second of drag at 31 nodes — and it is solved where it belongs, in the
timeline, by `useDeferredValue`.

### The bar you most needed to see failing was the only one that could not

Colour was doing two unrelated jobs on the timeline — _is this healthy_ and _is this where
I am_ — and `twMerge` resolves that conflict last-wins, so the current point rendered
`bg-primary` at any error rate. Confirmed by running `cn` directly rather than by reading
it.

The fix is one visual channel per fact: p99 as bar height, errors as a track of their own,
"now" as a tick rather than a fill, pinned as a ring. Which also made room for the second
series, and the 8× reading above is what argued for it — latency crept 343→200 across a
session where the error rate went 69% → 100% → 0.1%, so height alone was encoding the
weaker signal.

### What the panel said the first time it ran

The diff panel's before side is `useSolveInput()` with only `scene` replaced, which makes
the attributable property structural rather than remembered: workload, traffic factor and
registry version cannot drift between the two sides because there is only one of each.

The first real comparison produced a better demonstration than any fixture would have:

```
p99      99ms → 88ms      −11ms          better
errors   0.1% → 54.1%     +54.0 points   worse
NoSQL Store healthy → queueing
What changed: added Cache · App Server ×6 → ×12 · App Server → NoSQL Store — fanout, timeoutMs
```

Latency improved while more than half the requests began failing, and the change list says
why: a timeout arrived on the fan-out edge. That is `retry.without-timeout`'s own explain —
_"it lowers the caller's p99 and raises its error rate"_ — falling out of the model instead
of being asserted by copy.

And the case the diff exists to get right: two edits that cancel out report _"Nothing.
Whatever happened between these two points cancelled out — this is the same design"_, with
both deltas reading "no change". That is the payoff for diffing the scenes rather than
replaying the commands between them — six edits that undo each other are not a story, they
are no diff.

### Step 6, decided rather than built

The edit history stays session-only. It is useful within a session, the IndexedDB record
stays small, and persisting it needs a length bound that interacts with the 50-entry
snapshot interval. Reloading loses the timeline, on purpose, and that is in `CLAUDE.md` as
a decision rather than sitting in a backlog as a gap.

Three other questions were put and answered while this was being built, all recorded where
someone would look before changing them: `system.p99` stays a maximum over classes; the
rules DSL stays, on the prose argument rather than the moat — with the evidence that the
moat is _not_ being borne out written into `docs/evidence/design-doc.md`, since every rule so far has
needed an engine change and none has been added as pure data.

517 tests, up from 489. Phase 3.5 is closed.

---

## Phase 4 — A scenario becomes a loadable problem

`Scenario` had been a complete, unimported schema since Phase 0: title, brief,
requirements, workload, SLOs, all parsed by nothing. This phase was meant to be wiring.
Most of it was. The parts that were not are the parts worth writing down.

### The word that was in the way

Three separate naming problems turned out to be one. `Scene` named the document a user
draws — a graphics word doing a semantic job, in a codebase whose stated rule is that the
semantic model carries no renderer state. It also occupied the word the app needed for
something else, because a scenario is a screen you are on and so are the draft, the menu
and an open design.

So the document became `Design` and the screens became `Scene`: 243 references across 56
files, eleven filenames, and the storage names with them. `Scenario` was never at risk —
it is `scena`, not `scene`.

The migration is the half that would have bitten. Renaming the column moves the bytes and
not what they say: every stored design carries its own `schema` field, so `Design.parse`
would have rejected every row written before the rename. Two migrations — `ALTER TABLE
… RENAME COLUMN`, then a `jsonb_set` rewriting the literal — and the saved row still
parses. Checked before touching anything rather than after: `migrate dev` wanted a shadow
database and failed, so both were hand-written and applied with `migrate deploy`, which
needs none.

`docs/reference/SCHEMA.md` opened with "Four document kinds" over a table whose own last column
contradicted it — three written by contributors, one by the user in the app. Those are not
one kind of thing, and "document" now means the `Design` alone.

### Where the entry point actually went

The gate said the picker would sit beside "new design". It could not: `NewDesignButton`
lives only on `/designs`, which redirects a signed-out reader to `/sign-in`, so the only
route to bundled registry content would have been through a login — the thing `CLAUDE.md`
says must be an explicit decision rather than a side effect.

So the routes split instead. `/scenarios` is public and lists the problems;
`/scenarios/[id]` opens one as a canvas that is local exactly as the draft is — seeded,
autosaving to a slot of its own, never writing a row. `?design=` became `/designs/[id]`,
because a design is a resource rather than a mode of one page, and a design that is not
yours now 404s instead of quietly rendering the draft. `/` became the way in.

### The factor of a hundred

`solve()` reports `errorRate` and `availability` as fractions of one; an SLO writes them
as percent. A comparison that skips the conversion reads `0.02 <= 1` and calls a two
percent failure rate a pass — green through exactly the collapse the readout exists to
catch. `engine/slo.ts` converts into the SLO's unit, and a new check on `Slo` pins which
unit each metric may use, so the conversion is total rather than hopeful.

`costMonthly` reads `not-modelled`, never `pass`. It is the one metric the schema accepts
and the solver does not report, and a green tick for a number never computed is the
overclaim this tool cannot afford.

`SolveResult.system.sloResults` was deleted with it — declared in Phase 0, filled with an
empty array on every solve since. Grading turned out to belong outside the solver, because
a `Scenario` is not an input to `solve()`, so the field could only ever have stayed empty.

### What the UI kept teaching

Three defects this phase, all found by looking rather than by testing. A scenario-seeded
design showed 95/5 in one panel and 5/95 in another, because five readers took the store's
raw workload instead of the resolved one. A trigger rendered as a plain span on scenarios,
so there was nothing to click where a control appeared to be. The quest log's collapsed
chip came out four times the width of its own title, because the detail stays in the DOM
for the height animation and an auto-width box shrink-to-fits to the max-content of a
paragraph it is not showing.

`vitest.config.ts` is `environment: "node"`. Nothing here exercises a React tree, and this
milestone's notes say so twice in its own acceptance criteria. That is the gap this phase
leaves behind, named rather than fixed: the engine is pure and tests beautifully, the board
is Pixi and cannot, and the React layer between them has no stance yet.

681 tests, up from 655. Phase 4 is closed.

## Interlude — bounded contexts, and the fences that had never been tested

The folder names stopped describing their contents and it took an inventory to see how far.
`engine/` was 23 top-level files of which **12 were board geometry** — camera, projection,
picking, the four `*-geometry` modules, the node figures. The folder named for the
simulation engine was mostly drawing maths. `lib/` was six unrelated things in twelve
files: registry loading, local persistence, cloud persistence, config, helpers, a cache.
"Where does this go" had no answer, so new code landed wherever.

Six bounded contexts now, named and mapped in `docs/reference/strategic-ddd.md`: Simulation, Design,
Board, Render, Scenario, Registry, over a `shared/` that is not a context. Each owns its
schema; the barrel is gone.

### What the move found

Every step turned something up, which is the argument for doing it rather than the cost of
doing it.

**The renderer looked like it read a store.** `board-view.ts` imported
`@/store/interaction-store`, which is the one thing a conformist downstream context must
not do. It never did — it wanted `Hovered` and `hoveredNodeId`, a type and a pure predicate
that happened to be _written_ in the store's file. They live in `board/hovered.ts` now, and
"the renderer never reads a store" went from a comment to a rule.

**Nothing stopped a pure module importing React.** The old fences listed internal `@/`
layers only. `engine/` imported nothing but `zod`, so the guarantee held for three phases
without ever being tested — which is how a guarantee turns out to have been a habit.
Naming packages found two more of the same shape: `node:fs` under `src/` breaks the client
bundle rather than failing review, and `zustand` in `render/` would make the renderer read
the store it is defined as never reading.

**`palette.ts` was on the wrong side of a line nobody had drawn.** Five React components
imported it and no Pixi consumer outside `render/` did. It encodes `STATUS_COLOUR` and
`SEVERITY_COLOUR` — domain vocabulary rendered as colour, which both surfaces need and
neither owns. It is `shared/lib/palette.ts`.

**`DesignDiff` was declared among the solver's output types** and is a statement about two
documents. Moving it did not create a dependency; its `impact` field always carried
`SolveResult["system"]`. It made the existing one an import instead of a shared file.

**`attemptsSlot` and `autosaveSlot` looked alike and are not.** `autosaveSlot` switches on
`scene.name`, which is knowledge about screens, so it stays in `app/`. `attemptsSlot` takes
an id and answers a question about storage, so it went to the module that reads it.

### What the move cost

Two bugs, both mine, both the same shape: extracting a block by matching the first `}`
rather than the balanced one. It cut `DesignDiff` short, and then truncated `attemptsSlot`
inside its own template literal, because `` `sdc:attempts:${scenarioId}` `` contains a
brace. `tsc` caught both immediately.

One silent failure worth remembering. `simulation/output.ts` kept a `./shared` relative
that no longer resolved after the move, and **an unresolved import is `any`, not an
error** — so `NodeStatus` quietly stopped being an enum and forty `Record<NodeStatus, …>`
lookups failed instead, none of them near the cause. Whole-directory moves are safe; a file
lifted out of a directory needs its relatives audited.

And two consumer counts taken from absolute imports missed relative ones — `node-figures`
looked render-only and is imported by `node-badges` next door, `build-registry.ts` reaches
for `../src/lib/...` and no `@/` substitution would ever have found it.

The fences were checked the way `eslint.config.ts` says its originals were: by adding a
forbidden import and watching lint reject it, once per context as each was created, on both
the fenced and the exempt side. `engine/**` and `store/**` were deleted the moment their
folders were, rather than left as reassurance.

### React finally has an environment

The gap Phase 4 named and left. `@testing-library/react` over `jsdom`, as a **second Vitest
project** so the node suite keeps its two-second run and pays no jsdom startup. Mounting
`Board` stays out — Pixi touches `window` at import — but everything else is plain React.

Eleven tests, aimed at claims that already existed and could not be checked: the gate
through `FindingsProvider` rather than through its predicate, which is what MILESTONE-4.5
step 4 actually asked for; the quest log's three commented-but-untested decisions; and
`FindingsSummary` returning `null`, the single line that lets withholding be one change at
the provider instead of a mode four surfaces know about.

`CanvasProviders` came out of writing them. The four-deep provider nest was being written
by hand in `workspace.tsx` and in every test — and a test that arranges its own providers
proves its own arrangement works, so reordering them in the app would have left every test
green.

725 tests, up from 681. `src/` is `app board components design proxy.ts registry render
scenario shared simulation`.

## Phase 4.5 — The submission gate, and an exercise set

A scenario stops being a demo. Findings are withheld while you work it, you submit, and you
get a verdict against its own objectives and against your last attempt.

### The split is the mechanic

**SLOs say WHETHER you are failing; findings say WHY.** The quest log keeps grading live,
the node faces keep their utilisation and their status words, the header keeps the p99. You
can see the store is at 320%; you are not told a rule calls it a hot partition. Finding
that out is the exercise.

That made the gate one change rather than four. `FindingsProvider` yields nothing while a
scenario is unsubmitted, and the board's marks, the bar's badge and both tooltips go quiet
together — none of them branches on a mode, because none of them knows one exists.
`FindingsSummary` had `if (findings.length === 0) return null` from the day it was written,
which is the line the whole design leans on and which nothing had ever asserted.

An attempt is a design, a workload, a traffic factor and a timestamp. **Never the solve
output.** `solve()` is pure, so a stored design re-solves to the figures the reader saw,
and storing the numbers would create the first place in this app where a saved figure and a
computed one could disagree — with the saved one being the one nobody recomputes to check.
Phase 3.5 settled the same thing for history; this is that decision applied again.

### What the exercise set needed first

Three-quarters of the phase, and none of it was the gate.

**The palette was the constraint, and it was a data gap.** The solver has simulated seven
archetypes since Phase 0 and the registry shipped components for four, so
`spof.single-instance-store` named `queue` and `stream` in its match list with nothing that
could satisfy them — the same defect `CLAUDE.md` keeps flagging on `inContainer`, where
machinery nothing can invoke reads as coverage. Three YAML files and no engine change,
which is invariant 9 working exactly as intended.

**Filling them exposed a defect in the rule itself.** It told four archetypes that losing
the node loses the data. True of a datastore, a queue and a stream; false of a cache, which
is reconstructible from the source of truth — that is what makes it a cache. The corpus was
already demonstrating it: `rule-corpus`'s shared `cache` fixture was `replicas: 1` and was
the design the suite held up as CORRECT, and SPOF fired on it while every assertion named a
different rule. `cache.single-instance` took the arm and got the real hazard, the origin
absorbing what the cache was answering.

It also needed a number rather than a topology — at 0.85 the origin sees near seven times
its read load, at 0.3 it sees 1.4 — and `hitRate` was on `NodeState` and missing from
`NodePredicate`, contradicting the totality comment directly above those arms. Then it
moved again: as a node rule it fired on a cache with nothing behind it, where "it hands the
reads to what is behind it" is a sentence about nothing. `EdgePredicate.from` takes a whole
`NodePredicate` and exists for this, so the downstream condition came free with the match.

**Scenarios gained a starter.** `ScenarioDesignStarter` — nodes, edges, optional layout —
so a scenario opens on something that already runs and already misbehaves. That is the
framing this tool claims and a blank board was the study aid it says it is not. It also
made a check writable that had only been a test: a `TrafficClass.source` naming no node
injects nothing and the solver answers a confident zero with every SLO passing, which is
the worst kind of failure because it reads as working.

Every figure in those scenarios was measured. The first draft of `ingest.write-path` failed
its own p99 at 1x, which makes "it has held for a year" a lie, and both were solved through
their intended repair to confirm they are winnable rather than merely hard.

### Two things it did not set out to do

React became testable, and `src/` became bounded contexts. Both have their own entries
above; both were debts this phase kept tripping over rather than detours from it.

### What kept being true

Every time a claim in a comment was turned into a rule, the rule found something. "The
renderer never reads a store" — it imported one, for a type. "The engine is pure" — nothing
would have stopped it importing React. "The registry is bundled, not served" — nothing
would have stopped a `node:fs`. None of those were bugs yet. All of them were habits being
mistaken for guarantees, and the difference only shows up when something tests them.

745 tests, up from 681. Phase 4.5 is closed.

## Phase 6 — Group authoring, and the machinery that was already waiting for it

A group stops being schema-only. Select two or more nodes, press Cmd/Ctrl+G, and they
draw inside a panel; the inspector renames it, tags it, and adds or removes a child;
Backspace/Delete on the group dissolves it; and `spof.replicas-share-deployment` is the
first shipped rule to read a tag a person wrote down.

### Most of this phase had already been built, by a phase that didn't need it

`setGroup` was a working, tested command since Phase 3.5 — `DesignDiff` needed
`groupsChanged` for its own completeness, and that is the only reason it exists.
`NodePredicate.inGroup` and `EdgePredicate.crossesGroup` were wired into the matcher
since Phase 3. Content hash and integrity already treated a group as real. None of it
had a caller. Scoping this phase mostly meant finding the one real gap in a command
layer that looked finished — nothing deleted a group once created — and then building
three surfaces (board, render, inspector) on top of machinery that had been sitting
there, tested and unreachable, for three phases.

### The rename that had to happen before this one could start

`Container` collided with the real thing this tool's whole subject matter is about, and
the collision was already visible in the codebase — `board-view.ts` imported PixiJS's
own `Container` display-list class beside the unrelated design-schema type of the same
name. `Group` is what every other diagramming tool already calls this. The closed
`kind` enum opened into `Group.tags: string[]` at the same moment, on the same
`TrafficSegment.id`/`kind` precedent: `SUGGESTED_GROUP_TAGS` are starter chips now, not
an exhaustive list a group has to pick one from. Cheapest possible moment for both —
nothing had ever authored either field, so no real design's data needed migrating.

### Multi-node drag didn't exist, and group-drag needed it to

`Gesture.move` carried a single `nodeId`. Grabbing a node already inside a
multi-selection dragged only that one node out from under the others — a real, general
gap flagged directly rather than discovered by testing groups. Widening `nodeId` to
`nodeIds: readonly string[]` fixed both problems in one move: a marquee-selected group
of nodes now drags together, and a board-drawn group's own region drags its members
through the exact same gesture, resolved once at pointer-down via
`groupMemberNodeIds` and handed to the same code path. Group-drag needed no dragging
logic of its own because ordinary multi-select drag hadn't been finished yet.

### Picking a group's region has to lose to everything drawn on top of it

`groupAt` is the last thing `pickAt` checks, after every node and edge, because a group
draws behind everything else — paint order and pick order have to agree, or clicking a
node you can see hits the group hidden behind it instead. An early pass had this
backwards. The same discipline caught a real gap one layer up: `groupBounds` and
`groupMemberNodeIds` both recurse, because `Group.children` can name another group and
`setGroup` validates a named `parent` exists but never that `children` stays acyclic — a
hand-built or corrupted design can have A contain B contain A. Invariant 6 says every
design stays renderable regardless, so both functions carry a `visited` set and return
`null` / `[]` on re-entry rather than recursing forever, tested against exactly that
cycle.

### One shape decision, forced by a camera invariant from three phases ago

The square-on camera has no side to extrude a group into — CLAUDE.md's aesthetic line
used to say "tilted group planes," written when the board still had a pitched camera and
a real vanishing point, and that phrase stopped being expressible the day the camera
went square-on. A group is a flat, rounded, filled-and-outlined region at z = 0, and
rounded is the one deliberate shape difference from a node's own square-cornered card —
the thing that keeps a group's panel from reading as an oversized node once one sits
behind several.

### Selecting a group did not, at first, look like it addressed anything

The panel highlighted on selection; its member nodes did not, and clicking a group read
as a click that missed. `highlightedNodeIds` is a render-only union of the true node
selection and every selected group's members, resolved in `board-view.ts`'s own frame
loop and never written back into `InteractionState.selection.nodes` — the actual
selection stays exactly what was clicked, so the inspector, Delete and the undo log
never learn that a node was merely painted as addressed rather than selected. Two
things that look like the same fact — "this is selected" and "this is drawn as
selected" — turned out to need staying two facts.

### The rule needed no counting, once the milestone's own phrase was read literally

The matcher has no way to count siblings — `NodePredicate` sees one node at a time, on
purpose, and "if a check can't be expressed here it probably belongs in the solver as a
derived metric, not in a rule." The scoping note's own phrase was "these REPLICAS share
a box," and read literally rather than as "these several components," that is a claim
about one node's own `replicas` against its own group tag — no second node required,
no aggregation, no solver work. `spof.replicas-share-deployment` fires on a node with
`replicas > 1` inside a `deployment`-tagged group: the count that was supposed to buy
availability is undermined by the box it was declared to share. It is deliberately
disjoint from `spof.single-instance-store` (`replicas: { eq: 1 }` there,
`{ gt: 1 }` here) rather than a stricter version of it, so the two never have to
arbitrate which one a node's face should show. Shipping it also retired a stale claim:
`groupFrom`'s own doc comment said no shipped rule would ever declare `inGroup`, and it
was wrong the moment this one did.

11 rules, up from 10. `tests/rule-predicates.test.ts` gained direct coverage of both
`inGroup` and `crossesGroup`, in isolation, closing the "implemented and never
exercised" gap independent of whether a shipped rule used either — which, now, one does.

821 tests, up from 774. Phase 6 is closed.

## Phase 8 — Import from Kubernetes manifests

Every scoped phase was closed, and `ROADMAP.md` named no Phase 8. First stretch of work
this project picked without inheriting its scope from an earlier phase's own deferral —
chosen from "Not scheduled"'s bundled "import from a repo, IaC or OTel," and scoping which
of the three to build was as much the work as building it.

### The schema had already decided which source, three phases before anyone asked

`NodeInstance`/`Edge` carried a `Provenance` sidecar since Phase 0 — `source: "measured" |
"derived"`, a staleness timestamp — with a comment that had been sitting there, true and
unactioned, since the first commit: _"the only states needing storage are the ones that
arrive from outside — and import is post-v1."_ That sentence, read literally, is the whole
case for this phase over the other two bundled with it. Kubernetes won out over Terraform on
two structural facts rather than a preference: the registry ships exactly one component per
archetype, so resource-to-component mapping is a short lookup table rather than a vendor
catalog; and a `Service`'s selector resolving to a `Deployment`'s pod labels is a real,
declared edge, where Terraform mostly states resources and leaves the calls between them to
inference. OTel — the stronger long-term story, since spans give real traffic numbers a
manifest set never can — needs trace aggregation this phase had no reason to build first,
and was left for whenever a second source actually gets plugged into the pipeline this one
built.

### The pipeline is four pure functions, and none of them needed a byte of new schema

`parseManifests` reads a `---`-separated bundle through four Zod schemas — `Deployment`,
`StatefulSet`, `Service`, `Ingress` — never throwing, since a manifest set is untrusted
input with no build-time gate ahead of it: a document that fails to parse, or parses as a
kind nothing here reads, is silently absent from the result rather than failing the whole
upload. `componentIdFor` maps a workload onto one of the seven registry components by image
hint, with a deliberate asymmetry: a `Deployment` with no recognized image defaults to
`compute.app_server` — that IS what a Deployment's own Kubernetes semantics claim — while an
unrecognized `StatefulSet` is left unmapped and reported, because Kubernetes reaches for a
StatefulSet for stateful workloads in general, and guessing which KIND of stateful thing it
is from nothing would be exactly the invented archetype invariant 9 rules out. `inferEdges`
draws a caller → downstream service edge wherever a workload's env var names a Service that fronts
another workload — a bare hostname or a connection string embedding one, matched by
substring, deduplicated by pair. `createImportedDesign` assembles the three into a `Design`,
minting every id through the same `idFactory` parameter `createSeedDesign` already takes,
and a `now` parameter beside it for the same reason: a `Provenance.at` timestamp is ambient
state exactly like an unseeded id would be, and passing both in rather than reading a clock
keeps the whole function deterministic and trivially testable.

The one entry-point question the design doc left open settled itself during this step: which
workload does the synthesized client connect to. `Ingress` naming a Service is the strong
signal and wins outright where one exists; absent one, every workload with no incoming
inferred edge becomes an entry point — nothing else in the set calls it, so something outside
the upload must be what reaches it.

### A real bug, and not the one anyone was looking for

`/import` collects a manifest set, runs the pipeline client-side, and — confirmed on a
preview screen first, since replacing the local draft with no undo is a real cost of getting
this wrong — either saves a new design (signed in, through `createDesignFrom`,
`createDesign`'s sibling for a caller-built document instead of a bare seed) or becomes the
local draft (signed out, the only slot a signed-out session has). Manually testing the
signed-out path against a live dev server surfaced something the design doc had no way to
anticipate: the import rendered correctly, and vanished on the very next reload.

`DesignProvider` seeds its store with `useState(() => createDesignStore(design, workload))`
— the same call `createSeedDesign` has used since Phase 0 — and `startAutosave` persists
whatever changes the store SUBSEQUENTLY sees, by subscribing to it. A value the store opens
already holding is not a change; it is what the store was born with. Nothing had ever needed
to load a document into an existing session before — every other path either seeds fresh
(draft) or hands the store what the server already sent (an opened cloud design) — so this
gap had been sitting in working code since the store's own first commit, unreachable for
exactly the reason `groupFrom`'s `inGroup` comment gave three phases ago: nothing had ever
called the thing that would have found it.

The fix routes a pending import through `store.getState().load(...)` instead of through the
store's own construction — which should have been enough on its own, and was not. Effects run
in declaration order within one commit, and `startAutosave`'s subscription is the SECOND
effect in this component; calling `load()` synchronously from the FIRST one fires before
anything is listening, which is the identical bug wearing a subtler disguise. `restoreDocument`
never hits this, because its own `.then()` callback is inherently asynchronous — it resolves
strictly after every effect in the commit has already run and subscribed, for free. The fix
gives the import path that same ordering on purpose, with `queueMicrotask`, rather than relying
on it by accident the way the pre-existing restore path always had. A second, quieter fix rode
alongside it: Strict Mode's double-invoke would otherwise race the pending-import branch
specifically — the first run clears `sessionStorage` and applies the import; the second, finding
nothing left to consume, would fall through to `restoreDocument` and silently reintroduce
whatever the draft held before, ahead of the first run's own debounced write ever reaching
IndexedDB. A single `useRef` flag, scoped to that one branch, is what keeps the two runs from
touching storage twice.

856 tests, up from 821. Phase 8 is closed.

## Phase 9 — Account required, and the end of local-only mode

Not picked from "Not scheduled" — this one came out of a straight product conversation.
Registry-as-moat and schema-as-standard both got dropped as reasons for this to stay
open-source infrastructure, which left "works signed out, no account needed" holding up
nothing except its own maintenance cost. Once that was said out loud, invariant 12 — the
tool works offline, no signed-out mode — reversed outright, the same day, rather than
staying on the books as a decision nobody was still defending.

### The route gate can't be built on the module that makes it real

`proxy.ts` is where "account required" actually gets enforced, route-wide, but it cannot
import `@/auth` to do it — that module carries the Prisma adapter, and `proxy.ts` runs on
the edge runtime, which cannot run Prisma at all. `@/auth.config` is the leaner module
underneath it (OAuth provider config, JWT callbacks, no adapter), safe on the edge and
already the thing `@/auth` itself is built from. `isExemptRoute` — `/sign-in` and
`/scenarios*` need to stay reachable with no session — lives in its own
`proxy-exemptions.ts` rather than inline in `proxy.ts`, for a narrower reason: a test
importing `proxy.ts` directly would drag in the whole NextAuth chain just to check which
paths are exempt, and the exemption list is a pure function that never needed to be next
to the code enforcing it.

### Where "required" actually gets enforced, and the build that found the wrong place for it

The obvious place to make `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, and
`DATABASE_URL` required was `env.ts`'s own Zod schema — it was already the one shared
validation point, so tightening `.optional()` to required there looked like the entire
change. It broke every page importing `design-provider.tsx`, which reads `NODE_ENV` off
that same module. `env.ts` is imported by Client Components, and a browser bundle
substitutes an unset server-only variable with `undefined` rather than refusing to build —
so a required-field parse that's perfectly correct on the server throws on every page load
in the browser, for variables that were never supposed to reach the browser in the first
place. The schema went back to optional, matching what it had always been, and the actual
enforcement — throw if any of the four are missing — moved to `auth.config.ts`, which
`proxy.ts` and `auth.ts` both import and a Client Component never does. One file states
the shape; a different one carries the guarantee, and the two had looked like the same
file until a broken build said otherwise.

### Two persistence paths become one, and the new shape wasn't the first draft

Every design, every in-progress scenario, and every submitted attempt needed to end up in
Postgres, scoped by `userId`, the way `design/storage/designs.ts` already worked for a
saved design. The first proposal for scenario continuity invented a new store for it;
corrected before it was built: in-progress scenario state becomes a `Design` row instead —
a nullable `scenarioId` column on the existing table, unique on `(userId, scenarioId)`, so
resuming a scenario is the same upsert-by-key `getScenarioDesign`/`saveScenarioDesign`
already do for a regular design. Submitted attempts get their own append-only table
instead, splitting the two the same way the local IndexedDB version already split
`scenario/storage/attempts.ts` from autosave — continuity is a thing you resume, an
attempt is a thing you keep. The debounce-and-persist shape underneath both was by this
point being written a third time (design autosave, scenario continuity, and now this),
which is exactly the count `CLAUDE.md`'s own DRY rule waits for — `startCloudAutosave`
is what got extracted, rather than a third hand-rolled copy.

### Submitting stays free, saving doesn't — and the first pass had that backwards

The plan going in was that submitting a scenario would route through sign-in first. Built
that way, it was wrong: forcing a redirect the instant Submit is clicked means a visitor
never sees the one thing most worth seeing before being asked for anything —
whether their design actually meets the objective. Corrected to the governing rule this
phase converged on: **account required gates persistence, not interaction.** `submit()`
always computes and shows a verdict locally, signed in or not; a "Sign in to save this
attempt" action appears only once the verdict is already on screen, next to it rather than
in front of it. Accepting that action stashes the just-computed attempt into
`sessionStorage` through a new `pending-attempt.ts` — the same handoff shape
`pending-import.ts` used for import-before-signup, deleted a few steps earlier in this
same phase and immediately needed again for a second flow — then redirects to
`/sign-in?callbackUrl=...`. On return, the load effect calls `takePendingAttempt()`
synchronously, not inside a `.then()`, specifically to land ahead of Strict Mode's
double-invoke the way Phase 8's import bug taught this codebase to worry about: the second
of two mounts finding nothing left to consume, and silently doing nothing, is the safe
failure here — the first mount already claimed it.

### The smaller corrections along the way

`prisma migrate dev` failed with "relation already exists" against a database that
`prisma migrate status` confirmed was actually healthy — a shadow-database
inconsistency, not a real schema problem, so the fix was hand-written migration SQL
applied with `prisma db execute` and recorded into history with
`migrate resolve --applied`, rather than reaching for `migrate reset` against a database
that had done nothing wrong. Five test files broke a second way once
`attempt-provider.tsx` started calling `useRouter()` — every test mounting
`CanvasProviders` hit Next's "invariant expected app router to be mounted" — fixed once,
globally, with a `next/navigation` mock in `tests/setup-dom.ts` rather than five local
ones. And pulling a `"use server"` action chain into `design-provider.tsx` dragged
`next-auth` itself into those same tests' import graphs, where its own `next/server`
import fails outside Next's bundler; the fix aliases `@/shared/infra/auth` — this
project's own module, never the `next-auth` package directly — to a stub, the same
seam every other impure dependency in this test suite already goes through.

`idb-keyval` came out of the dependency list entirely once nothing imported it anymore,
not just out of the import graph. The exact test count at this phase's close was never
recorded on its own — Phase 10 was scoped and built directly on top of the same
uncommitted tree, so 906, verified at Phase 10's close, is these two phases' combined
count, not Phase 9's alone. Phase 9 is closed.

## Phase 10 — Import from OpenTelemetry traces

Picked up the other half of Phase 8's own bundle — "import from a repo, IaC or OTel" —
the day after Phase 8 and Phase 9 both closed. Phase 8's doc had already named OTel "the
stronger long-term story and the wrong first bet," worth building only once a
Design-construction pipeline existed to plug a second source into. It did now, so this
phase is mostly that pipeline's second instantiation rather than new ground.

### The pitch overclaimed, and the correction changed the scope before a line was written

OTel import had been recommended, a few turns before this was scoped, as "the first
source that upgrades a `rule_of_thumb` capacity number to `measured`." That doesn't
survive contact with where confidence actually lives: `ComponentDef.capacity.confidence`
is a registry-wide default shared by every instance of a component, not a per-node field
a single imported trace could override, and even if it were, a service observed running
comfortably below its ceiling has measured its own traffic, never its capacity. What a
trace honestly gives that a Kubernetes manifest can't is real edges — service-to-service
calls actually observed, not declared config — and a real fanout ratio per edge, which
became `Edge.fanout`'s first `measured` provenance entries. Capacity, replica counts, and
`WorkloadSpec.rps` all stayed out of scope for the same reason, named in the doc before
any code existed rather than discovered partway through and quietly dropped.

### One flat parent lookup, and a proof that lives in a comment instead of a guard

`parseTraces` flattens a batch of OTLP `resourceSpans` into one span list tagged with
each resource's `service.name`, tolerantly — a resource with no `service.name` at all is
silently absent, the same posture Phase 8's `parseManifests` already takes toward a YAML
document that isn't one of its four kinds. `inferEdges` draws a caller → downstream service edge
wherever a span's parent resolves, inside the same batch, to a span belonging to a
different service; a parent naming a span this export never captured is a real call this
pipeline simply didn't see both ends of, not a plausible one to invent — invariant 6 needs
two real nodes, not a guessed one. Fanout is calls-into-downstream service divided by
calls-into-caller, both counted the same way: a root span, an unresolvable-parent span,
and a cross-service-parent span all count as "entered from outside," since all three mean
the same thing from inside the caller.

That denominator's proof of never being zero for a pair `inferEdges` actually returns
lives in the function's own comment: any chain of same-service parents is finite and must
ground out at a span that counts as an invocation, so a pair naming a caller can only
exist once that caller already has one. The first draft still carried a defensive `?? 1`
fallback anyway, contradicting the comment sitting directly above it. Removed in favor of
a descriptive `throw` — matching the project's own `saveOrFail` precedent for a
type-forced `undefined` the house style won't paper over with a non-null assertion — on
the theory that a proof worth writing down is worth actually trusting.

### Two corrections, caught by checking rather than assuming

Building the `db.system`/`messaging.system` → component lookup surfaced a real,
pre-existing bug one layer over: `kubernetes-import/component-mapping.ts` had
`postgres`/`mysql`/`mariadb` all resolving to `storage.nosql`, stale since before
`storage.sql` existed as its own component and never revisited when it landed. Fixed
there too, with its own test updates, rather than shipping Phase 10 with the correct SQL
split while Phase 8's importer kept disagreeing about the same image names.

The second correction caught something before it shipped rather than after. The first
`db.system` value table was written from recollection and flagged as such in its own
comment — a versioned, evolving spec is exactly the kind of fact this project treats as a
confidence tier rather than a stated one. Checked against the current OpenTelemetry
semantic-conventions registry: `db.system` was renamed to `db.system.name` between
semconv v1.24.0 and v1.33.0, and several values moved to a `<vendor>.<product>` pattern in
the same change (`oracle` → `oracle.db`, `dynamodb` → `aws.dynamodb`, SQL Server is
`microsoft.sql_server`, never the `mssql` the first draft shipped with). The deprecated
name "still exists as an older alias" per that same registry, and real instrumentation
adopts a rename over years rather than on the spec's release date — so the fix reads both
attribute keys and both value vocabularies, not just the current one. `messaging.system`
turned out to already be correct, though OTel still rates that whole enum "Development"
stability rather than "Stable," worth rechecking if a value there ever moves.

### One form, a picker, and nothing new to build past it

`ImportForm` gained a `SourceConfig` lookup keyed by `"kubernetes" | "otel"`, each entry
naming its label, file extension, placeholder, and a `parse` function that dynamically
imports its own `create*ImportedDesign` module — so the YAML parser Kubernetes needs never
ships to a page load that ends up choosing OTel, or the reverse. Everything past the parse
call — preview, confirm, save — was already source-agnostic, since `createImportedDesign`
and `createOtelImportedDesign` return the identical `{ design, skipped }` shape; the
picker only ever had to decide which `parse` to call. Closing the phase meant proving the
"Done when" list's three named fixtures actually existed end to end rather than only at
the unit level — a clean multi-service chain and an unrecognized `db.system` already did,
from the step that built the pipeline; a partial capture, where a span's parent names
something outside the batch, was proven at the unit level in `inferEdges`'s own tests but
not through the full `createOtelImportedDesign` pipeline. One fixture closed that gap.

906 tests — the combined count with Phase 9, per that entry's own note. Phase 10 is
closed.

## Phase 11 — A richer registry, and the first free rule

Not picked from a backlog. Came out of live competitor research the same day Phase 10
closed — a walkthrough of another project's actual product rather than the Phase 0
notes about it, prompted by "anything worth stealing" turning into "what about the rest
of another project's components." Their canvas palette carries 44 named component types across 9
categories against this registry's 8, and the honest read mattered more than the count:
almost none of that 44 is engine breadth. Most of it is a handful of archetypes wearing
different icons and default numbers, and at least two whole categories — Observability,
Network — are near-certainly decorative, boxes with no capacity math, there so a diagram
reads like a real system design answer rather than because the simulator does anything
with them.

### The bar, and what cleared it

Rather than port the 44, every candidate had to either fix an existing miscategorization
or be inferable from a real import signal, with a `caveats` genuinely distinct from every
existing component sharing its archetype. Five cleared it: `storage.search` (Elasticsearch
and OpenSearch had been resolving to `storage.nosql`, the same shape of stale mapping
Phase 10 found and fixed for `postgres`/`mysql`/`mariadb`), `storage.vector` (approximate
results and no relational structure are a real capacity-curve difference, not a label),
`compute.worker` (its `ports.in` excludes `client`, so it structurally cannot be an entry
point the way an app server can), `cache.cdn`, and `net.api_gateway`.

The last two were supposed to be "pick one, pending an archetype question" — does a CDN
behave like a `proxy` or a `cache`. Resolved by reading the mechanism instead of guessing:
`cache.redis`'s `hitRate` absorbs a fraction of traffic at the node's own latency and only
forwards misses downstream (`edge.ts`'s `1 - hitRate` scaling), which is exactly CDN
behavior, and exactly what a `proxy` archetype has no machinery to do at all. Once that
was settled, both edge components turned out to be independently justified rather than a
package deal, so both shipped. Checking the mechanism also surfaced a same-file
inconsistency worth fixing on its own: `component.ts`'s `Archetype` enum carried an inline
comment listing CDN under `proxy`, directly contradicting the file's own docblock four
lines above it, which had already used a CDN as the worked example for why `cache` exists.
Not a reopened decision — the docblock was already right, the inline comment just never
agreed with it.

### A verification that came back negative, and shipped that way

`storage.vector`'s Kubernetes image hints (`weaviate`, `milvus`, `qdrant`, `chroma`) were
easy — real, observable, commonly self-hosted image names. The OTel side wasn't a shortcut:
checked against the current semantic-conventions registry the way Phase 10 insisted on for
`db.system`, and the answer was that no vector database has a registered value at all. The
enum is documented as extensible — a custom value is allowed — but a custom string carries
no spec behind its spelling the way every other value in that table does, and guessing one
would be exactly the invented precision this pipeline already refuses for an unrecognized
`StatefulSet`. `storage.vector` shipped with no OTel mapping, and the absence is recorded
as a checked fact in both mapping files' own docblocks, not a gap that looked like an
oversight.

### The free rule, and the fixture bug it caught on the way out

`network.cross-zone-sync-call` is the actual headline. `docs/evidence/design-doc.md`'s own moat
post-mortem, closed at the Phase 9 gate, said flatly that zero rules had ever been added
as pure data — every one shipped so far needed a schema or engine change to be
expressible. This one doesn't: `SUGGESTED_GROUP_TAGS` already ships `"trust_zone"`,
`EdgePredicate.edge.mode` and `.crossesGroup` already exist and already compose, proven by
`ownership.crosses-into-datastore`. A fourth YAML rule file, nothing else.

Writing its test corpus caught something in the fixture, not the engine. `crossesGroup`
reads "no zone stated" as different from "zone A" — `groupFrom` returns `undefined` for an
untagged node, and `undefined !== "zone-a"` is `true`. The first draft left the client node
untagged while the app server carried a zone, so the client's own edge into it satisfied
`crossesGroup` on every version of the fixture — trips, repaired, even the same-zone
case — because that edge alone kept the rule firing no matter what changed downstream.
`ownership.crosses-into-datastore` never surfaced this: its match also requires landing on
a datastore, which a client's outbound edge never does, so the same asymmetric-tagging
case had been sitting untested there too, just masked by a second condition this rule
doesn't carry. Fixed in the fixture, not the mechanism — every version now puts the client
in whichever zone the app server is in, so the only crossing edge is the one actually under
test.

### One rename, done mid-phase because it was asked for

`doesNot` became `caveats` — the schema field, all thirteen component files, the inspector
UI, three code comments, and every living doc — on direct request partway through
authoring the new components. Historical narrative (this log, closed milestone docs) kept
the old name, since that's what the field was actually called when those phases happened.

Registry: 13 components, up from 8. 13 rules, up from 12. 914 tests, up from 906. Phase 11
is closed.

## Phase 12 — Apply a rule's fix, for the rules that can prove it

_Phases 12 and 13 are written up after the fact, on 2026-08-10, from `ROADMAP.md`, the
milestone docs and the commits — both closed on 2026-08-08 and neither got an entry at the
time. Everything below is checkable against those; what a contemporaneous entry would have
added is the dead ends that left no trace, and those are gone. Phase 14 below was logged as
it happened._

Not a backlog item. `docs/roadmaps/11-a-richer-registry.md` deferred the idea and Phase 12 picked it up the
same day Phase 11 closed: a Rule finding that previews its own fix as a diff and applies it
as a real `Command`, rather than only printing a sentence about what to do.

### The observation that scoped the whole phase

Every rule's `match` is an AND of independent conditions, so flipping any **one** conjunct
false clears the finding. And when the conjunct you flip is a **declared** field rather than
solved state, the fix is provably correct without ever calling `solve()` again — nothing
downstream can move the number you just set.

That one line sorts all 13 shipped rules. Four are free, with no authored data at all
(`spof.single-instance-store`, `cache.single-instance`, `fanout.into-loaded-dependency`,
`network.cross-zone-sync-call`) — the clearing value falls straight out of the rule's own
predicate: `{eq: 1}` means 2, `{gt: 1}` means 1, an enum means the other member. Two more
need a value from somewhere, because they gate on a field being _absent_ rather than on a
threshold (`retry.without-timeout`, `sync.no-timeout-into-saturated`). Three gate purely on
solved state and were left for Phase 13. Three stay prose-only indefinitely — all
structural, all genuinely ambiguous about which topology change is "the" fix.

The thirteenth is the interesting one. `service.blocked-not-busy`'s real lever sits on a
downstream node its own `match` never names, so it is not a search problem waiting for a
bigger hammer — it is a missing mechanism, and saying so was worth more than filing it with
the search group and discovering that later.

### `Finding.subjects` looked like the answer and wasn't

The obvious way to point a fix at a field is to reuse what the finding already reports. It
doesn't work: an edge-kind rule's subjects are only the edge id, even when the match reaches
into `edge.from.node`. `cache.single-instance`'s finding never names the cache node it is
actually about. A fix needs its own way to say where the fixable field lives _relative to
the match_.

The first draft answered that with a separate `target` classifier — `node | edge | fromNode
| toNode`, filled in by every rule. It collapsed into one concept instead of two: `field` is
a **path**, spelled exactly the way `EdgePredicate` already nests things in `match`. Bare
for the ordinary case, dotted (`from.replicas`) only when the value lives on one of an
edge's endpoints. Five of the six rules write a short string in that slot and one writes a
longer one; nobody learns a second vocabulary.

Reshaping `cache.single-instance`'s own `match` to avoid even that was considered and
rejected. It is edge-kind on purpose, so it cannot fire vacuously on a disconnected cache
with nothing behind it, and an `all` matcher's node-set and edge-set are independent —
nothing would still tie the qualifying cache to a real outgoing edge. Simplifying a schema
is not worth reintroducing a bug the rule was deliberately shaped to avoid.

### The Tier 1b correction, which inverted the value source

The first proposal derived a timeout from the downstream service's **solved** p99. That is wrong, and
wrong in a way that only shows up if you check it against the conditions the rule fires
under: these two rules trigger on a _saturated_ downstream service, whose solved p99 is already inflated
by queueing delay. The derived timeout would have been "however slow it currently is while
broken" — a number that barely protects the caller at all, computed with great precision.

The value source is the downstream service's **declared** `capacity.serviceTimeMs.p99` instead — its
healthy service time, sitting on `context.components` with no solve needed. "Comfortably
exceed how long this call takes when nothing is wrong, then give up" is what a timeout is
for. The correction also bought something the phase hadn't scoped: with Tier 1b reading a
declared number, `resolveFix` has no re-solve loop anywhere in it, for either tier.

### The UI had no pattern to copy, and that was the answer

There is no Dialog or modal pattern anywhere in this codebase — a fact that reads as a gap
until you notice `blast-radius.tsx` already solves the same problem. A fix preview is a
counterfactual question in exactly the sense a blast radius is: compute on click, hold it in
local state, never touch the store until confirmed. `fix-preview.tsx` follows that shape
rather than inventing one.

Two supporting pieces: `compareFindings()`, the findings-side counterpart to the
`compareSolves()` that already backed blast radius and design diff, and
`resolveFixForFinding()`, which lifts `resolveFix` from one subject to a whole finding —
deduping identical commands (two edges out of the same under-replicated cache resolve to the
same `setReplicas` twice) and batching distinct ones into a single undo entry.

Verified in the browser rather than only headlessly, per this project's own standard.
"The checkout that retries itself down" ships a starter design already tripping
`retry.without-timeout`; apply set both segments' timeout to 36ms — `storage.nosql`'s
declared p99 of 18 times the rule's margin of 2.0, which also confirms `downstream serviceServiceTime`
resolved the edge's `to` node and not its `from` — and the findings badge disappeared. The
badge is the part that matters: the preview agreeing with itself proves nothing.

A rule audit run alongside the scoping found one real defect the same day.
`sync.no-timeout-into-saturated` had no cross-reference to `solve.retry-storm` despite the
two co-firing on the most common real shape. Fixed with an explanatory sentence rather than
a blanket `supersededBy` — they name genuinely different mechanisms, and the first is real
even with zero retries declared.

927 tests. Phase 12 is closed.

## Phase 13 — Closed-form capacity fixes, and the one rule that needs to search

Also 2026-08-08, straight after 12, picking up the three rules it deferred to "an actual
re-solve search loop... own future phase."

### The phase Phase 12 named was not the phase this turned out to be

Phase 12 sorted conjuncts into "declared" and "solved," then assumed everything solved would
need the same treatment: pick a candidate, re-solve, check, repeat. That assumption did not
survive reading the actual formulas.

`skewPenalty` reduces to `1 + keySkew × (shardCount − 1)` — a function of two declared
fields with nothing solved in it at all. `edgeTimeoutRate` is `exceedance(p50, p99,
timeoutMs)`, a closed-form log-normal survival function. Neither is a fixed-point output.
Exactly one of the three is: `amplification`, because retried load raising offered load
raising failure rate raising more retries is the specific cyclic structure Phase 2 built the
iteration to handle. Everything else that _looked_ solved was a one-way walk, and a one-way
walk inverts without calling `solve()` twice.

So the axis that matters is **"needs `solve()`"**, not "closed-form versus search" — and
step 2 sharpened that further. `datastore.hot-partition`'s formula inverted symbolically in
one shot; `breaker.would-be-tripping`'s did not, because a node's own latency is a
bounded-queue cap composed with a log-normal survival function, piecewise rather than one
expression. Both shipped as a **local bounded search over a pure formula** — evaluating
cheap already-declared arithmetic a handful of times instead of once, never touching
`solve()`. The phase title undersells its own mechanism slightly, which is recorded rather
than retitled.

### Two bugs the work surfaced, neither of them the work

Step 1's first version was wrong by one. Floating-point division landed a leader-bound case
just short of the exact integer the algebra meant, silently under-provisioning and not
actually clearing the finding — the failure mode where the fix applies, the number changes,
and the badge stays. Caught by a test, and fixed with a bounded verification against the
same closed-form formula: up to four candidate integers, never a re-solve. Every fix in the
phase carries it now.

Step 2 found a latent one while refactoring step 1 onto shared helpers. `effectiveRps`
applied `min(replicas, shardCount)` unconditionally, so an unsharded component's capacity
was capped at one replica's worth forever — `min(replicas, 1)` is `1` however large
`replicas` grows. `datastore.hot-partition` never exercised it, because `skewPenalty` cannot
reach its boundary on a `shardCount: 1` node, so the rule structurally excludes the case the
bug lived in. `breaker.would-be-tripping`'s downstream service can be any archetype, and would have hit
it on the first ordinary service. Refactoring is what found it: the bug was invisible for as
long as only one caller existed.

Two small rule corrections rode along in step 2 rather than being fixed separately: a
needless `all` of two clauses that both live on the same `EdgePredicate` collapsing into one
edge match, and a `message` suggesting `circuitBreaker.openFraction` — which
`docs/roadmaps/05-fallbacks.md` had already established does not change the `timeoutRate` the rule
fires on, making it a suggested action that can never clear its own finding.

### The one real search, and the preconditions that dissolved

`solve.retry-storm` is the only rule of the thirteen that needs to call `solve()` more than
once to compute its own fix. It is also the shortest of the three to read, because almost
everything was already built: `applyCommands` makes the candidate design, `solve()` runs it,
and `searchCapacity` bisects unmodified from steps 1 and 2. The new code is about ten lines
reading `amplification` back out.

Neither of the other two fixes' preconditions survived contact with it, and both for the
same reason. "No downstream wait on the downstream service" existed because a hand-rolled local formula
cannot walk past one node — a real `solve()` walks the whole graph by construction. "No
retry on the fixed edge" existed to protect a local formula's fixed-`offeredRps` assumption,
and retries are the entire reason `amplification` exists as a field; requiring their absence
would have made the fix inapplicable to every case its own rule fires on. Both guards close
themselves the moment the mechanism stops approximating.

Monotonicity was the one thing left unverified since the gate, and it is now a test rather
than an assumption: the same design re-solved at 1, 2 and 3 replicas, asserting
`amplification` strictly decreases — 2.61 → 2.10 → 1.0005, the last being the asymptotic
floor once retries are no longer needed.

One case is not tested, and the absence is recorded rather than papered over: "no fix within
reach" is not constructible for this rule against the current registry, because no shipped
component exposes a settable `baseErrorRate` and the floor sits well under the rule's
boundary. The give-up path itself is not unexercised — `datastore.hot-partition`'s own test
proves the identical shared helper.

941 tests, up from 927. Phase 13 is closed.

## Phase 14 — Permissioned designs, and sharing to an account

Off the "Not scheduled" list, where it read "Sharing a design _to_ an account, as opposed to
via a link" — the only entry there naming this axis. A design stops being single-owner: the
same `/designs/[id]` URL opens for an invited viewer or editor, and for anyone at all once
its owner makes it public.

### An infrastructure chain that was scoped in full and then deleted

The realtime half was planned first, as a self-hosted Python service. What followed is worth
writing down because every link in it was locally sensible.

A self-hosted service cannot reach a managed Postgres without a stable egress IP, so
Postgres was to move onto a VPS. It cannot verify an Auth.js session without reimplementing
its JWE format, so Auth.js was to be replaced with custom OAuth. Next.js then followed onto
the same box to keep the deployment coherent. Four infrastructure decisions, each existing
only to support the one before it.

Undoing the root collapsed all of them at once. What was actually on the table was one
person maintaining an auth implementation, a database, two deploy targets and a service in a
second language, indefinitely, for a capability a managed provider already sells. Nothing
about hosting changed in the end — Next.js on Vercel, Postgres managed, Auth.js intact. The
permission model never depended on the answer either way, which is the tell that the whole
chain was orthogonal to the phase.

### The storage layer needed no restructuring, which is why the phase was small

`design/storage/designs.ts` already took a `userId` in every function and filtered on it,
and already used `updateMany`/`deleteMany` so the ownership filter and the write are one
statement. A role check is therefore a longer `OR`, not a new access layer. The one addition
is `writableBy(userId)`, factored out once a fourth caller needed the identical three
branches.

`deleteDesign` deliberately does not use it. An editor can change every field of a design
and the history timeline makes that recoverable; removing the row is recoverable by nothing.

The authorization itself is pure — `designRoleFor` takes the design's owner/visibility/
publicRole and the caller's collaborator row, touches no database, and returns the caller's
ceiling rather than two booleans, because `editor` is a strict superset of `viewer`
everywhere it is consumed. Every branch is a unit test rather than an integration test.

### A read-only board is the same board

`createDesignStore` takes `readOnly`, and `dispatch`/`undo`/`redo`/`setWorkload` return
without touching the document. The store _describes_ the rejection rather than acting on it
— `readOnlyRejection` carries the attempted action and a monotonic `seq` — so it stays
driveable with no React and no toast library mounted at all. `DesignProvider` is the single
place that decides what a rejection looks like.

No second rendering path. Invariant 6 says incompleteness lowers confidence and never
availability; a viewer running the simulation exactly as an editor does is that invariant
applied to people instead of documents. A separate read-only renderer would also be a second
thing to keep in step with every future board change.

### The chrome was not the goal and took the most iterations

A "View only" badge and a share control need somewhere to live that does not vanish when the
inspector is collapsed, so the account controls left the inspector's top strip for a page
header, and the inspector became a collapsible `Sidebar`. It **overlays** the board rather
than displacing it: a width change resizes the Pixi surface and redraws every node, so a
panel that displaces makes opening the inspector cost a full re-render.

It shares the board's grid cell, which is what gives it the board's exact vertical band with
neither the traffic bar's height nor the timeline's written down anywhere. Placement had to
become explicit on every `.workspace` child in the process — with the panel claiming the
board's cell, an auto-placed board finds it taken and silently opens a second column.

A backdrop-less `Sheet` was considered for the same job and declined. Modality is not the
obstacle (`modal={false}` exists); the portal is. `SheetContent` portals unconditionally, so
it cannot be a grid child at all, and everything above depends on it being one.

### The registry overwrite that broke every separator in the app

Installing shadcn primitives through the real CLI rather than hand-porting them was the
right call and cost two regressions worth recording. `tooltip.tsx` lost the
`anchor`/`disableAnchorTracking`/`arrowClassName` props this app had added on top of it —
caught immediately by typecheck, since four virtual-anchor call sites over the canvas depend
on them.

`separator.tsx` was the quiet one. The registry version keys on `data-horizontal:`; Base UI
1.6.0's `Separator` declares no custom style-hook mapping, so its state reaches the DOM as
`data-orientation="horizontal"` and the shorthand matches nothing. Not a rule that looks
wrong — a rule with no height. Every separator in the application became a zero-height div,
in the inspector, the legend popover and everywhere else, and nothing failed: not typecheck,
not lint, not 971 tests. It surfaced only as "the separators need some work" while looking
at the share panel.

### The last acceptance criterion was stuck, so the phase grew a feature

Verifying the permission model needs a second account, and requiring a second _GitHub_
account made that needlessly expensive. Auth.js gained a magic-link provider over Resend,
reusing the transport the collaborator invite already had. `VerificationToken` was already
in the schema from the original Auth.js scaffold, so no migration.

It is declared in `auth.ts` and never in `auth.config.ts`, which is load-bearing: an email
provider needs an adapter to store its token, Auth.js throws `MissingAdapter` without one,
and `proxy.ts` builds its own instance from the edge-safe config that has no adapter by
design. Putting the provider there would have taken the middleware down on every request
rather than failing at build.

With Resend unconfigured the link prints to the dev console — the same branch the invite
email already took. That is the whole point rather than a fallback: a second local account
needs no mail server, no key and no second GitHub account.

### The verification, and the two things it found

`localhost` and `127.0.0.1` are different cookie hosts, so one dev server holds two
independent sessions. Five assertions, each confirmed in the server log and in Postgres
rather than only on screen: an uninvited signed-in account gets 404 and not 403; a viewer
renders and simulates the board behind a "View only" badge with no share control; a viewer's
edit is refused with a toast and writes nothing; the same edit succeeds once promoted to
editor and reaches the database; removing the collaborator returns them to 404.

It cost one dev-config change. Next blocks client chunks for a dev request whose origin it
does not recognise, so `127.0.0.1` served the page and then never mounted anything behind a
`dynamic(..., { ssr: false })` — the board, here. Full chrome around an empty canvas, nothing
in the console.

Two findings came out of the run. Re-inviting an existing collaborator with a different role
**upserts** rather than erroring, which is what made "promote to editor" possible at all and
is entirely undocumented in the panel. And a viewer is still shown the replica stepper on a
node's face — harmless, since the store refuses the command, but an affordance whose only
outcome is a refusal. Both recorded in the milestone doc rather than patched: hiding
affordances per role means the board renders differently for different people, which is the
second rendering path already ruled out above.

### Sharing became a dialog, and the reason is a misclick

`SharePanel` shipped as a Popover, matching `traffic-control.tsx` and
`findings-summary.tsx`. Wrong convention: those two hover beside the board because you
adjust them _while watching it react_, and sharing says nothing about the canvas. It is also
the one surface where a slip grants a stranger write access.

The first version committed visibility on the radio's own change event, which made a misclick
on "Public" instantly a live public link. Visibility is now a draft until Save. Inviting and
removing still commit immediately — each already has its own button; the control that needed
confirming was the one acting on mere selection.

The role chip became a button that toggles viewer and editor, and it deliberately does not
re-invite. Both end at the same upsert, but inviting _notifies_, and being promoted is not a
second "someone shared a design with you" email.

### Three toast bugs, all found by looking rather than by tests

The toast was 188px left of centre — an offset added when the inspector displaced the board
and the canvas really was narrower than the window, still compensating for a layout that no
longer existed.

It rendered _behind_ an open dialog's backdrop. Everything in `ui/` sat at `z-50`, and at an
equal z-index paint order falls to DOM order: `Dialog` portals to the end of `<body>`, the
toast viewport mounts in the root layout. The toasts this hid were the worst possible ones —
confirmations that the dialog's own action succeeded, since inviting and changing a role both
leave it open. Only the Save path looked right, and only because Save closes the dialog
first.

And they laid out as a list rather than a stack. All three were invisible to typecheck, lint
and the whole suite; all three were obvious on screen.

`.env.example` was in the plan from the start and simply did not get done — no `RESEND_*`
keys, a stale pointer at "Vercel Postgres". It was caught by writing the milestone doc, which
is an argument for writing the doc.

976 tests, up from 948 at the phase's start. Phase 14 is closed, verification included.

## Phase 15 — Undo becomes an inverse command

Not a feature. `undo` was `cursor -= 1` over a replayed log, and Phase 17's scoping found that
this cannot survive a second editor at all: there is nothing to send another client, and
`history.slice(0, cursor + 1)` in `dispatch` is a data-loss bug the moment somebody else's
commands are in that array. Undo, then type, and their work is not hidden — it is gone from
your log, permanently. Split out as its own phase because it is fully testable with nobody
else in the room, and going into realtime with a broken undo model is how that work sprawls.

### The plan's central mechanism did not work, and it took building it to find out

The milestone said to derive undo/redo state from the log by following `undoesLogPosition`:
_"my next undoable command is my latest entry that is neither an undo nor already named by
one, and my next redoable is my latest undo not itself undone."_ No stacks, no extra state,
and the log answers both questions. It reads as obviously right.

Both halves fail. Take `C1`, `C2`, undo, undo, redo — the log is `C1`, `C2`, `inv(C2)`ᐟ2,
`inv(C1)`ᐟ1, `C1`ᐟ4. Press undo now: entry 5 is an undo so the rule skips it, 4 is an undo, 3
is an undo, 2 is named by 3, 1 is named by 4. Nothing qualifies. **Undo goes dead the moment
you press redo.** The repair is that being named only counts when the namer has not itself
been reversed, and "is an undo" has to become an entry's _polarity_, because reversing a
reversal is an edit again.

The second half fails on the branch-discard this phase's own scope keeps: `C1`, `C2`, undo,
`C3` leaves `inv(C2)` in the log as a never-reversed undo forever, so the rule cheerfully
offers to redo `C2` long after `C3` buried it. Fixing that needs a third concept — a scan of
the trailing run of reversals, stopping at the first ordinary edit.

So the log _can_ answer both, at the cost of polarity, a live-reversal set and a suffix scan.
What shipped is two arrays of log positions in the store, which is what every undo button has
ever been. Keeping them out of `history` is the point: which entries are in force is a
question about this session and this person, not about the document, and it is what lets the
log stay append-only. The counterexamples went into the milestone doc, because the rule that
does not work is the plausible one and it will be proposed again.

### Undo and redo turned out to be one operation

The thing that made the code small: **a redo reverses the undo entry, rather than re-applying
the original command.** Both are then "take the entry on top of a stack, append its inverse,
move it to the other stack", and `reverseTopOf(direction)` is the whole implementation. It
also keeps every entry named by at most one later entry, so `undoesLogPosition` stays a chain
rather than a set — and it is exactly why pressing undo after a redo needs no special case,
where the derived rule above needed a new concept to survive the same press.

The inverse is recomputed at undo time by replaying to the position before the target, not
remembered at dispatch. Remembering it would be O(1) instead of a replay, and was declined:
a stack holding commands is the ad-hoc inverse stack invariant 8 warns about, and this way a
command lives in the log and nowhere else. It paid for itself immediately on coalescing — the
folded entry's pre-state is the design before the whole gesture, so undoing a drag lands where
the drag started with no rule about keeping the first frame's inverse. The milestone had
flagged that as the fiddly part.

### Eleven inverses were thirteen

Both extras came from the table under-specifying, not from scope drift.

`move`'s row said "one field", and `layout` is a sparse map exactly as `params` is — so the
inverse of the **first** drag on a node has to remove a key rather than write one. That is
`unsetLayout`, `unsetParam`'s twin, found the same way and reachable on every node of every
imported design, since neither importer writes layout.

And restoring presence is not restoring the design. Array position is not semantic —
`canonicalDesignForm` sorts id-bearing arrays precisely because it is not — but it is
_visible_: `placedNodes` falls back to `fallbackPosition(index)`, and both layers draw in
array order. An inverse that re-added by appending visibly reshuffled the board, a regression
replay-based undo never had. The three add-shaped commands carry an optional `index` now.

Neither would have been caught by comparing canonical forms. The round-trip tests assert
`toStrictEqual` on the whole design, and that is what found them — along with `groups: []` left
where `groups` had been absent, and `params: {}` left where `params` had been.

### The content hash did not survive the phase

Auditing what the ordering bug actually cost turned up the answer "a six-character badge in the
design list." The value `saveDesign` returned was never read; `ShareBundle.contentHash` was
declared and never verified. The two things that genuinely depend on that file — the diff's
`differs` and the solve cache key — want the canonical _form_ and never wanted a digest of it.
So the SHA-256, the `content_hash` column and the badge are gone, and `updatedAt` covers what
the badge showed, since autosave only writes when the document actually changed. Invariant 11
records the reversal; the half worth keeping, `layout` excluded from the canonical form, is
unchanged.

One consequence surfaced hours later and was not this phase's doing: the running dev server
predated the migration, so its Prisma client still asked for a dropped column and every design
page 500'd. Dropping a column needs a dev restart, not just `migrate deploy`.

### Verification, and two criteria that were wrong rather than unmet

"No code path truncates `history`" is not what shipped. Coalescing still rewrites the tip entry
in place, which is a rewrite by definition and a behaviour this phase deliberately kept. The
claim that holds is narrower — no entry that was ever a separate action is discarded — and it
is worth stating precisely now rather than at Phase 16, where the log becomes persisted and
"append-only" stops being a description of an array.

"A no-op edit no longer moves the content hash" outlived the content hash by about two hours.

The last criterion needed a test that did not exist: a log replaying the same after a registry
default moves underneath it. Writing it exposed the shape of a test that cannot fail —
`applyCommands` takes no registry, so there is nothing to inject and nothing to drift. What
gave it teeth was the counterfactual: `normaliseParamCommand` is the same rule, pure and
taking the spec as an argument, so it can be asked what it _would_ decide with the drifted
default in hand. It answers "write nothing" where the log says `setParam(256)`. That is the
divergence in one line, and it is why the rule is called at dispatch rather than at apply.

The round-trip suite also grew a coverage gate: a `Record<Command["op"], true>` the compiler
refuses to build without a key per arm, plus a runtime check that each named op was actually
exercised. Verified by adding a fourteenth command and watching TypeScript reject the file.

1031 tests, up from 985 at the phase's start — measured by checking out `f85fa0c` and running
them, rather than by remembering. Phase 15 is closed.

## Phase 16 — Document history: persisted, authored, revertible

A design's edit log used to die with the tab. It now lives in Postgres, carries a name and a
timestamp on every entry, and the owner can put the document back to any point in it. Phase 14
made a design a shared thing; a shared thing with no record of who changed it is a different
product from a private scratchpad.

### The gate expected a bound, and measuring it removed the need for one

The 2026-08-02 decision not to persist history gave two reasons, and this phase was supposed to
pay both: the log needs a length bound, and the bound interacts with the 50-entry snapshot
interval. The first dissolved on contact with a number. A `setReplicas` command serialises to 81
bytes, `setParam` to 97, `addNode` to 142, `removeNode`'s inverse batch to 314 — so ten thousand
edits is about five megabytes, and storage is not the constraint. A bound would have bought
three complications for a problem nobody has: `base` stops meaning "as created" and needs
rewriting, revert loses its reach, and truncation has to respect snapshots or strand entries
with nothing to replay from.

**So the read is bounded instead.** The panel pages; the store seeds a window. Which is where
the snapshot objection turned out to actually live — not in truncation, which never happens
now, but in how much of the log a client holds.

### Three questions the gate did not ask

Each surfaced from working the chosen shape through, and each changed the schema or the store.

`logPosition` is per-session in Phase 15 — `history.length + 1`, restarting at 1 every reload.
Persisted, it has to identify one entry for the document's life. Fixed by seeding the store from
the persisted log, so session positions _are_ persisted positions and `undoesLogPosition` needs
no translation. That is the half that would have got ugly: an undo can name an entry written
last week by somebody else.

Seeding the whole log is too much to send, so it seeds a window — and a window means `designAt`
can no longer assume `history[0]` is position 1. `basePosition` is that arithmetic, and it
reached the timeline and the diff panel too.

A client holding a window cannot build inverses for entries outside it, so **revert is computed
server-side** and handed back as a command to dispatch. Which turned out to be the better shape
anyway: revert stays an ordinary forward command that lands in the log as its own authored
entry, and nothing needed a second write path.

### One thing the scope did not name, and should have

Two people can already edit a design sequentially — Phase 14 shipped collaborators. Without a
check, the second writer's commands get appended after the first's despite having been computed
against a design that has since moved, and the log stops replaying to the stored design. A
revert built from that log lands somewhere nobody asked for.

So a save carrying history entries **also carries the log tip it was computed against**, and a
mismatch refuses the whole save with a 409 and a toast telling the person to reload. That is not
a merge and not a step toward one; it is declining to write a record that would be wrong.

The design and its entries go in one transaction for the same reason. `saveDesign` reads the
stored design inside it — which is both the ownership check and, conveniently, exactly the
pre-state `appendHistory` needs for its snapshot rows, so nothing extra has to be sent.

### Two conventions for `snapshot`, on purpose

The store's snapshot holds the design AFTER its own entry. The persisted one holds the design
BEFORE. Not an oversight: a persisted log has to be able to express _the design as created_, and
an after-the-entry snapshot cannot, because there is no entry zero to hang one on. Writing one on
position 1 under the before-convention gives it for free.

They never meet. `historyWindow` hands a client a resolved `Design`, so the boundary where the
conventions differ is one file.

### The measurement disproved this phase's own reasoning

"Writing history does not make the canvas feel slower — measured, not assumed" was on the
Done-when list, and measuring it found that the reason given for the window was wrong. The claim
— written here, in `store.ts`, and in a commit message — was that `history` is copied on every
dispatch, so ten thousand entries would put a ten-thousand-element copy in the path of every
keystroke.

True, and irrelevant: the copy is of pointers. **0.0067 ms per dispatch at five thousand
entries**, against 0.0023 at zero. The timeline, the other thing keyed on `history`, recomputes
its twenty-four points in **3.2 ms at twenty thousand** — and it sits behind `useDeferredValue`.

What the window actually saves is the page payload: a seeded entry is 146 bytes, so a
ten-thousand-entry log is **1.4 MB** into every load against **29 KB** for two hundred. Same
conclusion, different reason, and the wrong reason would have sent the next person to optimise
an edit loop that has nothing to win.

### Two things only found by opening it as somebody else

Both invisible to the suite, both about what the UI _says_ rather than what it returns.

Opening the panel as a viewer showed a **column of `?` avatars** — `initialsFrom(null, null)`'s
placeholder on every row, since a viewer is served no authorship at all. It reads as "unknown
person" where the truth is "not shown to you". The slot renders nothing now.

And the revert control was `hidden group-hover:inline-flex`, which is `display: none` — out of
the tab order entirely, so a keyboard user could never reach revert. Found because the
automated click landed on the overlay behind it, which is the same fact from the other side.

The confirmation names names for a related reason: "3 changes by other people" is the line
someone clicks past, and "Includes work by Bob Mercer" is the one that makes them wonder whether
to say something first. The reverter is excluded from that list — seeing your own name in it is
noise that dilutes the point.

### Renamed once, early

`DesignRevision` was wrong and got called out. In Google Docs a _revision_ is a stored version
of the document; a row here is one change — a command, not a state. It is `DesignHistoryEntry` /
`design_history`, matching the in-memory `HistoryEntry` it is the persisted form of, and the
reads read better for it: `listHistory`, `historyWindow`, `appendHistory`. The migration was
regenerated rather than followed by a rename, since it had only ever run on two local databases.

1040 tests and 68 database tests, up from 1031 and 41 — measured by checking out `b0204f2` and
running both, not remembered. Almost all of the growth is in `tests/db/`, which is where a
phase about persistence and authorization ought to put it, and which `pnpm check` does not run.
Phase 16 is closed.

## Phase 17 — Presence, live cursors, and one editor per node

Two people open the same design and see each other work. Cursors move at 5Hz, a roster says who
is here, a node someone has selected cannot be selected by anyone else, and an edit in one board
lands in the other without a reload. Undo travels as the ordinary command Phase 15 made it, and
the persisted log Phase 16 built is what everybody orders against — neither needed a second path
for being shared, which is the whole reason those two were entry gates.

### The gate reversed its own proposal about when a lock is taken

The scoping proposed acquiring on first mutation rather than on selection, reasoning that this is
a tool where people look far more than they edit, so locking on selection would hold nodes nobody
is changing. Both halves are true, and together they are an argument for the opposite. Acquiring
on the first keystroke means the keystroke happens before the answer does — the edit is
optimistic, and a denial has to take it back. Selecting is already the gesture that says "this one
is mine", it is reversible by clicking elsewhere, and it costs a round trip nobody is waiting on.

The rollback path still had to exist, because a claim and its answer are a round trip apart and a
drag starts on the same click that selects. It turned out to be the thing the phase got most wrong,
twice.

### Five defects, all found by verification, none by reasoning

Everything below passed its own tests before it was found. That is the pattern worth keeping: each
lived in a seam between two parts that were individually correct.

**A reconnect asked what it had missed and was never heard.** `openSession` was `async`, so an
adapter could only attach its message listener after four Redis round trips. A client sends
`resume` the instant the handshake completes, and a socket with no listener discards the event
rather than queueing it — so every reconnect silently diverged. No gap, no `mustReload`, nothing in
a log. Found by sending the identical frame a second later by hand and watching that one get
answered. It returns synchronously now, which makes the mistake unrepresentable rather than fixed:
there is nothing left for the next adapter to remember.

**A refused lock rolled back locally and nowhere else.** The rollback itself was never broken — I
spent an hour in two browser tabs failing to prove otherwise, and the reason is worth recording: a
denial races an autosave there, and I never once confirmed `granted: false` on any run. Moving it
to a unit test settled it in minutes. What was broken was the other half of the same sentence in
the acceptance criteria: the relay's throttle publishes the first frame of a drag immediately, so
the edit was already on everybody's board before the denial arrived. Every other client kept a move
no save would ever confirm.

**Then the fix for that had the same bug one layer down.** Holding an edit until its claim is
answered needs the claim cleared when the answer arrives — and clearing it _before_ the callback
that performs the rollback means the re-offer runs with the claim settled and the entry not yet
withdrawn. The refused edit went out one step before it was taken back. Every unit test passed;
two tabs caught it in one run, because neither store can see it alone.

**Every peer wrote the whole document row on every edit.** Autosave subscribes to the design
changing and cannot tell a local edit from a previewed remote one; a spectator has nothing pending;
and a save with no history entries took a path with no tip check and no log append. So one edit in
a room of N produced one authoritative write and N−1 blind full-row writes — and if the author's
save never landed, the row kept a command the log never got. The fix is to make the log the test
rather than the design: your own work always moves `history`, a previewed command waits in
`pendingRemote`. The traffic model needed its own narrower write, being the one change with no
command behind it.

**Authorisation was a decision about a moment, and the socket lasts thirty minutes.** Removing a
collaborator told them nothing — presence, cursors, locks and relay all continued. The heartbeat
re-checks the role now, every sixth beat, and a failed read is deliberately not a revocation: a
brief Postgres blip would otherwise disconnect every editor in every room at once.

**And an outage was indistinguishable from a refusal.** The retry ladder ended after eighteen
seconds and latched "refused", on the reasoning that a 401 will still be a 401 in five seconds.
True of a 401 — but a failed handshake carries no status at all, so the same eighteen seconds
caught a deploy restarting the route and a laptop waking up, and every open tab went single-player
permanently. Nothing said so, either: the roster read `status` zero times, and an empty roster is
pixel-identical to being alone. A refusal is established by asking over HTTP now, where the route's
checks all happen before the upgrade and a real status code exists.

### The two that were not realtime at all

Trying to model KZKT itself in KZKT failed, which is worth recording precisely because the tool's
claim is that it is for real systems. A WebSocket is a held slot rather than a rate, and the whole
engine propagates rates; Redis here is a coordination store and a message bus, not a cache. Both
are archetype gaps, and adding an archetype is an engine change — so they are written down and
waiting for a second case rather than built for the first.

And the renderer had no per-node z-order. It surfaced the moment a context menu could reorder
anything: nodes were drawn per kind, so a "bring to front" had nothing to move. `LayoutHint.layer`
in the sidecar and a container per node came out of that, along with the paragraph in invariant 5
explaining why paint order is not a violation of it — and why the tempting version, reordering
`design.nodes`, is the broken one, since `canonicalDesignForm` sorts them and the diff would report
no change to a document that had changed.

### On the local server

`experimental_upgradeWebSocket` reads a context the Vercel runtime injects, so `next dev` cannot
open a socket at all and neither can `vercel dev`, which shells out to it. `pnpm dev:realtime`
serves the same rooms on port 3100. Only the upgrade is duplicated — presence, ordering, relay,
locks and redaction are one shared `openSession`, because a local server with its own idea of
permissions would let you test a model nobody deploys. It has no watch mode, which cost real time
twice: a stale server is indistinguishable from a fix that does not work.

1419 tests and 99 database tests, up from 1040 and 68 — measured by checking out `efdffb1` and
running both, not remembered. Every new test was checked by reintroducing the bug it guards, one
at a time; two of them were vacuous and only the mutation revealed it. Phase 17 is closed.

---

## Phase 18 — Issues and Timeline, in a panel at the bottom

This phase began as something else. The ask was a UI and UX audit — inconsistencies in size,
weight, spacing and padding, missing feedback states, and colour tokens too close to their
neighbours to be worth being separate. What it found was that the token layer was already
disciplined, with no hardcoded colour outside `globals.css`, and that the incohesion was in
identifiable clusters rather than sprayed across fifty-two components. So the sweep was mostly
collapse and normalise, and it is worth recording before Phase 18 proper, because the largest
finding is what Phase 18 turned out to be.

### The sweep

Sixteen near-duplicate token values became aliases of the token they were within a rounding error
of, and the semantic names all survived — `--canvas-field` still exists, it is just
`var(--background)` now, so the canvas keeps a vocabulary of its own without keeping a second
palette. Two reds became one. The type scale lost its last off-scale value, which was a
`text-[0.8rem]` on the button's `sm` size overriding the `text-sm` its own base already set.

Three things stopped being copied. The focus ring, which existed in four recipes across the app,
became `@utility focus-ring` — one line at each of the eleven bare controls that had none. The
four board hover panels, which had drifted apart in padding, weight and border treatment, became
one shell; the virtual-anchor closure they each held a copy of went with them. And pending became
a state the `Button` has rather than a thing each caller improvises: both faces stay in the DOM
with the inactive one hidden, so the box cannot resize when the label changes from `Save` to
`Saving…`.

Five failures that reached only `console.warn` now reach the reader, and the two irreversible
one-click actions — revoking a collaborator, deleting a traffic segment that silently invalidates
every `Edge.carries` naming it — now ask first.

### The story that failed somewhere else entirely

Making pending and error branches storyable meant the Storybook stubs had to be able to hold an
answer rather than only give one. The first version held it with a promise that never settled,
which is the obvious implementation and is wrong: Storybook renders the stories in a file into one
root, React queues transitions, and a story that ended while still holding queued every later
story's transition behind its own. The symptom was a failure in a different story that had nothing
to do with it.

The fix is that the hold RESOLVES on release. `stub-control.ts` is a module rather than a boolean
entirely because of this, and `preview.tsx` resets it globally so a story cannot leak its hold into
the next file either.

176 stories became 198, and axe runs over all of them at `error`.

### The panel

The findings list was the audit's largest finding, and none of it was about colour or spacing.
Thirteen layouts were drawn and compared at true size before one was picked, and what the exercise
established is worth more than the choice: **nearly every complaint about that panel was a
consequence of 384 pixels.** Wrapping titles, a clamped teaser, a subject count fighting the title
for its line, a rule id truncating the message it followed, an explanation running off the bottom
of a floating surface — eleven of the thirteen were rearrangements of those constraints. Two
removed the constraint.

So the findings left the popover for a tab in a panel along the bottom of the board, beside the
timeline, which had owned `grid-row: 3` since Phase 4 and was already half the arrangement. A row
is one line at board width and was three or four at 384. The rule id sits in parentheses after the
claim the way `ts(2304)` follows its message, and hovering it opens the 900-character `explain`
that had never had anywhere to live.

It does not reverse the decision that moved findings out of the sidebar. That argument was that
the sidebar is selection-driven while findings are a claim about the whole design — and a bottom
panel is also a claim about the whole design, so the reasoning carries over rather than being
contradicted.

### Three things the build found

**A stated icon size is not a rendered size.** The fix wrench shares the severity icon's slot, and
it read small beside it at 13 pixels, then at 15, then at 18. Measuring proved it already had more
ink than the icon it was losing to. Lucide's wrench path fills `x 3.62..21.47, y 2.53..20.38` of a
24-unit viewBox — roughly 14% dead margin on every side, scaled at the same rate as the glyph, so
every increase bought margin along with ink. Cropping the viewBox to the ink fixed it and the
correct size then went _down_, to 14.

**Axe caught the half that was still unreachable.** The explanation is a `Popover` rather than one
of the board's hover panels precisely so it can be pinned, tabbed to and dismissed — the four
existing hover panels are decorative in the sense that nothing is lost by missing them, and this
one carries the teaching. That reasoning still missed `scrollable-region-focusable`: a keyboard
reader could open the panel and not scroll past the fold of the one thing it exists to show. This
is the argument for running axe at `error` rather than as a backlog.

**And the lint rule caught the re-render.** The first `IssuesPanel` subscribed to the whole design
to read node and edge labels, which would have re-rendered the list on every command. ST001 in
`check-code-style.ts` refused it, which is the rule doing exactly what it was written for.

The popover is gone, and its test is not. What that test pinned was a gate claim from Phase 4.5 —
a withheld scenario and a clean design have to be indistinguishable, so withholding stays one
change at the provider rather than a mode every surface knows about. The popover satisfied it by
rendering `null`; a tab that vanishes is a tab you cannot find, so the panel satisfies it by saying
the same sentence in both cases. Same property, different mechanism, which is why the assertion
was rewritten rather than deleted with the file. 1378 tests and 198 stories. Phase 18 is closed.

## Phase 29.5 — a second Git provider, and the flow that connects it

Phase 29 gave the app one credential: the one you signed in with. That is the conflation this
phase exists to undo — **who you are** and **where your work goes** are different questions,
and the case that proves it is ordinary rather than exotic. A repository moving from GitHub to
GitLab, both live until the cutover, needs one user holding two credentials at once. The arc
had a GitLab story and it was a different one: Phase 43 is a second adapter for different
_users_, and nothing covered both adapters for one user simultaneously.

**The host is half the key, and getting that wrong is the retrofit this phase was inserted to
avoid.** `github` is not a key. Two connections can both be `gitlab` and be different servers,
and — the part that is easy to miss — both can be `github` too, because GitHub Enterprise
Server answers at `https://<host>/api/v3` on the customer's own infrastructure. The arc had
reachability filed as a GitLab problem. It is not one, `api.github.com` is a default rather
than a constant, and the key is `${gitProvider}:${host}` on every provider including the
hosted ones, because a key whose shape depends on which provider it is, is a key every reader
has to stop and think about.

**Connected is not usable, and pretending otherwise would send people to the wrong button.** A
GitHub App splits authorisation into two consent screens — OAuth says who you are, installation
grants access to repositories you pick — and only the first happens at sign-in. So a connection
carries a capability, and a signed-in user with no repository grants reads as "connected, no
repositories yet" rather than "not connected", which would be false. The two providers reach
`repos` differently and the model absorbs that rather than papering over it: GitHub by
installation on chosen repositories, GitLab by an account-wide OAuth scope. The honest
consequence is that a GitLab connection is coarser and its consent screen says so.

**The `state` parameter is ours now, and it is the whole CSRF defence.** `signIn(provider)`
would replace the identity rather than add a connection, and Auth.js's account-linking runs
through the adapter's `Account` table this arc deletes — so the OAuth round trip is ours to
run, and so is the thing that makes it safe. A callback accepted without a matching state lets
an attacker send a victim to a URL carrying the attacker's authorization code: the exchange
succeeds, and every design the victim later pushes goes to a repository the attacker reads.
Signed rather than merely `httpOnly`, because a sibling subdomain can toss a cookie that
`httpOnly` does nothing about. Three mutations — the nonce comparison, the signature, the
cross-provider replay check — each fail a test that was written before the mutation.

Four things the build found that the scoping did not.

**A connection set on the JWT dies with the session.** Named rather than discovered: signing
out drops every connection, and reconnecting a second provider is one click. That is the cost
of Phase 29's decision that a token rides the session, and the pressure point that would
reopen it is somebody reconnecting often enough to be annoyed.

**The host schema normalises at a parse boundary, and `withConnection` does not parse.** It
takes a typed object, so `GitHub.com` beside `github.com` would have been two connections to
one server with no error anywhere. Two layers now: the schema REFUSES a host that is really a
URL, `connectionKey` CANONICALISES one that is merely typed differently. A test written for
the key's shape caught it.

**A refusal slug spelled two ways renders nothing at all.** The route minted `unknown-forge`,
the page held copy for `unknown-provider`, and the redirect showed an empty space where a
message belonged — invisible at runtime, and it survived the rename that caused it. The slugs
are a `ConnectFailure` union and the copy table is `Record<ConnectFailure, string>`, so the
next mismatch is a build failure. Same trick as `Tone`.

**`revalidatePath` cannot show the result of a session write.** Disconnect worked and the row
stayed put, which reads as a click that missed. `unstable_update` writes the new cookie onto
the response; a revalidation re-renders inside that same request, where `auth()` still reads
the cookie the browser sent. The caller refreshes after the response instead — the first
moment the new cookie exists. The connect callback never had the problem, because it redirects
and the browser's next request carries the new cookie already.

That last one is also why the phase's one genuine runtime unknown got tested rather than
reasoned about. Whether `unstable_update` writes at all from a Route Handler returning its own
`NextResponse.redirect` is not something the type system or the unit suite can answer, and if
it silently no-opped the whole feature would be dead with every test green. A throwaway probe
route wrote a fake connection, the page listed it, and the probe was deleted.

**"Forge" did not survive.** It is the term of art for GitHub, GitLab and their kind, it is
precise, and it is insider jargon nobody can guess. The concept is `GitProvider` now — spelled
`gitProvider` in code, "Git provider" in prose, and never bare, because **Auth.js already owns
the word "provider"**. The two vocabularies overlap on GitHub and nowhere else: GitLab is a Git
provider nobody signs in with here, and an IdP is a sign-in provider with no repositories
behind it. Ours is always `gitProvider`, Auth.js's is always `authProviderId`.

The rename found the collision itself. Sweeping `forge` → `provider` produced
`const provider = GitProvider.safeParse(provider)` inside `signInConnection` — a duplicate
identifier, and a compile error that was exactly the ambiguity the spelling rule now prevents.
The overlap is load-bearing in one place and only one: an Auth.js provider id that parses as a
`GitProvider` is one, which is how a Git sign-in is told from an SSO or developer sign-in
without keeping a list of names in step with the provider list.

The two provider marks are inline SVG because lucide dropped brand icons, monochrome on
`currentColor` because a hardcoded brand orange would be the only colour in `src/` outside
`globals.css` and would read wrong on both themes. Base UI also caught something on the way
past: a `Button` rendering as an `<a>` warns at runtime that native button semantics were
silently dropped, and `nativeButton={false}` is the answer. First place in this codebase to
render a `Button` as anything else.

1448 tests. Phase 29.5 is closed.

## Phase 30 — the provider port, and a repo you can read

The first phase that talks to a provider's API, and therefore the first with an outbound HTTP
client at all — everything before it either went to Postgres through Prisma or sent one email.
So conditional requests, rate-limit accounting and the 403-means-two-things trap all arrived at
once, in one module, so the adapter above it could be about GitHub's shapes rather than about
HTTP.

**Re-scoping first was the right call and half the note was dead.** Four of the eight
contradictions in the investigator note had been killed by phases that landed after it was
written — repo creation, the token store, magic-link accounts, and its entire §1 premise, which
describes a bare OAuth sign-in with an `Account.access_token` column nothing reads. None of that
has been true since Phase 29. The note is marked superseded in part rather than edited, with the
half that still reads true listed, because it is an investigation record and rewriting it would
make it say something it did not.

**The capability is derived, and the difference matters more than it sounds.** GitHub sends the
user back from an installation with `installation_id` and `setup_action` in the query. Acting on
those is acting on a string a browser can type, and it fails in the worse direction: a forged
`setup_action=install` marks a connection usable when it can read nothing, and the user meets
that later as a repository list that is empty for no stated reason. `GET /user/installations` is
the truth, it is the same call the repository list already needs, and a connection is `repos`
exactly when it can see a repository. Installing on zero repositories stays `identity` — the
honest reading, and the one a recorded flag gets wrong.

**A repository browser rather than a merged design list**, which is the decision that kept the
phase small. Listing repo-backed designs beside Postgres ones needs an index cache to be
affordable, the cache needs webhooks to know when to drop an entry, and webhooks are two phases
away — so building it here means building it blind. A pointer column on `designs` would also be
a migration in a table the arc deletes. Two clicks instead of one, no cache, no column, and
nothing written to a provider, so invariant 12 needs no interim clause. That last part is the
whole reason this was landable on its own.

Five things the build found.

**The vocabulary had to move before the context could be fenced.** `src/git-provider/` cannot
import `@/shared/infra/**` — the fence forbids that layer by name — and `GitProvider`, the host
schema and the connection set all lived there. They were pure and were in an impure folder only
by accident of when they were written. Moving them **revived `src/*/storage/**`**, a fence
exemption that has matched nothing since Phase 22 moved storage to `src/storage/`. The gate
question asked whether to revive it or delete it; the context has four modules on its outward
edge, which is exactly the shape the exemption describes, so it lives. Proved with a deliberate
violation the same day, which is what `eslint.config.ts` says about itself and had not been
exercised in a while.

**Three outcomes were collapsed into one, and the browser found it.** `listTree` returned an
empty listing on every failure, so `nobody/nothing` — a repository that does not exist — rendered
"No designs here", identical to an empty one. That is the same conflation Phase 29.5 refused
between an expired connection and an absent one, made again one phase later, by me. It answers
`undefined` for "could not read" now and the page is `notFound()`. Every non-answer collapses
there on purpose: telling a 404 from a 403 for somebody else's repository is the enumeration
oracle this codebase refuses to be everywhere else.

**Two pages disagreed about one fact.** `/repositories` derived capability from the API;
`/connections` read what was stored on the token. Revoke an installation and one says "with
repository access" beside the other saying "no repositories yet". Both derive now — a page render
cannot write a cookie, only a Route Handler or Server Action can, so the stored value stays what
the install callback writes and is a cheap default rather than the truth.

**A catch-all must be the last segment of a route.** So a URL cannot carry two variable-length
paths, and a repository path nests on GitLab while a design path nests at any depth. One of them
leaves the path. The file travels as `?path=` on a route with a fixed segment in front of the
catch-all, and it is the one place the `designs/[id]/page.tsx` convention — a design is a
resource, not a mode — bends, because the framework decides it rather than taste.

**The checker's own JSON exemption was dead.** ZD001 exempts "the parser helper" at
`src/lib/http-json.ts`, and that file has not existed for some time. An exemption whose subject
is gone exempts nothing while reading as though it protects something — the same failure as the
fence glob, found the same way, by adding the first new entry in a long time. It is
`JSON_BOUNDARY_MODULES` now and the qualification is structural rather than a favour: a module
belongs there only if it hands the body out as `unknown`, so the type system forces its caller
to narrow. The client was written with a generic `get<T>` and an `as T` first — nothing had
parsed anything — which is precisely the lie the rule exists to catch, and it caught it.

Two members of the port earned their places differently. **`resolveIdentity` is not declared**:
nothing in this phase reads who the token belongs to, and the port's own rule says a member
added for a caller that does not exist is decoration the second adapter pays for. **`headOf` was
heading the same way and now has a caller** — the design page shows the commit it read at,
because `HEAD` is a moving target and a git-native tool that cannot say which version is on
screen has given up the one thing it claims. It is also the parent Phase 31 will commit against.

Four mutations were run against the pure half and one survived: deleting the `Math.max` that
stops a negative `retry-after` becoming a negative wait. The test that looked like it covered
it covered the other branch — the reset-timestamp path — so the guard on the header path was
unprotected. A negative wait reaching `setTimeout` fires immediately, which is a retry storm
rather than a crash and therefore the kind nobody notices.

**One claim this phase does not make: the adapter has never run against GitHub.** Every pure
module is tested, every failure path is exercised against a dead credential, and the pages and
their refusals are verified in the running app. The success paths are not. A test against a
mocked `fetch` would prove the mock matches the code rather than the code matching GitHub, so it
was not written and the milestone says so at the top rather than in a footnote.

1470 tests and 207 stories. Phase 30 is closed.

## Phase 31 — the draft repo, and a design that commits itself

The phase where the arc's central claim stops being a plan: a design made in KZKT is three files
in somebody's repository, in commits, and the canvas that edits it writes them.

**Three decisions were taken before anything was built**, which is the part worth keeping. Each
changed what got built rather than how it was finished, and deciding them against a written plan
rather than against a half-finished implementation is why none of them had to be undone.

**And one of them was offered with wrong arithmetic.** The cadence options — 10, 20 and 30
seconds — were priced per COMMIT against GitHub's 500-an-hour secondary limit, and a commit is
not a request. An atomic three-file commit is three content-generating requests: create tree,
create commit, move ref, because the Contents API writes one file per commit and three files
must land together or a reader sees a layout referencing nodes that do not exist. Repriced, 30
seconds is 72% of the budget and **20 seconds would have been over it**. The slowest option was
not the conservative one among three workable ones; it was the only one that fits. The choice
survived the correction, which is luck rather than judgement, and the number is now right for a
reason that is written down rather than by accident.

**The installation turned out to be the designation.** Scoping said writes go to "a home you
designated", which implied a preference to store and a step to designate it. Building it showed
the designation already exists and is stronger than anything this app could record: an App is
installed on repositories the user chose, with `contents: write`, on a consent screen that said
so. Inventing a second one would ask somebody to say the same thing twice — the exact move Phase
29.5 refused about connecting the provider you signed in with. So there is no
`User.designsRepository`, no migration, and nothing to delete at the demolition. What survives of
the original worry is the narrow part — committing to the default branch of a real project
repository — and that is Phase 32's.

**Repository creation goes through a template, and the honest reason is that it gives more.**
`POST /user/repos` needs `administration: write`, which every installer would then read as
"repository creation, deletion, settings, teams, and collaborators", including the majority who
only ever connect something that already exists. A prefilled `github.com/new` costs no
permission and hands back a repository that already contains a `kzkt check` workflow, where the
API hands back an empty one. The CI gate is the wedge, so arriving with it wired is the outcome
rather than the consolation prize.

Four things the build found.

**A repository-backed design has no log positions to compare, so the conflict recovery would
silently never have run.** The rebase-on-refresh effect gates on `serverTip > persistedThrough`,
and a design read out of a repository has no history seed — `serverTip` is zero, and the effect
returned before touching anything. The whole `stale` → refresh → rebase → replay path this phase
leans on was dead on arrival for the only kind of design that needs it. The two homes count
differently and now say so: Postgres compares log positions, a repository compares the head sha
this client last committed against.

**A `"use server"` module may export only async functions.** A pure slug helper sat beside the
action that used it, and Turbopack refused the build outright — which is how it was found, and
the fix is better than the original. Path arithmetic is its own pure module now, imported by the
writer AND by the dialog that shows a design's path before it is written; neither could have
imported the other, since one is `server-only` and the other is a client component.

**`node:crypto` at module scope broke twenty-three stories at once.** The same shape
`.storybook/stubs/prisma.ts` exists for: Next strips server-action bodies from the client build,
Storybook's Vite does not, and every canvas story reaches the commit sink which reaches the
action. `crypto.randomUUID()` — the Web Crypto global — needs no import and no stub, and is what
the test suite was already using.

**Axe caught a popover with no accessible name.** Base UI renders a `role="dialog"` and one
without a name fails; `legend-popover.tsx` had already solved it with `aria-label` and this had
not. Found by the story suite rather than by review, which is the argument for running axe at
`error` rather than as a backlog — made again, because it keeps being true.

Phase 20's residue went too. `pendingRemote`, `localRefs` and `lastPersisted` were initialised
in the store's state object and declared nowhere — three fields allocated on every store and
read by nothing, survivors of both the multiplayer deletion and the phase named for forgetting
the room. And `autosave.ts` explained its flush guard **by reference to them**: "a peer's
previewed command waits in `pendingRemote`". The guard is still correct for a reason nobody had
written down — what it prevents is a redundant write after a rebase adopted the server's
document, and after `markPersisted` cleared the log — so it is `onlyWhenLogPending` now, with a
comment about the thing it actually does.

**Two claims this phase does not make.** The adapter has still never run against GitHub, and
Phase 30's unverified half is now load-bearing for writes as well as reads. And
`kzkt/designs-starter` does not exist: the link that points at it is built and correct, and it
will hand back an empty repository until somebody publishes the template. Both are at the top of
the milestone rather than in a footnote.

1493 tests and 210 stories. Phase 31 is closed.

## Phase 31.5 — one file, and coordinates that mean something

Three files become one. A design is `<name>.design.yaml` at `sdc/design@2`, holding what it is,
the traffic it is asked to carry and where the nodes sit — and nodes land on the grid the board
has been drawing under them since Phase 0.

Done now because the format has no users and will not stay that way. Nothing outside this
repository had a `design.yaml`, `sdc/design@1` had no users, and the one real design in the
world was in a throwaway test repository. In three months this is a migration with a support
story; today it was an edit.

**The three-file split was answering the wrong question, and that is the finding rather than the
merge.** It was justified as "three invariants made physical", and two of the three do not need
a file to be true. Invariant 4 says the workload is not part of the `Design` — it is not, and
`fromDesignDocument` still hands back a design with no workload in it while `workloadFrom` is a
separate door. Invariant 5 says deleting the layout leaves a valid design — no `layout:` key
says exactly what no `layout.yaml` said. A file is a container. Using a model invariant to
justify a file boundary was a category error, and once it is named the merge is obvious.

**The real objection was never co-location.** It was that `LayoutHint.x`/`.y` were unquantised
floats written from a raw world delta, so a node nudged by a pixel emitted `x: 128.34719` and
every drag churned the diff. Step 0 made the board snap and this step rounds at the format
boundary, which are the same idea from both ends: the board stops producing noise, and the
writer stops being able to record it. A drag that ends in the same cell produces no diff at all.

**The snapping step had one trap and it would have shipped broken.** A drag applies a
cumulative delta from the gesture's last world point, which advances every frame. Snap and emit
unconditionally and a node **never moves at all**: each frame's few units round back to the cell
it already occupies while the anchor walks off under the cursor. Emitting only when the SNAPPED
target changed is what fixes it, because the early return is what stops the anchor advancing
until a boundary is crossed. Deleting that filter fails two tests; `round` → `floor` fails six.

Two things fell out of it. **`48` stopped being two values kept in step by eye** — it was
`GRID_MINOR_STEP` in `render/board-layer.ts` and `GROUP_PADDING` in `board/layout.ts`, whose
comment said it could not be shared because `board/` cannot import from `render/`. That is the
FORBIDDEN direction; `render/` may import from `board/` and already does. And `snapTo` normalises
negative zero, because `Math.round(-0.41) * 12` is `-0`, YAML emits `-0`, and `Object.is` says
that is not `0` — a node dragged just left of the origin would have written a coordinate that
compared unequal to the one just right of it.

**`layer` is deliberately not rounded, and it took a moment to see why.** Rounding a coordinate
moves a node by less than a pixel, which nobody sees. Rounding a `layer: 1.5` restacks somebody's
board — a fraction there is the entire signal rather than the noise. Nothing this codebase writes
produces one, which is exactly why the rule had to be stated: the value of a fractional layer is
that a hand-edited file may have one.

**The migration this phase was scoped around does not exist, because it cannot exist.** The plan
said `@1 → @2` should ship as the version chain's first real step — Phase 19 built the chain
against a synthetic `@0`, Phase 30 built the provenance reader that marks a migrated file, and
neither had ever seen a real one. "The first real migration should happen while the stakes are
zero" was a good reason and it evaporated on contact: **a migration transforms one parsed value,
and `@1` was three FILES.** No transform of a design document can fold in two files it was never
handed. The only migration expressible would have been the identity, which stamps a new version
onto a document whose layout and workload have silently vanished — precisely what §8.1 rule 2
exists to forbid.

So the bump stands on its other half, which was always the stronger one, and what shipped is
`VersionedSchema.unreadable`: a note keyed by a version the chain cannot carry, folded into the
refusal so it says what the file needs rather than only which versions exist. One entry, `@1`.
`docs/reference/FORMAT.md` §11 records that the compatibility promise therefore **begins at `@2`** — a
promise broken deliberately, on the record, while the format had no users outside this
repository. The chain is still untested by a real step and will be until a version changes the
document. That is worse than this phase expected to leave things, and writing a no-op to have
written one would have been worse still.

**Two collapses were wrong rather than redundant.** `FormatError` named a file, and the format
layer is handed text and knows no path — so the file it named was the constant `design.yaml`,
which every caller then printed a second time in front of a path it actually knew. The doubled
message was cosmetic. What was not: the one consumer that read the FIELD instead of the message
put that constant into a SARIF `artifactLocation`, so a stranger's annotation pointed at a file
at their repository root rather than at their design. A field whose only reader is a bug is a
field to delete.

And **`kzkt fmt` had to be handed the workload back explicitly.** `fromDesignDocument` leaves it
behind by design — invariant 4 at the one boundary where a file could smuggle one in — so a
rewrite that forgot would delete somebody's traffic and call it formatting. The idempotence test
already in the suite could not have caught it: rewrite, drop the workload, and `fmt --check`
passes, because a file with no workload is canonical too. It has its own test now, and deleting
the argument fails two.

**The URL was the complaint that started the milestone** and is now `?design=systems/checkout`
where it was `?path=systems%2Fcheckout%2Fdesign.yaml`. A design's identity is its path without
the extension (§3), so the URL carries the identity rather than the file, and `designNameFrom`
and `designPathFrom` are exact inverses because that is what makes it lossless. A file named
exactly `.design.yaml` is refused, which is not defensive noise — it would name the design `""`,
and two of them in one repository would be one design.

**Verifying it against a real repository found two things the tests could not.** The first was
mine and missing rather than wrong: `setSnapStep` shipped with step 0 and had no caller, so the
store held a preference nothing could change. It is a radio group in the board's context menu
now — and the story written for it failed axe on its first run, because Base UI's `SubmenuRoot`
puts a bare `<span aria-owns>` inside the parent `role="menu"` and no story had ever opened a
submenu for axe to see it. Four short options did not need a second level, so the ladder is
inline.

The second was Phase 31's, and it is the mirror image of a bug `commit-sink.ts` already carries
a comment about. That one said "Committed" through the thirty seconds when the work was not.
This one said **"Uncommitted" over a commit that had landed**: `markPersisted` runs in
`startAutosave`'s `.then`, strictly after `save` resolves, so the publish inside `write` read a
`persistedThrough` still behind the log tip — and nothing published again, because a commit
changes neither `design` nor `workload`. The header stuck until the next edit. Both are the
indicator saying the opposite of the truth in exactly the window it exists to cover, and both
were found the same way: by editing a real design and reading the header against the record.
The sink had no tests at all; it has three now.

What is genuinely lost is stated rather than waved away: `linguist-generated` works at file
granularity and there is no partial-file equivalent, so a repository can no longer fold layout
churn out of review by default. Quantisation is what makes that a smaller loss than it sounds,
and it is still a real one on a design somebody rearranges a lot.

1511 tests and 211 stories. Phase 31.5 is at the gate.

---

## Phase 32 — the working tree: git in the browser

A real repository, on a real filesystem, in the browser. `isomorphic-git` over `LightningFS`
over IndexedDB — objects, refs, branches and a log that `git` itself reads.

The phase's argument is a deletion. Phase 31 conflated two operations that are separate in
every editor ever written, and it had to, because there was no disk: the only way to make
work durable was to commit it. So commits became automatic, automatic commits became noise,
and noise needed WIP-versus-checkpoint, squashing, a thirty-second debounce, a floor, and an
arithmetic of content-generating requests per hour. All of it was scaffolding around a
missing filesystem, and all of it is gone. There is no timer anywhere in the replacement,
and a test asserts the absence rather than a comment claiming it.

### `statusMatrix` cannot be used, and finding out why was most of step 1

It reads a file's oid out of the index whenever the file's stats match the index's —
`compareStats`, following git's own `racy-git.txt` — but compares mtime at SECOND granularity
while implementing none of the "racily clean" re-check that makes that safe in real git. Two
writes inside one second whose contents are the same LENGTH are therefore invisible: the disk
says one thing and status reports nothing changed.

Not an edge case here. `replicas: 2` becoming `replicas: 3` is the same length, saving writes
on every edit, and the result is a design somebody cannot commit because the tool insists
there is nothing to commit. It reproduced on the second commit of the first test that made
two same-size writes. `walk` with `WORKDIR()` is no escape — `GitWalkerFs.oid()` ends in the
same `oid = stage.oid` — so `changes` hashes the working tree itself and consults no index at
all, which is what `status.ts` already claimed the model was.

`add` re-hashes correctly, verified separately. Committing was always going to write the right
bytes; the lie was only ever in the gate deciding whether there was anything to write.

### Verification found what the tests could not, which is the argument for doing it

Everything was green — 1556 tests — and a reload silently destroyed uncommitted work.
`openWorkingCopy` preserved the tree, and the next line wrote the store over it; on a reload
that store is seeded from the SERVER's copy, so every uncommitted edit was replaced by
whatever the remote last had, after which the header reported "Pushed" over work that no
longer existed.

The comment defending it reasoned the store might be ahead after a rebase, so the first write
should be unconditional. It protected a rare case by destroying the common one. A working
copy that survives a reload IS step 0, and surviving means the tree is what you get back.

`fake-indexeddb` cannot model a reload, which is why nothing caught it — but it can model the
SITUATION, which is a second binding arriving over a surviving working copy with a store
seeded from the server. That test exists now and fails against the old behaviour.

### Step 3's acceptance earned its wording

"Asserted against real `git` rather than against our own reader, because this is the escape
hatch and it has to work when everything else has not." That caught a bug the easy version of
the test would have missed completely: the bundle carried `refs/heads/*` and no `HEAD`, so
`git clone` landed on git's own default branch name with no commits on it. `isomorphic-git`
would have read that bundle back perfectly.

### Step 2 was as thin as the scoping promised

"Free once there is a repository, which is the point" — four operations over
`isomorphic-git`, and the acceptance is one test: branch, edit, check out back, and the design
is what it was. Only `revert` needed writing out, because `isomorphic-git` has none, and it is
git's revert rather than Phase 15's: `revertCommand` undoes "scaled DB to 9" semantically and
dies with the session; this reverses a text diff and lives in the history forever.

Switching branches is offered only with a clean tree, and the guard is a disabled control
rather than a dialog. `checkout` overwrites uncommitted work exactly as git's does, so the
honest place to stop somebody is before they ask.

### Two things it broke that were not its own

A revoked credential read as an ungranted installation — `listRepositories` turned every
failure into `[]`, and the page renders that as "you have not chosen repositories yet". A dead
token therefore sent somebody to GitHub to redo a consent step that was already correct, and
redoing it could not help. Found because it blocked this phase's verification for an hour.

And the naming standard that four sessions had been rediscovering by hand is written down and
enforced: a preposition may lead, never trail. `CS014` holds the line at warn over 132
existing findings, at error over the abbreviations and mechanism words that are all at zero.
The checker also stopped scanning `src` alone — `packages/kzkt/` had fifteen errors it had
never been shown.

1567 tests, 214 stories. Phase 32 is closed.

---

## Phase 33 — the workspace, and push

Phase 32 shipped local branches, and shipped push as the tail of `commit()`, and never joined
the two. Scoping found four defects before a line was written, all leaning the same way: **git's
account of where work is and the app's account of it were two accounts.**

A commit made on a local branch was pushed to the branch the design had been OPENED at —
silently and successfully, because the parent sha had not moved. Work deliberately kept off
`main` landed on `main`. A push that failed could never be retried, because `commit()` was the
only caller of the write path and returns early when there is nothing to commit, so the one
state the risk section is about had no action attached to it. A second local commit never
reached the remote under its own message. And a refresh that brought a newer head replayed the
command log onto it and left the tracking refs pointing where the old remote had been.

Four defects, one shape: the app knew and the repository did not.

### Four more came from using it, which is now the habit

Everything above was found by reading. Everything below was found by opening a real design in a
real browser against a real repository, which is what Phase 32 started doing and what this
phase confirms is not optional.

**Reconciling on open read the branch off the published snapshot.** On mount that still holds
the PAGE's value, because the first refresh has not run — so a working copy left on a local
branch would have had the default branch's files written over it and committed there. Every
test starts on the branch the page names, so none of them could see it.

**`isomorphic-git` silently drops a config write whose variable name contains a digit.** It
validates with `/^[A-Za-z][A-Za-z-]*$/` where real git allows `[A-Za-z][A-Za-z0-9-]*`. The
remote's sha was keyed `kzkt.remote.<branch>`, so `main` was stored and `phase-33-branch-push`
was not, with no error at all: a branch with a number in its name could be committed to and
never pushed. It is a ref now — `refs/kzkt/remote/<branch>` — because ref names take exactly
the characters branch names do, and `writeRef` will hold an oid the repository does not have.

**A push sent a target the Server Action refused**, with a message about a field nothing reads.
One schema served both actions and required `designPath`, which `pushCommits` never touches. The
client test mocks the action and so never meets its parser; the schemas are split now and the
caller's target is typed, which makes it a compile error.

**Publishing recorded its first commit as "Initialize repository."** `parentSha: undefined` meant
two things at once — "I have no parent" and "this repository is empty" — and the second sent
every such write down the Contents-API bootstrap, which carries a message of its own. Harmless
while the only parentless caller was a genuinely empty repository. Publishing sends a history
the remote has nothing of into a repository that usually does, so the one promise publishing
makes was broken on its first line. Nothing had ever tested the adapter, which is how an
eight-line branch could mean the wrong thing for two phases.

### And two more came from writing stories

The status bar had no story, and covering it found things.

**The bottom panel's collapse control sat inside `role="tablist"`**, which may contain nothing
but tabs. Axe had never seen it, because no story had ever mounted the panel.

**`isomorphic-git` needs a `Buffer` and Storybook's Vite does not supply one.** Next's client
build does, so the app had always worked. Under Vite the working copy threw on its first write,
the binding caught it the way it catches a full disk, and the bar said "cannot reach the
repository" — at which point a story asserting a `*` on the branch PASSED, because a
half-created repository has a dirty tree too. A story passing for the wrong reason is the
failure the suite exists to prevent, and it took four attempts to find because the message it
reported was `"Could not write to this browser's storage."` for every possible cause. It carries
the real one now.

### The status bar, and what a sentence could not say

The repository state was a sentence in the header — "Only on this device" — and the sentence
said less than two marks do. Seven states under one label meant the two axes Phase 32 split
apart arrived back at the reader fused: a design with uncommitted edits AND an unpushed commit
read as "Uncommitted", with the unpushed commit invisible behind it.

It is an editor's status bar now: `main*` for a tree that differs from its last commit, `↑1`
for a commit that has not travelled, and the words back only for the states `needsAttention`
already names. The design's file name went with it — it named the one thing on screen that was
never in question.

Putting the branch and the commit side by side then exposed a third thing: the sha was
server-rendered for the DEFAULT branch, so on `sale-prep-2026` it printed `main`'s. Nobody could
see that while the branch was not on screen.

### A repository holds many designs, and publishing did not act like it

Asked at the gate and confirmed. It was already true everywhere else — a design's identity is
its path, `discoverDesigns` returns a list, the repository page lists them, and the wedge depends
on it.

Publishing renamed the local directory to the one the address maps to, so a copy with ONE design
in it became "the working copy of acme/platform", missing every other design that repository
holds. Where a copy already existed the rename refused and left two working copies of the same
thing side by side. Both were visible in a real workspace within an hour of shipping.

The fix is to let go rather than to rename. The commits are on the remote by the time publishing
finishes, so the design is an ordinary design in an ordinary repository and its working copy is
built the way every other one is. Only when everything landed — a partial push leaves commits
that exist here and nowhere else.

`forgetRepository` came out of the same conversation and had to exist before any of it could be
tidied: a workspace with no door accumulates whatever is put in it, which is how a directory
named after an absent value ended up in one with nothing that could remove it.

### What it leaves

Four steps, all shipped: push is an operation that goes where HEAD is and carries every commit;
pull takes the remote's newer state when there is nothing to lose and refuses with git's own
reasoning when there is; a workspace holds several repositories, read off the disk with no
manifest anywhere; and a design can start with no remote at all and be published later, which
is a push and nothing else.

`/workspace/[repositoryId]` is the first canvas in this app with no server render. Phase 35
makes that the only kind there is.

---

## Phase 34 — out of Postgres

One user collapsed most of this phase. It was scoped as a migration screen — a list, a
destination per design, a Move button — and the constraint that removed it is the plainest kind:
building a product surface for an audience of one is building the wrong thing. It is a script.

Two things fell out of that. **Half of the phase had already shipped**, because the arc's table
said "migration, and retarget-on-push" and Phase 33's publish IS retarget-on-push. And **the
destination stopped being a repository in the browser**, for a mechanical reason that turned out
to reveal a better one: a Node script cannot write to IndexedDB. A script makes a repository the
way anything does — `git init`, write, commit — and `git push` sends it wherever. That is
strictly better than a copy durable in one profile that needs publishing to become durable at
all.

### 146 rows become 146 commits

The labels were already human sentences. Phase 15 made every mutation a `Command` with a
hand-authored one and Phase 16 persisted them, so `design_history` holds `scaled to 6`,
`undid scaled to 6`, `reverted to scaled to 5`, `grouped 2 nodes` — the log a tool whose undo
stack was a set of snapshots could never have written. Squashing that into one "Migrated from
KZKT" at the moment it finally becomes a git history would throw away the only thing that makes
this better than an export.

`created_at` becomes the commit date, because a migrated history that all lands at the moment of
migration is a history in name only. `Bob's capacity plan` comes out as three commits and the
diff between the last two is one line: `replicas: 3` to `replicas: 6`.

### Where the provenance went, and why not into the file

The open question was what a replayed design's `meta.writtenBy` should say. The answer is
nothing. `docs/reference/FORMAT.md` §5.2 reserves it for a SCHEMA migration, and these designs never
changed format; a file claiming one would make the two provenances indistinguishable to the
reader the stamp exists for.

Git already has the field. **The author is the person who made the edit and the committer is the
script** — which is what `git am` and `git rebase` use the split for. `git log --format=fuller`
says `kzkt <migration@kzkt.invalid>` on all 146 of them, forever, at no cost to a diff.

### Seven commits with an empty diff, and they are right

`Untitled design` replays into 83 commits and seven of them change no bytes. Every one is a drag
of less than half a pixel: the format rounds `x` and `y` to integers, so a sub-pixel move is a
real edit the file cannot express. `--allow-empty` keeps `git log` and `design_history` at one
commit per entry, because a count that silently disagreed with the table would hide a difference
nobody could then find.

### It refuses rather than approximating

Two ways to fail and one answer. A command that no longer applies to the shape it names, and a
replay that ends anywhere but the design in the table — the second is the acceptance criterion
turned into a gate, checked before anything is written. Either one prints the log position and
writes nothing.

Falling back to a single snapshot commit was the alternative and is worse: a repository with one
commit in it looks complete, and the record is the whole reason this beats an export. The design
stays in the table, which is where somebody can go and look. Nothing hit either arm — all four
designs replay exactly, and every migrated file parses back to its row and runs through
`pnpm kzkt check`.

The script reads and never deletes. Phase 35 drops the tables, after somebody has looked at the
repositories and agreed they are right — and takes both migration scripts with them, since one
that reads a table that does not exist is a file that reads as usable and is not.

---

## Phase 27 — sharing retires, and a design is one person's again

Phase 14 made a design a shared document. This takes it back, and the reason is sequencing
rather than regret: **Phase 35 has to answer "what does this become in git?" for every read of
the `Design` row**, roughly a third of those reads are about sharing, and the answer for all of
them is _gone_. Answering it twice — once as a translation, once as a deletion — is the waste.
The scoping note from 2026-08-19 made the same argument about repo-connect and was right early.

~1,800 lines out across fourteen files, one Prisma model, two enums, two columns. Nothing new
was built.

### The access change is one `where`

`getDesign` widened to `OR: [{ userId }, { collaborators: … }, { visibility: "public" }]`.
Narrowing it to `{ userId }` IS the security change; the panel, the four Server Actions, the
permission model, the account lookup and the invite email were the surface that made the
widening worth having.

`writableBy` went with it, because "you own it" is a thing a `where` says plainly and a helper
around a single property is a name standing in front of a fact.

### Scoping got the step order backwards

The plan put the access change first, with the sharing tests failing on purpose. That does not
compile: `writableBy` is shared by `getDesign` and by the three storage functions the four
actions call, so narrowing it breaks `actions.ts`, which breaks `share-panel.tsx`. The work runs
UI → actions → storage → schema, because that is the direction the imports point. A plan that
reads well and does not build is a plan that was written from the outside.

### `withAuthors` had no bet in it

Scoping called deleting it "a bet on Phase 38 reviving a non-owner reader", and checking turned
that up as false. `history.ts` is deleted whole at Phase 35, so the parameter lives one phase
either way, and Phase 38's reader reads a git history through a pull request rather than calling
`listHistory`. Keeping it preserved nothing for anybody.

**And it is not a reversal of Phase 16's disclosure decision.** That rule — a design's readers
must not learn who edited it — is untouched. After this phase a design has exactly one reader,
who is the person who edited it. The rule is not reversed; its subject is removed.

### `readOnly` survived and changed meaning

It looked like a sharing concept and is not: `repositories/design/…/page.tsx` sets it from
`canCommit`, for a repository-backed design whose head could not be resolved. So the prop, the
store flag, the dispatch refusal and the header branch all stay. What changed is that the
`View only` badge was the other arm of a conditional whose first arm was the Share button, and
now stands alone.

### Three things the tooling found that a person would not have

`check-code-style`'s CS013 caught a comment in `history-panel.tsx` pointing at
`share-panel.tsx`, which no longer exists — a reader who greps it finds nothing.
`exactOptionalPropertyTypes` refused a story passing `storage: undefined`, which was not a type
nuisance but a story that would have passed or failed on Chromium's storage policy. And
`.env.example` had already predicted its own deletion: "Phase 27 retires the sharing this
existed to test anyway."

### The migration, and the one thing that needed a human

`prisma migrate dev` refuses non-interactively when a drop would lose data, so the migration was
authored with `migrate diff --from-schema` against the committed schema and applied with
`migrate deploy`. Two foreign keys, two columns, one table, two types, no data step. It dropped
three collaborator grants and five visibility values, every one a Phase 14 verification fixture.

Then the browser said `The column designs.visibility does not exist in the current database` —
which was not a defect but a stale process, the trap this project already had written down:
`migrate deploy` and `generate` do not reach a running `next dev`. After a restart, the design
opens for its owner with no share control, the history panel still names who made each edit, and
the one design this developer held a viewer grant on 404s.

---

## Phase 35 — designs leave the table

The last storage model that is not git. About 4,900 lines out across four steps, two tables, and
the two migration scripts that read them — including the one written the same morning, which had
done its job.

### An attempt stops pretending to be a design

Phase 26 made a scenario attempt a `Design` row so reopening a problem gave back what you were
drawing. That durability stays. What goes is the pretence: it has no commits, no branches, no
remote and no place in the workspace list, and the query that excluded it from the designs list
already called it "scratch state for a scenario". The storage agrees with that sentence now
instead of contradicting it.

**Invariant 12 permits it on the invariant's own test** — _would this storage let someone use the
tool across a reload without ever having an account?_ `/scenarios/[id]` is behind `proxy.ts`, and
the exemption it used to have went in Phase 26. Checked rather than assumed, because a new
browser store is exactly the thing that should have to show its permit.

Keyed by account, which is narrower than the decision required: it only asked that an attempt not
follow you to another machine. Every other browser store here is per account, and one that was
not would be the leak.

### Reading before cutting saved two things the scope had condemned

The plan listed `history-timeline.tsx` as dying with the table. It does not read the table —
`useDesign(state => state.history)` is the session command log, and deleting it would have emptied
the Timeline tab for repository-backed designs, which nothing has replaced yet. It is Phase 37's
to retire, when Commits takes over.

`autosave.ts` was listed as "the Postgres write cadence" and is still the scenario attempt's
debounce. Typecheck caught that after the folder went. It moved rather than died, and lost the
half that was only ever about a named design in Postgres: the pending log, the tip it followed,
`markPersisted`, the rate-limit floor, and the flush of work outstanding at subscribe time. 198
lines became 113, and three of its four test suites went with the half they covered — the
debounce, the no-op check and flush-on-teardown are what was ever worth pinning, and none of them
was about where the bytes went.

### The test suite reported eight errors and passed anyway

Adding IndexedDB to the canvas made every scenario component test emit
`ReferenceError: indexedDB is not defined` — unhandled, while still reporting green. Vitest says
what that is: "This might cause false positive tests." jsdom ships no IndexedDB and `LightningFS`
opens the database in its CONSTRUCTOR, so `tests/setup-dom.ts` has to supply one before the module
graph is evaluated.

### A vitest project whose glob matched nothing

Not in the plan, and not scope creep either. `tests/db/**` emptied when the last suite there was
deleted, and `vitest run --project db` exits 1 on no files — CI would have gone red. The rule is
already written down here: a glob that matches nothing enforces nothing, silently, and
`pnpm test:db` once ran zero tests and reported success for exactly that reason.

### Four rows, and the question asked twice

Dropping the tables destroys anything not migrated, and Phase 34 had recorded that this is where
"which of these do we keep" stops being reversible — and that it must be asked again here rather
than inheriting an answer given to a different question. It was: one design was worth a remote and
is on GitHub; the other four were a rename loop, two traffic clients, a fixture owned by a seeded
account, and a scenario row Phase 26 already settled is not durable.

### What is left

Postgres still holds `User`, `Account`, `Session` and `VerificationToken` for Auth.js. Phase 36
removes them, the container, and the Redis beside it — which has had no consumer in `src/` since
Phase 20 and nobody had noticed.

No design has a history panel between here and Phase 37. Repository-backed designs never did;
what this adds is that Postgres ones stop having one too. Nothing is lost, because the commits are
real and `git log` reads them.

---

## Phase 37 (part) — the panel reads git

Narrowed to two steps before a line was written, and the narrowing is the decision worth
recording. This phase was widened at its own gate from the arc's "the panel reads git" into a
pass over every git surface — still the right diagnosis, but the wrong next thing to build after
two demolition phases removed 6,700 lines. A size-L UX pass straight after that is redesign by
momentum, and half of it touches surfaces `docs/evidence/browser-git.md` leaves open.

The Commits tab is not one of those, which is why it survived the cut: it reads a LIST of
`{ oid, message, author, timestamp }`, and a working copy that stopped being a git repository
would produce the same shape. It is also the experiment that record asks for — if a local history
is worth a surface, git earns more of its keep.

### The thing that was missing rather than untidy

`workspace/storage/history.ts` has exported `commits` since Phase 32 with nothing reading it. You
could commit, push, branch and revert, and never see any of it.

Selecting one says what it changed AND what that did: the structural diff through
`describeChanges` — exported rather than duplicated, so there is one vocabulary for "what
changed" — and both sides solved. A message says what somebody meant, a diff says what moved,
and the numbers say whether it helped. No other surface can answer all three.

Both of the phase's open questions were answered on screen rather than in advance. A commit with
nothing before it says so and shows where the numbers started, because a first commit is not a
change to anything and rendering a design as additions buries the useful reading. And no cache of
its own is wanted, because `solve()` is already memoised by input.

### Three defects, all the same shape

A **story** caught the first: the panel re-read its log on `snapshot.state`, and a repository
opens `saved` and stays `saved` while its working copy is created — so it read an empty log once
and never looked again. The binding publishes `head` now, which `refresh` was already resolving.

The **browser** caught the second: a commit that predates the design left the panel on
"Reading it…" for ever. A repository holds many designs, so a blob can simply be absent, and the
first version returned silently into a permanent loading state.

And the third was Step 1's own subject, found while verifying Phase 34: opening a design on a
branch that does not hold it reported **"Could not write to this browser's storage"** — about a
file that was read and was not there. `readFile` throws; `enqueue`'s catch calls every throw a
storage failure.

All three are absence travelling as a non-answer. `readFile` returns `undefined` now, the way
`readFileAt` always did, and absence is a state that beats every other in the precedence —
"uncommitted" beside a missing file sends somebody to commit something that does not exist. The
popover offers the branches that DO hold it as buttons, because `switchTo` already existed and an
offer beats a sentence naming where to go.

### The cost of narrowing, named

Three tabs — Issues, Timeline, Commits — is exactly the "third account of the same thing" the
gate objected to. The two-tab shape arrives with the Changes tab, which is deferred, so the
Timeline stays: retiring it first would leave uncommitted work with no surface but the status
bar's `*`. The trigger for building Changes is three tabs reading badly, and that will be visible
within a session.

---

## Phase 36 — the last database leaves, and an invariant reaches v3

Four commits, and the fourth was not in the plan.

The phase was scoped as "delete Postgres", which by the time it ran was a much smaller job than
its 2026-08-19 note described — Phases 27 and 35 had already taken the design half, leaving four
Auth.js tables and three importers of `getPrisma`. What made it interesting was not the deletion.
It was that a project can be one careless commit away from making every user's local work
unreachable, and the warning on file was about the wrong mechanism.

### The trap, and why the recorded version of it had gone stale

`docs/evidence/scope-demolition-2.md` warned that dropping the Prisma adapter changes what
`token.sub` is — the adapter's uuid becomes the provider's account id — so every design would
become invisible, because `designs.user_id` held the uuid. True when written. Phase 35 deleted
that table, so read literally the warning had expired.

What had quietly inherited it was worse. `kzkt-workspace-<id>` and `kzkt-attempts-<id>` are
IndexedDB databases named after the same value, and **a workspace holds designs with no remote by
definition** — so the adapter's removal would not have made a design hard to find, it would have
made it unreachable with no other copy anywhere. The old trap had a migration script as its
remedy. This one cannot: a Node script cannot write to IndexedDB, which Phase 34 had already
established when it ruled out a browser repository as a migration target.

So the fix had to run in a browser, and it had to run **while Postgres was still alive**, because
the old id was only readable from a table this phase deletes. That is Step 0, and it is the whole
reason the steps have an order rather than a preference.

### Step 1 was a premise, and the file it was about had already refuted it

The scope said name, email and image came off the adapter's `User` row and would need somewhere
else to come from. `auth.ts`'s own comment said `session: { strategy: "jwt" }` means the adapter
"stops owning session lookup" — which is the same sentence, pointed the other way. The session was
already built from the token, the token is seeded from the provider's profile, and `read:user
user:email` is requested. Nothing to do. Verified by signing out and in with the adapter removed
rather than by reasoning about it twice.

The commit author never went through Postgres at all.

### The copier deleted itself

The gate had left three questions, and the first was "when is the one-shot copier deleted." It
reads a store keyed by an id that stops existing, so it becomes dead once every browser has run
it — and with more than one user that is never provably finished. A date seemed like the only
possible answer.

It is not what happens. `RekeyStores` mounts on `session.legacyUserId`, and `auth.ts` sets that
only when `user.id` and `account.providerAccountId` **differ** — which is true exactly while the
adapter is minting uuids. With no adapter, `@auth/core`'s GitHub provider returns
`id: profile.id.toString()`, and `providerAccountId` is the same value. The two can no longer
differ, so no future sign-in can produce a legacy id, and the only cookies still carrying one are
cookies whose copy already ran.

The window had closed with Step 2. Keeping the copier would have been code that reads as live
migration and is a no-op — `copyStore` finding a non-empty destination and refusing, forever. The
question had a commit for an answer rather than a date.

The residual is on the record rather than papered over: a browser holding a store under the old
uuid that never signed in during the window between Steps 0 and 2 has no route back to it, and
nothing could have given it one, because the id was a `User` row's primary key and the table is
deleted.

### Redis had been dead for sixteen phases

The scope said `compose.yaml` declared Postgres and Redis. It declared Postgres. Redis was a CI
service container and an orphan container on this machine, left from a `compose.yaml` that had
stopped naming it — Phase 20 removed the room state it held and nothing noticed. The scope's claim
came from reading `docker compose ps` rather than the file, which is the kind of mistake that
looks like evidence.

### What the deletion actually cost

`auth.config.ts` required `DATABASE_URL` to boot. It is the file that enforces "an account is
required", and its throw listed four variables; after this it lists three, because refusing to
start over a variable nothing reads is a worse failure than the one the throw exists to prevent.

The documentation was the larger half. The README said to run `pnpm dev:up` and
`prisma migrate dev` in three places, `.env.example` opened by naming a Postgres every design
lived in, and `CLAUDE.md` described a stack with a database in it — including a `storage/` context
that is "app-side whole because it speaks Prisma", which is an argument that survives its subject
intact: `workspace/storage/` speaks IndexedDB and still does not belong in something a CLI
imports.

### Invariant 12 v3

`docs/evidence/git-native.md` wrote the text months ago and reserved it: it lands "when the demolition
phases ship, not before — the invariant describes the code as it is." This was the last of them.

> **No Design data on a KZKT server.** A design's durable home is its repository. A design with NO
> remote is durable in the browser and nowhere else, for a signed-in user — and the account
> requirement is untouched, which is the half of invariant 12 that never moved.

v1 was "no design data outside the browser", v2 "no Design data outside Postgres", and the arc
ends roughly where it started with the account requirement — the part that never moved — carrying
the difference.

The interim clause went with the choice it described. A design had exactly one home at a time,
Postgres until it was migrated and a repository afterwards, and there is no Postgres. What
outlived it is the half that stops a pushed design looking like the rejected hybrid: **a working
copy and its remote are ONE home, not two.** A clone and its origin are one repository in two
places, and reconciling them is not a sync process somebody has to write, it is what git is.

Rewriting the invariant found three references inside it that had rotted — `workspace/storage/fs.ts`
is `filesystem.ts`, `requestDurableStorage` is `requestPersistentStorage`, and the scenario
attempt is no longer a `Design` row. None of them would have been caught by a test, and the style
checker only sees the ones inside `src/`. A long invariant is a document that needs re-reading on
the phase that changes what it is about, which is an argument for landing v3 here rather than
carrying the interim text one phase further.

---

## Phase 38 — one address for a design, and a URL you can truncate

Three route families answered the same question and none of them said so.

```
/workspace/<repositoryId>?design=orders-write-path
/repositories/design/github/github.com/Dovalization/test-kzkt-repo?design=systems/checkout
/import
```

The first is named after the mechanism rather than the thing — a workspace is how a design is
stored, not what it is — and it collided with `components/canvas/workspace.tsx`, which is the
board frame and unrelated. The second spells `design` twice and carries `github/github.com`,
which is one fact written as two segments. Both put the design's identity in a query while the
repository's is in the path, so the two halves of one address lived in different parts of the URL.

Phase 35 left one kind of design. This gives it one kind of address.

### The constraint that shapes all of it

**Next requires a catch-all to be the last segment of a route.** A project path is two or more
segments and nests arbitrarily on GitLab; a design name nests at any depth. Two variable-length
paths cannot both be route segments — which is not a preference and not a thing that can be
designed around. It is why `?design=` existed at all: `docs/roadmaps/30-the-provider-port.md` records it as the one
place "a design is a resource, not a mode" bends.

So making the design a real route means putting a separator inside one catch-all, and the choice
is which token. `/-/` is GitLab's, at exactly this boundary, for exactly this reason —
`gitlab.com/group/project/-/blob/main/file`. Borrowing a convention the audience has already read
beat inventing one, and `/design/` repeats a word the path now starts with. The cost is GitLab's
too: the FIRST `-` wins, so a repository whose last segment is literally `-` is unaddressable,
which is why GitLab reserves the name.

### The shape changed mid-build, and the question that changed it

The plan had `/designs/repositories/<host>/<projectPath>/-/<design>`. Asked whether that segment
earned its place, the answer was no — and finding out why produced the property the whole scheme
now rests on.

**Every prefix of a design's URL is a page.**

```
/designs/github.com/Dovalization/test-kzkt-repo/-/systems/checkout   a design
/designs/github.com/Dovalization/test-kzkt-repo                      its repository
/designs/github.com                                                  that server's repositories
/designs                                                             this browser, and every server
```

A `repositories/` segment sat in the middle of that chain and broke it.
`/designs/repositories/github.com` was not a page and never could be, because a project path is
two-or-more segments — so deleting a chunk off the end of the URL, which is a thing people
actually do, landed on a 404 in the middle.

Removing it cost one new page and killed another. `/designs/<host>` is new. The cross-host
repository browser is gone, and is not missed: it fanned out a provider call per connection before
anything rendered, where `/designs` now names the servers straight off the JWT and asks nobody
anything. With more than one connection that is one extra click, in exchange for a root page that
costs no network at all.

Two reserved words fall out of it, `local` and `import`. Next resolves a static segment ahead of a
catch-all so both win on their own; a Git server literally named one of them would be unreachable,
and a hostname with a dot in it — which every real one has — cannot collide.

### The provider came off the host

`github/github.com` became `github.com`, and the provider is now resolved by finding the
connection whose host matches. A host serves one provider, so this is a lookup rather than a
choice, and `connectionKey` keying on both is about two connections to the same provider on
different servers.

What the address reads as, after that, is the repository's own URL minus the scheme — which
`repositoryUrl` was already computing for the "see it on GitHub" link. The address a user sees in
KZKT is the address they see on GitHub, which is the kind of thing you cannot design toward
directly; it fell out of removing a segment that was carrying no information.

### Where the risk actually was

Everything in this phase either compiles or 404s, except one function. A parser that mis-splits an
address produces a plausible repository that is not the one asked for, and nothing on the page
says so.

So `parseDesignAddress` is pure, dependency-free, and a three-depth **union** rather than a record
of optional fields — two of the four combinations of `{projectPath?, design?}` are nonsense, and a
shape that cannot express them needs no test proving it rejects them. Sixteen tests, and then four
mutations run against it: `indexOf`→`lastIndexOf`, dropping the empty-design guard, an off-by-one
slice, and skipping host validation. All four killed. That last part is the only reason the
sixteen mean anything.

### Two things the tooling caught that a reader would not

**A `vi.mock` on a path nothing imports is silent.** `repository-binding.test.tsx` mocked
`@/app/repositories/actions`; the component now imports `@/app/designs/repository-actions`, so the
mock stopped intercepting. Nine tests failed loudly, which is the good version of this — a mock
that quietly stops applying looks exactly like a passing suite.

**`NX002` wanted a Zod schema on the catch-all's params**, which felt redundant next to
`parseDesignAddress` and is not: the rule is about the boundary, and the address parser is a
second step past it. The schema says the shape Next promised; the parser says what it means.

### What kept its name

`src/workspace/**` and `kzkt-workspace-<accountId>`. The context is the git-in-the-browser
mechanism, which is what the word is genuinely accurate for, and renaming the IndexedDB prefix
orphans every local design — the hazard Phase 36 spent an entire step avoiding. The collision with
`canvas/workspace.tsx` resolved anyway, by the word leaving the routes rather than by renaming
either of them.

---

## The substrate re-ask — asking whether git in the browser was ever the right thing

Not a phase. A question with a scheduled date, and the date arrived.

`docs/evidence/browser-git.md` was written a week earlier as a re-examination of a settled decision, and
it closed with an instruction to its future self: **"Re-ask before Phase 38/39, when pull requests
and merge either justify the object model or confirm it is never used."** Phase 38 shipped, Phase
36 had cleared the identity trap that blocked touching the working copy, and Phase 37 had built
the Commits tab the record named as its evidence. All three conditions, in one day.

### The record's own cost figure was wrong

The case against the substrate rested on `src/workspace/` being 2,128 lines and `isomorphic-git`
being 4.8 MB. Both numbers were true and neither was the price.

**The two dependencies are separable**, and one already had a consumer that wanted no git at all:
`scenario/storage/attempt.ts`, added at Phase 35, uses LightningFS and says in its own comment
that it has "no commits, no branches, no remote". Nobody was arguing about substrates when that
was written, which is what makes it good evidence. So the filesystem (140 KB, two consumers)
stands on its own and survives any answer — the four-value model would need somewhere durable to
put `base`, `text` and `pending`, and that is exactly what LightningFS is.

What was actually under examination was 17 git operations across six files.

**And 4.8 MB is installed size.** Asked whether a lighter library existed, measuring gave:

|                      |                                                                         |
| -------------------- | ----------------------------------------------------------------------- |
| on disk              | 4.8 MB — source maps, three build formats, 188 KB of `.d.ts`            |
| the chunk that ships | 256 KB raw, **74 KB gzip**, loaded lazily and never on the board's path |

`sideEffects: false` is declared and tree-shaking is visibly working. So the replace case — delete
`git bundle`, rewrite a tested subsystem — was buying 74 KB of JavaScript that most sessions never
load. That is obviously a bad trade and was not obviously a bad trade at 4.8 MB. Corrected inside
the record rather than quietly above it, because a wrong cost figure in a decision record is what
gets cited later.

There is also no lighter git. LightningFS, ZenFS and Filer are filesystems; `simple-git` and
`nodegit` are Node-only; libgit2-via-WASM is heavier. The only lighter option is needing less git.

### The Commits tab was better than the test it was set

Recommendation #1 had said: if the tab is mostly "here is what you did", the session command log
already showed that. It is not. It shows durable, cross-session, person-authored history with
messages somebody wrote, and selecting a commit diffs it and re-solves. The Timeline cannot — on a
fresh load it reads "Nothing yet."

But every column on it was already in the four-value model's `pending` list **except the oid**.
And the oid was the fiction: `fb8ed9a` is not the sha that lands.

### The audience test, on screen instead of in an argument

The original predicted that being almost-git is worse with people who know git than being clearly
not-git. Phase 37 made that visible for the first time:

```
Snapshot of main    kzkt    1d ago    37…9
```

A bot commit at the root of somebody's branch, in a history presented as theirs, with the commit
body apologising for it in prose nobody reads.

### Then a better question than the one being asked

The gate chose "keep it, retire the fiction" — drop the oid column, stop rendering the synthetic
root as a commit. Reasonable, and about to be built, when the question came back: **can't we just
make the sha work across local and remote?**

That is the better question, because retiring a fiction is worse than removing one. Four checks
settled it, in order:

1. **Git hashes the timezone offset.** The real object reads `… 1787767263 -0300`.
2. **GitHub's JSON APIs normalise it away.** Both `git/commits` and `repos/…/commits` answer
   `…18:01:03Z`. The instant survives; the offset does not — so a commit object cannot be
   reconstructed byte-exactly, confirmed by rebuilding one with `writeCommit` and comparing.
   (`.patch` preserves it, but that is a mailbox patch, not an object, and a series for a merge.)
   The documentation settles nothing: the field is specified as `YYYY-MM-DDTHH:MM:SSZ` while the
   request example shows `+12:00`.
3. **The wire protocol is unreachable.** `github.com/git/git.git/info/refs?service=git-upload-pack`
   answers 200 with no `access-control-allow-origin` — tested against a **public** repository, so
   it is not an authentication artefact. A browser needs a CORS proxy.
4. **A CORS proxy is a server**, in the path of every design read, and Phase 36 deleted every
   server this project had.

So the fiction is structural. Local history cannot be made real, its root stays synthetic, and no
descendant's sha can ever match. That does not reopen the decision — it turns it from a preference
into the only available answer.

### What the failed experiment found on the way past

`repository-binding.ts` pushes and receives `result.landed`: **one `{ localOid, sha }` pair per
commit the remote accepted.** It kept `.at(-1)` as the branch's tracking pair and discarded the
rest.

The true sha of every pushed commit was being computed on every push and thrown away.

So the column was not deleted, it was corrected. Every pair now lands in
`refs/kzkt/pushed/<localOid>` — the same namespace and the same argument as
`refs/kzkt/remote/<branch>`, which has always held an oid the repository does not have. A pushed
commit names the sha GitHub actually has; an unpushed one names nothing, because it has not got
one. The column stopped being decoration and became the answer to "is this on the remote, and
under what name".

The root reads "Opened from the repository" now, muted and italic, with no author — identified by
author email rather than by position, because a repository with no remote has a real first commit
in the same slot and that one is somebody's work.

### What it cost to find out

Four `curl`s, one `gh api`, one clone, and a twenty-line script. The ambitious version died in
about fifteen minutes, and the good version was sitting in a variable called `landed` that was
already being computed.

The lesson is the ordering. The instinct was to build the small cosmetic fix, and the question
"can't we just make it true?" was worth more than the fix would have been — first because the
answer is no and the reason is worth writing down, and second because looking for it went past the
thing that was actually wrong.

---

## Phase 38.5 (part) — the Changes tab, and a status bar that only reports

Phase 37 deferred this with a condition instead of a date: _"three tabs reading badly is the
evidence, and it will be visible within a session of using the Commits tab."_ It was. Issues,
Timeline, Commits — and the Timeline is the odd one in a way only the Commits tab could reveal,
because on a fresh load it says "Nothing yet" beside four days of authored history. Two surfaces
claiming to be what happened, one of which forgets.

### A status bar is where a control goes when there is nowhere else

`repository-indicator.tsx` was **641 lines**, and none of it was really about a status bar. It
was a `Popover` whose trigger was a status-bar item and whose content was the entire git UI:
branch switcher, commit message, changed files, commit, branch, publish, bundle. That is not a
design decision anybody made — it is what accumulates when the bar is the only place a control
can live.

It is **246 lines** now. Every mark is a `<span>` rather than a `<button>`, which `StatusItem`
already distinguished by whether it was handed an `onClick`; the push that `↑N` used to perform
is a button in the Changes tab. One redundancy fell out on the way: `TravelState` read
`isPushing || state === "pushing"` and the left half had always been dead, because
`toLocalRepositoryState` derives `pushing` from the very same flag. Invisible while the component
owned a local copy of it, impossible once pushing moved.

### The scope was wrong about publish, and the code said so twice

It said publish and bundle both move to a `⋯` menu. Writing
`DropdownMenuItem render={<PublishDialog />}` asks a menu item to merge its props into a Dialog
root, and the story suite responded by producing no output at all rather than failing.

The mechanical objection turned out to be the smaller one. For a repository with no remote,
publishing is not an infrequent secondary action — it is the whole point, the one control that
gives commits somewhere to go. The menu is for the bundle, which is exactly what a menu is for.

### Where a lot of time went, and what it cost

Most of this phase was not spent on the phase. The story suite began hanging rather than failing,
and I spent a long stretch attributing that to my own changes — narrowing to a story, then to a
render, then to a component composition, writing off two stories along the way.

Then the suite hung on `main` with every change stashed.

The machine was at a load average above **22**, from my own repeated kill-and-restart of a
browser test suite. Three `tests/workspace` cases had "failed" in that window at 606-second
timeouts. Everything I had measured for the better part of an hour was measured under conditions
that make everything hang.

Once the load came down the answer took three runs:

| Tree                                     | Result              |
| ---------------------------------------- | ------------------- |
| clean `main`                             | completes           |
| with these changes                       | hangs               |
| with these changes, minus one story file | completes, 213 pass |

One file. Its remaining story mounts `PublishDialog` for a design with no remote, which reaches a
provider Storybook stubs. Not a composition problem, not a dispatch-rate problem, not the two
things I had already "concluded".

**The lesson is about instrumentation, not about the bug.** A hang and a saturated machine are
indistinguishable from inside a single failing run, and I kept taking readings without checking
whether the instrument was working. `uptime` would have said so at any point.

### The race underneath it, which was real

`CommitsPanel`'s own story then failed for a reason worth keeping: it clicked Commit and got
`pointer-events: none`. The button was disabled, because `changes` was still empty — the store
dispatch satisfies immediately and the working-copy write lands after it, so there is a window
where the tab is open, the button is on screen, and the working tree is not yet dirty.

Waiting for the button to be **enabled** rather than present fixes it, and that is almost
certainly the right shape for the two Changes-tab stories I dropped. They are recorded as a gap
in `docs/roadmaps/38.5-one-panel-for-git.md` rather than quietly missing, with the caveat that the diagnosis around
them was taken on a machine that was lying.

### Not done

The Timeline still stands. Retiring it is Step 3, and it is the point of the two-tab shape — but
it wants a quiet machine and a fresh look at what its per-entry solve is worth before anything is
deleted.

---

## Phase 38.5, finished — the strip goes, and two tabs become one

Step 3 was written as "retire the Timeline", with an instruction attached: **not a deletion on
sight.** Check it for anything the commit log cannot say, and if something survives, move it
rather than drop it.

Something did survive, and the audit made a real case. The strip solved every point in the command
log, which is finer than per-commit; and it owned the **pin** — `comparisonPosition`, read by
`design-diff.tsx` and by nothing else — the only way in the app to compare an arbitrary earlier
state against the current one. The commit log diffs adjacent pairs. There was no equivalent.

So I argued for keeping it, and wrote that argument into `bottom-panel.tsx`.

### The model answered what the feature could not

The correction was one sentence: git is the mental model, and we don't need to record every little
action.

That is not a preference about tabs. **Git has two subjects — the working tree, and the commits
behind it.** An individual keystroke is neither. A surface that made one into a pinnable,
comparable point was a third account of the same thing after all, which is exactly what the gate
said before any of it was built. My audit had measured the strip's capabilities and never asked
whether the thing it was capable of belonged.

The commands are untouched. Invariant 8 still holds and undo and redo still work off it. What
stopped is showing them.

### And then the two tabs went too

Building the Changes/Commits split provoked the obvious question: what IS the difference?

The honest answer — `git status` versus `git log` — is a division **inside** one subject rather
than two subjects. Which makes merging them the stronger version of the gate's own objection: one
tab telling one story is fewer accounts than two. So the panel is **Issues** and **History**, and
History is the working tree, the commit box, and the log, in that order, newest first.

### Naming, because three things were called history

`HistoryPanel` would have been the fourth. The word already meant the command log
(`design/history.ts`), git commits (`workspace/storage/history.ts`), and the strip component. The
storage modules are fine — different contexts, and contexts own their types — but the component
was the one whose name lied: `HistoryTimeline` rendered the command log, not git history.

Deleting it took the collision with it. The two sections became `WorkingTree` and `CommitLog` —
git's own words, and the vocabulary `workspace/storage/` already used — leaving `HistoryPanel` the
only History component and the only one that is a tab.

`describeChanges` was the one export of `design-diff.tsx` with a caller outside the strip, and it
is a plain module now: `describe-changes.ts`, no React, no hooks, no store, which is what it always
was.

### What the tooling caught

Nine dangling doc references, from `CS013`. Eight were repointing. The ninth was
`bottom-panel.tsx`, where the comment arguing for keeping the strip was still sitting — a rule
that catches stale file paths caught a stale argument, because the argument happened to cite a
file that no longer existed.

### One thing verified sideways

The remote-backed design 404s right now: the GitHub token expired over a long session, and the
host page says so in words — "GitHub rejected this connection, so KZKT cannot read anything with
it." The merged panel was verified on a **local** design instead, which needs no provider: branch
row, Publish as a control, the commit box, and one commit below the seam. The remote path is
unchanged code and covered by stories, but it has not been seen with live eyes since the token
went.

---

## Phase 38.5, again — git moves back to the bar, and the address grows a branch

Two commits, and both start from something the previous entry got wrong.

### The rule was too broad, and the correction is narrower

The last entry closed with a status bar that reports and does not act. Building on top of it made
the argument visible from the other side: History carried a control row above the log that stated
the branch a second time, forty pixels from where the bar already said it — and a design with
nothing uncommitted paid a whole row for controls it could not use.

**What made the 641-line popover wrong was not that a status bar held actions. It was that it was
the only door.** The commit log had no panel of its own then, so the popover carried history as
well, and the panel below it was decorative. That is fixed independently now, which is what makes
the actions safe to move back.

So `git-controls.tsx` is one status-bar item whose popover holds branch, remote and the commit
box, and History is purely the log. The test for whether this was wrong again is written where
somebody will hit it: if History stops being where you read what happened, this item has become
the only door a second time and the same growth follows.

### Four small things, one of which was a real gap

**A header, using the primitive rather than an `h2` of the same size.** Both are
`text-sm font-medium`; the difference is that `PopoverTitle` is `Popover.Title`, which names the
popup via `aria-labelledby` instead of leaving that to an `aria-label` that can drift from what is
on screen. Writing it by hand first and being told the heading was too small is how the primitive
got found at all.

**The right of the header answers "where does this live"** — the provider's mark and the project
path, linking out, or the words `Local only`. It was an icon-only badge with a tooltip for about
ten minutes, wedged between the branch name and the action icons where it read as a fourth
button. A header is where a state word fits.

**The marks are paths this repository owns.** `lucide-react` dropped brand icons at v1 and the
packs that carry them ship three thousand glyphs for the two used here. The alternative worth
recording is the one not taken: a host-and-path text link needs no artwork at all and works for a
Gitea nobody has written an adapter for. The cost of owning them is stated in the file —
GitLab redrew its tanuki in 2025, and a provider that changes its logo makes that file wrong in a
way nothing can detect.

**Branching named the branch for you, and the evidence was sitting in the repository.** The name
came from the commit subject, which is the right idea: the words somebody already typed become
the branch, rather than a prompt asking for the same words in a different box. But a guess with
no way to correct it is a control that names your work — and the first branch anybody made here
came out `update-design`, because that is what an untouched draft says. It sat there for days
with no way to remove it, which is how branch deletion got scoped.

It is a dialog now, opening with the guess in the field. `toBranchName` still normalises, and the
rewrite is SHOWN before it happens: type `Scale Up Cache` and a line says it will be taken as
`scale-up-cache`. Refusing on git's behalf teaches nobody anything; silently renaming what
somebody typed is the other way to be unhelpful.

### The confirm was wrong twice

Branch deletion shipped with a two-press inline confirm, on the argument that a `DestructiveDialog`
launched from a popover would be dismissed by the press that opened it. **`PublishDialog` had been
doing exactly that from the same panel the whole time.** The popover closes and the dialog stays,
which is the correct outcome rather than the predicted failure — the constraint is real for a
`DropdownMenu`, which portals to the body, and I applied it one component too far.

Then the dialog shipped without a `confirmPhrase`, reasoning that a branch is usually recoverable.
It is not, here: a design's branches live in one browser until somebody pushes them, so a local
branch's commits routinely exist nowhere else. That is the "nothing to come back to" test the prop
documents, met exactly. The branch name has to be typed.

**And every row keeps its trash now**, two of them greyed with the reason on them. Dropping the
control for the current branch left ragged rows and answered nothing. The second refusal — the
default branch — closed a break rather than expressing taste: omitting `?branch=` resolves to
`main`, so deleting `main` would leave a repository whose default address opens nothing.

### The address was a third short

`/designs/local/<id>/<design>` names where a design lives and which file it is, and says nothing
about which commit is on screen. In a tool whose claim is that a design is a file in a git
repository, that is precisely the part git exists to provide — and two people opening one link
saw different designs, because the answer came from whatever HEAD happened to be.

`?branch=scale-up`, and omitting it is `main`. One view, one address, so `?branch=main` is never
written.

**What that costs is that HEAD stops being the authority**, and `ensureOnBranch` is where it is
paid. It answers with a reason rather than a boolean, because the three failures want three
different consequences — already there is not a failure, a branch that is gone falls back to the
default with a toast, and **uncommitted work refuses the address outright**. That last one is the
whole point: a checkout rewrites the files, and no query string is worth discarding work for.

A bad branch falls back rather than 404ing, on both routes. A link outliving the branch it named
is ordinary — merged, deleted, the design moved off it — and "this page could not be found" sends
somebody looking for a page rather than for a branch.

### Where the remembered branch had to go, and why it is not where it looks

The last branch per design is kept in `localStorage`, and the interesting part is that it does
**not** change what a bare URL means. It rides on the LINKS into a design instead: `DesignLink`
appends `?branch=` when it remembers something other than the default. Reading it at the
destination would break the rule — one URL would open different designs for two people and tell
both of them it was the default.

`useSyncExternalStore` rather than an effect, because `localStorage` does not exist on the server
and a href that differs between the two renders is a hydration mismatch. Its third argument is the
server snapshot, which is the plain link.

Invariant 12 is untouched and the test is what settles it, not the storage mechanism: a branch
name is a pointer, the branch lives in the repository, and this could not let anybody use the tool
across a reload with no account.

### A diagnosis I got wrong, out loud

I reported `removeDesign` as a silent no-op after clicking Remove in a browser and watching the
row stay. It was not: `DestructiveDialog` wants the repository id typed, and a scripted click had
hit the confirm button while it was still disabled. The removal works.

Reading the code afterwards found the real defect, which is smaller and worse-shaped:
`forgetRepository` returned `void` and `removeTree` swallows every error on purpose, so the
promise resolved whether or not anything was deleted — **the caller's `.catch` toast was
unreachable code.** It returns whether the root is actually gone now, and `dropBranch` carries its
answer out the same way, since `deleteBranch` refuses two cases rather than throwing on them.

The lesson is the one the story-suite hang taught two entries ago, in a different costume: a
failure observed through a harness is a claim about the harness until you check.

### The token came back

The previous entry ended with the GitHub connection refused and the remote path unverified by eye.
It still is. Signing in again fixed the host page, but every remote-backed design in this account
lives on a repository whose default branch is `sale-prep-2026`, and the browser verification here
ran on local designs. The remote half of the branch address — `openAtBranch` falling back and
rendering `BranchNotice` — is covered by types and by the same code path the local one uses, and
has not been seen with live eyes.

### Verifying the remote half found two defects the local half could not

The previous section ends by admitting the remote branch address had never been seen with live
eyes. Opening `Dovalization/test-kzkt-repo` cost about ten minutes and turned up two things, both
of the same shape: **an assumption that was true for every local repository and false for a
remote one.**

**`main` is not the default branch.** It is for every local repository — `initRepository` starts
them there — so `IMPLIED_BRANCH = "main"` had been correct in every test and every local click.
`test-kzkt-repo` had four branches and I spent a while convinced its default was `sale-prep-2026`,
because that is what the designs list and the status bar both said. They were reporting the local
clone's HEAD. GitHub's default is `main`, which the RSC payload said plainly once I looked.

The consequence was exact: switching to `main` on that repository stripped the query, and the
stripped URL reopened at whatever HEAD was, so the address named one branch and the canvas drew
another. It also greyed out the wrong trash. `RemoteHome` carries `defaultBranch` now.

That inverted the memory, for the better. `useBranchAddress` **forgets rather than storing the
default**, so a stored value always means "not the default" — which is what lets `DesignLink`
build a correct link from a repository row that cannot possibly know what the default is.

**And a remote working copy ignored the address completely.** `openWorkingCopy` returns early when
the clone already has commits, so it never checked out the branch the page had resolved. What made
this hard to see is that everything downstream stayed CONSISTENT: the binding adopts the working
tree's own file, so the canvas drew the copy's branch and the bar named the copy's branch, and the
two agreed with each other while both disagreed with the URL. `reconcile` is gated on being on
`openedAt` and so silently did nothing as well — three mechanisms quietly cooperating to hide it.

`arriveAt` settles the branch before reconciling. The interesting part is what it does for a branch
the copy does not have: create it and write the remote's bytes as a snapshot commit, which is
exactly what opening a fresh clone does, because it is the same fact arriving later.

**A pinned test inverted and I nearly mis-read it.** It asserted that a copy left on a local branch
stays there, and its comment says it came from a browser-found bug where the default branch's files
were written over somebody's branch. The instinct is to preserve a test that specific. But the
property it was written for — no cross-branch contamination — is still impossible, and now for a
better reason: the fix checks out FIRST rather than declining to act. The assertion that changed was
the resolution of address-versus-working-copy, which is the thing this whole arc decided. It pins
the new rule and the surviving property both, and removing `arriveAt` fails it.

### And a toast nobody could see

Chasing "the toast does not fire" on the remote route: the console proved `toast.add` ran, the
viewport was mounted, the manager was wired. It fired every time. It was rendering at `top-4`,
**underneath the app header** — over the design's name on the canvas and the page title on
`/designs`, with `z-60` guaranteeing it won that overlap. The one thing on screen that says where
you are was what every message covered.

Worth recording as a method note: I spent three navigations proving a thing was broken that was
working, because my DOM poll's timing kept missing a five-second toast on a page that takes eight
seconds to load. What settled it was measuring the viewport's rect instead of racing the toast —
the element is always there, and its position is the actual claim.

---

## Phase 38.5, still — a real repository finds what the tests could not

The git UI worked. Then it met `Dovalization/test-kzkt-repo` — four branches, two of them local
only, one of them not named `main` — and every session after that was a defect the suite had no
way to hold an opinion about.

### Three assumptions, all true locally and false against a remote

**`main` is not the default branch.** It is for every LOCAL repository — `initRepository` starts
them there — so the literal had been correct in every test and every local click. The consequence
was exact on a repository defaulting to something else: switching to its `main` stripped the query,
and the stripped URL reopened elsewhere, so the address named one branch and the canvas drew
another. It also greyed out the wrong trash.

I also spent a while convinced the default WAS `sale-prep-2026`, because that is what the designs
list and the status bar both said. They were reporting the local clone's HEAD. GitHub's answer was
in the RSC payload the whole time.

**A remote working copy ignored the address entirely.** `openWorkingCopy` returns early when the
clone already has commits, so it never checked out the branch the page had resolved. What made
this hard to see is that everything downstream stayed CONSISTENT: the binding adopts the working
tree's own file, so the canvas drew the copy's branch and the bar named the copy's branch, and the
two agreed with each other while both disagreed with the URL. `reconcile` is gated on being on
`openedAt` and so silently did nothing as well — three mechanisms quietly cooperating to hide one
fact.

**And a local-only branch could not be opened at all.** The address is resolved server-side, the
server can only ask the provider, and a branch nobody has pushed is invisible to it — so switching
to one bounced back to the default with "no design on it". The one thing a working copy is FOR was
the one thing the resolution could not see.

The fix for that last one is the shape worth keeping: the page REPORTS what it could not read and
the working copy turns that into a verdict. Not a special case — a division of labour between the
two things that know different halves.

### Deleting a branch, four times

It shipped without a dialog, then with one and no typed phrase, then with the phrase, then
reaching the remote as well. Each step was a correction of the one before and only the last is
right, so the milestone records all four rather than the winner.

The one worth repeating is the second. I argued that a `DestructiveDialog` could not be used
because a dialog launched from a popover would be dismissed by the press that opened it —
and `PublishDialog` had been doing exactly that from the same panel the whole time. The
constraint is real for a `DropdownMenu`, which portals to the body; I applied it one component
too far and shipped a weaker guard on the strength of an argument I had not checked.

Then a defect fell out of the remote half whose shape is the lesson. `refreshRemoteBranches` sat
between the two deletes so the dialog's warning would stay current. It is a DISPLAY read, and when
it threw it rejected `dropBranch` before the local half ran: the branch went from the server,
stayed in the browser, and the toast said the delete had failed. **Half of a destructive action,
reported as none of it.** A cosmetic read must never be able to abort the operation it decorates.

It is wrapped in `try` rather than `.catch` now, because a Server Action can fail at the CALL
rather than in the promise — a stale action id, or a missing export under a test mock. That one
surfaced as thirty-four unhandled rejections in the suite rather than a failing test, which is the
shape of an error nothing is watching.

### Push, pull, sync — and pushing a branch that had never existed

Push became a status-bar item, then push and pull became two arrows, then one control. The middle
step was the mistake and it lasted about an hour: they are not two decisions. What somebody wants
is for this copy and the remote to AGREE, and which direction that takes is a fact about the state
rather than a choice worth offering — reading the bar meant working out which arrow applied.

Pull needed building rather than moving. `pull` took bytes the caller already had, which was fine
while the page was the only caller and is exactly why it could not be a button.

**And the first real push of a local branch failed.** `undefined` for a parent means "the remote
has nothing of this line", which is a repository being published for the first time when the
repository is empty and a BRANCH nobody has pushed when it is not. One path, and the second 404s:
the bootstrap writes through the Contents API onto a branch that is not there. Nothing in the
suite covers a branch the remote lacks, and nothing would have.

### The interaction model outlived its reason

The panel opened on hover and stayed only if you pressed to pin. That was right when it had two
depths — a summary on hover that grew on press. The depths went months ago in this session's terms;
the hover did not.

By the time it held a branch list, a commit form and two dialogs, every one of those needed the
pointer to travel from the trigger into the content, and that crossing is a gap, and the gap is a
`mouseleave`. So it flickered and nothing inside could be reached without knowing to press first.

The diagnosis nearly went wrong: `elementFromPoint` at the branch badge returned a span inside the
popover with `pointer-events: auto`, so hit-testing was fine and layering was fine. What was wrong
was a model that had stopped matching what it was modelling.

### A method note, twice earned

Two of my styling edits this session silently did nothing, because I was string-replacing against
text Prettier had already reformatted — which is how a counter "would not get smaller". A replace
that matches nothing is a no-op that looks exactly like success. Asserting the replacement changed
the file is what caught it, and it is the same class of mistake as the swallowed `.catch` above:
**a failure with no signal is worse than a loud one, and both of these had to be given a voice
before they could be found.**

## Phase 39 — a conflict is two designs you can run

Verified against a real divergence rather than a fixture: the remote moved twice, a local commit
was rejected, sync opened the dialog, and replay produced `Replay 2 edits onto the remote's
version` on top of the fast-forward. All six of the scope's decisions survived the build.

### The one change the build made was a guard, not a shape

`replayOntoTheirs` is offered only when `hasReplayable()`. `rebase` replays the store's PENDING
history, and nothing advances `persistedThrough` on the git path — so that history is the session's
command log, and it is empty after a reload. Replaying nothing onto theirs IS take-theirs. Without
the guard the dialog would have reported `0 replayed, 0 dropped` and discarded a version somebody
had just chosen to keep, which is the worst available combination: a destructive outcome wearing a
reassuring receipt.

### One type, two identities, and the fix was to stop passing the type

The dialog needed a `Design` from the working copy and a `Design` from the store, and TypeScript
called them "two different types with this name". Both were the same declaration reached two ways —
once through `packages/kzkt`'s `exports`, once through the tsconfig path map — which is a shape the
compiler is right to refuse and a `as` cast would have silenced.

What resolved it was noticing the dialog did not need the value. `conflictAnswers` takes VERBS now
— `reloadFromDisk`, `replayOnto` — so the designs never cross the boundary and the identity
question never gets asked. The narrower interface was the better one on its own merits, which is
usually how these go: the type error was reporting a coupling rather than a configuration problem.

## Phase 39.5 (part) — a proxy, and two holes its own tests could not see

`docs/evidence/real-git.md` falsified `docs/evidence/browser-git.md`'s "the sha cannot be made true within this
architecture" — not the measurement, which reproduces exactly, but the clause. The objection was
that a proxy is a server and Phase 36 deleted every server. Phase 36 deleted the DATABASE. Next was
never deleted and is already in the path of every repository-backed design read.

Step 0 is the proxy and its three guards, and the guards are the step: a route that forwards a
credential to a host named in its own URL is an open relay until all three exist. Each is a pure
function in `git-provider/git-proxy.ts` so each can be proven by a test that fails without it, and
the test file is longer than the module it guards.

### Both holes were found by probing the running route, and neither failed a test

**A browser folds the traversal before the guard can see it.** `upstreamUrl` refuses a `..` segment
and a test pinned exactly that. The live probe came back `403 Please upgrade your git client.` —
GitHub's sentence, not a refusal, which meant the request had been forwarded. Chrome normalises
`owner/../info/refs` to `info/refs` before it is ever sent, so the guard was asked about a path
that no longer contained the thing it was looking for. What arrived was well-formed and named no
repository, and the guard had never been asked whether a repository was there. It is now.

**And the size cap did not cap anything a client declined to declare.** It read `Content-Length`
and answered "small enough" when there was none — correct for a GET, a hole for a POST, because
the route then buffered the body whole in order to find out how big it was. The cap is only
enforceable because a declared length is one the HTTP parser itself enforces, so a body declaring
nothing is refused rather than measured. The restriction turned out to be free twice: the one
client sends a `Uint8Array`, which `fetch` always gives a length, and Chrome refuses to send a
streaming body over plain HTTP at all — the probe for that case never left the browser.

**Every individual guard passed while the composition of them leaked**, which is the note worth
keeping and is the same lesson as this session's swallowed `.catch`: unit tests answer the question
you thought to ask, and the running thing answers the one you did not.

## Phase 39.5, the substrate — a clone, a packfile, and 1091 lines that stopped having a reason

Steps 1 and 2 in one commit, because either alone is worse than neither. A real clone with a replay
push keeps both models and the fiction, and the phase said so in advance. What settled it was not
the argument but the marker: `isPreMigration` detects a pre-39.5 copy by the fiction's own refs
under `refs/kzkt/*`, and a replay would keep writing that namespace into freshly cloned
repositories. The two steps are inseparable by construction, which is a nicer proof than the
paragraph.

### The deletions went further than the scope predicted

The table in `docs/roadmaps/39.5-git-is-real.md` listed the machinery that exists because commits cannot be
sent as commits. Three more things turned out to be on that list without being named.

**`forkPoint`** existed because a branch the remote lacks has no parent to build on. Pushing to it
creates it, so the question is gone rather than answered.

**`inheritRemoteTracking`** copied a fork point onto every new branch so its first push would be
small. What it was compensating for is that a branch started here has no upstream, so asking for
ITS tracking ref reports the whole history as unpushed. Counting against the objects the remote
HOLDS — the union over `refs/remotes/origin/*` — needs no such help, and the test that used to pin
the inheritance now pins the behaviour directly: a branch identical to `main` owes nothing.

**The partial-push protocol** went entirely, and it was the largest. A replay could land four
commits of eleven, so there was a state where some work was on the remote and some was only here, a
second toast describing it, a `discarded` flag on the answer, and a rule about when letting go of
the local copy was safe. A packfile is one exchange. It lands or it throws.

### The `no-base` state could not survive true shas

`readUnpushed` had a third answer beside "none" and "these commits": a boundary that WAS tracked and
is no longer in the branch's history, so nobody can say what is new. It was reachable, it had a
sentence in the UI, and it had a test.

A set difference cannot reach it. `refs/remotes/origin/<branch>` holds a commit both sides have, so
a branch whose remote moved somewhere unrelated simply owes the commits that are only here — which
is both the true count and exactly what a push would send. The state did not get handled; it stopped
existing.

### What the tests lost, and what they had to gain

Twenty-four tests went, and they were not weak ones. They pinned replay order, per-commit messages,
what a commit changed against its parent, deletions the port could not express, and the
content-equality inference that decided whether a tracking pair could be trusted. All of it is git's
job now, and asserting on it would be asserting on `isomorphic-git`.

What had to be built to replace them is one fixture: a repository in the state a clone leaves it in.
Built rather than cloned — a real clone needs a server — so what the suite pins is the STATE rather
than the fetch, and the load-bearing part of that state is one ref. A fixture without
`refs/remotes/origin/<branch>` shows every commit as unpushed.

**The stub had to do what a push does, and finding that out was a failure.** `pushBranch` mocked as
a recording no-op left the working copy believing its work never travelled, because every "is this
pushed" question is now answered from a ref that a real push MOVES. A stub that only records the
call is not modelling a push.

### The layout was named for a substrate that had gone

Not planned, and asked at the right moment — mid-refactor, before doc comments went into files that
would not survive. Three modules had stopped meaning anything: a `push.ts` that could not push, a
`working-copy.ts` holding three unrelated things once its snapshot machinery went, and a
`publish.ts` reduced to three calls.

The split was by MECHANISM, which was honest while a push genuinely was its own subsystem. It is
git's nouns now. The ordering constraint is the part worth keeping: `publishTo` needs
`forgetRepository`, and `readRepositories` needs `readOrigin`, so publishing beside `pushBranch`
would have made two modules import each other. It lives in `workspace.ts` — the repository
lifecycle, where letting go of the local copy is the last step of publishing anyway.

### Two rules caught what review would not have

CS013 found fifteen comments pointing at the three deleted modules, including two I had just
written. PR003 caught a boolean called `hadWork`. And un-exporting `blobsAt` — whose only outside
caller was the replay's per-commit diff — came from following the first of those to its source
rather than from noticing.

### A 404 that was not mine, and the method note

The end-to-end migration could not be exercised: the design route 404s, because `reach()` gets
nothing from `listRepositories()`. The suspicion was that a deletion had gone too far.

`git stash -u`, reload, same 404 on the committed tree. It reproduces without any of this work, so
it is an expired or changed installation grant. **Ten seconds of stashing beat any amount of reading
the diff**, and the alternative — assuming it was mine and hunting — is the expensive failure mode.
The pieces were verified individually instead: the clone live through the proxy at GitHub's own sha,
the pre-migration marker against the real working copies in this browser, and all three conflict
answers under test.

### The 404 was a token, and the migration then ran for real

The unrelated 404 had a simpler cause than "an installation grant changed": the GitHub App user
token **expired during the session**. The git proxy answered 200 with a full ref advertisement at
one point in the evening and `401 Invalid username or token` an hour later, with the same
credential, on the same repository — which also dates the earlier live measurements as real rather
than as something the expiry invalidated.

`listRepositories` was already handling it correctly, and the host page's copy said exactly the
right thing: _"GitHub rejected this connection… Signing in again replaces it — granting repository
access will not help while the connection itself is refused."_ That sentence exists because of a
defect fixed on 2026-08-25, where a dead token rendered as "you have not chosen repositories yet"
and sent somebody to redo a consent step that was already correct. It earned its keep here: the
diagnosis came off the page rather than out of the code.

**And then the migration ran end to end**, which is the one thing this phase most needed to see
outside a test. Two requests through the proxy — `info/refs` and `git-upload-pack`, 29 KB in
1281 ms — and the History panel went from a single `Snapshot of main` to **71 commits under their
own authors**, headed by `e2a266e`. That is GitHub's own sha for `main`, and the status bar prints
it beside the branch name. The whole phase is that one number being the same on both sides.

The tree was clean, so it migrated silently and the conflict dialog stayed shut — the correct branch
of that decision, taken rather than skipped.

## Phase 39.5, Step 3 — the port turns out to be one method

The step called "what falls out for free", and the phrase held: every item cost less than its
scope paragraph, because each one was a thing the clone already knew.

**Remote branches** were a Server Action asking GitHub, which meant choosing a refresh cadence and
accepting that a stale answer marks a branch `local` that is not — the delete dialog's warning is
built from it. `refs/remotes/origin/*` is on disk. It also stopped being able to fail in the
interesting way: the old one needed a `try` around the action because an action can throw at the
CALL, and it had once rejected `dropBranch` between the remote delete and the local one.

**`↓N`** was deferred at Phase 38.5 for reasons that had both evaporated — a provider comparison
and a cadence — and is `git.log` between two refs.

**Deleting a branch on the remote** is `git push origin :branch`, the same exchange on both
providers where the REST calls were two shapes with two error bodies.

### `inheritRemoteTracking` was the interesting deletion

It copied a fork point onto every new branch so its first push would be small, and the reason it
existed is subtle: a branch started here has no upstream, so asking for ITS tracking ref reports
the whole history as unpushed. The fix was to stop asking about one ref. `remoteHeldOids` unions
every `refs/remotes/origin/*` and counts what is not in it, which is both the true number and
exactly what a push would send. A mechanism became an arithmetic.

### Two states stopped existing rather than being handled

`no-base` — a tracking boundary no longer in the branch's history — was reachable, had a sentence
in the UI and a test. A set difference cannot produce it.

`stale` on creating a design — the branch moving between reading its head and writing to it — was
two round trips with a gap in the middle. A commit lands on whatever HEAD is.

### The read path, and the question that decided it

Removing the server-side design read was the one call in this phase that changes what the app
FEELS like, so it was put to the gate rather than taken. The argument that settled it was not
latency:

**The server read was never the source of truth, and this repository already had the scar.**
`repository-binding.ts` records what happened when it was treated as one — the store was seeded
from the server's copy, which silently discarded every uncommitted edit and then reported "Pushed"
over work that no longer existed. The fix demoted those bytes to a seed the working copy overrides
whenever they differ. So the read's output was already being thrown away on disagreement; it was a
first-paint optimisation wearing a source-of-truth costume.

And it was not a replacement for the clone. The working copy has to exist for commits, push,
history and branches, so opening a design did the REST reads AND the clone. What went was three
sequential provider round trips before a byte of HTML.

What is genuinely worse is on the record in the commit: a design that does not exist answers 200
with an in-app panel rather than a server-side 404. Both routes are gated and unindexed.

### The port was seven-eighths git

`GitProviderPort` claimed to be the intersection of two providers. Seven of its eight methods were
git operations wearing a provider's clothes, and `github/adapter.ts` went from 505 lines to 117 —
most of what left being workarounds that existed because the REST API is not git: the
409-on-empty-repository trap, the bootstrap that wrote a first commit through the Contents API, the
blob-then-tree-then-commit sequence, per-segment path encoding.

What survives is `listRepositories`, and the test for anything proposed on the port is now a single
question: can git answer it? The GitLab adapter that never had to be written is a much smaller
thing to write, which is the finding `docs/evidence/real-git.md` said argued hardest for the change and was
not on the original list of reasons.

### A repair worth recording

Deleting orphaned helpers from the adapter by regex ate the `export function githubPort` header
along with the block above it, and the next regex took a chunk out of `githubSaid`. `tsc` said
"Declaration or statement expected" at the closing brace, which is the compiler's way of saying a
brace is missing somewhere ABOVE. `git show HEAD:<path>` had the original header and the repair was
thirty seconds. The lesson is not "do not use regex" — it is that the recovery cost is bounded when
the thing you damaged is committed, which is the argument for the small commits this phase used.

## The pages outside the canvas — a coherence pass

Not a phase, and it earned an entry anyway: it changed every route the board does not draw, and
three of its findings were defects rather than taste.

### The substrate change had made a section redundant without anyone noticing

`/designs` listed "In this browser" beside a list of hosts. That was two different sets until
Phase 39.5, when browsing started cloning — after which every repository on a host was also in
this browser, and one repository filled three sections of one page.

The fix is a join rather than a deletion: the host list is the single list of remote repositories,
and a row this browser holds carries its own facts. It is literally the same `RepositoryRow`, so
the two read identically because they ARE identical. What is left of the local list is what
nothing else covers — a repository that exists here and on no server — and it stopped being called
"In this browser", which had stopped being true of it. **A section named for the absence of a
property is a filter; the sections are locations now.**

No cache and nothing to invalidate, which is what keeps this clear of the merged listing
`docs/roadmaps/30-the-provider-port.md` rejected: that needed an index of every host's repositories and webhooks to
keep it true, and this is a join on an id between a list the server just fetched and a directory
listing from the disk under this tab.

### Three lists showed the same idea three ways

A design in a repository was an icon over a title over a mono path. A repository on a host was one
baseline-aligned line with no icon. A repository in the workspace had no dividers at all and its
designs wrapped underneath as bare links.

`list-row.tsx` is **slots rather than a template**, and that is the part that decided it. A
repository on a host has nothing true to put on a second line, and every shape that mandates one
has to invent filler — the full path repeated under a name that already contains it. Five
positions, and a row that skips one still lines up with a row that fills it.

Two constraints the shape had to earn rather than choose. The icon aligns to the first line's
optical centre, so a row growing a second line does not slide its icon down the side. And a row
whose second line is a set of links cannot also BE a link — the outer anchor swallows them — so a
held row links its title and an unheld one links the whole row.

### Layout shift, measured rather than eyeballed

The skeletons looked right and were 13px short per row, on every list, every time. The cause is
that a bar sized to LOOK like text is sized like a glyph: `h-4` is 16px where the text it replaces
occupies its line box, 24px for `text-base`. Measured 60px against a real 73.

`TextSkeleton` puts the line height on the container and keeps the bar light inside it, so the two
numbers per type size live in one place. 72px now.

The board skeleton was worse in a way arithmetic could not find: its bars were guessed, and it
omitted the bottom panel entirely — 111px — so the status bar stood where nothing would land.
Measuring the real board fixed all four to zero.

### Two things only a screenshot found

A divider below Recent that was two rules 24px apart: a `List` is bounded top and bottom and a
`PageSection` carried its own `border-t`, so a list ending a section sat just above the next
section's rule. Only a list draws one now.

And a row's trailing control was centred while its meta sat on the first line — invisible until
rows grew a second line, then plainly a pair that did not line up.

### The suite that never ran

`test:stories` is allow-listed out of `pnpm test` because it needs a browser on disk, so a session
running `pnpm test` between every change hears nothing from it. Twenty failures had accumulated by
the time it was run.

**Thirteen were a stale Vite dep cache** — `Failed to fetch dynamically imported module` on
`axe-core` and the React shim — and clearing it left seven that were real. That is the second time
this suite has pointed at a phantom in one session, and the tell is the same both times: an error
about module loading rather than about the thing under test.

The seven were each a story asserting behaviour that had deliberately changed. The one worth
keeping is `StatusBar`, which waited for a dirty tree that could never arrive: mounting the board
opens a working copy, opening one CLONES since Phase 39.5, and Storybook serves no proxy. Every
canvas story with a remote-backed scene needs seeding now, which is why the loader lives beside
the fixture rather than in the file that first needed it.

---

## Phase 39, reopened — the merge base that could not exist

`docs/roadmaps/39-a-conflict-is-two-designs-you-can-run.md` has a section called **"The constraint, proved before scoping"**. It says
there is no merge base and there cannot be one, and it was right when it was written: the working
copy's history was snapshots and a push REPLAYED commits through the provider API under new shas,
so the two lines shared no commit by construction. Everything the phase built follows from that —
two whole designs rather than a merge, three answers rather than hunks.

Phase 39.5 falsified it four days later. The working copy clones and the push sends a packfile, so
the histories share commits; `reconcile` already leans on this, because its fast-forward test is
`mine.some((entry) => entry.oid === theirs)` — an ancestry question that could not previously be
asked. `git.findMergeBase` returns a commit.

**The interesting part is which half of the constraint survived.** "So this is not a git merge and
must not present itself as one" reads like a consequence of "there is no ancestor", and it is not.
A design file is `canonicalDesignForm` rendered by a writer; nobody opens it in a text editor. So
`git.merge` with `abortOnConflict: false` would put `<<<<<<<` into a YAML file that then does not
parse, and the design would stop being a design in order to describe a disagreement about itself.
`mergeDriver` is available and is the same mistake one layer in: it hands back `mergedText`, and
text is the level this document is wrong at. **The base is used; `git.merge` is not.**

### The headline is not a new answer

The obvious thing to build with a merge base is a fourth button. That would have been wrong twice
over — the phase already established that replay is _"the composition of the other two answers
rather than a third mechanism"_, and a base makes that composition AVAILABLE rather than adding to
it.

What it actually fixes is a guard the original build added and wrote down honestly:

> `replayOntoTheirs` is offered only when `hasReplayable()` — `rebase` replays the store's PENDING
> history, and nothing advances `persistedThrough` on the git path, so that is the session's
> command log and it is empty after a reload.

Arriving at a conflict almost always MEANS a reload. So the third answer was usually not on offer,
and the dirty-tree walkthrough the day before had already caught the dialog promising it in prose
while the button was hidden. A changeset derived from the base comes out of the repository rather
than out of memory: it survives the reload by not being remembered.

The second thing it buys is narrower and more satisfying. The phase rejected ranking the answers
by which edits _look_ independent — "both touched the cache, they touched opposite ends" — on the
rule that **a claim derived from a computation is defensible; a claim derived from a resemblance is
not**. With a base, "different elements" is a set intersection over ids. The rejected heuristic
becomes a computation, and the rule that rejected it is what lets it back in.

### `toChangeset`, and the order that is the whole subtlety

A changeset is a diff read as edits: `diffDesigns` says WHICH elements moved, the two documents say
what they became. Commands rather than a document splice, per invariant 8, so the integrity rules
run and a merge lands in the timeline as edits.

Ordering is where the bodies are. `removeNode` cascades — it takes the edges that referred to the
node — so a node removed before an explicit `removeEdge` leaves that command with nothing to
remove, and a dropped command in a merge is work silently lost. Edges before nodes among the
removals; nodes before anything that names one.

The acceptance is a property, and `diffDesigns` already earns it: it is documented and tested as
complete with respect to `canonicalDesignForm`. So **applying `toChangeset(base, after)` to `base`
must reproduce `after` in canonical form**, for every command arm that moves it — keyed by op, so a
new arm is a missing key rather than a forgotten line. All twenty-five cases passed first run,
which is the diff's completeness property paying for itself rather than luck.

The one case ids cannot see is the cascade from the other side: my `removeNode X` replayed onto a
`theirs` that added an edge to `X` is a conflict even though the two changesets name different
elements throughout. That is why `isDisjoint` takes designs rather than two key sets.

### What a real divergence found that 1655 tests did not

The mechanism was green — including a binding test with a real IndexedDB clone, real git objects
and a real merge base, whose two halves each die under mutation. So the walkthrough on
`Dovalization/test-kzkt-repo` was for the parts a test cannot see.

It worked on the first try, which was not the interesting outcome. An edit, a local commit, a
rejected push, a **reload**, a sync: the dialog said _"You both started from `e2a266e`"_, offered
the replay, and pushed `8b5d3e8` on top of the remote's `74b61ad` holding both the remote's cache
node and this copy's `replicas: 7`.

The interesting outcome was the commit-message DRAFT on the next edit:

> `01e4c4a3-3baf-478e-bb79-4dfda00a58ce ×4 → ×7`

A replayed edit's label does not stay in a toast — it becomes a history entry, and the draft
message is built from history entry labels. `toChangeset` lives in the package, so it had no
registry and fell back to `node.label ?? id`; a node is unlabelled until somebody renames one, so
that fallback is the common case rather than the rare one. `describe-changes.ts` had this written
down four phases ago — _"Node ids are useless on their own"_ — about a different surface.

The fix is the shape the engine already uses for definitions: `toChangeset` takes a NAMER, the way
`solve` and `ruleContext` take components, and the binding supplies the registry-backed one.

A second, smaller one came from the same screen. The node line read _"0 nodes behave differently, 1
are only in theirs and 0 only in yours."_ — a leading clause about nothing, and a plural verb on
one. It is a clause per non-zero count now.

### The dead end, written down rather than fixed

Recovering the walkthrough took longer than running it, because a mid-test push of hand-written
YAML with `from: <id>` instead of `from: { node: <id> }` put an unparseable design on the remote,
and taking it left the working copy pinned there.

**There is no route back from inside the app.** `repository-design.tsx` opens the working copy,
reads the file and parses it BEFORE the binding mounts — and the binding is what fetches. So a
working copy holding a bad commit cannot reach a remote that has since been fixed. The escape was
to open the OTHER design in the same repository, whose file parses, which mounts a binding, which
fetches, which fast-forwards the shared working copy.

Not new, not caused by anything here, and genuinely hard to reach — `kzkt check` in a repository's
own CI exists to keep invalid files out. It is in the milestone because the escape is not something
anybody would find.

---

## Phase 44 — the board reads at every distance, and a chip that did not earn its place

Three consequences had been sitting in `docs/evidence/design-doc.md` §2 marked "none of them captured
yet". This phase closed all three, and the most useful thing it produced was discovering
that one of them was wrong about its own premise.

### The starters became systems, and the framing got worse

Widening the registry scenarios was the easy one — it is a file. Four scenarios, real
branching, coverage from 4 of 14 components to 12. Then the column step went from 240 to
288 so annotations had somewhere to live, and the row step went with it, and feed's default
framing dropped from 1.14 to 0.96.

Sixteen percent smaller at rest, for nothing. A chip is offset perpendicular to its edge but
its text always runs horizontally, so **x is the axis that buys room on both horizontal and
vertical edges**. The vertical half bought only the shrink. Reverted, framing restored,
which is the kind of thing you only notice by looking at it.

### Detail arrives with distance

Three tiers at zoom 0.7 and 1.8, derived rather than chosen: the projection is square-on
with the focal length cancelling, so one world unit is exactly `zoom` pixels and 11 units of
type is 7.7px at 0.7. Below that a card keeps its colour, its icon, its meter and its name,
and drops everything that has to be read.

The name was contested. The first build dropped it and the board became twelve anonymous
boxes — countable, traceable, unreadable. Identity is the reason to zoom out.

Picking came free by gating `boardShowing`, which already meant "what the board is drawing".
That is the second time this phase that a thing was cheap because someone had named a seam
properly.

### `fanout` and `share` are not one field

I wrote, in an artifact, that they were one coefficient wearing two names — the solver
multiplies them together, `share: 0.2` and `fanout: 0.2` produce identical load, so the
split is by intent rather than mechanism. The user read it and said: make them one.

Then I checked. `edgeReach` reads `share` and deliberately not `fanout`, and the source says
why: _"reach is the probability a request takes this path, and a request that fans out to
150 calls still took the path once."_ Reach gates the latency walk at `reach > 1 − q`.

One design, solved twice, same 0.005 in each field: **5 rps downstream either way, p99 of
49.09ms as a share against 94.11ms as a fan-out.** Branching against batching — two
different systems. Collapsing them makes batching inexpressible, and `ingest.write-path`'s
`fanout: 0.01` was the correct spelling all along, not the misuse I had called it.

A format change decided on my evidence, reversed by measuring the thing I had not measured.

### The chip, and why it is not shipping

The first bullet asked the board to draw the document rather than only its status, and named
the test: a reader who cannot see the fan-out cannot see why the design fails. So I built the
chip — a pill per edge naming its declared fields, tier-aware, with placement that scored
candidate positions on overlap area to stay clear of cards.

It works. It is not shipping.

Twenty-nine edges in the corpus declare `fanout`; twenty-five are `1`. The rule already says
it better — _"One request, several calls, into something loaded"_, plus which lever is
cheaper. The effect is already drawn: the downstream meter, the edge's own rate. And
`checkout-fanout.yaml` carries a comment I wrote earlier the same day while widening the
starters:

> The fan-out is TOPOLOGICAL as well as numeric… Three branches out of `orders` can be seen.

**Step 1 was the fix.** I spent the afternoon building a second one without rereading the
first. The corpus told me and I did not look.

What the failure left behind is the useful part: **anything worth seeing on an edge already
raises a rule.** And by the end, one edge had seven surfaces — two discs, a chip, a hover
panel, a disc tooltip, an inspector panel, an Issues row — which is accretion, not design.

`Edge.label` turns out to already exist in the schema, authored and sparse, read in exactly
one place and drawn nowhere. `fetch line items` says more than `×3` ever will, and only
appears where somebody cared enough to name it.

### The importers were laying everything in one row

Found by feeding the OTel importer a hand-built trace: eleven services, 320 spans. It parsed,
it derived fan-out from real call counts, and it drew a straight line of twelve nodes —
because neither importer wrote a `layout`, so `fallbackPosition` put them at `index × 240`.

That function describes itself as _"a safety net rather than a layout engine"_, fine _"for a
case that should stay rare, and visible enough to notice if it stops being rare."_ It had
stopped being rare and nobody had noticed, because nobody had imported anything in a while.
Both importers got a layered placement; the safety net is untouched.

### Arranging

Align, distribute and arrange-by-flow on a multi-selection — which the inspector previously
answered by picking the first selected node and describing that one. Every button is a
`batch` of `move`s, so eleven nodes tidy in one undo. Both commands already existed;
invariant 8 meant an arrange needed no new mechanism at all.

Align-right aligns right **edges**, not positions. With equal-width cards the wrong version
is pixel-identical to align-left, which is exactly the sort of bug that ships.

## Phase 45 — an edge you can aim, and three rules that had to go

The board drew every edge as a bow between two fixed points, `in` on the left and `out` on
the right, and nothing about that was authorable. The phase was meant to add: four-side
anchors, a `routes` sidecar, orthogonal wiring, waypoints. Most of what it actually did was
**delete**, and one of the deletions was a rule the scoping document had itself proposed.

### The flow had been running backwards for 698 commits

`strokeFlowDashes` walks each dash toward distance zero, so the traffic animation had been
running target → source on every edge on the board since `f22b073` on 2026-07-31 — the
commit that introduced flowing edges at all. Every phase from 1 to 44.

It survived because the only mark that states an edge's direction independently is the
arrowhead, and the arrowhead was drawn at the port anchor with `nodes` added to the world
after `edges`, so it sat under the port disc on every edge, always. Two errors, each hiding
the evidence for the other.

No test could have caught it. `strokeFlowDashes` is geometrically correct — the dashes lie
on the path, the spacing is right — and nothing is wrong except which way time runs, which
no assertion in 1709 tests asks. The story suite renders a frame, not a sequence. A human
found it by looking at a board where the arrowhead had become visible for the first time.

**A visual channel that nothing else can contradict will stay wrong indefinitely.** And the
reasoning that had removed the arrowhead earlier in the same phase was circular: "the
animation already shows direction" is true only when the animation is right, and the
arrowhead was the sole check on whether it was. That went into `CLAUDE.md`'s do-not list the
same day.

### The archetype table only ever acted by disagreeing with the layout

The scope proposed it and it shipped: `queue` and `stream` pinned to left-in/right-out,
everything else free. Then the arithmetic — the side is `facing()` filtered by an allowed
list, so the result differs from the plain facing side **if and only if** the facing side is
filtered out. When it agrees it is redundant; when it disagrees it overrides where the user
put the card. No third case, so no softer version either: a bias strong enough to matter is
the restriction.

Measured before deleting: swapping both entries for all four sides moved zero anchors across
all three starters. And what it defended does not exist — `render/` keys on archetype in
exactly two places, which figures a card shows and which icon it gets, so a queue is the same
rectangle as a service. The anchors were the only thing asserting a shape nothing draws.

The file had also argued against itself three paragraphs above the table: _"`ports` ranks the
insertion menu; it does not gate the geometry. Invariant 7."_

### A port carries one direction, not a whole side

"A side has one direction, set by its first edge" was the right rule at the wrong grain, and
it caused the defect it was meant to prevent: a card whose top already emitted could not also
receive from directly above, so the arriving edge was pushed onto a horizontal side and
travelled around the card to reach it.

A port IS a slot, and slots are derived one per edge, so the exclusivity needs no bookkeeping
at all — an arrival and a departure sharing a side land at different fractions along it. The
`Map` went, and `candidateAnchors` stopped needing the whole design and a full anchor pass
just to draw four dots on one hovered card.

### Waypoints were not the gap

Step 5 was waypoints. Three drags on `feed.read-path` said otherwise: a realistic move routes
cleanly with no intervention, and dropping a third card onto an already-good route sends the
middle run through it — which **no side pin fixes**, because neither side is wrong. Mechanical
rather than editorial, so obstacle avoidance got built and `via` stays in the format, unbuilt.

Building it turned up the reason the router had no freedom in the case that mattered: the
single-corner L is a **member of the two-turn family**, at the arriving stub's own
coordinate. Read as its own shape it looked fixed, which is how an edge came to cut through
the card it was arriving at — the destination card having also been excluded from its own
obstacle set, by name.

### Ports: built, measured, reverted

Making the anchor resolver read the registry's declared ports works, and its two consequences
are not separable from it. Convergence: `feed`'s three calls leave one dot, which with one
port per direction says nothing more than "this is the out side". And a compromise wherever
edges disagree, because a port is one place — measured across the corpus, exactly one port
pays it, and that edge was clean before.

Three lines out of a service means three dots. Three distinct dependencies, each with its own
`fanout`, `carries`, retry and timeout.

The investigation left one thing worth keeping: **some ports are shared and some are
enumerated, and the registry cannot say which.** `ledger.queries` is one interface with two
callers; `orders.calls` is four dependencies. The split follows _who initiates_ rather than
in/out — `firehose.consume` is an output that behaves like an input. The trigger for
revisiting it is a component that declares two ports of one direction, which nothing does.

### And three things that landed after the phase was written up

**Everything reading an edge was walking a different line from the one drawn.** The apex,
the mark row, the panel side and the mark bounds all took `(start, end)` and nothing else,
so they computed the pre-anchor shape — out of the right, in through the left — while the
renderer stroked the routed one. On `checkout.fan-out`'s `orders-ledger` that is a drift of
**143 world units**, further than a card is tall: every disc and hover target on that edge
pointed at empty board. The hit test had it half right, passing the two sides rebuilt into a
fresh object, which dropped `via` and walked the pre-avoidance path.

The fix is one shape — stop reducing `EdgeAttachment` to two points. `hover-target`'s
`edgeSpan` was resolving the whole attachment and returning `[from, to]`, throwing away
exactly what it needed.

It is the third instance of this phase's own rule and the cleanest. Nothing on the board
contradicts a mark's position, so it stayed wrong until somebody looked. The guard against
the fix silently becoming a no-op is a test asserting the apex is more than a badge radius
from where the default shape puts it.

**An edge can be named.** `Edge.label` was Phase 44's answer to the chip it dropped — in the
schema, authored, sparse, drawn nowhere. It draws beside the line rather than on it, because
the marks own the apex. Authored is the whole argument: the chip drew on every edge because
it could and said nothing on 86% of them, while a name appears only where somebody typed
one. The golden diff was exactly four lines — the emitter already knew how to write `label`,
nothing had ever set one. No new command either: `patchEdge` with `undefined` clears a key,
and the inverse restores it with no special case.

**`EDGE_STYLE` collapsed, and took the old anchoring path with it.** The constant sat at
`"orthogonal"` with both arms compiling and nine bow tests permanently skipped. Deleting it
turned up something better: `edgeAnchorPoint` and `edgeAnchors` were **dead in `src`**, kept
alive by three tests that were therefore pinning a left/right placement the board does not
draw — and passing, because both ends were wrong together. `portAnchors` is `outPortKey`
now, which is what it had become. 183 lines deleted, and no skipped tests left in the suite.

## Phase 40 — propose from the canvas, and the gate says what changed

A branch stops being somewhere work sits and becomes something you can ask for. And the gate
stops only saying what is wrong with a design, and starts saying what CHANGED about it — the
one thing on a pull request that needs a solver to produce.

### `kzkt diff <base>` is its own command, and CI decided that

The scope left the choice to "the flag list once it exists". What settled it was not taste: a
pull request from a fork gets a read-only token, so the step that POSTS a comment has to be
skippable while the step that GATES must not be, and one command cannot be half-skipped.
`check`'s exit code is its interface and means "your design is wrong"; a comparison has no
verdict and returns OK unless it could not run.

The base arrives as a DIRECTORY rather than a ref, which is what makes the scope's own wavering
sentence true. `git worktree add` is one line in a workflow and the same line under GitLab CI;
teaching the CLI to resolve a ref would put `child_process` into a package fenced against
`node:*`, where `cli/` is exempt only for reading files. And `solveSource` is extracted from
`checkDesign` so both go through one parse-and-solve — a comparison with its own would sit
outside the guarantee that the CLI and the canvas agree on the golden corpus.

### Three outcomes, because two had quietly become wrong

`canonicalDesignForm` says whether the document changed; `compareSolves` says whether the
numbers did. Those were nearly one question until Phase 44 named a node, Phase 45 named an edge,
and `routes` arrived outside the canonical form. Measured against a worktree at `HEAD~1`:

```
replicas: 4 → 2      p99 +6.3ms
label added          changed, and it moves nothing a solver can see
routes added         unchanged
```

The middle one is why the command carries both comparisons rather than deriving one from the
other. `p99 +0.00ms` on a rename is noise dressed as a finding; "nothing changed" on a visibly
edited file is a bot contradicting the diff above it.

### Proposing costs no permission, which is the same call `starter.ts` already made

`POST /repos/{o}/{r}/pulls` needs `pull_requests: write`, declared on the App and granted at
INSTALLATION — so adding it makes every existing installation re-consent before anything works,
including everyone who installed this to store a file. A prefilled compare URL costs nothing,
works on a self-hosted instance because the host is already a variable, and hands the person the
provider's own review UI. What it costs is the pull request's identity, which Step 3 declines to
pay for: they are one click from a page that shows all of it, updates without a poll and needs
no permission.

### The repository's own gate had never passed

27 failures in 30 runs, zero successes, and this was the first pull request to look. `pnpm`
writes its `> pkg@version` banner to STDOUT, so `> kzkt.sarif` captured it and the file was
never valid JSON. I had introduced the identical bug — `| tee diff.md` would have opened every
comment with two lines of it.

Two layers sat behind that one. The SARIF upload sat BETWEEN `kzkt check` and `kzkt fmt --check`,
so when it failed both the fmt gate and the new steps were **skipped**: the workflow reported a
failure that said nothing about any design while the steps that would have said something never
ran. That is why 30 red runs told nobody anything. And code scanning cannot be enabled on a
private personal repository at all, so the upload is `continue-on-error` until this repository
goes public — reporting must not turn a gate red, which is the same rule the reordering encodes.

### Four fixes to Step 1, and not one of them was a test failure

The button shipped, and then four things came out of using it. All 1748 tests passed throughout.

**The prefill was always generic, and structurally so.** The scope's own promise — _"the sentence
somebody wrote about their work travels with it"_ — cannot hold: `draftCommitMessage` describes
UNCOMMITTED work and the button requires everything pushed, so the two are opposite ends of one
cycle. A clean tree gave `Update design` every time; a dirty one gave a sentence about work that
is not in the proposal, which is worse. The fix was a deletion: measured on a two-commit branch,
GitHub's form says "Sale prep 2026" when no title is passed and "Update design" when ours is. We
were not adding a prefill, we were overriding a correct one. That also killed the fix I was about
to build — reading commits between the branch and the base would have reimplemented, worse, what
the page we already send people to does for free.

**The control could not be found.** A 14px icon, in a popover, behind a status-bar chip, no
visible text — in the phase called "propose from the canvas", and the person it was built for
could not find it while looking for it. Following the scope's "an `ActionRow` beside Create
branch" past the point where it made sense: those neighbours are things you go looking for, and
proposing is the thing the tool should announce at the moment it becomes possible. A push had been
silent until then, so there was an empty moment exactly where it belonged.

**The verb is ours, the noun is theirs.** "Propose" was neutral and defensible only while nothing
branched on the provider. The moment the toast needed a noun it could not fake, the label had no
excuse — the map already existed, and a label is what somebody reads before clicking. The noun
cannot be neutral where it counts: the toast said "pull request" to GitLab users, wrong exactly
where somebody checks our vocabulary against the page we just sent them to.

**Committing is what pushes.** The offer was wired to sync and never fired: `commit()` has always
run `refresh()` then `sendUnpushed()`, so sync finds nothing to send and returns early. Found by
committing a real branch and watching nothing happen while the commit sat on the remote. The offer
follows the commit now, and `commit()`/`push()` return whether the work reached the REMOTE —
`sync()`'s own shape, for `sync()`'s own reason, since offering to propose after a failed push is
worse than not offering.

**The rule the four share.** A unit test checks that a value is passed through faithfully; it never
asks whether the value is worth passing. Phase 45's finding in a third costume — a channel nothing
can contradict stays wrong — and here the only witness was the running app.

## The solver audit — five built, one closed, and three that were not what they looked like

Not a phase. An audit of `packages/kzkt/src/simulation` — 17 modules, 4,971 lines — that left ten
ranked opportunities, and then the work of finding out which of them were real. Three were not,
and the pattern in how they failed is worth more than the code.

### The two defects were found by reading, not by running

`RetryPolicy.budget` was declared at Phase 0 with the comment "Retry budget as a fraction of base
load — the actual fix for storms". The format serialiser round-tripped it to disk. Nothing else
read it. And `solve.retry-storm`'s own `explain` — the paragraph a user is shown when the tool
finds a storm — ends "the thing that actually bounds it is a retry budget."

So the tool named the repair, the schema carried the field, the file format preserved it, and
setting it moved no number. 1,759 tests passed over that.

The second was mine, and it got as far as a pinned parity assertion. Putting latency into the
fixed point made a divergent cycle report 26,402ms where it used to report 552. That looked like
the correction the audit predicted. It was not a number at all: doubling `MAX_ITERATIONS` doubled
it, 6,489 → 13,212 → 26,403 → 52,644. It was one trip round the loop times however many rounds the
cap allowed — a step count wearing a millisecond's label, and I had written it into
`solver-parity.test.ts` as a measurement.

**Both are the shape `docs/roadmaps/40-propose-from-the-canvas.md` already records**: a unit test checks that a value is
passed through faithfully, never whether the value is worth passing. Neither was findable by the
suite. One was findable by reading the product's own advice against its code, and the other by a
reviewer asking what happened to the numbers.

### What shipped

**`queue.consumer-cannot-keep-up`.** A `compute.worker` offered 8,000 rps against a 500-rps
ceiling — saturated at sixteen times capacity, serving 475 — raised none of the fourteen rules.
The board actively misled: the broker in front reads `healthy` at 1% utilisation, so the node that
looks fine is the one the eye goes to. `queue.broker`'s own confidence note calls this "the lesson
this component exists to make visible", and it was not visible. It fires on `checkout.fan-out` from
2× and never on `ingest.write-path`, so the corpus demonstrates both arms.

**The retry budget, honoured** — as a mixture rather than a cap, which is the whole modelling
decision. A budget makes a client STOP retrying past a share of base traffic, so the population
splits: some requests get the policy, the rest get one attempt. Both `attemptMultiplier` and
`residualFailure` read that fraction from the same function, because capping only the load would
let a budget buy three attempts' worth of success while paying for one and a half attempts' worth
of traffic. A budget spends availability to buy back load, and the test recovers the fraction from
one side to reproduce the other.

**Latency into the fixed point.** Load was iterated because retries make it self-referential; a
synchronous cycle makes the WAIT self-referential the same way and got a one-shot walk with a
guard. The asymmetry was historical. What the change is worth showed up on a three-hop ring with
one timeout, not on the two-node loop the first attempt used: 280.6 → 509.5ms at the entry, the
floor low by 81%. The old walk charged the return hop nothing, so three hops came out nearly equal
where each must strictly exceed the next. Divergent cycles keep their numbers exactly and gain an
error that says the wait is unbounded; a cycle with a timeout settles in seven rounds and reports
nothing, where the old floor warning fired on every cycle including well-defined ones.

**Per-segment waits, published and surfaced.** `edgeSegmentLoads` had computed a per-segment,
per-track wait since the walk gained two quantile tracks, and `criticalEdges` was keyed by
`(edge, segment, track)` the whole time — then both were collapsed to the worst segment. The
surface shipped with the fields deliberately: `bySegment` has live readers on the board, but
nothing rendered the per-segment figures, so adding a field and stopping would have been the same
shape as everything above.

**A retried call's tail.** `E[attempts] × the track's quantile` is a mean multiplied by a
quantile. Two errors rode on it in opposite directions — sum-of-quantiles beats quantile-of-sum,
and the mean attempt count is not the tail attempt count — so the audit's guess that this was a
systematic understatement was half right: +39% without a timeout, −22% with a tight one.

The obvious fix is worse where the design is CORRECT. Moment-matching the whole total to one
log-normal helps without a timeout and hurts with one, because a truncated total clusters at `T`,
`2T`, `3T` and one log-normal smooths that into a tail it does not have. An edge retrying without
a timeout already fires `retry.without-timeout`; the timeout case is the configuration the tool
recommends. What works keeps `N` discrete and smooths the sum: 8.0% → 2.0% mean error against
simulation, worst case 39% → 6%.

### The one that closed

`1/(1−ρ)` on both quantiles was called "exact". It is exact for M/M/1, whose sojourn time is
exponential; this model's service time is log-normal. So the tail width really does stay fixed
while reality widens it — the premise held.

The conclusion did not. Two errors cancel: the M/M/1 factor assumes service as variable as an
exponential and every shipped component is less so, which overstates, while the fixed width
understates. Setting the two equal gives `1.5σ² − 2.3263σ + 0.834 = 0`, roots at 0.563 and 0.988 —
and the registry's three shape parameters are 0.568, 0.770 and 0.596, all inside. The cancellation
is structural for the range a plausible service time has, and it predicts which component drifts
most. It does.

Simulated, a timeout set at the p99 fires within half a percentage point of its calibrated 1% at
every load to 0.95. What is genuinely wrong is the p50, high by 15–73%, and the mean with it — both
feeding occupancy, both overstating, which is the direction asked for. Closed with a trigger rather
than a date: re-ask if a component ships with `σ` outside those roots.

### And it re-ranked two items it did not answer

O1's cliff is real and on the wrong track — measured, nothing in the corpus is near the p99 gate
and `feed/cdn-edge` sits a tenth from the p50's, on a number already 73% high. O5 got riskier
rather than cheapest: a fleet-aware factor is smaller for large fleets, which changes the scale
error and breaks the cancellation the p99 depends on.

`docs/evidence/scope-solver-opportunities.md` carries the measurements, the cost of each road not
taken, and triggers instead of dates.

## Phase 43 — the provider port grows its second adapter

Built and closed 2026-08-31. GitLab repositories list, and the phase the arc sized `L` that came
in `S`.

### It was small because Phase 39.5 made it small

`docs/evidence/git-native.md`'s spine table sized this in 2026-08-19 and was right then: `GitProviderPort`
had eight methods, so a second provider meant a second implementation of `readFile`, `readHead`,
`listTree`, `listBranches`, `createBranch`, `deleteBranch` and `writeCommit`, each against a
different API with different error bodies. Phase 39.5 deleted seven of them — once the working
copy became a real clone, every one became something git already does over a protocol identical
on both providers.

`docs/roadmaps/29.5-a-second-git-provider.md` recorded the consequence the day it landed: _"there is one method and
git answers the rest."_ Nobody re-sized the table. That is the same shape as the stale statuses
swept the day before — an estimate describing a codebase that no longer exists, sitting where
somebody would plan from it.

### `isReadable` meant two things, and one of them told a user the wrong story

`readConnectionRepositories` set `isReadable: port !== undefined`. That was false for GitLab,
which had no adapter — and **also** false for any connection whose credential had expired,
because both arrive as an absent port. So a GitHub user whose token had died was told:

> Reading GitHub repositories is not built yet. The connection is fine — nothing here can use it.

Both halves wrong, and the remedy on offer was nothing. Nothing filters expired credentials
upstream, so the path was live rather than theoretical. It is the same failure the
`listing: "unauthorized"` work of 2026-08-25 fixed one layer down — that fix added the right
sentence and left a flag that short-circuits past it. Giving GitLab an adapter is what made the
flag's two meanings collapse into one, and the one it kept already had a better sentence below it.

### And the checker had lost half its coverage

`SERVER_ONLY_MODULES` names the modules `BD002` requires an `import "server-only"` on. Four of
its eight entries named files that do not exist — `shared/infra/prisma.ts` went with the database
at Phase 36, `port-for.ts` was renamed, `read-design.ts`/`write-design.ts` went at 39.5 — while
`provider-port.ts` and `connection-repositories.ts` carry the marker and were not listed.

That is precisely `CLAUDE.md`'s "a glob that matches nothing enforces nothing, silently", inside
the checker that exists to catch it. `BD003` is the guard against a repeat: an allow-listed path
that does not exist is now an error naming itself, verified by mutation rather than assumed.

## A quality pass, and the two renames that corrupted what they were auditing

Not a phase. `packages/kzkt/src/simulation` read for readability rather than for behaviour, and
the findings were mostly about prose — which turned out to be where the damage was.

### Twenty sentences, and the commit that broke them said it had not

`1c23c92` — "retire `own`, and name the ref lookup it hid" — renamed the walk's local `own` to
`nodeP99`, correctly, and closed with _"Prose is untouched. 627 uses of 'own' as ordinary English
are doing real work."_ It was not. The replacement ran across comments too, so the solver's
densest documentation read "furthest past its nodeP99 ceiling", "a shedding node's nodeP99 failure
rate", "All `settle` can answer on its nodeP99".

`e3a8713`, another naming audit, left `totalOffered` spelled `totalFromfered` — an `Of`→`From`
sweep that caught the middle of a word. Both survived because nothing reads a comment or a
local's spelling, which is the gap a readability pass exists for and the reason it cannot be a
lint rule.

### CS015, and a threshold that was measured rather than chosen

Two functions in the audit's own work had five parameters with three bare numbers among them, and
generalising that into a rule took three attempts. Measured across 941 functions: counting
PRIMITIVES flags `smallestClearingCapacity`, whose lone number cannot be swapped with anything;
counting adjacency flags `clamp(value, min, max)`; counting arity flags `renderEdges`, whose
eleven parameters are eleven distinct object types the compiler already checks. **Four parameters
sharing one type** flags nine, of which eight are functions nobody can call from memory.

Both rejected shapes are recorded in the rule's own docstring, because _why not length_ is the
part somebody would otherwise re-derive wrong.

### A param the component does not declare is read by nothing, silently

Found by building a 17-node design whose title said "a hot partition" and whose `keySkew` the
model ignored. Mutation-checked: `shardCount: 64`, `keySkew: 1` and a key called `nonsenseKey`
produced numbers identical in every digit across five rungs of the traffic ladder.

`cache.redis` declares exactly `hitRate` and `notes`. The design parsed, passed
`findIntegrityProblems`, passed `kzkt check`, and drew a board with no mark on it. `applyField`
drops an override the component has nowhere to put ON PURPOSE — fabricating a `sharding` block to
hold one would hide a registry bug — and the half that was missing was the part where somebody is
told. `paramProblems` is `portProblems` with a different noun, and it found three real problems in
the golden corpus, one of them a singular-for-plural typo (`note` for `notes`) that had been
sitting in a golden file.

## Sharding — a question about one rule's wording, followed down to `toCapacity`

Not a phase. It began with `cache.on-write-path` telling a reader that "every one of those writes
still reaches the datastore behind it" on a cache with nothing behind it, and ended two breaking
solver changes later. Four steps, and each was only visible once the one before it had been
measured rather than argued. `docs/evidence/scope-sharding.md` carries the evidence.

### The first answer was that the registry could not say what the user meant

A cache with nothing behind it is not a cache — it is a store, and writes into it have nowhere to
go. The rule observed the shape correctly; what was incomplete was its repair, which said "route
writes straight at the store" and assumed the thing a cache normally has.

`cache.yaml`'s own fourth caveat had said so since it was written: _"Does NOT model the same engine
used for locks, counters or sessions — that load is all misses, and putting it here hides most of
it behind the hit rate."_ The registry knew, documented it, and offered nowhere to go. So
`storage.keyvalue` — the cache's numbers with a `datastore` archetype and no hit rate — and
`NodePredicate.hasDownstream`, the one predicate about graph SHAPE, deliberately a boolean rather
than a degree. `cache.is-the-store` takes the terminal case with the repair the first rule could
not give.

### Then a reservation that turned out to be an identity

The write multiplier charges each write against every replica, which reads as a device producing
the right capacity through a ratio describing no actual machine. It is not one:

```
(reads + writes × N) / (N × rpsPerReplica)  =  (writes + reads / N) / rpsPerReplica
```

The right-hand side is the one box that takes every write plus its 1/N share of the reads. So
`utilisation` on an unsharded store is the BUSIEST replica's, exactly — identical to twelve
decimal places at every fleet size and every mix. `tests/node.test.ts` pins it now, because an
algebraic identity nobody has checked is one somebody later simplifies away.

### The obvious repair was wrong, and measuring is what showed it

`shardCount: 4` binds at four replicas, so raise the default — except `feed.read-path` is the only
shipped design that sets `keySkew`, it is tuned against that 4, and at 64 shards it reports 243ms
and 23% errors AT REST. The cliff was not the number's fault.

### It was the formula's, and the fix is one line

`effectiveRps = evenKeyRps / (shardCount × hottestShardShare)` took one shard's ceiling as the
fleet's throughput split evenly among partitions. That is right exactly where the leader bound
binds, because there `evenKeyRps / shardCount` IS `rpsPerReplica` — and wrong wherever there are
more partitions than machines, which is the ordinary deployment.

Worked by hand on the design that found it: 2 machines, 4 partitions, 12,000/s each, 88.75% of
traffic on one partition. That partition shares its box with one quiet one, so the busy machine
does 92.5% of the work and the store saturates near **12,973/s**. The shipped model said **6,761**
— 48% low. `min(evenKeyRps, rpsPerReplica / hottestShardShare)` says 13,521, 4% high, because it
credits the hot partition with the whole box rather than the box minus its co-tenant.

**One node in the entire corpus moved**, and it was the one `feed.read-path` is about. Its lesson
had been resting on the store being under-reported: at 6,761 the store was weaker than the app
server in front of it and gave way first. Reported honestly, `feed` — 4 replicas, 12,000 rps — is
the design's actual bottleneck, saturating and shedding before the hot partition can bind. The old
formula was hiding where that design really broke. It is re-derived rather than re-pinned: `feed`
to 8 replicas, 2,000 rps to 4,000, `keySkew` untouched.

### And then the same reading applied to reads, which it should never have been

Eight machines over one partition reach 96,000/s; over two, 24,000; over four, 48,000; over eight,
96,000 again. **Splitting a store into two partitions quartered its read capacity.** Two readings
of who serves a read lived in one function — leader-only for sharded stores, any-replica for
unsharded ones — and the exemption is where the discontinuity lived.

It unifies on `copiesPerShard = replicas / shardCount`. A partition is readable from all its
copies, so the read ceiling is `copies × rpsPerReplica`; a write is applied to all of them, so the
write multiplier IS `copies`. The same number read in opposite directions, which is why the
`shardCount === 1` special case existed twice, in `writeCostMultiplier` and `toCapacity`, pointing
opposite ways — and now exists nowhere. `Capacity.evenKeyRps` went with it: without a leader bound
on reads, what an even key can reach IS the fleet's own total.

Measured before it was taken, and the measurement is the argument: **write capacity does not move
at any combination of replicas, shards and skew**. Purely a read-side correction, 2 of 31
datastores across every shipped design, both in the at-scale fixtures, all three shipped scenarios
identical to the digit.

### Three things it found on the way

**A live defect, mine, one commit old.** `design/fix.ts` carried a second copy of the capacity
formula and the first change had not updated it — so the fix resolver and the solver disagreed
about capacity, which is the one thing a resolver must not do: it searches for a replica count
that clears a finding the solver raised. Every fixture happened to sit where the two forms agree.
It calls `toCapacity` now, and there is one formula.

**A better lesson than either formula before it.** Replicas relieve a hot partition only once
there are more of them than partitions: on a four-partition store the second, third and fourth
machine do nothing for the hot one, and the eighth is the first that gives it a second copy.
`docs/reference/SCHEMA.md` says `keySkew` "makes 'just add replicas' visibly fail" — true in the range
anyone is in, false past it, and neither earlier formula could express the difference. I asserted
both unqualified versions during the day before the measurement caught up.

**A fixture whose premise was wrong.** `edge-caller-wait`'s fan-out case ran a 24-replica store at
200% utilisation and called its congested 180ms "fast", because the leader bound was ignoring
twenty of its machines. The reversal it demonstrated was real and its stated reason was not. Both
stores are healthy in it now, and the fan-out does the work alone — which is the claim the test
was always making.

### And two complaints that did not survive being checked

The scoping note said `shardCount` and `keySkew` lacked confidence tiers. `confidence` cannot key
a sharding field, and that is argued rather than missing — `CITED_CAPACITY_FIELDS` covers the four
measured numbers on the grounds that "structural fields describe configuration rather than measured
behaviour", and the reverse check would REJECT a citation for a field the component does not set at
the top level.

It also said `keySkew`'s label reads as _how uneven_ while meaning _what share the worst one takes_.
Three of the four components already said "fraction of traffic landing on the hottest shard beyond
an even split", which is exactly right. The vague one was `storage.keyvalue`'s — written earlier in
this same investigation.

## A network hop stops being free, and a version bump that nearly cost every annotation

`ROADMAP.md` sequenced three things the sizing claim could not yet support and put this one
first, on the grounds that it "falsifies something already promised" rather than merely
leaving something new unsupported. The promise is "sync chains that can't meet a latency
budget", and the same design in one rack and split across an ocean solved to the same p99,
because nothing in a `Design` could say a hop cost anything.

`Edge.networkMs` — scalar, absent means zero. A three-hop chain at 70ms a hop reports
264.9ms against the same chain's 124.9ms in one rack, and the two priced hops are exactly
140ms apart.

### The arithmetic is a shift, and putting it in the right place made three things exact

A constant moves a distribution without stretching it, which is why none of this needed an
approximation and why every piece of it landed as an equality rather than a fit:

- **The timeout threshold**, because `P(rtt + X > T) = P(X > T − rtt)`. The shift goes on
  the THRESHOLD rather than on the pair, and that is the load-bearing choice: a log-normal
  refitted to a shifted pair is a different distribution, where reading the same one at a
  different point is the same distribution.
- **Fan-out**, because `max(rtt + Xᵢ) = rtt + max(Xᵢ)`. So `maxOfN` still runs on the
  target's own pair and the wire goes on afterwards, which is what let both call sites —
  the walk and the `EdgeState` reconstruction — pick it up without either being told.
- **The retried convolution**, because a shift leaves the variance alone. `attemptMoments`
  truncates at what the budget leaves, then adds the wire back to the mean only.

**It is spent inside `timeoutMs`, not added to it**, and that is the whole interest of the
feature. A caller's timer starts when it sends, so the budget bounds the round trip — which
means the same chain under a 100ms budget is fine in one rack and times out **100% of the
time** across an ocean. That is a structural finding about a real and boring mistake: a
timeout measured in one region and then deployed across the Atlantic.

### A `NaN` that arrives as a zero

`attemptMoments` needed a guard for a budget shorter than the round trip, because the cap on
the service's own draw goes negative and `Math.log` of a negative number is `NaN`. The
mutation test for it is the part worth keeping: removing the guard does not produce a visible
`NaN`, it produces **zero** — `NaN < quantile` is false at every bisection step, so the
bracket never leaves its floor and a call that spends its entire budget three times over is
reported as free. A visible `NaN` would have been the kinder failure. Five of six mutations
were caught by the tests as first written; this was the sixth, and it was the only one whose
absence was silent.

### The version bump, and the rule it nearly broke

`FORMAT.md` §8.1 rule 0 is "the schema bumps for every addition", so this is `sdc/design@3`
— and §8.2 says a writer emits the lowest version able to express what a document contains,
so the four shipped designs still write `@2` and only the maximal fixture moved. **§8.2 had
been true by accident**: with one version there was nothing to choose, and the writer wrote a
literal. It is a function now, and each version adds one clause.

Then `tests/format/text.test.ts` failed at module load, which was the useful part of the day.
§8.4 drops a document's source position map when it is migrated, on the sound reasoning that
a migration rewrites values and the positions no longer describe the file. An optional field
makes every `@2` file migrate — so **every file in the world would have lost its `kzkt check`
annotations, on the day an unrelated field shipped**. The rule was too strong, and it was too
strong in the direction that costs users something.

**A step that moves nothing is not a migration.** The runner tests the result by reference:
a step that transforms builds a new object, one that does not returns its argument. So an
identity version reports no `migratedFrom`, keeps its positions, and — per §8.2 — is right to
keep declaring the version it declares. Conservative in the safe direction: a
rebuilt-but-identical value loses positions, which is a lost annotation rather than a wrong
one. Most additions are optional fields, so the identity step is the ordinary case and this
would have bitten again at `@4`.

### And the writer that dropped it silently

`edgeValue` maps a domain edge to its document form field by field, and adding a field to the
schema does not add it there. The round trip lost `networkMs` and — because `lowestSchemaLine`
reads the document rather than the design — the file confidently declared `@2` while carrying
a `@3` field. Caught by the test that exists for exactly this, `"states every field the schema
declares, so the maximal design cannot rot"`, which compares the emitted keys against
`Edge.shape`. The reverse direction is a spread and needed nothing.

### What it looks like

Two surfaces, and both were checked in the running app rather than only in assertions — the
Phase 40 rule, that a unit test asks whether a value passed through faithfully and never
whether it was worth passing. The edge hover panel gains a `network` row that reads
`same rack` when nothing declared one, because that panel's rule is that an absence is a row.
The inspector gains a scalar `Network (ms)` field beside `Mode` rather than in the per-segment
list — a "Network · Reads" box next to a "Network · Writes" box would be inviting somebody to
say their writes take a longer route than their reads to the same replica.

The `timeout` row goes amber when the budget is at or inside the round trip, which is the one
pairing that cannot work rather than a heuristic. Driving it: 70ms on one edge of
`checkout.fan-out` moved the headline 84.3ms → 154ms; a 50ms timeout on top took errors to 35%
and the scenario from 2/2 to 1/2, because the segment that edge carries is 35% of the traffic
and all of it now fails. Undo worked without being written, since a network cost is an
ordinary `patchEdge` (invariant 8).

## A measured tail gets somewhere to go, and a rename that had to reach old files

Second of the three the sizing claim was sequenced behind. The tool read both quantiles out
of an OTLP export and could write neither: the `serviceTimeMs` param took ONE number, and
the resolver scaled the registry's own p99/p50 ratio on top of it. So a measured median made
the model invent a tail — and measured tails run flatter than generic shapes, so a service
whose real ratio is 1.5 was handed the app server's 3.75.

### The four cases, and the one that keeps every old design still

`serviceTimeP50Ms` and `serviceTimeP99Ms`, resolved together:

| stated  | p50              | p99                       |
| ------- | ---------------- | ------------------------- |
| neither | registry default | registry default          |
| p50     | as stated        | scaled, keeping the ratio |
| p99     | registry default | as stated                 |
| both    | as stated        | as stated                 |

The second row is the old behaviour, unchanged and still right — somebody tuning a leaner
handler shifts the whole curve. What changed is that a **stated** p99 replaces the ratio
rather than being scaled by it, because a measurement is not a correction to an assumption.

**The order-independence is structural rather than a convention to remember.** Params fold in
registry-declared order, so a component listing its p99 above its p50 would have had the
p50's scaling overwrite a stated tail. The fix was to collect every override before applying
any, and give both fields ONE arm that rebuilds the whole pair — whichever runs last computes
the same answer. A comment would have been the other option and would have rotted.

### The rename, and why the format owns it

`serviceTimeMs` meant the p50 and never said so, which is the confusion that let all of the
above happen quietly. Renaming it is a REGISTRY change — `FORMAT.md` §5.3 says param keys are
registry references and the format does not enumerate them — but it lands in files somebody
wrote last year, and `assertDesignIntegrity` reports a key nothing resolves while the solver
quietly substitutes the component's default. A design left at the old spelling means less
than it did.

So the format owns it: `sdc/design@4`, with a migration that renames the key under `params`
and under `provenance`. Missing the second would have been worse than losing the claim — a
`measured` source stranded on a param that no longer exists reports a measurement for a
number the registry supplied.

**And it is the first step in the chain that actually transforms a document**, which is what
made yesterday's `Migration` contract earn itself immediately. `@2 → @3` is identity; this one
moves a document that named the key and returns its argument for every document that did not.
The two get different answers from §8.4: one loses its positions and reports `migratedFrom`,
the other keeps both. I wrote the step wrong the first time — rebuilding unconditionally — and
every `@2` file in the world would have lost its `kzkt check` annotations.

### The importer writes it now, and `provenance` stops being decorative

An import is somebody supplying measured figures from spans their own system emitted, which
is precisely the condition `ROADMAP.md` makes the sizing claim conditional on. It writes both
halves and marks them `measured`.

Two guards, and both are about the flattering direction. A quantile that measured **zero** is
not written — zero here is clock skew clamped, or a span nobody timed, and claiming a service
does no work is a stronger claim than the registry's guess and a worse one. And a **p99 from
fewer than a hundred spans** is not written either: nearest-rank puts it at `floor(n × 0.99)`,
so below a hundred it is the slowest span you happened to catch, which reads faster than the
real tail. The median has no such bias and carries no threshold.

`provenance` has been in the schema since `@1`, written by both importers, and read by
nothing — `ROADMAP.md` called it "the mechanism for saying which is which" while it had no
user-visible half at all. The inspector draws a mark beside the field now, so a design where
the store was measured and the app server was guessed says so per figure, which is the only
form the conditional claim can take.

### What looking at it was worth

Driven rather than only asserted. A 400-trace export of `gateway → orders` plus an `audit`
service appearing in twelve of them: gateway comes back 5/41ms against the registry's 12/45,
audit's median is measured and its tail is not — and the preview says `tail not applied` on
that row rather than leaving a reader to work out why two rows behaved differently.

Two things only the running product could have told me. The first mark was a `size-3` ruler
and it was a smudge; the second was a text badge and read as a label rather than a source.
Neither is something a test asks about.

## A fleet that answers the traffic, and the wall it stops hiding

Third of the three the sizing claim was sequenced behind, and the only one where the fix was
not the thing the entry named. `ROADMAP.md` complained that `costUnits` never moved with
load — but a fixed fleet's bill genuinely does not move, so the number was right and the
MODEL was missing a mode. Every node in every design was a fixed fleet, answering a spike by
shedding, which is the opposite of how most deployments answer one.

`Node.autoscale` is opt-in and absent means fixed, so the whole corpus is bit-identical
until a design says otherwise.

### What the scaler is not allowed to see

`scaledReplicas` sizes for the offered load against a per-replica rate at a target
utilisation — a planner's arithmetic. It does NOT read the shard-penalised `effectiveRps`
that `toCapacity` computes, and that blindness is the load-bearing decision:

- Feeding the penalised figure back would scale to the ceiling forever, chasing a
  utilisation more machines cannot lower. Neither what an autoscaler does nor anything
  anyone would recognise.
- Sizing for the traffic instead means a hot-partition store scales to a sensible count and
  **still saturates**, which is what actually happens to people and keeps the finding.

Offered rather than served, for a symmetrical reason: a shedding fleet serves less than it
is asked for, so scaling on served would hold the shedding steady — the thing that would
justify more machines is exactly what the shedding suppresses.

### The wall stops hiding behind the tier in front of it

This is what the feature is worth, and it is not that the numbers improve. Driving
`ingest.write-path` to 9.5× on the board: the gateway grows ×2 → ×5 and the API tier ×6 →
×23, both comfortable, and the single red figure on the whole board is the event store at
384% on the one replica it will always have. At a fixed fleet every one of those tiers is
red and the reader has to guess which to touch.

The chain fixture says the same thing in one assertion: **you can pay 24% more for 24% less
latency and not fix a single error**, because `db` is one replica behind a fan-out of three.
A decision somebody can act on, where two saturated tiers was a shrug.

### The retune, and the number that got worse

All three starters with a fleet now autoscale their stateless tiers. Every pinned assertion
in `scenario-solve.test.ts` survived untouched, which was not luck: the lessons live at
1×–4×, where the fleets sit at their floor and the arithmetic is the one it always was.

What did move is past that, and one of them moved the wrong way. `checkout.fan-out` at 16×
goes from 86.1% errors to **96.5%** — because `orders` was at 160% and shedding, so it had
been an accidental load shedder, and scaling it sends `records` from 76k to 149k offered.
Removing a bottleneck and finding the next one worse is a real and well-documented thing to
do to a system; the scenario is called "the checkout that retries itself down", so a bigger
storm is its own lesson rather than a contradiction of it. Recorded because a shipped
scenario reading worse at high traffic is the kind of thing that looks like a defect later.

### Two things found by using it

`tests/verdict.test.ts` asserted a cost delta of exactly zero between 1× and 8×, on a comment
reading _"the starter's fleet is fixed regardless of `trafficFactor`"_. True of every design
in the corpus, and precisely what this removes. It is two tests now — one pinning that the
same traffic bills the same, one pinning that different traffic does not.

And the card's stepper. The face shows the fleet that RAN, because a card reading ×6 while
the solver charged for ×23 is the UI implying something the model does not say — but the
stepper sets `replicas`, the floor, which is then not on the card at all. One control, two
numbers, one of them invisible. The stepper is suppressed on an autoscaled node and the
count stays a reading, which is the card's own rule about exactly one editable row.

`node.ts` crossed its 1000-line budget on the way and was split at the section marker it had
already drawn: capacity on one side, the settled answer on the other, `SettledNode` the whole
of the contract between them.

## The retune, once — and the number it was waiting on was the workload

`scope-corpus-retune.md` was written in the morning to defer this, on a rule worth keeping: land
a model mechanism whenever it is ready, because one that declares nothing is additive and provably
so, and land the numbers that move the corpus in one pass, because a number never is. By the
afternoon the audit's un-landed items were in and the model had stopped moving, so the pass ran.
Three things went in, each diffed over every settled figure in the corpus before the next.

### The drain's other half, and the half of it that was wrong

Audit item 19 said: charge writes on the drain as well. The row carried a measurement — checkout's
headline p50 at 8× from 397ms to 767ms — and the first thing this pass did was reproduce it
exactly, forty-six figures, so the record could say what it was. It was the replication
multiplier applied to the drain: every write counted once per copy, on a store that had declared
no write time at all, doubling the plateau of a two-replica ledger.

That is the reading item 7 had just ruled out. A queue is per replica — twice the machines is
twice the queue and the same drain time — so the copies say how full the FLEET is, and a wall
clock on one machine does not run slower for the copies the other machines apply. What a write
does to a drain is take longer, and what replication does is change which requests one machine's
queue holds: every write, and its share of the reads. `queuedServiceRatio` is that — the write's
duration, weighted by the share of one machine's queue that is writes, and that share weighted by
copies — and with no write time declared it is exactly 1 at any replica count. Byte-identical on
the corpus, which is the property that let it land before the number rather than with it.

Reading the drain's second reader found it had drifted twice. `design/fix.ts` still replayed the
fleet-sized queue over the reachable rate — the reading the walk gave up that morning — and
charged a candidate for replication alone, with no duration axis. A fix on a store with a declared
write time would have searched for a replica count the board disagreed with, which is exactly
the failure the one-expression rule on `nodeLatencyMs` exists to prevent, one function over.

### The first declared number, and what it found

`storage.sql` at `writeServiceTimeMs: { p50: 12, p99: 64 }` — twice the read, the conservative
end of a commit and an fsync, and explicitly not the replica ack, which is already charged as
capacity. Checkout on the old mix did what the morning's table said: quiet to 2×, apart at 2.5×.

And `feed.read-path`'s `authors` reported 64ms of service on a store its writes never reach. The
walk answers every (node, segment) pair, and has to — a retry path or a cycle seed may need a
segment nothing currently flows through — and the card took the maximum over all of them, so the
write segment `carries` keeps off that node owned its figure. Nothing could see this while every
segment cost the same at a node, which is the whole reason it survived: **an additive mechanism
is provably harmless and provably untested in the same breath.** The write-time field shipped
with a test that a solve is byte-identical with it absent, and that test is true and says nothing
about what happens once it is present. Eighteen figures, all that node, and the headline reads the
arriving segments now.

### The workload was the wrong number

At 35% orders the scenario has exactly the shape it was authored with — quiet at 4×, apart from
4.5×, 17% errors at 6× and 68% at 8× — with no component and no replica count touched, and the p99
near 900ms past the cliff is the ledger's queue of commits draining at a write's pace. Two thirds
of a checkout's requests being order writes was never a mix anybody runs; it lasted because a
write cost what a read cost, so nothing depended on which way the split went.

The 4× rung sits at 89.86% on a ledger that sheds above 90%, and sheds from 4.1×. Recorded rather
than tuned away: that figure is arithmetic on declared rates with no fit and no retry in it, so it
does not drift the way a fitted quantile does, and on the nine-rung ladder 30% and 35% read the
same. A reader dragging the slider past 4× sees the ledger's gauge at its tick before anything
fails, which is the trap the brief is about.

Net across the corpus: no grade moved. Six pins in `tests/solve.test.ts` built on the registry's
SQL store now carry its 2× — the same properties at a new level — and the scenario log's resting
p99 went from 89ms to 117ms, which is the one figure a user would notice.

---

## Phase 47 — a palette you summon, and a component's summary

Two features that look like one control. ⌘⇧P opens a catalogue over the middle of the board;
beside the list, always, is what the highlighted component says about itself.

The second one is the part I did not expect to be building. `summary`, `caveats` and a cited
`capacity` have been in the registry for all nineteen components since they were written —
authored prose, a "does NOT" list per component, throughput and latency and cost with a
confidence tier on each — and they were readable in **no surface at all**. You chose a
component by its name, placed it, and read the inspector to find out what you had done.

### The constraint that decided everything

I wanted a star you could click on each row. You cannot have one, and the reason is worth
writing down because it took three attempts to believe.

A `cmdk` row is `role="option"` inside a `role="listbox"`, and both roles are written after
the caller's props are spread, so neither can be overridden. **A listbox may contain no
focusable element anywhere.** A button inside the row fails `nested-interactive`. Beside the
row, inside the list, it fails `aria-required-children` — "element has children which are not
allowed: button". And `aria-hidden` with `tabIndex={-1}` fails `nested-interactive` again,
because axe asks whether a descendant is FOCUSABLE and a `tabindex="-1"` button still is.
Each attempt was built, each was refused by the story suite's axe pass, and the third is the
one I would have shipped by hand: it looks hidden, it is not.

So starring became a key and the star became a mark — an `<svg>`, which is legal in an
option. The mark on a row is an outlined grey star; the toggle that changes what is listed is
a filled amber one. Solid is the control, outline is the mark.

### Letters were the wrong kind of key

The first spelling was ⌥Q to favourite and ⌥F to filter. Then ⌥F to favourite and ⌥S to
filter. Both were two keys one letter apart, and the first had the obvious mnemonic for
"favourite" sitting on the action that is not it.

The fix was to stop picking letters. The things you do to a highlighted row are the key that
already acts on one, plus a modifier: ⏎ places, ⇧⏎ stars. Arrows were never available —
`cmdk` binds ⌘↓/⌘↑ to first and last and ⌥↓/⌥↑ to jump groups. ⌥S, the one remaining letter
and now uncontested, shows only the starred.

Two traps came with it. `cmdk` handles `Enter` on its root and does not check `shiftKey`, so
⇧⏎ is bound on the input — a descendant — and `stopPropagation` is what stops one keystroke
both starring a component and placing it. And on macOS ⌥+letter delivers a different `key`:
⌥S is "ß", ⌥Q is "œ", and ⌥E/⌥I/⌥U/⌥N are dead keys that begin an accent composition.
Everything reads `event.code`.

There is no bare Q or S either. The dialog focuses its search field on open and never lets
go, so an unmodified letter there is not a shortcut with a fallback — it is a character
somebody is typing.

### Two shapes for the brief, and the objection that killed the first

The brief was a strip at the foot of the dialog first: two lines standing — the sharpest
caveat and the figures — with the rest behind ⌥⏎. That is what the scoping artifact chose,
and it was wrong on both counts it was chosen for. The strip takes height from the list the
palette exists to show. And **a toggle makes a reader ask for something they wanted by
default**: the detail is not an advanced view, it is the reason to read a catalogue.

Ruling out vertical cost and ruling out a toggle leaves horizontal and always-on. The dialog
is 44rem instead of 28rem, the pane sits beside the list, and there is no key for it. Inside
it the prose scrolls and the figures do not — a component with four caveats would otherwise
push its own numbers out of the pane, and the numbers are the half you came to compare.

### What the tests could not see

Six, every one found by opening the app. Two are worth repeating.

**Every row in the list was painted as the highlighted one.** shadcn ships
`data-selected:bg-muted` on `CommandItem`. In Tailwind v4 the bare `data-selected:` variant
matches on the ATTRIBUTE BEING PRESENT, and `cmdk` writes `data-selected="false"` on every
row it is not on. The attribute was right the whole time and the paint was not — which is
why the story now asserts that the computed colours DIFFER rather than asserting the
attribute. Tailwind's `aria-*` variants match on the value, which is why `aria-pressed` on
the ghost button is safe. Same file, opposite rule.

**The dialog had been 24rem for the whole session.** `DialogContent` caps itself at
`sm:max-w-sm`, so `w-[28rem]` never applied. Invisible until the pane landed beside the list
and squeezed every component name to "API Gat…".

The others: sixteen pixels of dead space on every row from an always-rendered `CheckIcon`
nothing sets `data-checked` on; a palette that focused the star instead of the field, twice,
the second time because `autoFocus` looked redundant after the title came out; a count badge
reading 19 with one row on screen; and a story of mine that sampled a colour mid-`transition`
and compared it with itself.

Then a decision reversed on the record. The palette was docked to the board's corner first,
rows as drag sources, so a drop landed where you released it. A modal cannot be dragged out
of — so drop-at-the-pointer is gone, and the board's drop handler went with the dock rather
than being left as machinery nothing can reach.
