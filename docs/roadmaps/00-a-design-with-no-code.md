# Phase 0 — A design with no code, and the decisions that shape everything

**Status:** closed. The scaffold, and the decisions taken before any code existed.

This record is the devlog entry, absorbed whole. The phase produced no milestone document
at the time, because it produced no code — it read a finished design package critically
rather than implementing it obediently.

Its decisions are ADRs now: 002 the camera, 007 the target market, 013 the mechanical
fence. What is kept here is what reading the reference implementation found, which is
evidence rather than decision.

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

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 0 — A design with no code, and the decisions that shape everything

This project started backwards. Not with a prototype, but with a finished design
package and nothing built: a schema, a milestone plan, a competitive analysis,
and a set of invariants. The first real work was reading it critically rather
than implementing it obediently.

#### The pivot that made it interesting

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

#### Reading the reference, and finding two things wrong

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

#### The decision the design had not actually made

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

#### Building the projection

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

#### Three bugs the tests could not see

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

#### The corpus test that earned its place immediately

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

#### Where this leaves things

An empty dark board under a pitched camera, a projection module with an asserted
inverse, layer boundaries that fail the build rather than a code review, and a
corpus that is checked rather than trusted. No solver, no nodes, no interaction.

Phase 1 is the one that matters: drop a client, an app server and a database on
the canvas, turn the traffic up, and find out whether watching a database
saturate is actually fun to poke at. Everything downstream is elaboration on
that being true.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 0 — Scaffold (done)

Vite + TypeScript strict + PixiJS v8 + React 19 + Zustand + Vitest. Full source
layout, registry directories, three seed component definitions, and the layer
boundaries enforced from the first commit rather than added later.

_(Vite was replaced by Next.js in Phase 1.5. Left as written — this is what was
built at the time.)_

The pitched-camera projection landed here rather than in Phase 1, because every
view derives its screen geometry from the projector — retrofitting that onto a
transform-based renderer is a rewrite, not a refactor.

Boots to an empty dark board whose grid converges to a real vanishing point.
