# System Design Canvas roadmap

Assemble a system from typed blocks, connect them, and run traffic through it to
find structural failures. A tool for real systems, not interview prep — and it
sizes to the accuracy of the numbers it is given: reasoning on registry
defaults, sizing on measured ones. _(Reversed from "not a sizing tool" on
2026-08-31 — see "Reopened once, on the record".)_

This file owns **sequencing and status**. `docs/DESIGN.md` owns the reasoning
behind the order; where the two touch, the rationale lives there and the state
lives here. Open questions are tracked in `CLAUDE.md` under "Open, deliberately"
and expanded in `docs/DESIGN.md` §9 — not duplicated here.

Phases 1 and 2 are the differentiated part. Everything after is table stakes.

## Design decisions (locked)

Locked means settled with reasoning recorded, not merely current. Reopening one
is a decision, not a preference — see `docs/DESIGN.md` before relitigating.

### Reopened once, on the record

**The pitched camera is gone, as of 2026-08-03.** Phase 0 chose a camera pitched
55° at the board and argued the case at length: the vocabulary it wanted —
extruded nodes, rim halos, depth fade — is _earned_ by a real vanishing point
and reads as decoration without one. The argument was sound and the aesthetic
was never built on it.

What three phases actually produced was flat quads on a converging plane. The
only thing reading depth was the grid's fade. Meanwhile every reading of the
board fought the projection: two identical nodes drew at two sizes depending
where they sat, which is exactly wrong for a tool whose whole job is comparing
nodes at a glance.

Decided with the cost understood. Extruded faces are no longer expressible —
there is no side to see from directly above — so the node-anatomy work sketched
in that direction goes with it. The projection _maths_ is kept rather than
replaced by an affine transform: it is proven, its inverse is exact and tested,
and fixing two of its inputs is smaller and more reversible than deleting a
working camera to write another.

**"Not a sizing tool" is retired, as of 2026-08-31, and replaced by a
conditional claim.** The original stood on its own first page: _"Good enough to
find single points of failure, retry storms and impossible latency budgets. Not
good enough to say twelve instances or fourteen — and the UI must never imply
otherwise."_ It is retired because it stopped describing the tool, not because
the caution behind it was wrong.

**The evidence is that it had already stopped being true.** In the two days
before this entry: the capacity formula was corrected from 48% wrong to 4% wrong
on a worked example, `retriedWaitMs` was rebuilt against simulation and reported
mean error falling 8.0% to 2.0%, the write multiplier was proven to be exactly
the busiest replica's occupancy to twelve decimal places, and `resolveFix`
computes the smallest replica count that clears a finding — which is the
"twelve or fourteen" answer, shipped, with a search behind it. Every capacity
number already carries a `confidence` tier from a four-value enum whose top
entry is `benchmarked`. That is the apparatus of a tool that expects to be
checked. Nobody corrects a 2× error for reasoning purposes.

**What replaces it is conditional rather than louder.** The accuracy chain has
two halves and conflating them is what made the original disclaimer look
necessary. The arithmetic — propagation, fan-out, hit-rate absorption, write
amplification, the fixed point, the log-normal fit, the retry convolution — is
measured in single-digit percent. The INPUTS are `rule_of_thumb` figures for a
generic component and can be an order of magnitude off for any real deployment.
So the arithmetic was never the limit; the defaults are. The claim:

> KZKT sizes to the accuracy of the numbers it is given. On registry defaults it
> reasons — ratios, orderings, what gives way first, and none of those need an
> accurate absolute. Supply measured figures and the same arithmetic sizes.

The mechanism for saying which is which was already in the schema and unread:
`provenance: { source: "measured" | "derived" }` on a node's params, written by
both importers and consumed by nothing. **It is read now** — see the pair's entry
below. It makes the claim per-figure rather than a global mode: a design where
the store was measured and the app server guessed can size the store.

**Three things it must never claim, and they are measured rather than
suspected.** _(All three are fixed as of 2026-08-31; kept as written, with what
landed recorded under each.)_ `p50` is overstated 15–73% by the M/M/1 factor, recorded in
`walk.ts` and accepted there because it feeds occupancy rather than the timeout
rate. ~~`costUnits` is invariant to load — 16.0 at 1x and at 16x — so the traffic
slider moves latency and errors and never the bill, which is the opposite of how
an autoscaled system answers traffic.~~ — **built 2026-08-31 as `Node.autoscale`,
and the entry named the symptom rather than the cause: see the sequencing note
above.** And a network hop was priced at zero: a
Dublin-to-Virginia sync chain reported 93.7ms, and so did the same chain in one
rack.

**That last one was the sharpest, because it made an EXISTING claim false rather
than a new one unsupported.** "Sync chains that can't meet a latency budget" is
what the old disclaimer promised the tool was good at, and a cross-region chain
is the canonical instance of one. Nothing in a `Design` named a region, which
the deploy entry below observed in 2026-08-19 and filed as a reason not to
deploy; it was then also the reason the tool could not size a distributed system.

~~**And a network hop is priced at zero.**~~ — **fixed 2026-08-31, the same day,
as `Edge.networkMs` at `sdc/design@3`.** A three-hop sync chain at 70ms a hop now
reports 264.9ms against the same chain's 124.9ms in one rack, and the two hops
are exactly 140ms apart because a constant shifts a distribution without
stretching it. The interesting half is the interaction rather than the addition:
the cost is spent INSIDE `timeoutMs` rather than added to it, since a caller's
timer starts when it sends — so the same chain under a 100ms budget, which is
fine in one rack, times out 100% of the time across an ocean. That is the
structural finding, and it was inexpressible the day before.

Two of the three remain, and both are still the flattering direction.

**Decided with the cost understood.** The original's argument does not disappear
when the disclaimer does — it transfers, and gets sharper: _"they check one
number against reality, find it off by 40%, and never open it again."_ Under a
sizing claim the first numbers anyone checks are latency and cost, and both are
currently wrong in the flattering direction — too fast, too cheap. So the claim
is sequenced rather than announced: ~~network latency on an edge first, because it
falsifies something already promised~~ (**built 2026-08-31**); ~~a settable
`serviceTimeMs` pair second, because a measured tail has nowhere to go today~~
(**built 2026-08-31**); ~~load-dependent cost third~~ (**built 2026-08-31**).
All three have landed, so the conditional claim now rests on numbers rather than
on a promise to fix them.

**The third one was not the change its own entry described.** "`costUnits` is
invariant to load" was true and the number was RIGHT — a fixed fleet's bill does
not move with traffic. What was missing was the other mode: every node in every
design was a fixed fleet, answering a spike by shedding, where most deployments
answer one by growing. `Node.autoscale` is that mode, opt-in, and the bill
follows the fleet as a readout — so `docs/MILESTONE-5.md`'s "cost gets no
opinion about the physics" is untouched.

What it buys is not better numbers. It is that the tier which CANNOT grow stops
hiding behind the one that can: at 9.5× `ingest.write-path` grows its gateway
×2→×5 and its API tier ×6→×23, both comfortable, and the single red figure left
on the board is the event store on the one replica it will always have.

**The pair also made `provenance` real, which the paragraph above had called the
mechanism for saying which figures are which.** It was declared, written by both
importers and read by nothing. A trace import now writes the measured pair onto
the nodes it measured, marks both as `measured`, and the inspector draws a mark
beside the field — so a design where the store was measured and the app server
was guessed says so on the face of it, per figure. That was the condition the
whole claim rests on and it had no user-visible half at all.

`docs/scoping/scope-sharding.md` and the DEVLOG entry for 2026-08-31 carry the
measurements.

**"No backend in v1" is no longer true.** Phase 0 chose Vite and no server, and
Phase 1.5 replaced both with Next.js, GitHub sign-in and Postgres. Recording it
rather than editing it away, because the reasoning matters more than the state:

- The driver was **career, not product.** A browser-only canvas demonstrates
  frontend and architecture reasoning and no backend, no auth, no data layer.
  Vite was also inherited from the another project reference rather than chosen.
- It cost the differentiated bet a weekend. Phase 1 exists to answer _is
  watching a database saturate fun to poke at?_, and that stayed unanswered
  while this landed. Decided with that understood.
- It landed **before Phase 1 step 2** because step 2 is the persistence step,
  and that is the one piece worth building once against the real target.
- **Invariant 12 survived intact** and is now enforced rather than documented —
  see the locked entry below. Had the migration required a login to draw a box,
  it would have been the wrong trade at any career value. _(Invariant 12 itself was
  reversed later — see the entry immediately below.)_

**"There is no local draft" is no longer true, reversed 2026-08-20 — but the
account stays.** Phase 9 removed IndexedDB along with the signed-out canvas. The
gate is untouched: an account is still required for everything the app does, and
Phase 26 tightened it further by taking the scenario exemption away. What returns
is durable **local designs for a signed-in user** — a design with no remote,
kept in the browser.

It falls out of a model that arrived while discussing something else. A design's
home is not a repository, it is a set of destinations, and the same concept runs
from zero to many:

| Destinations  | What it is            | Git's own equivalent  |
| ------------- | --------------------- | --------------------- |
| 0             | a local design        | `git init`, no remote |
| 1 origin      | the normal case       | one remote            |
| 1 + N mirrors | a migration in flight | multiple remotes      |

The motivating case is the third: a repo on GitHub being moved to GitLab, with
both live until the cutover. Git answers that with multiple remotes and so does
this — **origin is the design's identity and the save; mirrors receive the same
commits and are best-effort.** Dual writes are not atomic, so something has to be
the truth, and making every save as reliable as your least reliable forge is the
wrong trade precisely during a migration, when the new one is the one you trust
least. A mirror write is fast-forward-only: if somebody committed directly to it,
stop mirroring and say so rather than force-push.

Zero destinations then needs no special pleading — it is a repo with no remote —
and it is what makes the first run good, since the alternative puts an OAuth
consent screen in front of the canvas.

**Phase 9's strongest objection survives being restated, and the arc answers
it.** That argument was not really about IndexedDB: it was that a local path and
a cloud path are two things that must stay in sync, and the Phase 8
`DesignProvider` autosave defect came from exactly that. It removed a class of
bug, not an instance.

What changed is that the two paths collapsed. Phase 19 made a design a set of
FILES, and a remote design and a local one are now the same document, the same
parser and the same canonical form — the only difference is whether a commit gets
pushed anywhere. There is no second representation and no second loader, which is
where that bug actually lived.

Cost, named rather than left implicit: **invariant 12 v3's wording was silent
about the browser and would have permitted this by accident.** v1 said the browser
was the only home, v2 banned it, v3 said "no Design data in any KZKT store"
thinking about servers. Decided by statement instead — see `docs/GIT-NATIVE.md`.
And a local design is durable in ONE browser: no sync, no sharing, no recovery
from a cleared profile. That is what having no remote means, and the UI has to say
so rather than let somebody discover it.

**"A design has a content hash" is no longer true, reversed 2026-08-11.** The
canonical semantic form survives — `layout` excluded, keys sorted, id-bearing
arrays sorted — and is what the diff's `differs` and the solve cache key always
actually consumed. The SHA-256 over it is gone, along with the `content_hash`
column and the six-character badge in the design list.

Phase 15 is what surfaced it. Undo became an inverse command, `removeNode`'s
inverse re-adds a node by appending, and under order-sensitive hashing that made
undoing a deletion produce a design that behaved identically and identified
differently. Fixing that properly meant a format change and a migration
recomputing every stored hash — which prompted asking what the hash was for
before paying for it. The audit: the badge was the only live consumer, the value
`saveDesign` returned was never read, and `ShareBundle.contentHash` was declared
and never verified, for a share feature that is not built. `updatedAt` covers
what the badge showed, since autosave only writes when the document actually
changed.

Cost, named rather than left implicit: there is no longer a precise answer to
"has this design changed since I last looked" — `updatedAt` moves on a redundant
dispatch that changes nothing semantically, where the hash would not have. If a
real consumer appears (deduping a fork, verifying a share bundle) the digest
comes back over the same canonical form, which is deliberately untouched.

**"The account is an enhancement, never a gate" is no longer true, reversed
2026-08-07.** An account is now required for every route; IndexedDB and the local
draft are gone from the codebase entirely.

The product is a daily-use team tool now, not a practice tool opened rarely by
strangers — see the interview-prep pivot in `docs/DESIGN.md` §2 — and nearly
everything ahead (import, ownership rollups, eventual collaboration) assumes an
account exists anyway. A fully parallel signed-out path was buying an experience for a
shrinking slice of real usage, and it was a real bug surface rather than just extra
code: the Phase 8 `DesignProvider` autosave-subscription defect came directly from
keeping local-store seeding and cloud loading as two paths that had to stay in sync.
One backend removes the class of bug, not an instance of it.

Cost, named rather than left implicit: the signed-out `/draft` flow is gone, Phase 8's
signed-out import branch ("replaces the local draft... after an explicit confirm
step") is dead code the moment the migration lands, and "works fully offline, an
account is an enhancement" — claimed in this file, `CLAUDE.md` and `docs/DESIGN.md` —
is retracted rather than merely updated. **Open:** whether a share link still needs to
work for a recipient with no account. See `CLAUDE.md`, "Open, deliberately".

- **Real systems, not interview prep.** The practice-with-AI-feedback wedge is
  occupied by a free product with a working simulator. Scenarios survive as
  onboarding and solver fixtures; the wedge is abandoned.
- ~~**A reasoning tool, not a sizing tool.**~~ — **retired 2026-08-31 for a
  conditional claim; see "Reopened once, on the record".** It sizes to the
  accuracy of the numbers it is given: reasoning on registry defaults, sizing on
  measured ones, and `provenance` is how a figure says which it rests on — which
  it does out loud as of Phase 46, on the node panel. Three numbers were excluded
  until fixed and two are: a hop is priced by `Edge.networkMs`, and a bill moves
  with the load for a fleet declaring `Node.autoscale`. `p50` stays excluded,
  overstated 15–73% by the queueing approximation.
- **Seven archetypes.** `client`, `proxy`, `service`, `datastore`, `cache`,
  `queue`, `stream`. Contributors set numbers, never behaviour. An eighth is an
  engine change and should be rare.
- **Load propagates as a per-segment vector**, from the first commit. Scalar to
  vector is the one retrofit that touches every line of the solver.
- **`solve()` is pure.** No clock, no ambient state, no unseeded RNG. Run
  history, design diff and the solve cache all depend on it.
- **Scene params are sparse**, and **workload is not part of the Scene** — it is
  a pinned input to `solve()`.
- **All mutations are serialisable commands.** Undo, diff and run history are
  one mechanism, not three.
- **`accepts` ranks, never forbids.** It sorts the insertion menu; it cannot
  block a connection. Gates contradict always-simulable.
- **Inspector is a sidebar, selection-driven** — nodes, edges and groups.
  Never a modal: you cannot occlude the system while someone pokes it.
- **Drag-from-port is the primary insertion affordance**, with `/` as the
  accelerator and the full palette closed by default.
- **Capacity numbers carry a confidence tier.** Motivated by contribution
  review — `rpsPerReplica: 40000` in a PR is unreviewable without one.
- ~~Share links are a dense export with a content hash~~ over the canonical
  semantic form, `layout` excluded. **The hash is dropped, reversed 2026-08-11 —
  see "Reopened once, on the record".** The canonical form stays; the digest
  over it does not.
- **Dark spatial vector, square-on camera.** The board plane is z = 0 viewed
  along its perpendicular. Pan and zoom; never rotate or tilt. _(Reversed from a
  pitched camera on 2026-08-03 — see below.)_
- **Context boundaries are mechanical.** Every bounded context is pure except at
  four named seams — `storage/`, `interaction/`, `store.ts`, `cache.ts` — and
  `render/` takes a resolved view state and reaches for nothing. Enforced by
  eslint, not by discipline, over packages as well as folders. _(Restated for
  bounded contexts on 2026-08-05; the decision did not change, and the shape it
  is stated in is stronger — see `docs/strategic-ddd.md`. The earlier form named
  `engine/` and `store/`, which no longer exist.)_
- ~~The account is an enhancement, never a gate.~~ **An account is required —
  reversed 2026-08-07.** Every design lives in Postgres; there is no signed-out
  canvas, no local draft, and no offline path. See "Reopened once, on the record"
  above.
- **The schema is canonical, and it is Zod** for everything parsed from outside
  the process. Solver output stays plain interfaces — nothing parses it, and it
  is emitted per node per solve. A rule the shape cannot express belongs on the
  schema as a check, so it fails at load rather than in CI.

## Phases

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

### Phase 1 — The thing runs (done)

**Goal:** drop a client, an app server and a database on a canvas, turn traffic
up, and watch the database saturate. No retries, no rules, no AI, no scenarios.
Full task breakdown and acceptance criteria in `docs/MILESTONE-1.md`.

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

### Phase 1.5 — Framework, auth, cloud save (done)

Interrupts Phase 1 between steps 1 and 2. Driven by career rather than product —
see "Reopened once, on the record" above.

Vite to Next.js 16 App Router; GitHub sign-in over Auth.js v5; designs saved per
user in Postgres via Prisma 7. The registry moved from `import.meta.glob` to a
build-time codegen step, which also moved its validation from page load to build.

Nothing about the product changed. The canvas still works signed out and offline,
and at the time this landed the solver did not yet exist — it arrived in step 5,
after this interruption was over.

Two things worth carrying forward. `proxy.ts` must be built from `auth.config.ts`
and not from `auth.ts` — the latter carries the Prisma adapter, which the edge
runtime cannot run, and getting it wrong builds clean and fails on deploy. And
design ownership is scoped inside the query via `updateMany`/`deleteMany`, not
checked in application code first, so there is no window between the check and
the write.

### The check between Phase 1 and Phase 2 — ANSWERED YES, 2026-08-01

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

### Phase 2 — Retries, timeouts, and the fixed point (done)

Where propagation stopped being a forward pass. Offered load depends on
downstream failure rate; downstream failure rate depends on offered load, so it
iterates to a fixed point. Cascading failure falls out of the algorithm rather
than being built as a feature.

This was the most differentiated work in the project.

Full task breakdown, decisions and acceptance criteria in `docs/MILESTONE-2.md`.

| Step                                             | State |
| ------------------------------------------------ | ----- |
| 0. Rename `engine/solve/` → `engine/solver/`     | done  |
| 1. Failure arithmetic — `solver/failure.ts`      | done  |
| 1b. Parity test pinning today's numbers          | done  |
| 2. Restructure the iteration                     | done  |
| 3. Errors propagate upstream                     | done  |
| 4. Outcome classification and findings           | done  |
| 5. Latency cost of retries                       | done  |
| 6. Surface it — edge panel and findings strip    | done  |
| 7. Registry corpus — a cache to point a retry at | done  |

**One claim in the design docs did not survive contact with the closed form.**
`DESIGN.md` §4 and `SCHEMA.md` both said non-convergence _is_ the retry storm.
It is not: `attemptMultiplier` is bounded by the attempt budget and `served` is
bounded by capacity, so a cycle containing anything with a ceiling is bounded
too. **A retry storm converges — to a terrible fixed point.** It is reported
from amplification at a settled solution (`solve.retry-storm`) rather than from
`converged: false`. Both documents were corrected when step 4 landed.

`solve()` now reports a four-way `outcome` — `settled | growing | oscillating |
unfinished` — not just a `converged` boolean. Only `growing` (a cycle with no
capacity ceiling anywhere) keeps the old `solve.did-not-converge` finding;
`oscillating` and `unfinished` get their own, and a settled solution with
amplification into a saturated node reports `solve.retry-storm`. The edge panel
has controls for `retry.attempts` and `timeoutMs`, and `TrafficBar` renders a
real read-only findings strip in place of the old bare `diverging` chip.

### Phase 3 — Rules and the matcher (done)

Six rules, not sixty. Severity-ranked, collapsed by default, plus two explicit
interrogation modes — what breaks if this dies, and where is my bottleneck at
10x. Rules push, interrogation pulls; a tool with only the first is a linter.

Full task breakdown, decisions and acceptance criteria in `docs/MILESTONE-3.md`.

| Step                                            | State |
| ----------------------------------------------- | ----- |
| 0. Schema — the changes that get dearer later   | done  |
| 1. The trust boundary — rules load and validate | done  |
| 2. Leaf predicates                              | done  |
| 3. The matcher                                  | done  |
| 4. Ranking and supersession                     | done  |
| 5. The six rules                                | done  |
| 6. Where rules run                              | done  |
| 7. The findings surface                         | done  |
| 8. Interrogation — what breaks if this dies     | done  |
| 9. Interrogation — where's my bottleneck at 10× | done  |
| 10. Tests, and the false-positive guard         | done  |

**Phase 3 is closed.** All eleven steps built, and the check that closes it —
does a finding say anything the board did not already say, or is it decoration —
answered yes on 2026-08-02. Recorded in `docs/MILESTONE-3.md` and `DEVLOG.md`.

The rule format needed almost nothing invented — `Rule`, `Matcher`,
`NodePredicate` and `EdgePredicate` have been complete Zod schemas since Phase 0
and are imported by nothing. What this phase does is decide and connect them.
Two schema changes fall out of that: `Matcher.path` is removed on the same
evidence-first basis as `Expr`, and `EdgePredicate` gains `from`/`to` instead —
the fixed node → edge → node shape is what rules actually wanted from `path`.

### Phase 3.5 — Design diff and run history (done)

**Split out of Phase 3**, which originally carried all three interrogation
modes. _Compare this to before I added the queue_ is a different machine from a
counterfactual solve: it needs `SceneDiff` implemented and a history timeline to
pick a point from. Items 3 and 4 of `docs/DESIGN.md`'s committed
UX-as-capability list.

| Step                                          | State |
| --------------------------------------------- | ----- |
| 1. `diffScenes`, and `sceneAt` made reachable | done  |
| 2. `compareSolves` across a changing node set | done  |
| 3. Solve cache — measured before it was built | done  |
| 4. The history timeline                       | done  |
| 5. The diff panel                             | done  |
| 6. Persistence — decided, not built           | done  |

**Phase 3.5 is closed.** The shaping decision was **attributable, not
faithful**: every point is re-solved under today's workload and traffic factor
rather than the ones in force when the edit was made, so a difference between
two points is a difference in the design. It also means the traffic slider
re-ranks the whole history at once, which turned out to be the feature rather
than a consequence.

"The substrate is already built and unused" was half true and worth correcting
on the record: `sceneAt` existed but was module-private with one caller, and
`SceneDiff` was a type with no implementation anywhere. Step 6 is done in the
sense that matters — the edit history stays session-only, as a decision with its
reasoning in `CLAUDE.md` rather than as a gap.

### Phase 4 — A scenario becomes a loadable problem

**Closed 2026-08-05.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-4.md`.

Narrower than this phase's name once promised. A picker seeds a fresh scene from a
`Scenario`'s workload; its SLOs grade live against `solve()` output, the same way team
mode's findings already stream live; one real scenario ships in `registry/scenarios/` to
prove the pipeline against something that isn't a fixture. `Scenario` has been a complete,
unimported schema since Phase 0 — this phase is almost entirely wiring, not invention.

| Step                                         | State |
| -------------------------------------------- | ----- |
| 0. Registry — scenario validation            | done  |
| 1. Author one scenario                       | done  |
| 2. Solve input — scenario overrides workload | done  |
| 3. SLO readout                               | done  |
| 4. Brief and requirements surface            | done  |
| 5. Entry point — the picker                  | done  |
| 6. Corpus and tests                          | done  |

Step 5 came out wider than scoped. "An item beside new design" would have put bundled
registry content behind a login, since `/designs` redirects a signed-out reader to
`/sign-in` — so scenarios took routes of their own, `?design=` became `/designs/[id]`, and
`/` became a menu rather than a canvas. The gate decision was overturned on the record
rather than worked around.

The withhold-until-submit practice-mode gate and the guided `beats` sequence — what the
phase's original one-liner actually described — are decided out at the gate and split into
**Phase 4.5**, the same way Phase 3 split off 3.5 rather than let a phase's closing date
quietly redefine what it shipped.

### Phase 4.5 — The submission gate, and an exercise set

**Closed 2026-08-06.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-4.5.md`.

Findings are withheld while you work a scenario; you submit; you get a verdict against its
SLOs and against your own last attempt. Plus an exercise set to spend it on — which needs
three components and a rule fix before it needs two scenarios.

| Step                                        | State |
| ------------------------------------------- | ----- |
| 0. The gate — findings withheld             | done  |
| 1. Submit — an attempt is a design          | done  |
| 2. The verdict                              | done  |
| 3a. Three components — proxy, queue, stream | done  |
| 3b. The cache arm leaves the SPOF rule      | done  |
| 3c. Two more scenarios                      | done  |
| 4. Corpus and tests                         | done  |

The palette was what limited scenario variety, and it was a data gap rather than an engine
one: the solver simulates seven archetypes and the registry shipped components for four.
`node-figures.ts` already drew figure rows for `proxy`, `queue` and `stream`,
`spof.single-instance-store` already matched queues and streams, and `Edge.mode: async`
had had nothing good to point at since Phase 0. **Three YAML files closed it (3a)** —
invariant 9 working as designed, contributors setting numbers rather than writing
behaviour. Without them every scenario was client → service → store, three failures
wearing one silhouette.

Filling the two archetypes that rule had always named then exposed a defect in the rule
itself. `spof.single-instance-store` tells four archetypes that losing the node loses the
data — true of a datastore, a queue and a stream, and false of a cache, which is
reconstructible by definition. The corpus was already demonstrating it: `rule-corpus`'s
shared single-replica `cache` fixture is the design the suite holds up as _correct_, and
SPOF fires on it. **3b splits the cache out** onto its own hazard — the origin absorbing
what the cache was answering — rather than genericising the shared message, because the
repairs differ in kind and a message covering both stops telling you which risk you are
taking.

SLOs keep grading live while findings do not, and that split is the whole mechanic: an SLO
says WHETHER you are failing, a finding says WHY. An attempt stores a design and never a
result, on the precedent Phase 3.5 set for history — `solve()` is pure, so a stored design
re-solves to the same numbers.

**`beats` came out**, and not for scheduling reasons. `TeachingBeat` has been declared and
unused since Phase 0, and building it against a corpus where no scenario declares one is
what `NodePredicate.inGroup` already did — a rule that matches nothing reads as
coverage. The shape is decided rather than deferred undecided: a beat points at a rule, so
"the beat arrived" is that rule firing and "it was resolved" is that rule going quiet,
which reuses the Phase 3 matcher instead of inventing a second vocabulary for the same
failures. `expect` and `lesson` stay prose, shown and never checked.

Entry condition: beats are ready when three scenarios want them and that schema survives
being written against all three. **The count is met as of this phase — three scenarios
ship — so the question is now whether they WANT them, which is the half the condition was
really about.** `checkout.fan-out` has an obvious sequence (quiet, storm, resolved by a
timeout) and `ingest.write-path` has two (the wait gives way, then the errors). Re-ask
before Phase 5 rather than on a schedule.

### Two things this phase did that it did not set out to do

**React became testable.** Phase 4 named the gap and left it; `MILESTONE-4.5.md` listed it
as a decision rather than a step, and the decision was taken:
`@testing-library/react` over jsdom, as a second Vitest project so the node suite keeps its
two-second run. Mounting the board stays out — Pixi touches `window` at import — and
everything else is plain React. It is what let the gate be tested where it actually lives
rather than only as a predicate.

**`src/` was reorganised into bounded contexts.** Not scope creep so much as a debt this
phase kept tripping over: `engine/` was 23 files of which 12 were board geometry, and
`lib/` was six unrelated things in twelve. Six contexts now — Simulation, Design, Board,
Render, Scenario, Registry — over a `shared/` that is not one, with `docs/strategic-ddd.md`
as the canonical description and the boundaries enforced over packages as well as folders.

The move paid for itself in defects rather than in tidiness: a renderer that appeared to
read a store, a fence that would never have stopped `react` or `node:fs` and had never
been tested by a violation, a palette five React components imported from inside the
renderer, and a `DesignDiff` declared among the solver's output types. `DEVLOG.md` has the
full list, including what it cost.

### Phase 5 — Fallbacks, breakers, and what it costs

**Closed 2026-08-06.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-5.md`.

Cost is the axis a free competitor does not have: 53 replicas is a very
different decision at a given monthly spend. It is also where overclaiming would
cost the most — a p99 reads as a model output and a dollar figure reads as a
quote, and the first team to check one against a bill stops trusting the board.
So the model produces **cost units** and one user-set rate converts them to
currency at the grading boundary, where `slo.ts` already turns solver fractions
into SLO percent. Seven component prices is seven things to audit; one rate is
one, and every comparison stays exactly right regardless of what the unit is
worth.

| Step                                           | State |
| ---------------------------------------------- | ----- |
| 0. Cost units in the registry                  | done  |
| 1. Cost through the solver                     | done  |
| 2. Currency at the grading boundary            | done  |
| 3. Fallbacks — the residual an edge hands back | done  |
| 4. Breakers — a declared open fraction         | done  |
| 5. Corpus, tests and the parity re-pin         | done  |

Scoping found the three parts in very different states, and that held up. **Fallbacks**
were declared and read by nothing, and their own schema comment already named the
implementation — attenuating the residual an edge hands its caller in `edge.ts`, which is
the difference between a design that fails and one that degrades. **Breakers** were nearly
done: the clockless claim shipped as a rule in Phase 3 and `EdgeState.breakerOpen` was
deleted on purpose, so what this phase added was an ASSERTED open fraction — the same
bargain `keySkew` and `hitRate` already strike, where the user supplies what the model
cannot know and the arithmetic downstream is honest. **Cost** turned out to be the
straightforward third of the three, landing first precisely because nothing else depended
on it: a readout over the settled design, never a term the fixed point feeds back into.

Both fallbacks and breakers move numbers the parity test pins, in principle — and the
scenarios were tuned to exact SLO crossings, `ingest.write-path` at 1.5x and
`checkout.fan-out` at 8x, which made this a sign-off moment rather than a commit note.
In practice neither move touched a single pinned figure: both are opt-in per edge, and no
scenario or corpus fixture declares `fallback` or `circuitBreaker` — the concern was real
enough to raise and confirm before landing, and confirming it was cheap. `ingest.write-path`
did gain a fourth objective, `costMonthly ≤ $1000` — the one scenario whose brief already
turns cost into a live tradeoff, since its two candidate fixes (scale the chain in place, or
take the write off the device's clock) cost as differently as they perform.

### Phase 6 — Group authoring

**Closed 2026-08-06.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-6.md`.

`Group` (called `Container` when this phase was first scoped) had been schema-only since
Phase 0: `NodePredicate.inGroup` and `EdgePredicate.crossesGroup` were implemented by the
Phase 3 matcher and sat unreachable, because no rule declared either and nothing in the UI
created a group or assigned a child to one. Scoping found the command layer, the diff and
the content hash already treated a group as a first-class citizen — `setGroup` had been a
working command since Phase 3.5, built for `DesignDiff` completeness rather than
authoring — so most of this phase was the board affordance, the render treatment and the
inspector panel, not new schema.

| Step                                                          | State |
| ------------------------------------------------------------- | ----- |
| 0. Schema gaps — `removeGroup`, decide nesting for this phase | done  |
| 1. Board — select, group, dissolve                            | done  |
| 2. Render — the flat group panel                              | done  |
| 3. Inspector — the group panel                                | done  |
| 4. The rule — pick one, ship it                               | done  |
| 5. Corpus and tests                                           | done  |

Cmd/Ctrl+G groups two or more selected nodes; the board draws a rounded, flat panel
behind the members — rounded is the one deliberate shape difference from a node's own
square-cornered card, so a group's panel never reads as an oversized node under a camera
with no side to extrude one into. `spof.replicas-share-deployment` is the first shipped
rule to declare `inGroup`, closing the "implemented and never exercised" gap Phase 3
left: a node with `replicas > 1` inside a `deployment`-tagged group, which needed no
aggregation across siblings once the milestone's own phrase — "these replicas share a
box" — was read literally as a claim about one node's own count.

Nesting landed narrower than scoped: `setGroup` still accepts a group id in `children`,
but no UI creates that shape, and the matcher stays direct-membership-only. `Group.tags`
replaced a closed `kind` enum before this phase started building — see the entry above —
and the visual vocabulary got a genuine correction to match: `CLAUDE.md` now says "flat
group panels" rather than the pitched-camera-era "tilted group planes," since the
square-on reversal (2026-08-03) made a tilted floor plane inexpressible on its own terms.

### Phase 7 — Async latency semantics

**Closed 2026-08-06.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-7.md`. Landed ahead of Phase 6 — nothing between the two required a
particular order, and this one's scope turned out to be as small as it looked.

An async edge was invisible to the latency and failure walk entirely, unconditionally —
right for fire-and-forget, wrong for a caller that genuinely waits on a reply over a
queue. The schema's own comment on `EdgeState.callerWaitMs` already named the gap, and
`docs/DESIGN.md`/`docs/SCHEMA.md` had independently proposed the same fix before this
phase existed to build it: `Edge.awaited`. Load was already blind to `mode` entirely, so
the whole change was widening which edges the walk treats as children — one filter, and
the existing recursive walk did latency, failure inheritance and critical-path marking
for free, the same shape Phase 5's breaker discount took.

The rename that fell out of it is worth carrying forward: `DesignIndex.syncOutEdges`
became `waitEligibleEdges`, paired with `isWaitEligible` — the predicate two other call
sites independently reconstructed to stay in parity with it. Both went through a couple
of tries first (`walkedOutEdges` leaned on `walkNode`'s own internal vocabulary;
`blockingOutEdges` and `waitedOnEdges` each read fine alone but wrong once placed next to
`isWaitEligible`), which is its own small lesson: a name earns its final shape by sitting
next to what it pairs with, not in isolation.

### Phase 8 — Import from Kubernetes manifests

**Closed 2026-08-07.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-8.md`. The first phase without a pre-existing scope to inherit — every
phase through 7 was named by an earlier phase's own deferral or by the original product
sketch, and this one was picked fresh from "Not scheduled" below, once that list stopped
naming anything else more pressing.

`NodeInstance`/`Edge` had carried a `provenance` sidecar since Phase 0, unused, with its
own schema comment naming the reason: "import is post-v1." Of the three sources "Not
scheduled" bundled together — a repo, IaC, OTel — Kubernetes manifests were the narrowest
honest slice: the registry's seven components are a small enough surface that resource
mapping is a lookup table, `Service` selectors give real structural edges Terraform mostly
doesn't, and `yaml` was already a dependency. Terraform, OTel and source analysis all stay
explicitly out of scope for this phase — see `docs/MILESTONE-8.md`'s own list.

`createImportedDesign(idFactory, now, manifestText)` parses a manifest bundle, maps each
`Deployment`/`StatefulSet` onto one of the seven registry components (an unmapped workload
is skipped and named, never guessed into an eighth archetype), infers edges from `Service`
selectors and env-var references, and synthesizes a `traffic.client` entry point —
connected to whatever an `Ingress` names, or, absent one, to every workload nothing else in
the set calls. `provenance: { source: "derived" }` on the fields it set is the field's
first real caller. Reachable from `/import`, beside `NewDesignButton`'s existing affordance:
signed in, it saves a new design via `createDesignFrom` — `createDesign`'s generic sibling,
taking a caller-built document instead of a bare seed; signed out, it replaces the local
draft, the only slot a signed-out session has, after an explicit confirm step.

Closing it surfaced a real bug in `DesignProvider` unrelated to import specifically: seeding
the store directly with a document (`createSeedDesign`'s own long-standing pattern) never
triggers `startAutosave`'s change-subscription, because opening already-holding-a-value is
not a change the subscription can see. Invisible until something needed to load a document
DURING an existing session rather than at the moment a fresh store was created — which
nothing had, before this. `DEVLOG.md` has the full account.

### Phase 9 — Account required, and the end of local-only mode

**Closed 2026-08-07.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-9.md`. Direct implementation of the invariant 12 reversal above, not a pick
from "Not scheduled" — the strategic reasoning lives in "Reopened once, on the record"; this
phase is the "how."

| Step                                                                                 | State                 |
| ------------------------------------------------------------------------------------ | --------------------- |
| 0. Route gate — `proxy.ts` through `auth.config`, `/scenarios*` exempted             | done                  |
| 1. Scenario continuity and attempts move to Postgres                                 | done                  |
| 2. Delete the local design path — `/draft`, local autosave                           | done                  |
| 3. Import simplifies — drop the signed-out branch                                    | done                  |
| 4. Scenario preview runs unauthenticated and stateless; share-link decision recorded | done                  |
| 5. Corpus and tests — remove signed-out fixtures, add exemption tests                | done, folded into 1–3 |

Step 4 shipped in two passes, and the second one corrected the first rather than merely
finishing it: submitting a scenario while signed out still computes and shows a verdict for
free — an immediate forced redirect the moment Submit is clicked would have contradicted
"interaction is free" for the one interaction most worth seeing before anything is asked of
the visitor. Signing in is offered explicitly once the verdict is showing, as a "Sign in to
save this attempt" action, and bridges the attempt across the OAuth round trip the same way
`pending-import.ts` bridged import → creation before it was deleted in steps 2–3. Every item
in `docs/MILESTONE-9.md`'s "Done when" list is verified, including that `idb-keyval` is gone
from the codebase entirely — not just unimported, removed as a dependency.

All four gate questions in `docs/MILESTONE-9.md` are confirmed (2026-08-07). Two rest on one
governing rule — **"account required gates persistence, not interaction"** — scenarios stay
reachable signed out, narrower than before, as a stateless unsaved preview rather than the
local-draft continuity IndexedDB currently provides; share links, once built, will be
viewable with no account, with forking one into your own account as the action that requires
sign-in. The remaining storage question corrected the original proposal rather than
confirming it as written: in-progress scenario state becomes a `Design` row (a nullable
`scenarioId` column on the existing table) instead of a new store, and submitted attempts get
their own append-only table — splitting them the same way `scenario/storage/attempts.ts`
already split them from local autosave, and for the same reason.

### Phase 10 — Import from OpenTelemetry traces

**Closed 2026-08-07.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-10.md`. Picked from "Not scheduled" the same way Phase 8 was — the two
were bundled together there from the start ("Import from a repo, IaC or OTel"), and Phase
8's own doc named OTel as "the stronger long-term story and the wrong first bet," worth
returning to once the Design-construction pipeline existed. It does now.

| Step                                                                       | State |
| -------------------------------------------------------------------------- | ----- |
| 0. Parse a batch of OTLP trace JSON into a flat, resource-tagged span list | done  |
| 1. Cross-service edge inference from parent/child span pairs               | done  |
| 2. Component mapping from `db.system`/`messaging.system`, not image names  | done  |
| 3. `Design` construction, `Provenance`, skip report                        | done  |
| 4. Entry point — beside Kubernetes import, one form, a source picker       | done  |
| 5. Corpus and tests                                                        | done  |

**Scoped narrower than it was first pitched, and the correction is on the record.** OTel
import was recommended, three turns before this was scoped, as the source that would
"upgrade a `rule_of_thumb` capacity number to `measured`." That overclaimed what a service
graph can honestly support — confidence tiers live on the registry component, not a single
imported node, and even a per-node capacity override would be stating a ceiling that
observed-below-capacity traffic never measured. What a trace export actually, honestly
gives that Kubernetes manifests can't: real edges from observed calls rather than declared
config, and real per-edge fanout ratios — `Edge.fanout`'s first `measured` provenance
entries. Capacity, replica counts, and workload volume all stay out of scope, for reasons
`docs/MILESTONE-10.md` states plainly rather than glossing over.

Two corrections surfaced and fixed during implementation, both recorded in
`docs/MILESTONE-10.md` rather than silently patched: `kubernetes-import/component-mapping.ts`
had `postgres`/`mysql`/`mariadb` all resolving to `storage.nosql`, stale since before
`storage.sql` existed as its own component — fixed there too, so Phase 8's importer and
Phase 10's don't disagree about the same image names. And the first `db.system` value
table was recollection flagged as unverified in its own comment; checked against the
current OpenTelemetry semantic-conventions registry, which had renamed `db.system` to
`db.system.name` with several values moved to a `<vendor>.<product>` pattern — the fix
reads both the old and current attribute keys and value vocabularies rather than assuming
every export already speaks the latest spelling. Every item in `docs/MILESTONE-10.md`'s
"Done when" list is verified, including the three corpus fixtures step 5 named: a clean
multi-service chain, an unrecognized `db.system`, and a partial capture — a span whose
parent falls outside the batch — exercising invariant 6 end to end.

### Phase 11 — A richer registry, and the first free rule

**Closed 2026-08-07.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-11.md`. Not picked from "Not scheduled" — this one came out of a live
competitive walkthrough of another project on 2026-08-07, the same day Phase 10
closed. another project's canvas palette carries 44 named component types against this registry's 8;
read closely, almost none of that is engine breadth, and at least two of its categories
are decorative — boxes with no capacity math. The phase took the registry-content depth
that actually earned its place and turned the one load-bearing idea in another project's decorative
"Network" category into a rule instead of a static box.

| Step                                              | State                 |
| ------------------------------------------------- | --------------------- |
| 0. Candidate list confirmed at the gate           | done                  |
| 1. New `ComponentDef`s authored                   | done                  |
| 2. Import-table corrections and additions         | done                  |
| 3. `network.cross-zone-sync-call` — the free rule | done                  |
| 4. Corpus and tests                               | done, folded into 1–3 |

Five components shipped, not four: the CDN archetype question resolved cleanly by
checking `cache.redis`'s actual mechanism rather than guessing (its `hitRate` absorption
is exactly CDN behavior; a `proxy` has no absorption mechanism at all), which unblocked
both `cache.cdn` and `net.api_gateway` at once rather than picking one. Registry: 13
components, up from 8; 13 rules, up from 12.

Worth flagging on its own: `network.cross-zone-sync-call` is the first rule this project
has ever shipped as pure data — no schema change, no engine change, just
`SUGGESTED_GROUP_TAGS`'s existing `"trust_zone"` tag against `EdgePredicate`'s existing
`mode`/`crossesGroup` fields, the exact composition `docs/DESIGN.md`'s moat post-mortem
said had never happened once in eight rules. Doesn't reopen registry-as-moat — one
data-only rule after the claim was already dropped is a data point, not a reversal — but
worth having on record given how flatly that post-mortem stated the opposite.

Three corrections along the way, all recorded in `docs/MILESTONE-11.md` rather than
silently made: `doesNot` was renamed to `caveats` across the schema, all thirteen
component files, the inspector UI and every living doc, mid-phase, on direct request;
`src/registry/component.ts`'s `Archetype` enum carried an inline comment listing CDN under
`proxy`, contradicting the file's own docblock four lines above it, fixed as a same-file
consistency correction; and `storage.vector` shipped with Kubernetes image hints but
deliberately no OTel `db.system` mapping — checked against the current semantic-conventions
registry rather than assumed, and confirmed no vector database has a registered value to
match against, so none was guessed.

A larger, related idea from the same conversation — a Rule finding carrying a `Command` it
can preview as a diff and apply on confirm — is explicitly not this phase; it touches the
Command system and findings UI, not the registry, and is noted in `docs/MILESTONE-11.md`
for its own gate.

### Phase 12 — Apply a rule's fix, for the rules that can prove it

**Closed 2026-08-08.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-12.md`. The idea `docs/MILESTONE-11.md` deferred, picked up the same day:
a Rule finding that can preview its own fix as a diff and apply it as a real `Command` on
confirm, rather than only printing a sentence about what to do.

Scoped narrower than "auto-fix every rule." Every `match` clause is an AND of independent
conditions, so flipping any one conjunct false clears the whole finding — and when that
conjunct is a static, declared field rather than solved state, the fix is provably correct
without ever calling `solve()` again. That line splits the 13 shipped rules into four
groups: 4 rules where the clearing value is computable directly from the rule's own
`match` with nothing authored (`spof.single-instance-store`, `cache.single-instance`,
`fanout.into-loaded-dependency`, `network.cross-zone-sync-call`); 2 more that still need no
re-solve loop but do need a value from somewhere since they gate on a field's absence, not
a threshold (`retry.without-timeout`, `sync.no-timeout-into-saturated`); 3 that gate purely
on solved state and need an actual capacity search, correctly left for a future phase
(`breaker.would-be-tripping`, `datastore.hot-partition`, `solve.retry-storm`); and one,
`service.blocked-not-busy`, whose real lever sits on a downstream node its own `match`
never names, so it isn't a search problem yet, it's a missing mechanism. Three more stay
prose-only indefinitely — `cache.on-write-path`, `ownership.crosses-into-datastore`,
`spof.replicas-share-deployment` — all structural, all genuinely ambiguous about which
topology change is "the" fix.

| Step                                                                         | State                 |
| ---------------------------------------------------------------------------- | --------------------- |
| 0. Fix-declaration schema and the Tier 1b value source confirmed at the gate | done                  |
| 1. Tier 1a — four rules, zero new authored data                              | done                  |
| 2. Tier 1b — two rules, the value-source decision applied                    | done                  |
| 3. The UI — preview, findings-diff, apply                                    | done                  |
| 4. Corpus and tests                                                          | done, folded into 1–3 |

Confirmed already, not assumed: the Command system has exactly the primitives this needs
(`setReplicas`, `setParam`, `patchEdge`) with nothing new to build at the mutation layer,
and `compareSolves()` already backs both `blast-radius.tsx` and `design-diff.tsx` for the
metrics half of a preview — though it diffs solver metrics only, not findings, so a fix
preview needs one small addition to also diff which findings clear.

A rule audit run alongside this scoping (2026-08-08) found one real defect fixed the same
day: `sync.no-timeout-into-saturated` had no cross-reference to `solve.retry-storm` despite
the two co-firing on the most common real shape (a sync edge, retries declared, no timeout,
into a saturated store) — fixed with an explanatory sentence rather than a blanket
`supersededBy`, since the two name genuinely different mechanisms (blocking propagation vs.
retry amplification) and the first is real even with zero retries declared.

The fix schema settled smaller than step 0 first drafted it: a separate `target` classifier
(`node | edge | fromNode | toNode`) every rule had to fill in collapsed into one concept —
`field` is a path spelled the way `EdgePredicate` already nests things (`from.replicas`),
so only `cache.single-instance` needs anything past a bare field name, and it reuses the
identical nesting its own `match` already wrote rather than a second vocabulary. Step 1
shipped all four Tier 1a rules on that schema — `src/design/fix.ts`'s `resolveFix` builds
the exact `Command` for each, proven by re-solving after applying it, not just by the
`Command` shape looking right. 919 tests, up from 906.

Step 2 shipped both Tier 1b rules on the value-source decision recorded above —
`resolveFix` reads a downstream service's DECLARED `serviceTimeMs` via `resolveCapacity`, the same pure
function every solved-state predicate's resolution already goes through, never `solve()`.
Proven against real registry numbers, not a mock: `compute.app_server`'s declared p99 (45)
producing a 90ms timeout, `storage.nosql`'s (18) producing 36ms, the second case built with
the downstream service actually saturated to confirm the fix reads the healthy declared number rather
than the elevated solved one sitting next to it in the same solve. Both tiers are now live
with no re-solve loop anywhere in `resolveFix`. 921 tests, up from 906.

Step 3 shipped the affordance itself: `compareFindings()`, the findings-side counterpart to
`compareSolves()`; `resolveFixForFinding()`, which lifts `resolveFix` from one subject to a
whole finding, deduped and batched into one undo entry; and `fix-preview.tsx`, which follows
`blast-radius.tsx`'s own non-committal preview shape rather than a new one — no Dialog
pattern exists anywhere in this codebase. Verified live in the browser against the
"checkout that retries itself down" scenario, whose starter design already trips
`retry.without-timeout`: preview computed the correct metrics and findings delta, and apply
issued a real `Command` that set both segments' timeout to 36ms — `storage.nosql`'s declared
p99 (18) × the rule's margin (2.0) — and cleared the finding for real, confirmed by the
findings badge disappearing rather than by the preview alone.

### Phase 13 — Closed-form capacity fixes, and the one rule that needs to search

**Closed 2026-08-08.** Full task breakdown, decisions and acceptance criteria in
`docs/MILESTONE-13.md`. Picks up the three rules Phase 12 deferred to "an actual re-solve
search loop, no static conjunct available... own future phase" —
`breaker.would-be-tripping`, `datastore.hot-partition`, `solve.retry-storm` — the same day
Phase 12 closed.

Scoped as three different problems rather than the one "joint capacity search" Phase 12's own
text guessed at. Reading the actual formulas behind each rule found `skewPenalty` (`node.ts`)
reduces to `1 + keySkew × (shardCount − 1)`, a function of two declared fields with nothing
solved in it at all, and `edgeTimeoutRate` is `exceedance(p50, p99, timeoutMs)`, a closed-form,
invertible log-normal survival function — neither is a fixed-point output the way
`amplification` genuinely is. So `datastore.hot-partition` and `breaker.would-be-tripping` get
a new, still-search-free "invert the capacity formula, reading one already-solved value"
mechanism, and `solve.retry-storm` is the only rule of the three — of all thirteen, so far —
that actually needs to call `solve()` more than once to compute its own fix.

Two small, unrelated defects surfaced scoping `breaker.would-be-tripping` and are folded into
its step rather than fixed separately: its match is a needless `all` of two clauses that both
live on the same `EdgePredicate` and collapse into one `kind: edge` match, and its message
suggests asserting `circuitBreaker.openFraction` — which `docs/MILESTONE-5.md` already
established does not change the `timeoutRate` this rule actually fires on, so the suggested
action can never clear the finding it's attached to.

| Step                                                                               | State                 |
| ---------------------------------------------------------------------------------- | --------------------- |
| 0. Fix mechanism confirmed at the gate — closed-form inversion, and where it stops | done                  |
| 1. `datastore.hot-partition` — closed-form, no search                              | done                  |
| 2. `breaker.would-be-tripping` — rule simplified, message corrected, capacity fix  | done                  |
| 3. `solve.retry-storm` — the one real search loop                                  | done                  |
| 4. Corpus and tests                                                                | done, folded into 1–3 |

Step 0 widened `Fix.valueFrom` (`src/registry/rule.ts`) to a discriminated union of four
kinds — `downstream serviceServiceTime` unchanged, plus `capacityForUtilisation`, `capacityForTimeoutRate`
and `capacitySearch`, schema'd now and implemented in steps 1–3 — and widened `resolveFix`'s
own return type from one `Command` to `readonly Command[]`, which the leader bound forces:
`datastore.hot-partition`'s fix needs `shardCount` to rise alongside `replicas` once `replicas`
alone can't clear the leader-bound cap, two mutations for one subject. `resolveFixForFinding`
absorbed it by changing `.map` to `.flatMap` and nothing else — flattening before deduplicating
means a rule that batches internally and a rule that fires on several subjects land in the
same flat list. Both new `replicas`-targeting paths throw honestly for any `valueFrom.kind`
without an implementation yet, rather than silently computing a Tier 1a-shaped answer for a
mechanism that isn't built — proven by a test that synthesizes a rule declaring an
unimplemented kind. 928 tests, up from 927; the running app's behavior is unchanged, since no
rule ships a new `valueFrom.kind` yet.

Step 1 shipped `datastore.hot-partition`'s fix on the mechanism step 0 prepared:
`capacityForUtilisation` reads the node's currently solved `offeredRps` once and inverts
`capacityFrom`'s own formula for the minimum `replicas` — or, past the leader bound, the
minimum `replicas = shardCount = N` — that clears `utilisation`'s own stated boundary. A test
caught the first version wrong: floating-point division landed a leader-bound case one short
of the exact integer the algebra meant, silently under-provisioning by one and not actually
clearing the finding. The fix is a bounded verification against the same closed-form formula
— up to four candidate integers, never a re-solve — not the real search loop step 3 is
scoped for; every fix this phase computes now carries it. 932 tests, up from 928.

Step 2 shipped `breaker.would-be-tripping`'s two rule corrections and its fix. Its
`edgeTimeoutRate` math turned out to have no clean symbolic inverse — a node's own latency is
a bounded-queue cap, piecewise, before the log-normal survival function that turns it into a
timeout rate — so `capacityForTimeoutRate` searches a local, pure formula rather than
inverting one, evaluating the real `queueingFactor`/`exceedance`/`capacityFrom` arithmetic a
handful of times instead of once. Still never calls `solve()`. Refactoring step 1's fix onto
the same shared search helpers surfaced a real latent bug in the process: its `effectiveRps`
formula capped an unsharded component's capacity at one replica's worth for any `replicas`
beyond 1, unreachable for `datastore.hot-partition` (whose rule structurally excludes
`shardCount: 1`) but not for a plain service — fixed for both fixes at once. Two new
preconditions throw rather than guess: the downstream service must have no downstream call of its own,
and the edge must declare no retry, both ways the "offered load stays fixed" assumption could
otherwise quietly break. 938 tests, up from 932.

Step 3 shipped `solve.retry-storm`'s fix — the shortest of the three to build, since it
delegates almost everything to code the other two steps already wrote. `capacitySearch`
builds a candidate `Design` through the same `Command`s the other fixes issue
(`applyCommands`), calls the real `solve()` on it, and reuses `searchCapacity` unmodified;
the only new code reads `amplification` back out and compares it to the rule's boundary.
Neither of the other two fixes' preconditions survived contact with this rule: "no downstream
wait" existed because a local formula cannot walk past one node, and a real `solve()` call
walks the whole graph correctly on its own; "no retry" existed to protect a fixed-`offeredRps`
assumption `solve()` doesn't need, and retries are the entire reason this rule fires.
Monotonicity — the one thing left unverified since the gate — is confirmed by a test
re-solving the same design at three replica counts and checking `amplification` strictly
decreases across all three, rather than assumed. A "no fix within reach" case isn't
constructible for this rule against the current registry (no component exposes a settable
`baseErrorRate`), so the give-up path is exercised through the identical shared
`smallestClearing` helper `datastore.hot-partition`'s own test already proves it against.
941 tests, up from 938.

### Phase 14 — Permissioned designs, and sharing to an account

**Closed 2026-08-10.** Full task breakdown, decisions and acceptance
criteria in `docs/MILESTONE-14.md`. Comes off the "Not scheduled" list below, where it read
"Sharing a design _to_ an account, as opposed to via a link" — the only entry naming this
axis. A design stops being strictly single-owner: the same `/designs/[id]` URL opens for an
invited viewer or editor, and for anyone at all once its owner sets it public.

`design/storage/designs.ts` needed no restructuring, which is what kept this phase small.
Every function already took a `userId` and filtered by it, and single-row writes already used
`updateMany`/`deleteMany` so ownership and the write are one statement — so a role check is a
longer `OR`, not a new access layer. The one addition is `writableBy(userId)`, factored out
once a fourth caller needed the identical three branches. `deleteDesign` deliberately does
not use it: an editor can change every field of a design and the history timeline makes that
recoverable, where removing the row is recoverable by nothing.

The authorisation itself is pure. `designRoleFor` (`design/storage/permissions.ts`) takes the
design's own owner/visibility/publicRole and the caller's collaborator row, touches no
database, and returns the caller's ceiling rather than two booleans — because `editor` is a
strict superset of `viewer` everywhere it is consumed, which the schema already says. Every
branch is a unit test rather than an integration test.

| Step                                                                     | State                  |
| ------------------------------------------------------------------------ | ---------------------- |
| 0. Production database, and the deploy that caught a stale Prisma client | done                   |
| 1. Schema — `visibility`, `publicRole`, `DesignCollaborator`             | done                   |
| 2. `designRoleFor`, and the widened storage access queries               | done                   |
| 3. Server Actions — invite, remove, set visibility                       | done                   |
| 4. Resend invite email, with a console fallback                          | done                   |
| 5. A read-only store, and the toast that reports a rejected edit         | done                   |
| 6. `SharePanel`, and the workspace chrome it needed                      | done                   |
| 7. Two-account manual verification                                       | done                   |
| 8. `.env.example`                                                        | done, alongside step 9 |
| 9. Magic-link sign-in, so step 7 needs no second GitHub account          | done                   |

976 tests, up from 948 at the phase's start. Step 7 ran against two real sessions on
2026-08-10 — `localhost` and `127.0.0.1` are different cookie hosts, so one dev server holds
two at once. Five assertions, each confirmed in the server log and in Postgres rather than
only on screen: an uninvited signed-in account gets 404 (not 403); a viewer renders and
simulates the board behind a "View only" badge with no share control; a viewer's edit is
rejected with a toast and writes nothing; the same edit succeeds once promoted to editor and
reaches Postgres; and removing the collaborator returns them to 404. Two findings are
recorded in the milestone doc rather than fixed — a viewer is still shown the replica
stepper, and changing a role is an undocumented re-invite.

Step 9 was not in the plan and exists because step 7 was stuck behind needing a second
_GitHub_ account. Auth.js gains a magic-link provider over Resend, reusing the transport step
4 already built; `VerificationToken` was already in the schema from the Auth.js scaffold, so
no migration. It is declared in `auth.ts` and never in `auth.config.ts` — an email provider
needs an adapter and Auth.js throws `MissingAdapter` without one, so putting it in the config
`proxy.ts` builds from would take the middleware down on every request rather than failing at
build. With Resend unconfigured the link prints to the dev console, which is the whole point:
a second local account needs no mail server and no second GitHub account.

**A realtime path was scoped in depth and walked back before anything was built.** A
self-hosted Python service cannot reach a managed Postgres without a stable egress IP, so
Postgres was to move onto a VPS; it cannot verify an Auth.js session without reimplementing
its JWE format, so Auth.js was to be replaced; Next.js then followed to keep the deployment
coherent. Four infrastructure decisions, each existing only to support the one before it, and
undoing the root collapsed all of them. Nothing about hosting changed in the end. Recorded
because reaching for a managed service instead of building one looks like laziness in a diff
and like sense in a paragraph — and because the permission model above never depended on the
answer either way. The realtime half is Phase 15.

Step 5 is the decision with the longest reach. A read-only design is the same board with
`dispatch` disabled, not a second rendering path — invariant 6's "incompleteness lowers
confidence, never availability" applied to people rather than to documents, so a viewer runs
the simulation exactly as an editor does. The store only ever _describes_ a rejection
(`readOnlyRejection`, a label and a monotonic `occurrence`) rather than acting on one, which keeps it
driveable with no React and no toast library mounted; `DesignProvider` is the single place
that decides what a rejection looks like.

Step 6's `SharePanel` is a centered Dialog rather than the Popover convention its neighbours
follow, and its visibility setting is a draft until Save. Both come from the same observation:
a Popover is for a control you adjust while watching the board respond, and this is the one
surface in the app where a misclick hands a stranger write access. The first version committed
on the radio's own change event, which made a slip onto "Public" a live public link. Its shape
is borrowed from the Google Docs share dialog — the title names the design, "People with
access" lists the owner beside every collaborator, and general access is one dropdown
describing its own current setting rather than three stacked radios, two of which are always
false about the design in front of you.

Step 6 also dragged in work that was not part of the goal: a "View only" badge and a
`SharePanel` need somewhere to live that does not disappear when the inspector is collapsed. The account
controls moved out of the inspector's own top strip into a page header, and the inspector
became a collapsible `Sidebar` that **overlays** the board rather than displacing it — a width
change resizes the Pixi surface and redraws every node, so a panel that displaces makes
opening the inspector cost a full re-render. It shares the board's grid cell, which is what
gives it the board's exact vertical band with neither the traffic bar's height nor the
timeline's written down anywhere. A backdrop-less `Sheet` was considered for the same job and
declined: it portals unconditionally, so it cannot be a grid child at all.

### Phase 15 — Undo becomes an inverse command

**Scoped and closed 2026-08-11.** Full breakdown in `docs/MILESTONE-15.md`. Not a feature —
a refactor that turns `undo` from a cursor move over a replayed log into what every other
mutation already is: a forward `Command`, appended once. `history` becomes append-only;
`cursor` and branch-truncation go away.

It exists because scoping the realtime work found the current design cannot survive a second
editor, for two reasons. **Undo has no wire representation** — it is `cursor -= 1` plus a
recompute, so there is nothing to send, and inventing an "undo happened" message means a
second path through the relay, locks, autosave and the timeline forever. And **truncation
destroys concurrent work**: `dispatch` does `history.slice(0, cursor + 1)`, so with a second
person's commands in that array, undoing and then typing does not hide their edit, it erases
it, and the two clients diverge permanently. With inverses neither problem needs handling —
they stop existing.

Split out as its own phase deliberately: it is fully testable single-player, and going into
realtime with a known-broken undo model is how that work sprawls.

**It reverses a considered decision in two places, quoted rather than paraphrased in the
milestone doc.** Invariant 8 warns that "an ad-hoc inverse-operation stack gets you undo and
then two rewrites" — the reading here is that the warning is against an inverse stack
_instead of_ a log, and this keeps the single log with the inverse _in_ it, so undo stops
being the one mutation that is not a `Command`. And `removeNode`'s own comment already
predicted this change and priced it: "under inverse-op undo this command would have to carry
the edges it swallowed, which is exactly the bookkeeping replay avoids." That cost is paid
deliberately; what changed is that the comment was written when one person edited one design.

**The gate is settled (2026-08-11).** `setParam`'s value is `number | string | boolean` with
no way to say "remove this key", and invariant 3 forbids writing a resolved default — so the
inverse of setting a param that was not there before has to remove the key. It gets a twelfth
command variant, `unsetParam`, plus normalisation at the dispatch boundary, which turns a
no-op edit into no command at all and a set-to-default over an existing key into an
`unsetParam`.

The candidate that had to be argued down was normalising inside `applyCommand` — delete the
key whenever the value equals the resolved default — which is tidier and wrong. It needs the
registry on the pure side, where the fence says _"definitions arrive as arguments"_, and more
seriously it makes replay a function of registry version: the same log yields a different
design once a default moves underneath it, which Phase 16's owner revert cannot tolerate.
Keeping `applyCommand` registry-free is the property being protected.

Scoping that gate meant reading every reader and writer of `node.params`, which turned up
four live defects — `stream.log`'s `keySkew` authored as a 1–20 ratio against a solver that
clamps to a 0–1 fraction (costing the component 92% of its declared throughput), `fix.ts`
writing a literal `"shardCount"` key at a component that spells it `partitions`, a number
field clamping nothing so `Infinity` can reach the content hash and silently kill autosave,
and no corpus check anywhere relating a param to the `SolverField` it `affects`. Only the
densification half is Phase 15's; the rest is separate work, and the `keySkew` correction is
a solver number move.

**What shipped, and the two places this scope was wrong.**

The milestone prescribed deriving undo/redo state from the log by following
`undoesLogPosition`. Building it found **both halves of that rule fail** — the first kills
undo outright the moment you press redo, and the second offers to redo an edit long after a
new one buried it. Reproducing today's behaviour by derivation needs an entry's polarity, the
set of entries not reversed by a live reversal, and a scan of the trailing run; what shipped
is the classic pair of stacks holding log positions, in the store rather than in the log,
since which entries are in force is a question about a session and not about a document. The
counterexamples are written into the milestone, because the rule that does not work is the
plausible one.

Eleven inverses became **thirteen**, both from the table under-specifying. `move`'s inverse is
not "one field": `layout` is sparse the way `params` is, so undoing the first drag on a node
has to remove a key — `unsetLayout`, `unsetParam`'s twin, and reachable on every node of every
imported design. And the add-shaped commands needed an `index`, because restoring presence
without position visibly reshuffles a board whose unpositioned nodes fall back to
`fallbackPosition(index)`.

Two Done-when criteria were **amended rather than met**, and are recorded that way.
"No code path truncates `history`" is not what shipped — coalescing still rewrites the tip
entry in place, which is a rewrite by definition and a behaviour this phase kept; what holds
is the narrower claim that no entry which was ever a separate action is discarded. And "a
no-op edit no longer moves the content hash" outlived the content hash, which was dropped
mid-phase; `canonicalDesignForm` stands in its place.

### Phase 16 — Document history: persisted, authored, revertible

**Scoped and closed 2026-08-11.** Full breakdown in `docs/MILESTONE-16.md`. Depends on
Phase 15.

Two mechanisms, deliberately not one. **Undo is personal** — Ctrl+Z touches your own commands,
and Phase 15 owns it. **Document history is the record** — ordered, authored, shared,
persistent, readable by anyone with access, and the owner can revert to any point regardless
of who made the edits in between. Conflating the two is what made the realtime scoping hard;
separating them is what made it tractable.

Revert falls straight out of Phase 15 rather than needing a mechanism: it is a `batch` of
inverses in reverse order, which is an ordinary forward command, so it lands in the record as
its own authored entry and is itself revertible.

**Sequenced before realtime on purpose.** Phase 14 already shipped collaborators, so two
people can edit the same design today — sequentially, with no record of who changed what. The
audit trail should exist before simultaneous editing makes edits collide.

**It reverses "the session's edit history is not persisted"**, settled 2026-08-02 under
`CLAUDE.md`'s "Open, deliberately" with a "revisit if it actually bites" attached. It bit:
a shared document with no record of who changed it is a different product from a private
scratchpad, and Phase 14 made it shared.

**What shipped, and the three places the scope was wrong.**

The gate expected a length bound and got none. Commands are 81–314 bytes, so ten thousand
edits is about five megabytes — storage was never the constraint, and a bound would have cost
three real complications for a problem nobody has. **The READ is bounded instead**: the panel
pages, and the store seeds a 200-entry window. That is where the snapshot interaction the
original decision worried about actually turned up.

The gate also did not ask three questions it had to. `logPosition` is per-session in Phase 15
and has to be per-document, which is why the store now seeds from the persisted log. Seeding
the whole log is too much to send, which is why it seeds a window — and a window means
`designAt` can no longer assume `history[0]` is position 1. And a client holding a window
cannot build inverses for entries outside it, so **revert is computed server-side** and handed
back as a command to dispatch.

**One correction found by the verification step.** The window was justified — here, in
`store.ts`, and in a commit message — on the grounds that `history` is copied on every
dispatch. Measured, that copy is 0.0067 ms per dispatch at five thousand entries, which is
nothing: the copy is of pointers. What the window actually saves is the page payload, 1.4 MB
against 29 KB for a ten-thousand-entry log. The wrong reason would have pointed the next
person at the edit loop, where there is nothing to win.

A second thing the phase added that the scope did not name: **a save carrying history entries
also carries the log tip it was computed against**, and a mismatch refuses the whole save.
Not a merge — declining to write a log whose replay would not produce the stored design,
which is the property revert depends on. Reachable today, since Phase 14 shipped
collaborators.

### Phase 17 — Presence, live cursors, and one editor per node

**Scoped 2026-08-11, closed 2026-08-14.** Full breakdown in `docs/MILESTONE-17.md`. Depends on
15 and 16. The realtime half of the plan Phase 14 came from.

Two people open the same `/designs/[id]` and see each other work: cursors at 5Hz drawn in Pixi,
a roster in the header, one editor per node, and a command dispatched in one board appearing in
the other without a reload. Undo travels as the ordinary command Phase 15 made it, and the
shared log Phase 16 persisted is what everybody orders against.

**The transport decision is settled: Vercel WebSockets with Upstash Redis for room state**,
chosen 2026-08-11 over PartyKit/Durable Objects. A Durable Object _is_ a room — a
single-threaded object where a lock is just a `Map`, correct by construction — and Redis
behind Vercel rebuilds that guarantee out of parts. What won it is that auth stops being a
problem at all: the WS route is the same Next app, so `auth()` and `designRoleFor` are the two
calls `[id]/page.tsx` already makes, and the whole short-lived-JWT design — token route,
`jose`, a secret shared across two deploy targets, an expiry to tune — evaporates. Three costs
accepted up front rather than discovered: cursor frames are metered `PUBLISH`es (~72k commands
per hour of active two-person movement at a throttled 10Hz), `maxDuration` caps the socket so
reconnect-and-resync is early work, and there is no `onClose` guarantee when an instance dies,
which is precisely why locks are TTL-based with refresh.

Three things are settled by earlier phases and not reopened here: undo relays as an ordinary
command (Phase 15), cursors are drawn in `render/` because N moving marks fail all three
conditions of the single HTML-over-canvas exception, and a locked node refuses through Phase
14's existing `readOnlyRejection` path.

One structural question the doc answers rather than defers: `src/realtime/` matches none of
the four patterns `eslint.config.ts` uses to name the impure side, and exempting the folder
gives up the guard that design exists for. The socket and live state go in
`src/realtime/store.ts`, pointer-driven code in `src/realtime/interaction/` — both already
match, and the pure half stays fenced with no exemption.

The five gate questions were answered, and one of them reversed its own proposal. **A lock is
acquired on SELECTING, not on first mutation** — the proposal had it the other way on the
grounds that people look more than they edit, which is true and is exactly why it was wrong:
acquiring on the first keystroke means the keystroke is optimistic and may be taken back, where
selecting is already the gesture that says "this one is mine". The rest: cursors at 5Hz with
interpolation, a relayed command's position comes from Postgres rather than any clock, a viewer
joins and is told who is present but not who they are, and a dropped socket leaves the board
fully editable.

**Eleven steps, and the last five were verification finding real defects.** Each is recorded in
the milestone with what made it invisible, because that is the transferable part:

- A `resume` sent on `onopen` was **dropped by every reconnect** — `openSession` was `async`, so
  an adapter could not attach its listener until four Redis round trips had finished, and a
  socket with no listener discards the event. Returning synchronously makes it unrepresentable.
- A lock denied after an optimistic apply rolled back correctly, but **the relay had already
  gone out**: the throttle's leading edge puts a drag's first frame on the socket immediately,
  so the rollback reached this client and nobody else. Fixed by holding an edit off the socket
  until its claim is answered — and the first version of that fix reintroduced the bug one layer
  down, by clearing the claim before the callback that rolls back.
- **Every peer wrote the whole `design` column on every edit.** Autosave could not tell a local
  edit from a previewed remote one, and a spectator has nothing pending, so the save took a
  no-history path with no tip check and no log entry. N−1 redundant full-row writes per edit,
  and a row that keeps a command the log never got whenever its author's save does not land.
- **Authorisation happened once, at the upgrade**, and a socket lives thirty minutes — so a
  removed collaborator kept presence, cursors, locks and relay until it dropped. The heartbeat
  re-checks the role now. Signing out is the half that cannot be enforced: sessions are JWTs, so
  there is no server-side record to revoke, and other tabs are told over `BroadcastChannel`.
- **An outage was indistinguishable from a refusal.** The retry ladder gave up after eighteen
  seconds on the reasoning that a 401 stays a 401 — sound, except a failed handshake carries no
  status, so a deploy or a sleeping laptop detached every tab permanently. A refusal is
  established by asking over HTTP now, and nothing else ever stops trying.

**Two things the phase found that are not realtime work.** Modelling KZKT itself failed on two
missing archetypes (see "Not scheduled" below). And the renderer had no per-node z-order at all,
which surfaced as an overlap bug the moment a context menu could reorder anything —
`LayoutHint.layer` and per-node containers came out of that, with the reasoning in invariant 5.

### Phase 18 — Issues and Timeline, in a panel at the bottom

**Shipped 2026-08-19.** Full breakdown in `docs/MILESTONE-18.md`.

The findings list stops being a popover hanging off a header button and becomes an **Issues** tab in
a panel along the bottom of the board, beside **Timeline** — the editor's arrangement, and the one
the workspace is already half-way to, since `.history-timeline` owns `grid-row: 3` today.

Thirteen layouts were drawn at true size before this one was chosen. What that exercise established
is worth more than the choice: **nearly every complaint about the panel was a consequence of 384
pixels**, not of its arrangement. Wrapping titles, a clamped teaser, a subject count fighting the
title for a line, a rule id truncating the message, an explanation running off the bottom — eleven
of the thirteen were rearrangements of those constraints and two removed the constraint.

It does not reverse the decision that moved findings out of the sidebar. That argument was that the
sidebar is selection-driven while findings are a claim about the whole design; a bottom panel is
also a claim about the whole design.

Settled at scoping: grouped by subject rather than by rule or severity, using `edgeLabel` and
`nodeLabel` as they are; one line per finding with the rule id in parentheses after the claim, as
`ts(2304)` follows its message; the explanation on hovering that rule id, which is where the
900-character `explain` finally lives; the fix sharing the severity icon's slot rather than taking a
column; and nothing right-aligned, because `margin-left: auto` reads as alignment at 384px and as
abandonment at board width.

The gate's sharpest question was not about Issues at all — the timeline was visible at all times
and becomes visible only when selected. It was priced wrong: Timeline is the ARRIVAL tab, so
nothing that was visible on arrival stopped being. What changed is that it can now be hidden, by
picking the other tab or collapsing the panel, which is a thing you do rather than a thing done
to you.

The other four, answered: the tab counts findings and the groups count rows, and the discrepancy
stays visible because they answer different questions; the active tab is remembered for the
session and never written; a new finding raises the badge and moves nothing, which is where
"advisory must not nag" was easiest to violate by accident; and the explanation is a `Popover`
rather than one of the board's hover panels, so it can be pinned, tabbed to and dismissed —
which is what put the teaching within reach of a keyboard at all.

### Phase 19 — the file format, which is public API

**Built 2026-08-19/20, at the gate.** Full breakdown in `docs/MILESTONE-19.md`; the format
itself is `docs/FORMAT.md`, which outlives the milestone and is the thing to read before
changing what a file says.

A design becomes three files in a directory — `design.yaml`, `layout.yaml`, `workload.yaml` —
with id-bearing arrays written as **maps keyed by id**, which is the one decision that lets
plain `git merge` be mostly-correct with no custom driver. It is only safe because of two
things decided for other reasons: sparse params (invariant 3) make two branches touching one
node produce disjoint diffs, and ids are UUIDs so two branches adding a node cannot collide.
Invariants 4 and 5 become file separation, which is the strongest form either has had — you
can delete a file and watch the design still simulate.

`Design` lost its `id`, the one amendment to the type. It was already dead: every route, link,
history entry and permission check keys on the Postgres row id. Keeping it would have promoted
a dead field to load-bearing and brought a failure mode with it — copy a design directory and
two documents claim to be one design.

Three things the work decided that the scoping had not. **Emission is pinned harder than
"stable"**, because stable has to mean two libraries agree: `yaml` writes the string `yes`
unquoted, which a YAML 1.1 reader — most of them outside JavaScript — reads as `true`. **Key
order is code-unit, not `localeCompare`**, which is locale-sensitive and so cannot be a file
rule. And **the secret-key check needed two tiers**: a substring match on `key` refuses
`keySkew`, a real param on a shipped component, and a refusal blocks a save.

Six decisions the spec took beyond the milestone are listed in `docs/FORMAT.md` §12. Two
questions are open at the gate — a profile's segment override that names nothing, and where
`discover.ts` belongs, since `src/design/**` is fenced against `node:*` and cannot walk a
directory at all.

### Phase 20 — multiplayer comes out

**Shipped 2026-08-20.** Full breakdown in `docs/MILESTONE-20.md`.

Presence, live cursors, one editor per node, the WebSocket route, the local realtime server
and Redis — all deleted. Thirteen files and roughly 3,150 lines of source, nine test files and
~2,838 lines of tests, four packages, one Docker service. After it, KZKT has **one concurrency
model**, and `pnpm dev:up` starts Postgres alone.

It could have gone first in the arc; it depends on nothing. It goes before the package move
because that diff has to read as "files moved, behaviour identical", and deleting a context
first takes 2,000 lines out of what the move carries.

**The one product decision turned out to be already taken.** The scoping pass called the
header gap "the one visual decision this slice actually has to take" — what fills the roster's
slot. `presence-roster.tsx` returns `null` when you are alone, with a comment saying why, so
the solo layout is the shipped layout and nothing replaces it.

Three claims from the scoping pass did not survive contact. The identity assertion in
`selection-locks.test.ts` was said to outlive the locks; it is about `withoutHeldNodes`
returning its input unchanged, and `selectNodes` is a plain constructor with no such property,
so the file went whole. `CLAUDE.md` was said to carry four false paragraphs; it carries two —
the Layout tree never listed `realtime/`. And `TEXT_SIZE.cursorChip` was in nobody's list, but
its only consumer was the deleted cursor layer.

**The lock surface is still there** — `locks`, `selfConnectionId`, `rollbackDenied`,
`withoutHeldNodes`, the held-node tint — inert, compiling and permanently empty. That is
Phase 21, deliberately: this phase deletes a feature, and that one is surgery on the two
hottest stores in the app, where a regression in undo must not be attributable to either.

### Phase 21 — the document forgets the room

**Shipped 2026-08-20.** Full breakdown in `docs/MILESTONE-21.md`.

The surface Phase 20 left inert: `locks` nothing populated, a `pendingRemote` queue nothing
enqueued to, a held-node tint drawn from a permanently empty map. Roughly 1,400 lines out of
the two stores, the reconciler, the renderer and the palette, and 47 tests with them.

It is the defect `CLAUDE.md` already names. The pitched camera's `pitch` and `yaw` were
deleted rather than pinned because "a field nobody can change is state that misleads"; every
field here had become exactly that.

**`rejection` lost its discriminant, not just its second arm.** Its own comment argued for
the union shape on the grounds that one arm names a holder and the other has nobody to name
— reasoning entirely about having two arms. With one, `reason: "read-only"` is a check no
reader can fail, so it collapsed to `{ occurrence: number } | null`.

The palette's own claim got exercised. `Tone` lost five members, and because
`TEXT_TONE`/`BACKGROUND_TONE`/`BORDER_TONE`/`RING_TONE` are plain `Record<Tone, string>`, the
compiler named all twenty entries rather than a grep finding nineteen.

Two things the scoping pass had wrong. `headerBandBounds` was listed as surviving because it
was "used elsewhere"; its only consumer was the held branch. And the gating was described as
living in `selectNodes`, but `click-target.ts` threaded `heldByOthers` through three
functions of its own — a group refusing to drag when one member was held, a multi-selection
filtering the held out of its move.

`rebasedPatch` is untouched, with its caller and its tests, for the third phase running.

### Phase 22 — the engine moves into a package of its own

**Shipped 2026-08-20.** Full breakdown in `docs/MILESTONE-22.md`.

`simulation`, `registry`, `scenario`, `design` and the registry corpus relocate to
`packages/kzkt/`, which carries Apache-2.0 while the root carries AGPL-3.0. After this,
"which licence covers this file" is answered by which directory it is in — no manifest, no
build step to consult. 560 imports across 184 files, and the test counts are identical
either side: 1312, 194, 74.

**The scoping's boundary was wrong, and the mistake is worth keeping.** It said `shared/lib`
and `shared/utils` move, resting on the ESLint fence — those folders are pure, and the fence
has enforced that for three phases. **The fence proves purity, and purity is not the
question.** Of seven modules, exactly one has a consumer inside a moving context:
`primitives.ts`. `cn.ts` is `clsx` for React class names; `result.ts` is the Server Action
shape; `colours`, `format`, `initials` and `component-icons` are read only by the frame. An
engine has no class names.

**`storage/` could not move, and the milestone already said so in its own step 1.** Those
folders import `@prisma/client` and the app's Prisma singleton, and step 1's acceptance is
that an app import inside the package fails the build. The two halves of the scoping
contradicted each other; the acceptance criterion is the half that was right. They are
`src/storage/design/` and `src/storage/scenario/` now.

Three questions were filed for the gate and all three were inputs to step 0 — the failure
`docs/MILESTONE-19.md`'s postscript named, made again. Answered in the milestone.

The fence moved with the code and was checked the same day by a deliberate violation, per
the standing convention. Two repo-wide rules had to learn the new shape: vitest's `node`
project was collecting `zod`'s own test suite out of `packages/kzkt/node_modules`, and the
comment-path rule found twelve comments pointing at moved files — which is exactly what it
is for.

### Phase 23 — `kzkt check`, and the engine goes out into the world

**Built 2026-08-20, short of the publish.** Full breakdown in `docs/MILESTONE-23.md`.

The wedge. `kzkt check` discovers designs in a repository, solves them and reports what the
rules say — with no account, no credentials and no network. Three commands (`check`, `fmt`,
`version`), three reporters (human, SARIF, GitHub annotations), a config file, and 62 tests.
This repository now gates its own pull requests on a design committed in it.

**The one assertion worth naming is the one that would have been wrong.** The acceptance
said the published artefact pulls in no `zustand` — and zustand IS a declared dependency,
since `design/store.ts` moved with its context in Phase 22. A manifest check would have
failed and been right to fail by its own terms and wrong about the thing that matters. What
matters is that the COMMAND never reaches it, which only a walk from the `bin` can say. The
test walks it, and asserts the converse too, so it is measuring something.

**Findings got their own version**, which `registry/loader.ts` predicted years of comments
ago: `REGISTRY_VERSION` hashes components only, deliberately, so a rule edit does not
invalidate every cached solve. Findings are now API — `kzkt check` fails somebody's build on
them — and the first question a red pipeline raises is whether the design got worse or the
rules got stricter. `RULES_VERSION` answers it, and every report carries all three.

**Phase 19's gate question about `discover.ts` is answered**: it lands here, as the pure
half, because this is the first phase that walks a tree. The rule is ours — which paths are
designs, what sits beside each — and the walking is the caller's, since a forge adapter reads
over HTTP and the context is fenced against `node:*` anyway. That fence, chosen so the
registry could be bundled rather than served, turns out to be this phase's layering: **the
engine cannot read a file**, so the split between it and its command line is structural.

The maximal fixture changed to make this possible. It was parseable and not VALID — it named
ports no component declares — so `findIntegrityProblems` refused the one file that states
every field. A fixture the tool rejects is a fixture half the suites cannot use.

What is not done is `npm publish`: it needs an account this repository does not have, and it
is the one step nobody should take on somebody's behalf. The artefact exists — plain `node`
running the bundle from a directory with no KZKT checkout reports a real finding and exits 1.

### Phase 29 — the forge identity

**Shipped 2026-08-20.** Full breakdown in `docs/MILESTONE-29.md`. It settles the two
questions the scoping pass left open, and one of them dissolves the other exactly as that
note predicted.

**Which credential: a GitHub App, and two tokens split by what they act AS.** A
user-to-server token for anything acting as the USER — designs, commits, PRs — because a
commit has to say the user wrote it, which is Phase 16's authored history translated rather
than dropped, and an installation token authors as a bot. An installation token for what the
App does alone: Checks, webhooks, neither of which has a consumer yet.

An App rather than the OAuth App we had, and the deciding argument is the permission prompt:
an OAuth App writing to a private repository needs `repo`, which grants **every** repository
the user can reach. An App is installed per repository and the user chooses.

**What backs the KV layer: nothing, because nothing needs it.** The reason the arc gave was
"App refresh tokens", and the token rides the encrypted JWT instead — already
`strategy: "jwt"`, already server-only (this app has no `SessionProvider` and no
`useSession` anywhere), already durable across deploys. The other two reasons are real and
belong to later phases. **Phase 29 was M and is S.**

**Both gate questions were answered the same day**, and they turned on one checked fact:
GitHub lists `POST /user/repos` as `administration` · write · **UAT only**. So an App can
create the draft repository — as the user, which vindicates the token split — and the
permission it costs reads as "can create and delete your repositories", the alarming prompt
an App was chosen to avoid. **KZKT never creates a repository**; the user picks or makes one,
and the App asks for `contents: write` alone. Shape A is amended in `docs/GIT-NATIVE.md`.

That made zero repository grants the NORMAL first state rather than an edge case, so the
empty state is the onboarding screen. And it surfaced the risk upstream of both: sign in →
install → choose repositories → New design → canvas puts a permissions dance in front of the
thing that makes the product good. **A signed-in user now reaches the canvas immediately**,
on a design that lives in the browser session until "Save to a repository" gives it a home —
which needs no invariant-12 change, because that invariant's own test asks whether the tool
works across a reload with no account and both halves fail here. It is not the local-only
mode Phase 9 killed, and the milestone says why at length, because from a distance they look
alike.

The refresh rules live in `git-provider-identity.ts` rather than in the `jwt` callback, because
`tests/stubs/auth.ts` replaces `@/shared/infra/auth` wholesale — anything with a decision in
it written there is untestable by construction.

A mutation survived and was worth chasing: removing the absent-expiry guard from `isStale`
left every test passing, because `undefined - 60000` is `NaN` and `NaN <= now` is false. The
behaviour was right by accident. `isStale` is three refusals now rather than one expression
that happened to work, and the test says plainly that it pins the behaviour and cannot pin
the guard.

### Phase 27 — sharing retires, and a design is one person's

**Closed 2026-08-26.** Full breakdown in `docs/MILESTONE-27.md`. ~1,800 lines out across 14
files, one Prisma model, two enums, two columns. Phase 14 made a design a shared document; this takes it back, so the
phase that moves designs into git has one owner to move rather than a many-to-many grant to
translate.

**A strict narrowing — nothing new was built.** Every mutation goes back to owner-only, which is
what shipped before Phase 14.

**It runs before Phase 35, not after.** `docs/scoping/scope-demolition-2.md` argued in
2026-08-19 that sharing should retire before repo-connect, "because running it after would mean
building forge-permission plumbing for a surface that is being deleted." Repo-connect shipped,
so the sentence now points at 35: roughly a third of the reads Phase 35 has to translate into
git are about sharing, and the answer for every one of them is _gone_.

**The access change itself is one line.** `getDesign` widens its `where` to include
collaborators and public visibility; narrowing it to the owner IS the security change, and the
rest of the phase removes the surface that made it worth having. `listDesigns` was already
owner-only, so a shared design never appeared in anybody else's list — reaching one always
meant holding the URL.

**`withAuthors` goes with it, and that is not a reversal of Phase 16's disclosure decision.**
It was scoped as a bet on Phase 38 reviving a non-owner reader, and there is no bet: `history.ts`
is deleted whole at Phase 35, so the parameter lives one phase either way, and Phase 38's reader
would be reading a git history through a pull request rather than calling `listHistory`. The
rule is not being reversed — its subject is being removed, and a design after this phase has
exactly one reader, who is the person who edited it.

Also the last of Phase 36's three outstanding prerequisites, and the last consumer of Resend,
which the magic link's retirement at Phase 25 left behind.

### Phase 34 — out of Postgres

**Built 2026-08-26. Closed 2026-08-30, because its subject went at Phase 36** — Postgres, the
three databases, the migration step and the four Prisma packages, and with them the thing this
script read from. A deadline that has passed is not an open item. Full breakdown in
`docs/MILESTONE-34.md`. The
designs in the table become designs in git repositories, with their history intact. All four
replay exactly. One is worth a remote — `KZKT realtime path` — and it is held on disk rather
than pushed, because a migrated design should be READ on the board before its history goes
somewhere permanent, and the surface that shows a history is Phase 37. Nothing is deleted by
waiting: the rows are still there and the script is deterministic.

**It is a script, not a feature**, and the constraint that decided it is the plainest kind:
there is one user, and building a product surface for an audience of one is building the wrong
thing. `scripts/migrate-traffic-segments.ts` is the precedent.

**Smaller than the arc's L.** The table said "migration, and retarget-on-push", and Phase 33's
publish IS retarget-on-push — so half of it already shipped.

**Real git, on a real disk.** A Node script cannot write to IndexedDB, which rules out a
browser repository and then turns out to reveal that the browser was never the right
destination: `git init`, write, commit, and `git push` sends it wherever. Strictly better than a
copy that is durable in one profile and needs publishing to become durable at all.

**146 history entries become 146 commits.** The labels are already human sentences, because
Phase 15 made every mutation a `Command` with a hand-authored one and Phase 16 persisted them;
discarding that at the moment it finally becomes a git history would throw away the thing that
makes this better than an export. `created_at` becomes the commit date, and an undo becomes a
commit that says it undid something, because that is what happened.

**Nothing is stamped into the file, because git already has the field.** `docs/FORMAT.md` §5.2
reserves `meta.writtenBy` for a schema migration and these designs never changed format, so the
provenance goes where it is a fact about — the commits. The author is the person who made the
edit; the committer is the script, which is what `git am` and `git rebase` use the split for.

It reads and never deletes. Phase 35 drops the tables, after somebody has looked at the
repositories and agreed they are right — and takes both migration scripts with them, since one
that reads a table that does not exist is a file that reads as usable and is not.

**Which makes one thing a prerequisite of Phase 35 rather than of Phase 37: the kept design has
to be pushed and opened on the board first.** Step 2's acceptance names the Commits tab, Phase
37 waits for Phase 35, and Phase 35 is the deletion — read literally that checks the destination
after removing the source. It resolves because the acceptance is two claims: whether the design
on the board is the design that was in the table is answerable today, and only whether its
history is legible needs a new surface. `git log` answers the second meanwhile.

### Phase 35 — designs leave the table

**Closed 2026-08-26.** Full breakdown in `docs/MILESTONE-35.md`. Every design lives in a git
repository; the `designs` and `design_history` tables are gone, and with them the last storage
model that is not git. About 4,900 lines out across four steps.

**Roughly 3,000 lines, two tables, seven Server Actions, three routes.** Phase 27 already shrank
it — sharing was about a third of the reads this phase has to answer for, and every answer was
_gone_.

**New designs land in a scratch repository**, which Phase 33 already built. **New design** and
**Import** retarget to `createScratchDesign` and stop being `/designs/<uuid>` routes. Asking for
a repository up front was the alternative and was declined: it puts a provider round trip in
front of the first node.

**A scenario attempt becomes IndexedDB, and stops pretending to be a design.** It is a `Design`
row today so a reload keeps your work; that durability stays, and the commits, branches, remote
and workspace row it never needed do not. `designs.ts` already calls a continuity row "scratch
state for a scenario" and the storage should agree with that rather than contradict it.
Invariant 12 permits it on its own test — `proxy.ts` gates the route, so nobody reaches it
without an account.

**A gap is accepted: between this phase and Phase 37 no design has a history panel.**
`design_history` is Phase 16's persisted log and dies with the table it is; `history-panel.tsx`
and `history-timeline.tsx` are 750 lines about reading it and go too, because Phase 37 already
decided the Timeline retires and Commits becomes the history. Nothing is lost — the commits are
real, and `git log` reads them.

**Entry gate passed.** `docs/MILESTONE-34.md` made the migration's own check a prerequisite of
this phase rather than of 37, and `KZKT realtime path` is on its provider repository with its 52
commits, opened and read on the board.

### Phase 36 — Postgres goes, and the container with it

**Closed 2026-08-26.** Full breakdown in `docs/MILESTONE-36.md`. The last database left:
identity is the Git provider account, sessions stay JWT, and `pnpm dev:up` no longer exists.
Setup is `pnpm install && pnpm dev`, with no service to start first.

**Invariant 12 reached v3 here**, which is what made this the end of something rather than one
more deletion. `docs/GIT-NATIVE.md` had reserved the text for "when the demolition phases ship,
not before", and this was the last of them: _no Design data on a KZKT server._

**The trap is live, and the warning on record was about the wrong thing.** The old note says
dropping the adapter makes every design invisible because `designs.user_id` is the Prisma uuid;
Phase 35 deleted that table. What replaced it is that `kzkt-workspace-<uuid>` and
`kzkt-attempts-<uuid>` are keyed on the same value, so the adapter's removal would make **every
workspace unreachable** — and a workspace holds designs with no remote by definition. The old
trap had a script as its remedy; **a Node script cannot write to IndexedDB**, which is why the
fix is Step 0 rather than an afterthought.

**The fix was to re-key first.** `token.sub` becomes the Git provider account id on its own once
the adapter goes, and that id was readable from `accounts.provider_account_id` while the adapter
still wrote it. Re-keying while Postgres was alive turned the removal into a no-op for storage.
Existing stores were copied across once, in the browser, rather than abandoned — the Phase 35
precedent did not apply, because those rows were judged one at a time and the keeper was pushed
first, where a workspace holds designs that by definition have nowhere else to be.

**And then the copier deleted itself, which was not in the scope.** It fired on a session field
`auth.ts` set only when `user.id` and `providerAccountId` differed — true exactly while the
adapter was minting uuids. With no adapter both are `profile.id.toString()`, so the window closed
with Step 2 and the gate question "when is it deleted" had a commit for an answer rather than a
date. Kept, it would have read as live migration and been a no-op forever.

**Redis went with the container** — no consumer in `src/` since Phase 20, and the scope's claim
that `compose.yaml` declared it was wrong: it was a CI service container and an orphan on one
machine, read off `docker compose ps` rather than the file.

### Phase 37 — the git surfaces, and the one that is missing

**Both steps closed 2026-08-26; the deferred half shipped at Phase 38.5 four days later**, at
the trigger this phase set for itself. Full breakdown in `docs/MILESTONE-37.md`.
A repository-backed design has a Commits tab — message, author, when, short oid, and selecting
one says what it changed and what that did to the numbers. And a design that is not on the branch
HEAD is on says so, and offers the branches that hold it, instead of reporting a storage failure
for a file that was read and was not there.

**Two steps, and the rest deferred rather than dropped.** The Commits tab a repository-backed
design has never had, and the defect that reports "could not write to this browser's storage"
when a file was read and was not there. The popover redesign, the doors and the surfaces pass are
scoped and waiting, each with what would bring it back written beside it — because a size-L UX
pass straight after two demolition phases is redesign by momentum, and because half of it touches
surfaces `docs/BROWSER-GIT.md` leaves open. The Commits tab does not: it reads a list of
`{ oid, message, author, timestamp }`, which survives either answer, and it is itself the
experiment that record asks for.

**It runs after the migration rather than before it**, decided at the gate once scoping showed
that a quarter of the phase existed only because a design has two possible homes — and Phase 35
removes one. After it there is one kind of design, one door and one history, and the reconciling
is not work anybody has to do. The cost is accepted: the git UX stays as it is through two
size-L phases. It works and is merely undesigned, which is cheaper to carry than a surface built
around a home that is being deleted.

**Wider than the arc scoped it**, and the widening is the decision: `docs/GIT-NATIVE.md` has this as "the panel reads git",
size M, and that is still its core and now about a quarter of it. The rest is that the git
surfaces work and none of them was ever designed — they arrived one phase at a time, each
appending to whatever was there.

**One thing is missing rather than untidy.** A repository-backed design has no history panel at
all: `/designs/[id]` passes `history` and the repository route does not, so you can commit,
push, branch and revert and never see any of it. `commits` has existed since Phase 32 with
nothing reading it.

The rest is a pass: a commit popover that is six controls in a column with a paragraph each and
the app's only raw `<select>` in it; three doors to "my designs" that require knowing which
question you are asking before you can ask it; a workspace surface that states "No remote"
loudly on a page with no control that resolves it.

**Scoped in a gate interview, and the answers make one shape rather than seven fixes: the
bottom panel is where git is read and written, and the status bar is an indicator.** Committing
moves to a Changes tab beside Issues and Commits; the status bar keeps its marks and loses its
controls. **The Timeline goes** — git already names exactly two states, committed and not, and a
session log is a third account of the same thing, which `docs/MILESTONE-32.md` refused by name.
Undo is untouched; what goes is a view of it. `/designs` becomes the one door and `/workspace`
redirects to it. A commit's diff is structural AND solved, which reinstates what Phase 19
deleted — that went because nothing wrote it, and something writes it now.

The persisted `design_history` stays, and goes at Phase 35 with the table it reads: it is not a
git surface, and deleting it now would take the only history the only designs that have one
have.

### Phase 38 — one address for a design

**Closed 2026-08-26.** Full breakdown in `docs/MILESTONE-38.md`. Every design moved under
`/designs`, the word "workspace" left the URLs, and a design's address stopped being a query
string.

**Three route families answered one question and none of them said so.** `/workspace/<id>?design=`
is named after the mechanism rather than the thing, and collides with `canvas/workspace.tsx`,
which is the board frame. `/repositories/design/github/github.com/<path>?design=` spells `design`
twice and writes one fact as two segments. Both put the design's identity in a query while the
repository's is in the path.

**A design in a repository is addressed the way GitLab addresses one** —
`/designs/github.com/Dovalization/test-kzkt-repo/-/systems/checkout`. The separator is not a
preference: Next requires a catch-all to be a route's last segment, and a project path and a
design name both nest, so two variable-length paths cannot both be route segments. That is the
same constraint that put `?design=` there at Phase 30. `/-/` is the convention this audience has
already read.

**`repositories/` went too, decided mid-build, and the property that decided it is worth naming:
every prefix of a design's URL is a page.** Drop the design and you have the repository, drop the
project path and you have the server, drop the server and you have what this browser holds. A
`repositories/` segment sat in the middle of that chain and broke it — `/designs/repositories/github.com`
was not a page and never could be. The cross-host repository browser went with it and is not
missed: it fanned out a provider call per connection before rendering, where `/designs` now names
the servers off the JWT and asks nobody anything.

**The provider comes off the host**, so the route is the repository's own URL minus the scheme —
which `repositoryUrl` already computes. The cost: a host with no connection 404s rather than
being parseable from the URL alone.

**Not a merge of the two lists.** `/designs` shows what this browser holds and, separately, which
servers you can reach; a server's repositories are one click away at `/designs/<host>`.
`docs/MILESTONE-30.md`'s reason for not merging the DESIGN lists — a merged one needs an index
cache and the webhooks to invalidate it — is untouched.

**Reopened 2026-08-27: the branch joins the address.** The milestone shipped an address that
named the repository and the file and not the VERSION — in a tool whose claim is that a design is
a file in a git repository, that is the third of its identity git exists to provide, and the
consequence was concrete: two people opening one link saw different designs, because the answer
came from whatever the working copy's HEAD happened to be.

`?branch=scale-up`, and **omitting it is `main`** — one view, one address, so `?branch=main` is
never written. The cost is that HEAD stops being the authority, and `ensureOnBranch` is what pays
it: it answers with WHY rather than a boolean, because a branch that is not there should fall
back to the default with a toast, while **uncommitted work should refuse the address outright** —
a checkout rewrites the files, and no query string is worth discarding work for. A bad branch
falls back rather than 404ing on both routes, because a link outliving the branch it named is
ordinary and "page could not be found" sends somebody looking for a page rather than for a
branch.

**The last branch is remembered, and it rides on the LINKS into a design** rather than on how a
bare address is read — consulting it at the destination would mean one URL opening different
designs for two people and telling both it was the default. A branch name is a pointer, not
Design data, so invariant 12 is untouched: it could not let anybody use the tool across a reload
with no account.

### Phase 40 — propose from the canvas, and the gate says what changed

**Scoped 2026-08-28. Not built.** Full breakdown in `docs/MILESTONE-40.md`. The spine's next
after 39 — `docs/GIT-NATIVE.md` calls it 38, and that number was spent on the address phase, so
the arc's 40–43 are labels rather than positions now.

**Scoped with a concern on the record.** `docs/DESIGN.md` §"The funnel is visual, and the gate is
the moat" decided five days ago where effort goes when the two compete, and this is gate work
while all three of the consequences that entry calls "none of them captured yet" are wedge work.
It is scoped anyway because the version that genuinely competes — an App authoring check runs and
receiving webhooks — is the version this declines.

**Three findings shaped it, and two of them shrink it.** `port.ts` already names
`openPullRequest` as this phase and `createCheckRun`/`verifyWebhook`/`parseEvent` as a different
one, so "the PR answers back" is two phases wearing one title. A webhook receiver needs somewhere
to remember delivery ids, which puts back the backing service Phase 36 removed and `CLAUDE.md`
now makes a claim of. And **proposing can cost no permission at all**: a prefilled
`compare/base...head?expand=1` opens the provider's own PR form, which is the move `starter.ts`
already made for repository creation, against an API route that would need `pull_requests: write`
declared on the App and re-approved by every existing installation.

**The half worth building is not about the provider.** `kzkt check --against <ref>` solves both
sides and reports `compareSolves` — the one thing on a pull request that needs a solver to
produce, delivered by a flag on a CLI rather than by a GitHub App, which is Phase 23's argument
applied again. It emits a comment body and the workflow posts it with the token CI already has,
so it stays out of the network and works identically under GitLab CI. Provable on this repository
first: `design.yml` already gates `kzkt/checkout.design.yaml`.

**Whether a PR's state comes back onto the board is left open and recommended against**, because
it is the permission, and the person is one click from the provider's own page — which updates
without a poll and is not a third account of the same subject.

### Phase 39.5 — git is real

**Closed 2026-08-27.** Full breakdown in `docs/MILESTONE-39.5.md`; the evidence is
`docs/REAL-GIT.md`. Net −1658 lines, and `GitProviderPort` is down from eight methods to one:
`listRepositories`, because which repositories an installation grants is the only thing here
that git cannot answer. The working copy becomes a clone, commits are sent as commits, and the sha
means the same thing on both sides.

**Replaces a narrower 39.5 scoped the same morning** — "a branch on the server is a branch you can
open" — which hand-built what a fetch gives away. Not superseded because it was wrong, but because
the spike that afternoon made its whole subject a consequence.

**The argument is that it is net-subtractive.** It adds no capability; it removes the reasons
several subsystems exist. `replayCommits`, `push-binding.ts`, `readUnpushed`, `forkPoint`,
`markPushed`/`markCommitPushed`/`readRemoteSha`, `inheritRemoteTracking`, `openWorkingCopy`'s
seeding and the `Snapshot of` root — **996 lines across four files**, plus parts of two more —
exist because commits cannot be sent as commits or because the sha is a fiction. What replaces
them is `clone`, `fetch` and `push`.

**And the port shrinks to what it always claimed to be.** Seven of its eight methods are git
operations; only `listRepositories` is not, because which repositories an installation grants is
not a git concept. Since GitLab speaks the same wire protocol, this deletes adapter surface rather
than doubling it — which is the finding that argued hardest and was on nobody's list.

**Both of its open questions were decided the same day.** Repository BROWSING clones too, which
is what makes `listRepositories` the port's only survivor: measured, a clone is 853 ms and 36 KB
and the design files are simply there, so a listing needs no separate call — and browsing then
opening is the common path, which makes the open cost zero requests instead of two. A curiosity
fell out of measuring it: the shallow clone was SLOWER than the full one, because at this size
round trips dominate bytes, so there is probably no reason to fetch shallowly at all.

And uncommitted work at migration goes to **Phase 39's conflict dialog**, because it is literally
the situation that shipped for — two designs, no common ancestor, take/keep/replay. The migration
needs no new surface. What it does need is different words: "`main` moved under your work" is not
what happened, since the branch did not move, the substrate did.

**Three risks, kept sharp rather than dismissed.** It is a rewrite of tested code on a substrate
that ships. Rate limits become invisible — smart-HTTP carries no `X-RateLimit-*`, so the app can
no longer watch a budget approach zero, which is why the proxy's throttle is a guard rather than a
nicety. And the migration touches every existing working copy: a synthetic history shares no
commit with the remote, so there is nothing to merge — it must be detected, re-cloned, and said
out loud, protecting whatever was uncommitted at that moment.

### Phase 39 — a conflict is two designs you can run

**Built 2026-08-27, reopened 2026-08-28, rebuilt, and closed 2026-08-30** — all four steps of
the reopened section are in the tree: `findMergeBase`, `toChangeset`, replay from the base, and
`isDisjoint` for the second provable sentence. The constraint below — "there is no merge
base and there cannot be" — was falsified by Phase 39.5, which is the phase that came after it: the
working copy clones instead of snapshotting and the push sends a packfile instead of replaying, so
the two histories share commits and `findMergeBase` returns one. `docs/MILESTONE-39.md`'s last
section has the four steps and what a real divergence changed about them, and the headline is not a
new answer. **It is that replay stops depending
on the tab** — `replayOntoTheirs` replays the SESSION's command log, a reload empties it, and
meeting a conflict almost always means a reload, so the third answer is usually not on offer. A
changeset derived from the base comes out of the repository rather than out of memory. Second, it
converts the heuristic this phase rejected into a computation: whether two changesets touch
disjoint elements is a set intersection over ids, not a resemblance. **The half that survives
falsification is the half that never depended on it** — this is still not a git merge, because a
design file has no reader who could resolve a conflict marker, and markers would stop it parsing
at all.

**Verified on a real repository, and the walkthrough changed two labels.** An edit, a local commit,
a rejected push, a RELOAD and a sync — the case where the third answer used to disappear — replayed
onto the remote's version and pushed a commit holding both sides' work. A replayed edit's label
reaches the commit-message draft, so `toChangeset` takes a namer rather than printing a uuid at
somebody; and the dialog's node line is a clause per non-zero count instead of "0 nodes behave
differently, 1 are only in theirs". A working copy whose file will not parse is still a dead end —
the parse happens before the binding that could fetch a good version mounts — which is not new and
is written down where it was found.

**Built 2026-08-27.** Full breakdown in `docs/MILESTONE-39.md`, which has what the build changed —
one guard, `hasReplayable()`, because replaying an empty history onto theirs IS take-theirs and
would have said `0 replayed, 0 dropped` while discarding a version somebody chose to keep. The
spine's next after 38, and reachable now for a reason 38.5 created: a sync button is a thing somebody presses, so the
refusal behind it is a thing somebody meets. Today that refusal is one sentence and no exit — it
does not say what differs, whether the difference matters, or offer anything but giving up on
agreeing.

**The constraint was proved before the scope.** There is no merge base and there cannot be: the
working copy's history is snapshots, a push REPLAYS commits through the provider API and mints new
shas, so the two histories share no commit by construction. **So this is not a git merge and must
not present itself as one** — no three-way, no markers, no `ours`/`theirs`, all of which name an
ancestor that does not exist. Two complete designs instead, which is a comparison this app is
unusually well equipped to make.

**Four of the five pieces are already in the tree**, which is the argument for the shape rather
than a coincidence: `readRemoteDesign` for their bytes, `diffDesigns` for what differs,
`compareSolves` for what the difference DOES, and `store.rebase` — which already replays this
client's edits onto a newer document and reports what dropped, has exactly one caller, and was
built for a problem that no longer exists in that form.

**Three decisions taken the same day, with the code in front of us.** The comparison is a DIALOG,
because `fix-preview.tsx` already solves two designs and renders `compareSolves` as readings with
the action in the footer — and both designs are runnable without a second board, since `solve()`
is pure and cheap, so the figures ARE the run. Two boards is technically open (both stores are
per-instance factories) and costs two WebGL contexts to halve the width of a 192×120 node face; a
third bottom-panel tab is what 38.5 spent a phase learning not to build.

**The tool speaks only when the computation settles it**: one sentence, on the condition that
`rebase` drops nothing AND `compareSolves` finds no behavioural difference. Every other case gets
the figures and no advice. The rejected version ranks all three every time using which edits
"look" independent — a heuristic dressed as an answer, on a decision that can lose work. **A claim
derived from a computation is defensible; one derived from a resemblance is not**, and the
difference is invisible in the UI, which is why the line is drawn in the code. It costs the cases
where the tool knows something useful and stays quiet; the trade is that when it speaks it is
right.

And **"keep mine" pushes**, because the point of keeping is that the work survives somewhere — a
local-only branch survives in one browser, which 38.5 made the panel say out loud.

**A second round settled the three that replaced them, and one was a finding rather than a
choice.** "Take theirs" destroys less than it sounds: `fastForward` commits on top of HEAD, so
unpushed COMMITS survive as ancestors and `markPushed` stops them being replayed — what is lost is
UNCOMMITTED work. So it is refused while the tree is dirty rather than confirmed, which is the rule
branch-switching already follows, in the same words. Removing the loss beats confirming it, and it
avoids a dialog inside a dialog.

"Keep mine" names the branch from the branch — `main` → `main-local` — because in a conflict the
work is already committed, so the commit-subject rule the Branch button uses has nothing to derive
from and yields `work`. And the dialog opens **only** on divergence: all three of its actions
assume something to reconcile, so a deliberate "compare with remote" would be a mode where every
one of them is greyed. That is a different, read-only feature, scopeable when there is evidence
rather than a guess.

### Phase 40 — propose from the canvas, and the gate says what changed

**Built and closed 2026-08-30.** Full breakdown in `docs/MILESTONE-40.md`. Steps 1 and 2 shipped;
Step 3 declined at scoping and still declined. The Defend-versus-Discover concern it was scoped
under cleared when Phase 44 closed all three of `docs/DESIGN.md` §2's consequences.

**`kzkt diff <base> [paths…]` is its own command**, and CI decided that rather than taste: a fork
PR gets a read-only token, so the step that POSTS a comment must be skippable while the step that
GATES must not be — and one command cannot be half-skipped. The base is a DIRECTORY, so
`git worktree add` is the caller's one line and `child_process` stays out of a package fenced
against `node:*`. `solveSource` is extracted from `checkDesign` so there is one parse-and-solve.

**Three outcomes, because two had become wrong.** `layout`/`routes` sit outside the canonical
form, `label` sits inside it and outside the solver, and everything else moves both — so the
command carries the design comparison and the solve comparison rather than deriving one from the
other. `p99 +0.00ms` on a rename is noise; "nothing changed" on an edited file contradicts the
diff above it.

**Proposing costs no permission**, the call `starter.ts` already made: `pull_requests: write` is
granted at INSTALLATION, so adding it re-consents every existing install. A prefilled compare URL
works on self-hosted and hands over the provider's own review UI; what it costs is the PR's
identity, which Step 3 declines to pay for.

**Step 1's four fixes came from using it, not from testing it**, and all 1748 tests passed through
every one. The prefilled title was generic by construction — `draftCommitMessage` describes
uncommitted work and the button requires everything pushed — and passing it OVERRODE a correct
prefill the providers already build from the commits. The control could not be found by the person
it was built for, so the offer moved to the moment a push makes it true. "Propose" lost to the
provider's own noun, because a GitLab user was being offered a pull request. And the offer was
bound to sync when `commit()` is what pushes, which is why `commit`/`push` now return whether the
work reached the remote — `sync()`'s shape, for `sync()`'s reason. **A unit test checks that a
value is passed through faithfully; it never asks whether the value is worth passing.**

**And it found that this repository's own gate had never passed** — 27 failures in 30 runs.
`pnpm` writes its banner to stdout, so the SARIF redirect captured it; the upload then sat
BETWEEN two gates and skipped them when it failed, which is why 30 red runs said nothing; and
code scanning cannot be enabled on a private personal repo, so it is `continue-on-error` until
this goes public.

### Phase 43 — the provider port grows its second adapter

**Built and closed 2026-08-31.** Full breakdown in `docs/MILESTONE-43.md`. GitLab repositories
list. **The arc sized this `L` and it came in `S`**, because the thing it was large for stopped
existing two phases earlier: `docs/GIT-NATIVE.md`'s spine table was written when
`GitProviderPort` had eight methods, and Phase 39.5 deleted seven of them. Nobody re-sized the
table — the same shape as the stale statuses swept a day before it, an estimate describing a
codebase that no longer exists, sitting where somebody would plan from it.

**Three decisions, and the first is where GitLab and GitHub genuinely differ.**
`min_access_level=30` rather than `membership=true` alone: GitHub lists what the INSTALLATION
grants, and GitLab has no such object, so the equivalent question is "which projects does this
person hold at least Developer on". Membership alone lists Reporter and Guest projects — rows
that appear and then fail on the first push. A nullable `default_branch`, where GitHub's never
is, resolved to `main`. And a second client file rather than a shared one, at the rule of three.

**It found a live defect one layer up.** `isReadable` meant two things — "no adapter for this
provider" and "this credential expired" — because both arrive as an absent port. So a GitHub
user whose token had died was told _"Reading GitHub repositories is not built yet. The
connection is fine — nothing here can use it."_ Both halves wrong, remedy nothing. Giving GitLab
an adapter is what made it visible, and the flag is gone.

**And `SERVER_ONLY_MODULES` had lost half its coverage** — four of its eight entries named files
that do not exist, while two files carrying the marker were unlisted. That is `CLAUDE.md`'s own
"a glob that matches nothing enforces nothing, silently", inside the checker that exists to catch
it. `BD003` is the guard against a repeat.

**Not verified against a live GitLab account.** The shapes are read from the documented v4 API
and parsed narrowly, so a changed field fails naming itself. `docs/MILESTONE-40.md`'s rule
applies: where the only witness to a value is the running product, budget for looking at it.

### Phase 46 — the three numbers the sizing claim was sequenced behind

**Built 2026-08-31. Closed 2026-08-31.** Full breakdown in `docs/MILESTONE-46.md`. The entry
above retired "not a sizing tool" and ended with a sequence rather than an announcement;
this is that sequence, built the same day. `Edge.networkMs` prices a hop, `serviceTimeP50Ms`
/ `serviceTimeP99Ms` let a measured tail be stated rather than invented, and `Node.autoscale`
gives the model the mode it was missing.

**Each was a different kind of gap, and only one was a defect.** The network hop was
inexpressible. The measured tail was expressible and discarded — the importer read both
quantiles and threw one away. And `costUnits` being invariant to load was a RIGHT number
under a missing mode: a fixed fleet's bill genuinely does not move, and every node in every
design was a fixed fleet. Fixing the metric would have left the model still answering every
spike by shedding.

**What autoscaling buys is not better numbers.** It is that the tier which cannot grow stops
hiding behind the one that can: `ingest.write-path` at 9.5× grows its gateway ×2→×5 and its
API tier ×6→×23, both comfortable, and the only red figure on the board is the event store on
the one replica it will always have.

**Three format versions in one day, and the machinery nearly cost something.** §8.4 drops a
document's positions when it is migrated, and an optional field makes every older file
migrate — so every file in the world would have lost its `kzkt check` annotations the day an
unrelated field shipped. "A step that moves nothing is not a migration" is the repair, tested
by reference, and it earned itself an hour later when the `@3 → @4` step's first draft
rebuilt unconditionally.

**`provenance` stops being decorative.** Declared since `@1`, written by both importers, read
by nothing — while this ROADMAP called it the mechanism that makes the claim per-figure. A
trace import writes its measured pair now and the inspector marks it, so a design where the
store was measured and the app server guessed says so on its face.

**One shipped scenario reads worse and it is truthful.** `checkout.fan-out` at 16× goes from
86.1% errors to 96.5%, because `orders` had been an accidental load shedder at 160% and
scaling it sends `records` from 76k to 149k offered. Signed off deliberately rather than
tuned away — `docs/MILESTONE-46.md` §4 has the argument.

**`p50` is the one of the three that did not move**, still overstated 15–73% by the M/M/1
factor, still in the safe direction, still feeding occupancy rather than the timeout rate.

### Phase 45 — an edge you can aim, and three rules that had to go

**Built 2026-08-29. Closed 2026-08-30.** Full breakdown in `docs/MILESTONE-45.md`. An edge's shape is a
thing the design says now — automatic by default, overridable where it is wrong — and most of
the work was **deleting** rules rather than adding them, one of which the scoping document had
itself proposed.

**Four-side anchors, derived slots, orthogonal wiring, and a `routes` sidecar.** A new
top-level field beside `layout`, keyed by edge id, out of `canonicalDesignForm` — invariant 5
holds, so deleting it leaves every edge drawing. `setEdgeRoute` / `unsetEdgeRoute` /
`reverseEdge`, the last of which is **its own inverse**. This closes the "Edge routing, and the
sidecar it needs" item `docs/DESIGN.md` and `CLAUDE.md` both carried open.

**The flow had been running backwards for 698 commits** — target → source on every edge since
`f22b073`, 2026-07-31, the commit that introduced flowing edges. It survived because the one
mark that could contradict it, the arrowhead, was drawn under the port disc on every edge.
No test could have caught it: the geometry is correct and nothing is wrong except which way
time runs. **A visual channel that nothing else can contradict will stay wrong indefinitely**,
and the argument that had removed the arrowhead was circular. Recorded in `CLAUDE.md`.

**`ARCHETYPE_SIDES` was scoped, built and removed.** A table of which sides an archetype
attaches on can only ever act by CONTRADICTING the layout — the side is `facing()` filtered by
the list, so the answer changes if and only if the facing side is filtered out. Measured:
swapping the queue and stream entries for all four sides moved **zero** anchors across all
three starters. And the board never drew a pipe to be consistent with.

**A port carries one direction, not a whole side** — the right rule at the wrong grain, which
caused the defect it was meant to prevent. A port IS a slot and slots are derived one per edge,
so the exclusivity needs no bookkeeping.

**Waypoints were not the gap; obstacle avoidance was.** Settled by dragging: a card dropped
onto an already-good route is crossed, and no side pin fixes it because neither side is wrong.
`via` stays in the format, unbuilt. The search also found that the single-corner L is a member
of the two-turn family, which is why it had appeared to have no freedom.

**Ports were built into the anchor resolver and reverted.** Convergence and a compromise-where-
edges-disagree are not separable from it, and with one port per direction the convergence says
nothing the geometry does not. Kept from the investigation: **some ports are shared and some
enumerated, and the registry cannot say which** — the split follows who initiates, not in/out.
Trigger to revisit: a component declaring two ports of one direction.

**Three things landed after the record was first written.** Everything reading an edge — the
apex, the mark row, the panel side — took `(start, end)` and walked the PRE-ANCHOR shape while
the renderer stroked the routed one: 143 world units of drift on `checkout.fan-out`'s
`orders-ledger`, so every disc on it pointed at empty board. Third instance of this phase's own
rule, and the cleanest. **`Edge.label` draws**, closing what Phase 44 named as the thing that
should be on an edge instead of a chip. And **`EDGE_STYLE` collapsed**, which turned up that
`edgeAnchorPoint` and `edgeAnchors` were dead in `src`, kept alive by three tests pinning a
placement the board does not draw. 183 lines deleted; no skipped tests left.

**Left open.** Lane assignment, with its trigger unchanged and unfired — build it when a corpus
starter reads as a bus. Crossings are explicitly NOT that case: a card erases a line and a
crossing does not, and scoring against other edges would make routing a fixed point rather
than a search. `EDGE_STYLE` did not collapse as the scope predicted and both arms still
compile. `portAnchors` still hardcodes left/right on a board where nothing draws through it.

### Phase 44 — the board reads at every distance, and a chip that did not earn its place

**Built 2026-08-28/29. Closed 2026-08-30.** Full breakdown in `docs/MILESTONE-44.md`. Closes all three
consequences `docs/DESIGN.md` §2 had marked _"none of them captured yet"_ — and the first of
them by disproving its own premise.

**Three tiers, derived rather than chosen.** `shape` / `reading` / `detail` at zoom 0.7 and
1.8, from the fact that the square-on projection makes one world unit exactly `zoom` pixels,
so 11 units of body type is 7.7px at 0.7. `ZOOM_RANGE` tightened to `{ 0.3, 2.5 }`, where the
floor is load-bearing twice over: `fitCamera` clamps, so the minimum zoom is also **the widest
design that can ever be framed**.

**The starters became systems** — four scenarios with real branching, coverage from 4 of 14
components to 12, every figure re-measured. The column step went 240 → 288; the row step was
widened too, dropped feed's framing from 1.14 to 0.96 for nothing, and was reverted. A chip
runs its text horizontally however its edge is angled, so **x is the axis that buys room on
both**.

**`fanout` and `share` stay two fields, and the measurement is the record.** An artifact
claimed they were one coefficient in two names, the user decided to merge them on that
evidence, and the evidence was wrong: `edgeReach` reads `share` and deliberately not `fanout`,
and reach gates the latency walk. One design solved twice with 0.005 in each field gives the
same 5 rps downstream and a p99 of **49.09ms against 94.11ms**. Branching against batching.
No format change.

**The chip was built and is not shipping**, which is the most useful thing this phase
produced. 25 of the corpus's 29 `fanout` declarations are `1`; the rule already states the
fact with its repair attached; the effect is already drawn; and widening the starters had
already fixed the complaint, as a comment written the same morning said out loud. The rule
that replaces the bullet: **anything worth seeing on an edge already raises a rule.**

**Both importers emitted no `layout`**, so every imported design was a single row — found by
live-testing OTel against eleven services and 320 spans. `design/auto-layout.ts` gives both a
layered placement; `fallbackPosition` stays exactly the safety net it describes itself as.

**Arranging on a multi-selection** — six alignments, two distributions, arrange-by-flow — each
a `batch` of `move`s, so eleven nodes tidy in one undo. Invariant 8 meant no new command.

**Left open, deliberately.** Edge routing needs a sidecar the format does not have: `layout`
is keyed by node id, and waypoints need either edge ids in the same record — which assumes one
id namespace — or a new field. `docs/FORMAT.md` is public API. And whether a rule's verdict may
share an object with the document's own values stopped being a blocker once the chip was
dropped; the precedent, for whenever it is asked again, is that `node-badges.ts` already does
it and orders **by stability**.

### Phase 38.5 — one panel for git, and a status bar that only reports

**Closed 2026-08-27.** Full breakdown in `docs/MILESTONE-38.5.md`. Phase 37's deferred half,
built at the trigger it set for itself: _"three tabs reading badly, visible within a session."_

**The Timeline was the odd tab, and only the Commits tab could reveal it.** It reset on reload —
"Nothing yet. Change something and this fills in" — beside a Commits tab showing four days of
authored history.

**Then the two-tab shape the gate asked for did not survive either, and the reason is the better
finding.** Asked what actually separates Changes from Commits, the honest answer is `git status`
versus `git log` — a division inside one subject, not two subjects. So they merged: one **History**
panel, working tree above the commit log. One tab telling one story is fewer accounts of the same
thing than two, which is what the gate objected to in the first place.

**The edit strip went, and the pin with it.** Auditing before deleting made a case for keeping it:
it solved every point, and it owned the only comparison against an arbitrary earlier state. The
model answered that rather than the feature — git has two subjects, a working tree and the commits
behind it, and an individual keystroke is neither. The commands survive as undo and redo
(invariant 8); they stopped being a surface.

**And the status bar stops writing — then Step 4 put the actions back, and the correction is the
finding.** `repository-indicator.tsx` was 641 lines because it was a popover holding the entire
git UI behind a status-bar item. The rule drawn from that — a status bar reports and does not act
— was too broad. What made the component wrong is that it was the **only door**: the commit log
had no panel of its own, so the popover carried history as well as actions and the panel below it
was decorative. Moving every control into the panel then stated the branch a second time forty
pixels from where the bar already said it, and charged a design with nothing uncommitted for
controls it could not use.

So `git-controls.tsx` is one status-bar item again, and History is purely the log. **What would
say this was wrong a second time is the panel going quiet.** The marks stay either way, since
`main*` and `↑2` are readable from across the room and that is what they are for.

**Three things the step turned up rather than planned.** Branching named the branch FOR you from
the commit subject, which produced `update-design` for the first branch anybody made — so it is a
prefilled dialog now, with the start point as a choice: from HEAD uncommitted work comes along,
from anywhere else it is a checkout. Deleting a branch did not exist, and now takes a typed name
— a design's branches live in one browser until somebody pushes them, so a local branch's commits
routinely exist nowhere else, which is the unrecoverable case exactly. And `forgetRepository`
returned `void` and swallowed every error, so its caller's failure toast was unreachable code and
a removal that did nothing looked identical to one that worked.

**Then the step kept going, against a real repository, and that is where the defects were.** A git
UI in front of `test-kzkt-repo` — four branches, two of them local-only, a default that is not
what the status bar said — found three assumptions that were true for every local repository and
false for a remote one: `main` taken as the default branch, a working copy that ignored the
address entirely, and a local-only branch the server could not see and so bounced away from. The
fix for the last is the shape worth keeping — **the page reports what it could not read and the
working copy turns that into a verdict**, a division of labour between two things that know
different halves rather than a special case.

Deleting a branch reaches the remote now, and every row says where its branch lives — a cloud for
what the remote holds, the header's disc for what is only here, because that cannot be derived
locally. Push, pull and sync are **one** control, which is the correction of a version that had
two: they are not two decisions, and reading the bar meant working out which arrow applied. And
the panel opens on a press, because hover-to-open outlived the two depths it was built for and
left a surface whose controls could not be reached without knowing to press first.

Two defects worth carrying forward as shapes rather than incidents. **A cosmetic read must never
be able to abort the operation it decorates** — a branch-list refresh sat between the remote
delete and the local one, and when it threw the branch went from the server, stayed in the
browser, and the toast said the delete had failed. And **a Server Action can fail at the CALL
rather than in the promise**, which `.catch` never sees; that one surfaced as thirty-four
unhandled rejections rather than a failing test.

### Phase 33 — the workspace: several repos, and push

**Closed 2026-08-26.** Full breakdown in `docs/MILESTONE-33.md`. Phase 32 shipped local
branches and shipped push as the tail of `commit()`, and never joined the two. Scoping found
four defects, all in one direction — **git's account of where work is and the app's account of
it are two accounts**:

1. **A commit on a local branch is pushed to the branch the design was opened at**, silently
   and successfully, because `repository-binding.ts` reads `branch` off the home once at bind
   time and never off HEAD. Work deliberately kept off `main` lands on `main`.
2. **A failed push can never be retried.** `commit()` is the only caller of `commitDesign` and
   returns early when there is nothing to commit, so the one state the risk section is about —
   committed here and nowhere else — is the one with no action attached.
3. **A second local commit never reaches the remote under its own message.** Push sends the
   current document as one commit, which is indistinguishable from replay only while every
   push succeeds.
4. **The remote moving rebases the store and not the repository.** The file ends up right and
   `refs/remotes/origin/<branch>` still points where the old remote was.

The phase is those four, plus the two things Phase 32 recorded as deferred to it: **the
workspace gets several repositories** — `workspace.ts` has had a `Map` and no consumer since
Phase 32 — and **`scratch` becomes reachable**, a repository with no remote that can be given
one afterwards, where publishing is `addRemote` plus a push and every local commit arrives
with the message it was written with.

Two decisions worth naming here. **No manifest**: git already stores the remote, the designs
are the files, and the workspace is built by reading the disk rather than by keeping a second
record that drifts. And **a partial push is a real state and is allowed** — push is N commits
through an API that moves the ref each time, so the remote can hold a prefix; a retry resumes
rather than restarts, which is better than squashing (loses the messages) or buffering (a rate
limit throws away work that had already arrived).

All four steps shipped, and the phase produced more defects than plan. **Four more came out of
using it against a real repository**, which is now this project's habit: reconciling on open
read the branch off the published snapshot rather than off HEAD, so a copy left on a local
branch would have had the default branch's files written over it; `isomorphic-git` silently
drops a config write whose variable name contains a digit, so a branch called
`phase-33-branch-push` could be committed to and never pushed; a push sent a target the Server
Action refused, about a field nothing reads; and publishing recorded its first commit as
"Initialize repository" because `parentSha: undefined` meant both "I have no parent" and "this
repository is empty".

**Two more came out of writing stories**, which is the argument for the convention: the bottom
panel's collapse control sat inside `role="tablist"`, and `isomorphic-git` needs a `Buffer` that
Next supplies and Vite does not — under which a story asserting an uncommitted mark PASSED,
because a half-created repository has a dirty tree too.

**A repository holds many designs**, asked at the gate and confirmed. It was already true
everywhere except publishing, which renamed a one-design local copy into "the working copy of
acme/platform" and left two copies of one repository where a copy already existed. Publishing
lets go of its local copy now: the commits are on the remote, so the design is an ordinary
design in an ordinary repository. `forgetRepository` is how anything leaves a workspace, and it
had to exist before any of this could be tidied — a workspace with no door accumulates whatever
is put in it.

### Phase 32 — the working tree: git in the browser

**Closed 2026-08-25.** Full breakdown in `docs/MILESTONE-32.md`. A real repository in the
browser — `isomorphic-git` over `LightningFS` over IndexedDB — and with it the deletion the
phase existed for: Phase 31's debounce, floor, `wip:` messages and WIP-versus-checkpoint
split are gone, because all of them were scaffolding around a missing filesystem. There is
no timer anywhere in the replacement.

**Verified against a real repository, which found what 1556 green tests could not.** A
reload silently destroyed uncommitted work: the working copy was preserved and the store —
seeded from the SERVER's copy — was written over it one line later, after which the header
reported "Pushed" over work that no longer existed. `fake-indexeddb` cannot model a reload.
It can model the situation, and that test exists now.

**`statusMatrix` is unusable here and the reason generalises.** It reads a file's oid from
the index whenever stats match, comparing mtime at second granularity without git's
"racily clean" re-check — so two writes in one second with the same-LENGTH contents are
invisible. `replicas: 2` becoming `replicas: 3` is exactly that shape, which would have made
designs uncommittable while the disk plainly disagreed. `changes` hashes the working tree
and consults no index.

**Step 3's acceptance was written strictly and earned it.** Asserting the bundle against
real `git` rather than our own reader caught a missing `HEAD` ref that `isomorphic-git`
would have read back perfectly, and that `git clone` could not use at all.

Invariant 12 keeps its meaning and loses its mechanism: "IndexedDB is gone from the
codebase" was true from Phase 9 until this phase, and the invariant's own test — would this
storage let somebody use the tool across a reload with no ACCOUNT — is untouched, because
`proxy.ts` still gates every route.

### Phase 31.5 — one file, and a design that is one

**Shipped 2026-08-23.** Full breakdown in `docs/MILESTONE-31.5.md`. Inserted before Phase 32
because the working tree is written against whatever the format says. `design.yaml`,
`layout.yaml` and `workload.yaml` become one `<name>.design.yaml` at `sdc/design@2`, and the
board snaps to the grid it draws.

**The three-file split was answering the wrong question**, and saying why is most of the phase.
It was justified as "three invariants made physical" — but invariant 4 (the workload is not part
of the design) and invariant 5 (deleting the layout leaves a valid design) are both about the
MODEL, and both hold untouched: `fromDesignDocument` still produces a design with no workload in
it, and no `layout:` key says exactly what no `layout.yaml` said. Using a model invariant to
justify a file boundary was a category error.

**What made co-location acceptable rather than merely tolerable is that layout stops churning.**
Coordinates round to integers at the format boundary and the board snaps, so a drag that ends in
the same cell produces no diff at all. `layer` is deliberately NOT rounded — a fraction there is
somebody putting a node between two others by hand, where rounding restacks their board rather
than moving it a pixel. What is genuinely lost is the `linguist-generated` collapse, which works
at file granularity and has no partial-file equivalent; the trade is recorded rather than waved
away.

**The migration this phase was scoped around does not exist, because it cannot.** A migration
transforms one parsed value and `@1` was three FILES, so no transform of the design document can
fold in two files it was never handed. The version bump still earns its keep on the other half —
an `@1` file parses cleanly as a `@2` with its layout and workload silently gone, which is
exactly what a version exists to refuse. `VersionedSchema.unreadable` shipped instead, so the
refusal names the remedy, and `docs/FORMAT.md` §11 records that the compatibility promise
therefore begins at `@2`. The chain is still untested by a real step, and will be until a
version changes the DOCUMENT — a worse position than the milestone expected and the honest one.

**Two things collapsed that were wrong rather than merely redundant.** `FormatError` stopped
naming the file: the format layer is handed text and knows no path, so the file it named was a
constant every caller printed again in front of a path it actually knew — and the one consumer
that read the FIELD rather than the message put that constant into a SARIF location, pointing a
stranger's annotation at the repository root. And `kzkt fmt` had to be handed the workload back
explicitly, because `fromDesignDocument` leaves it behind by design; a rewrite that forgot would
have deleted somebody's traffic and called it formatting, and the idempotence test could not
have seen it, since a file with no workload is canonical too.

**The URL was the complaint that started it** and is now `?design=systems/checkout` rather than
`?path=systems%2Fcheckout%2Fdesign.yaml` — a design's identity is its path without the
extension, so the URL carries the identity rather than the file.

**Verified against a real repository**, which found two things no test had. `setSnapStep`
shipped in step 0 with no caller, so the store held a preference nothing could change — it is a
radio group in the board's context menu now, inline rather than a submenu because Base UI's
`SubmenuRoot` injects a bare `<span aria-owns>` into the parent `role="menu"` and no story had
ever opened one for axe to see. And the sync indicator said "Uncommitted" over a commit that had
landed, which is Phase 31's bug and the mirror of the one its own comment records.

### Phase 31 — the draft repo, and a design that commits itself

**Shipped 2026-08-20.** Full breakdown in `docs/MILESTONE-31.md`. The arc's central claim
becomes true for a real document: a design made in KZKT lives in a repository, as three files,
in commits.

**Three decisions were taken before anything was built**, because each changed what got built.
Repository creation goes through a prefilled `github.com/new` carrying a `template_name` — no
new permission on the App, and the repository comes back already holding a `kzkt check`
workflow, which is more than `POST /user/repos` gives since that creates an empty one. The
commit cadence is 30 seconds. And invariant 12 gained an interim clause, landed with the code:
**a design has exactly one home at a time**, Postgres until migrated, its repository afterwards,
never both. Mirroring was declined as the hybrid this arc already called the sync-bug factory.

**The cadence arithmetic was wrong when the decision was offered, and the choice survived it.**
The options were priced per commit against GitHub's 500-an-hour secondary limit. A commit is
three content-generating requests — create tree, create commit, move ref — because the Contents
API writes one file per commit and three must land together. Repriced: 30 seconds is 72% of the
budget and **20 seconds would have been over it**. The slowest option was not the conservative
one, it was the only one that fits.

**The installation turned out to be the designation.** Scoping said writes go to "a home you
designated", which implied a preference to store. Building it showed the designation already
exists and is stronger: an App is installed on repositories the user chose, with
`contents: write`, on a consent screen that said so. So there is no preference column and
nothing to delete at the demolition.

Four more things the build found. **A repo-backed design has no log positions**, so the
rebase-on-refresh effect returned before doing anything — the conflict recovery this phase
depends on would silently never have run; it compares head shas now. **A `"use server"` module
may export only async functions**, which Turbopack refuses outright, and the fix was better than
the original: path arithmetic became a pure module both the writer and the dialog can import.
**`node:crypto` at module scope broke twenty-three stories at once** — Next strips server-action
bodies from the client build and Storybook's Vite does not. And **axe caught a popover with no
accessible name**, which a sibling component had already solved.

Two things it does not claim: the adapter has still never run against GitHub, and the starter
template does not exist yet — the link is built and correct and hands back an empty repository
until somebody publishes it.

### Phase 30 — the provider port, and a repo you can read

**Shipped 2026-08-20.** Full breakdown in `docs/MILESTONE-30.md`.

The first phase that talks to a provider's API. A GitHub connection can be upgraded from
`identity` to `repos`, a repository's designs are discoverable by content, and one opens on the
canvas read-only, parsed through Phase 19's format.

**Re-scoped before it was built, and half the investigator note was dead.** Four of the eight
contradictions in `docs/scoping/scope-repo-connect.md` had been killed by phases that landed
after it — including its whole §1 premise, which describes a bare OAuth sign-in with an unread
token column. The note is marked superseded in part rather than edited.

**The capability is derived, never believed.** GitHub redirects back from an installation with
`installation_id` and `setup_action` in the query, and acting on those is acting on a string a
browser can type. `GET /user/installations` is the truth, it is the same call the repository
list needs, and a connection is `repos` exactly when it can see a repository. Installing on zero
repositories therefore stays `identity`, which is the honest reading and the one a recorded flag
gets wrong.

**No merged design list and no pointer column.** A repository browser instead: connections → a
repository → the designs in it. A merged list needs an index cache, the cache needs webhooks to
invalidate, and a column in `designs` gets deleted three phases later. Nothing is written to a
provider, so invariant 12 needs no interim clause — which is what makes this landable alone.

Five things the build found. **The vocabulary had to move before the context could be fenced**,
since `src/git-provider/` cannot import `shared/infra` — and that revived `src/*/storage/**`, a
fence exemption matching nothing since Phase 22. **`listTree` collapsed three outcomes into
one**, so a repository that does not exist rendered as one holding no designs; it answers
`undefined` for "could not read" now. **Two pages disagreed about capability** — one derived, one
read the stored value — and both derive now, since a page render cannot write a cookie. **A
catch-all must be the last segment of a route**, so a URL cannot hold both a repository path and
a design path and the file travels as a query. And **ZD001's exemption named
`src/lib/http-json.ts`, a file that has not existed for some time** — the same dead-reference
failure as the glob, found the same way.

The one thing not verified, stated in the milestone rather than glossed: **the adapter has never
run against GitHub.** Every pure module is tested and mutation-checked and every failure path is
exercised against a dead credential; the success paths are not. A test against a mocked `fetch`
would prove the mock matches the code rather than the code matching GitHub, so it was not
written.

### Phase 29.5 — a second Git provider, and the flow that connects it

**Shipped 2026-08-20.** Full breakdown in `docs/MILESTONE-29.5.md`.

Phase 29 gave the app one credential: the one you signed in with. That conflates **who you
are** with **where your work goes**, and the motivating case is ordinary rather than exotic —
a repository moving from GitHub to GitLab, both live until the cutover. A user holds a SET of
connections now, keyed by `${gitProvider}:${host}`.

**The host is half the key, and that is the part it is easy to get wrong.** Two connections
can both be `gitlab` and be different servers — and both can be `github` too, because GitHub
Enterprise Server answers at `https://<host>/api/v3` on infrastructure the customer runs. The
arc had filed reachability as a GitLab problem; it is not, and `api.github.com` is a default
rather than a constant.

**Connecting is not signing in**, so the OAuth round trip is ours. `signIn(provider)` would
replace the identity rather than add a connection, and Auth.js's account-linking goes through
the adapter's `Account` table this arc deletes. That makes the `state` parameter ours to get
right: it is the whole CSRF defence, and a callback accepted without one is an attacker's
authorization written into somebody else's session. Signed rather than merely `httpOnly`,
because a sibling subdomain can toss a cookie that `httpOnly` does nothing about. Three
mutations — the nonce comparison, the signature, the cross-provider replay check — each fail
a test.

**One connection cannot be removed: the one you signed in with.** Disconnecting it would
leave a session whose identity provider it can no longer talk to. Reconnecting it is allowed
and keeps its origin, so an expired identity connection is repaired through the ordinary flow
without becoming removable.

Four things the build found that scoping did not. A connection set on the JWT **dies with the
session** — named as the cost of having no store rather than discovered later. `withConnection`
took a typed object, so the host schema's normalisation never ran and `GitHub.com` would have
been a second connection to one server. A refusal slug spelled `unknown-forge` in the route
and `unknown-provider` in the page rendered **no message at all**, which is now a build error.
And `revalidatePath` cannot show the result of a session write: `unstable_update` writes the
new cookie onto the response, while the revalidation re-renders against the cookie the browser
sent — disconnect worked and the row stayed.

**"Forge" was retired here.** It is the term of art and it is jargon. `GitProvider` in code,
"Git provider" in prose, and never spelled bare — Auth.js already owns "provider", and the two
vocabularies overlap on GitHub and nowhere else. `docs/GIT-NATIVE.md` has the rule; milestone
docs written before this one keep the old word, because they are the record.

### Phase 26 — a scenario attempt dies with the tab, and needs an account first

**Shipped 2026-08-20.** Full breakdown in `docs/MILESTONE-26.md`.

An `Attempt` holds a design, a workload and a registry version — Design data, which invariant
12 v3 leaves nowhere durable to live. It could have earned an exception and does not; what is
lost is comparing against your own past attempts, and that is not worth a table surviving the
demolition for it alone.

**Most of the phase was deletion, because the signed-out path already was this.** Its own
comment said so: submit computes a verdict, reveals it, appends to React state, persists
nothing. So the other branch went, along with the apparatus that bridged between them —
`pending-attempt.ts`, the `sessionStorage` handoff carrying an attempt across the OAuth round
trip, and the whole sign-in-to-save flow it served. `CLAUDE.md` names that file as the
canonical example of storage invariant 12 permits; it survived because it bridged to
something durable, and with the far side gone it was a bridge to nowhere.

**The scenario exemption went too, asked mid-phase and decided.** `/scenarios` ran
unauthenticated by design (MILESTONE-9 step 4, arrived at over two passes) and now does not.
What stays public is `/` — the menu that names the product. **The app's own work needs an
account; describing that work does not.** The public list is written to grow: the share-link
viewer is already decided and unbuilt.

`isSignedIn` went with it everywhere — `Workspace`, `CanvasProviders`, `DesignProvider`,
`AttemptProvider` — since no route can render without a session any more. That corrected a
comment in `canvasHarness` claiming the flag kept stories off the database: it gated the
scenario branch of two effects, and the harness mounts a design scene, which neither applied
to. What actually keeps a story off the database is that autosave writes only on a change.

### Phase 25 — the magic link retires

**Shipped 2026-08-20.** Full breakdown in `docs/MILESTONE-25.md`.

Sign-in is GitHub and nothing else. Every phase after this assumes a forge identity — a
design lives in a repository, a commit says who wrote it — so an account with no forge behind
it is not a lesser account, it is one the product has nothing to offer.

**The migration path had to ship in the same commit, and that is the finding.** Auth.js links
by `provider` + `providerAccountId`, never by email, so a magic-link user signing in with
GitHub would get `OAuthAccountNotLinked` and a second empty account while their designs stayed
on the first. `allowDangerousEmailAccountLinking` fixes that — and enabling it AFTERWARDS
rescues nobody, because once the link is gone a stranded user cannot sign in to be rescued.

The flag's name is about a situation this is not: it guards the pre-registration attack,
where somebody registers your address at a provider that never verifies it. Both sides here
are verified — our magic link by the click that IS the mechanism, GitHub by returning a
verified primary address. What it does not rescue, named rather than left implicit: a user
whose GitHub PRIMARY address differs from the one they signed up with.

Two things the arc expected that turned out otherwise. **`VerificationToken` stays** — the
schema already said why, since `PrismaAdapter` references `prisma.verificationToken` and
dropping the model is a compile error rather than a saving; it goes when the adapter does.
And the arc's reason for the phase, _"removes the adapter's only structural requirement"_, is
**half right**: it removes the only thing that makes the adapter's absence a THROW, and the
adapter still writes the `User` row `designs.user_id` points at. This unblocks the demolition
rather than performing any of it.

The cost is the second-account trick for local development — `CLAUDE.md` named the printed
console link as how you sign in twice with one GitHub account. Nothing replaces it, and Phase
27 retires the sharing it existed to test.

A leftover from Phase 26 went with it: the sign-in page still offered "Try a scenario without
signing in", which stopped being true when scenarios went behind the gate.

### Phase 47 — a palette you summon, and a component that says what it is

**Built 2026-09-04. Closed 2026-09-04.** Full breakdown in `docs/MILESTONE-47.md`. Five commits.
⌘⇧P opens a centred catalogue over the board; `⏎` places at the camera focus, `⇧⏎` stars the row
under the pointer, `⌥S` shows only the starred. Beside the list, always, is the first surface
anywhere that shows a component's `summary`, `caveats` and cited `capacity` — three fields that
have been in the registry for all nineteen components since they were written and were readable
nowhere.

**The insertion menu also learns.** A count of what has been inserted from each SOURCE ARCHETYPE
ranks above `accepts`, which is the registry's opinion about what connects to what — a good
default, and a fixed one. It ranks and never filters, so invariant 7 holds as it always did.

**One decision is reversed, and named rather than buried.** The palette was docked to the board's
corner first, with rows as drag sources, so a drop landed where you released it. Summoned costs
nothing at rest and a docked catalogue covers a corner permanently — but a modal cannot be dragged
out of, so **drop-at-the-pointer is gone** and the board's drop handler went with the dock.
Placement by pointer now exists only on the port-drag path, which is also the path that knows
where the edge should go.

**The shape was argued down twice by things that could not be argued with.** A star you can click
is impossible: a `cmdk` row is `role="option"` inside a `role="listbox"`, and three placements —
inside the row, beside it, and `aria-hidden` with `tabIndex={-1}` — each failed a different axe
rule. `tabindex="-1"` removes an element from the tab order and NOT from `nested-interactive`,
which is the part worth remembering. And the brief was a strip at the foot of the dialog with the
rest behind a key, until the two objections that killed it: the strip takes height from the list
the palette exists to show, and **a toggle makes a reader ask for something they wanted by
default.**

Six defects were found by opening the app, none of which a passing suite could see —
including shadcn's own `data-selected:` variant, which matches on the attribute BEING PRESENT
while `cmdk` writes `data-selected="false"` on every unselected row, so every row in the list was
painted as the highlighted one.

## The git-native arc — discovered 2026-08-19

The next major direction, scoped in one discovery session the day Phase 18 closed.
**`docs/GIT-NATIVE.md` is the record** — decisions, reasoning, rejected options, and a
provisional nine-slice sequence. The one-paragraph version:

Designs become files in the user's own GitHub/GitLab repo, and the forge's branches,
PRs and permissions are THE branches, PRs and permissions. The engine ships open
source as a CLI so `kzkt check` gates PRs in the user's CI with no server involved —
findings as CI is the wedge. Multiplayer, Redis, Postgres, Prisma and the magic link
are all deleted along the way: one concurrency model (git's), one durable home for a
design (its repo), a thin KV layer for tokens and caches. Deployment arrives at the
end of the arc as GitOps delegation — design change and manifest patch in one PR,
Argo/Flux converges — which is automatic deployment with zero credential custody.

Slices become numbered phases as each is scoped into a milestone doc.

### Phases 19–43 — the arc, decomposed

**Scoped 2026-08-19.** Twenty-five phases. `docs/GIT-NATIVE.md` carries the full table with
sizes, dependencies and the parallel track; `docs/MILESTONE-19.md`, `-22.md` and `-23.md`
are written in full. The rest have investigator notes and become milestone docs as they are
picked up.

The decomposition came from seven parallel investigations of the actual code, and three of
its findings changed the plan rather than filling it in.

**Multiplayer now comes out before the package move** (20–21, then 22). The move is a wide
mechanical diff that has to read as "files moved, behaviour identical", and deleting
realtime first takes about 2,000 lines and eight test files out of what it carries — and
stops it relocating `store.ts` and `reconcile.ts` two phases before they are gutted.

**Demolition II was one slice and is six phases, two of which come after repo-connect.**
Designs exist only in `designs.design` and there is no export path, so migration must run
while the tables still exist. The original ordering — Postgres deleted, then designs
migrated — was impossible.

**Git notes are out.** The command log was to attach as `refs/notes/kzkt`; notes are not in
the default fetch refspec, GitHub has not rendered them since 2014 and has no notes API,
GitLab has none at all, and each write costs four or five requests against a budget that
turns out to be 500 an hour rather than 5,000. A tracked `.kzkt/log/` file wins on every
one of those.

Three phases are written in full: **19** the file format, **22** the engine moves into a
package, **23** `kzkt check`. Seven phases run parallel to the spine — the GitLab reporter,
three small demolitions, provenance, node threads and patch-out.

One finding is a live defect rather than a plan change, recorded under Not scheduled below.

## Next up, not started

- ~~**Retune the scenarios, once, against a model that has stopped moving.**~~ _(Queued
  2026-09-03; **landed the same day.**)_

  Every solver change that moves a number forces a scenario re-measure, and `checkout.fan-out`'s
  cliff had already moved twice for that reason — 4x→8x as authored, 4x→6x once a write was charged
  to every replica, and 2x→3x under a write duration on the SQL store. Each move rewrote the
  scenario's measured note and between two and eight pinned assertions.

  **The rule that came out of it, and it held: land model mechanisms whenever they are ready, land
  the numbers that move the corpus in one pass.** A mechanism declaring nothing is additive by
  construction and provably so — `Capacity.writeServiceTimeMs` shipped with a test asserting a
  solve is byte-identical with it absent. A number is never additive.

  What the one pass was: the drain's other half (audit item 19, as the write's DURATION and not the
  replication multiplier — the 767ms the audit row carried was the copies on a per-machine wall
  clock, reproduced and declined), `storage.sql` declaring a write at twice a read, and **checkout's
  65% write share, which was the wrong number**: at 35% the scenario has the shape it was authored
  with, quiet at 4x and apart from 4.5x, and no grade in the corpus moved net. The first declared
  number also found two defects that 2,014 passing tests could not see while every segment cost the
  same — a segment `carries` keeps off a node owning that node's card, and the fix resolver replaying
  a drain the walk had given up. `docs/scoping/scope-corpus-retune.md` has each step's diff. What
  stays queued behind the same gate is unchanged: a capacity-only write cost for `storage.search`
  and `storage.vector`, `storage.nosql`'s quorum, `storage.object`'s rate, and per-segment cost
  within a kind.

  Queued behind the same gate: a capacity-only write cost for `storage.search` and `storage.vector`,
  whose indexing is asynchronous so the latency does not move; whether `storage.nosql` can declare
  one without double-counting its quorum; and per-segment cost WITHIN a kind, which is the larger
  half and unreachable today.

## Not scheduled

Deliberately unsequenced until earlier phases settle — listing them here so they
are not mistaken for oversights.

- ~~**`diffDesigns` is blind to `setTitle`.**~~ — **fixed 2026-08-19.** Renaming a design
  produced an empty diff, so the panel printed "this is the same design" — the one answer
  its own comment says it must never get wrong. `DesignDiff` now carries `titleChanged`.

  The interesting half was the guard. `tests/design-diff.test.ts` checked coverage against
  a **hand-written** list of eleven command arms against a union of fourteen, so `setTitle`,
  `unsetParam` and `unsetLayout` had each been added without it noticing — precisely the
  failure its own comment described. It is a `Record` keyed by the op union now, so a new
  arm is a missing key and a missing key does not compile. Verified by removing `setTitle`
  from it: the file stops type-checking.

  The exclusions are proved rather than asserted, too. `move` and `unsetLayout` are left out
  because layout cannot move the canonical form, and a second test now demonstrates that
  instead of a comment claiming it — checked by letting `layout` into the canonical form and
  watching it fail.

- ~~**`DesignDiff.impact` is declared and never used.**~~ — **deleted 2026-08-19.** It typed
  a solved before/after that nothing ever wrote, and the module doc explained at length how a
  caller would attach it. No caller ever did — `design-diff.tsx` computes the same thing as a
  SIBLING of the diff rather than a field on it, which is the better shape and the one that
  actually shipped.

  Deleting it took `SolveResult` and `WorkloadSpec` with it: they were imported into the
  structural differ for that field alone, so `design/diff.ts` no longer reaches into
  `@/simulation` at all. What changed between two designs and what that change DID are
  separate questions, and only the second one needs a workload.

  Phase 38's PR view still wants both together — it should compose them where it lives, the
  way the popover already does, rather than embedding a solver-shaped field in a pure
  structural diff.

- ~~**`Provenance` puts a wall-clock timestamp inside the canonical form.**~~ — **fixed
  2026-08-19 by deleting `createdAt`.** Both importers stamped the import's own clock,
  `canonicalDesignForm` excludes only `layout`, and `solveKey` is built from it — so one
  manifest set imported twice produced two designs that compared as different and missed
  the solve cache, for a reason that was not semantic.

  ISO formatting was not the issue and never had been: both call sites already passed
  `new Date().toISOString()`. A wall clock breaks identity in any format.

  Dropped rather than excluded from the canonical form, because the field could not have
  earned its cost — its own comment admitted it recorded when the IMPORT ran rather than
  when the value was observed, so it could never answer how stale a measurement was, the
  only question a date there would be for. `source: "measured" | "derived"` stays, being
  the half that says something. `import-manifests.ts` called `createdAt` "the only other
  clock here", so both importers are pure functions of their inputs again and the `now`
  parameter is gone from them and from every caller. The determinism test compares
  canonical forms now, which is what a reintroduced clock would break.

- ~~**A held-connection archetype, and a coordination store.**~~ **Half shipped, half deleted — see the record below.** Found by trying to model KZKT
  itself during Phase 17 and failing, which is worth recording precisely because the tool's
  claim is that it is for real systems rather than interview practice.

  The request path models fine — browser, CDN, Next server, Postgres. Two things do not.
  **A WebSocket is a held slot, not a rate**, and the whole engine propagates rates. It is
  nearly expressible as a service request with a very long service time, except
  `serviceTimeMs` is capped at 2000 in the schema and a room's `maxDuration` is 1,800,000 —
  off by three orders of magnitude, and the cap is right for a request handler. So the
  dominant capacity fact about this app, how many concurrent editors one instance holds,
  is exactly what the model cannot say. **And Redis is not a cache here.** `cache.redis` is
  the `cache` archetype, which is about hit rate and absorbed reads; this Redis absorbs
  nothing and is a coordination store plus a message bus. Splitting it across `cache.redis`
  and `stream.log` describes neither half.

  Two separable pieces of work: an archetype whose capacity is measured in concurrent
  connections rather than requests per second, and a component for coordination state that
  is not pretending to be a cache. Adding an archetype is an engine change (invariant 9) and
  deliberately rare, so this needs a real case behind it — this is the first one, and the
  second should be found before either is built. Third-party calls with no scaling story of
  their own (Resend, the OAuth provider) are a smaller third gap noticed at the same time.

  **Re-tested 2026-08-16, before hunting for that second case: no archetype is needed, and
  the engine change is off.** Two mistakes in the diagnosis above.

  `serviceTimeMs` is not "capped at 2000 in the schema". The cap is a param bound in
  `registry/components/app-server.yaml`, which is the right bound for a request handler and
  says nothing about any other component; `SOLVER_FIELD_DOMAIN` allows the field up to
  Infinity. And modelling the socket as a `sync` edge is what put a 30-minute hold on the
  caller's latency budget — a browser holds a socket, it does not wait on one.

  Modelled as an `async` edge into a `service` whose `concurrency` is the socket ceiling and
  whose `serviceTimeMs` is the session length, the existing engine already gets it right:
  2000 slots held 1800s saturates just past the 1.11 joins/s Little's Law predicts, `status`
  moves healthy → queueing → saturated across that boundary, and the headline `system.p99`
  stays at 0.1s instead of the 2731s the `sync` version reported. Nothing in `simulation/`
  had to change to run any of that.

  So what is left is REGISTRY AUTHORING, which invariant 9 does not govern:

  - A held-connection component — same `service` archetype, param bounds that admit a
    session-length hold, and copy in connections and sessions rather than requests and
    service time.
  - A coordination-store component. This half survives, but as a copy problem rather than a
    modelling one: a `datastore` component carries the numbers fine, and what is wrong is
    that `cache.redis` is the only Redis-shaped thing in the registry while all three of its
    caveats — does not help writes, a stale hit is a hit, eviction bounds memory — are false
    of coordination state, which has no datastore behind it to be stale against.

  The `async` framing is worth writing into the held-connection component's own summary when
  it is authored. It is the whole difference between an honest headline and a nonsense one,
  and nothing in the UI would lead somebody to it.

  **Authored 2026-08-17. One half shipped, the other was built and deleted, and the engine
  change was back on after all — for a reason neither diagnosis above had found.**

  `compute.realtime` ships: `service` archetype, an `async` inbound default, connection and
  lifetime params in the ranges a session actually occupies, and the framing note above in
  its summary and caveats where a reader meets it. `realtime.held-connection-sync` argues
  with a `sync` edge into one and offers the flip as a one-click fix — the first rule that
  argues with a DEFAULT rather than with a mistake, since tripping it takes setting the edge
  back by hand.

  **The engine really did have a hole, just not the one that was looked for.** "Nothing in
  `simulation/` had to change" held only because the probe stated `rpsPerReplica` too.
  Utilisation is `offered / (replicas × rpsPerReplica)` and `concurrency` never enters it,
  so a component whose ceiling is slots had no way to say so: three configs with true
  ceilings of 0.56, 1.11 and 0.28 joins/s all reported identically, and a connection-count
  dial would have moved nothing. `withSolverDefaults` now derives the missing rate as
  `concurrency / serviceTimeMs` when a component states no `rpsPerReplica`. Blast radius is
  zero by construction — every other shipped component states one, and `overriddenCapacity`
  can only set that field, never remove it — and `solver-parity.test.ts` confirmed it,
  unchanged.

  **The coordination store was authored and then deleted the same day.** The test it failed:
  does it have a different KIND of ceiling? The realtime component does — slots held, a
  different unit, which is what forced the engine change. The coordination store does not.
  Strip its prose and it is `storage.nosql` with different numbers and no sharding: same
  archetype, same unit, nothing inexpressible without it, and the same SPOF rule already
  fires on the alternative. It is a USAGE PATTERN of an engine rather than a kind of thing,
  and the corpus is generic across engines on purpose. Its one real insight was kept where
  it costs nothing — a fourth caveat on `cache.redis` saying that lock, counter and session
  load is all misses, so modelling it there hides most of it behind the hit rate.

  **What the attempt did surface is a live gap, and it is not about Redis.** The model has
  no notion of a WRITE-SERIALISING PRIMARY: `nominalRps = rpsPerReplica × replicas`
  everywhere, so three read replicas triple your write throughput. `storage.sql` ships today
  with both halves of the contradiction in one sentence — "a single-writer relational store
  … capacity here scales with replicas the way any unsharded component's does". The fix has
  a natural home rather than needing an archetype: load is already a per-segment vector
  (invariant 2), `TrafficSegment.kind` already separates reads from writes, and the solver
  already spends that distinction on caches, since "a cache absorbing writes" was one of the
  three collapses the multi-segment work fixed. A capacity flag pointing the same mechanism
  at a datastore would let write segments take `rpsPerReplica × 1` while reads keep
  `× replicas`. ~~Unscheduled, and it moves solver numbers, so it needs sign-off before it is
  taken.~~ **Taken 2026-08-17, signed off, and it needed no schema field.**

  `writeCostMultiplier` charges a write to every replica rather than spreading it, so
  `utilisation` divides `reads + writes × replicas` rather than the plain total.
  `offeredRps` still reports what arrived — the weight is on the charge, not on the rate —
  and `effectiveRps` keeps the leader bound and the skew penalty it already carried, which
  is why this is arithmetic rather than a second notion of capacity.

  No schema field, because `shardCount` already distinguishes the case: `storage.sql`
  declares no `sharding` block and the other three datastores shard at four. It is the
  corpus's only unsharded datastore and so the only shipped component whose numbers move —
  four replicas under 20% writes go from 62.5% healthy to 100% saturated, which is the
  structural fact its own summary asserted while the arithmetic denied it. That summary is
  corrected, and it gained the caveat it always owed.

  **Parity is unchanged for three independent reasons**, any one sufficient: the corpus
  holds no unsharded datastore, `createDefaultWorkload` declares a single read segment, and
  every case runs its store at one replica. Recorded in the parity header.

  **The first version was wrong and a property test caught it.** Charging writes on sharded
  stores too double-counts the leader bound, which already stops replicas past one-per-shard
  adding capacity for anything: a four-shard store went from 83% to 100% utilisation when
  replicas went 4 → 8 under unchanged load — adding a machine increasing the work. The
  restriction to `shardCount === 1` is load-bearing, and "utilisation never rises with
  replicas, for every component at four write shares" is now asserted across the whole
  registry rather than at the examples someone thought of.

- ~~**Accessibility, measured for the first time (2026-08-18).**~~ — **measured and
  closed the same day.** Axe runs over every story and is set to `test: "error"`: a
  violation fails the suite, and therefore CI. It started at `"todo"` because this app had
  never been measured and starting at `"error"` on a fresh backlog offers two bad options —
  a permanently red check, or disabling rules to get green. The backlog was cleared by
  fixing it rather than by editing that line.

  Two findings, both in the app rather than in a story.

  **`aria-dialog-name` — every popover.** `PopoverContent` renders with `role="dialog"`,
  so the legend, the traffic control, the findings summary and the comparison panel each
  announced as an unnamed dialog. Each now carries an `aria-label`. _(An earlier draft of
  this entry said the fix was to point `aria-labelledby` at each panel's existing
  `PopoverTitle`. That was wrong: none of the four uses `PopoverTitle`, and none has a
  heading at all — these panels are deliberately dense, so a visible title would have been
  a design change rather than an accessibility fix.)_

  **`color-contrast` — the destructive button.** `variant="destructive"` measured
  **4.32:1** against the 4.5 floor. The cause was not the token: `globals.css` defines
  `dark` as `&`, so `dark:bg-destructive/20` applied unconditionally and beat the
  `bg-destructive/10` base, putting `--destructive` on a 20% tint of itself. The `dark:`
  overrides are gone from both `button.tsx` and `badge.tsx` and the tint is 10%.

  This is the variant the contrast pass of 2026-08-17 did not measure — that work raised
  the text tiers and the status ramp, and a button whose background is derived from its own
  foreground is not a pair anybody thinks to check. Worth noting for the next measurement:
  **Tailwind v4 composites opacity in oklab**, so an sRGB model of `bg-x/20` disagrees with
  what axe reads off the page. Measure, do not compute.

  Four further violations were artefacts of the stories themselves — unlabelled inputs, an
  unnamed icon trigger — and are fixed. `region` stays disabled: it fires on every story by
  construction, since a story renders one component with no page around it.

- Team mode and the ownership layer — the paid version, and the least explored. **Narrowed
  by Phase 14, not closed by it:** a _design_ now has collaborators and roles, which is the
  per-document half. Org-level ownership, team accounts and anything billed stay unscheduled
- ~~Import from a repo, IaC or OTel~~ — **narrowed and scoped as Phase 8** (Kubernetes
  manifests) **and Phase 10** (OTel traces), both closed. Terraform and source analysis
  stay unscheduled — see `docs/MILESTONE-8.md` and `docs/MILESTONE-10.md`
- LLM narration and grading. Explains and grades only; it never touches numbers
- ~~Registry validator CI~~ — landed early, as schema checks rather than a
  separate script. A contributor now sees the failure at build, not in review
- ~~Accounts and cloud save~~ — landed in Phase 1.5, well ahead of where a
  product-driven order would have put them
- ~~Sync and conflict resolution. Cloud save is explicit save/open, last write
  wins, and there is deliberately no CRDT~~ — **mostly landed across Phases 16 and 17,
  never as a phase of its own (struck 2026-08-17).** Every clause of the original had
  stopped being true: save is autosave rather than explicit save/open, and a write carries
  `expectedTip` so a moved log is refused with `"stale"` rather than overwriting. The
  client adopts the newer document itself and says so, instead of asking for a reload, and
  a dropped socket resumes through a bounded command buffer that admits when it cannot say
  what was missed. No CRDT, still deliberately — the locks are what make one editor per
  node enough.

  **The destructive half is closed too (2026-08-17).** A 409 used to be recovered by
  adopting the newer document and discarding whatever this client had not saved — its own
  comment admitted it, "unsaved edits here are gone", which is an odd thing for a document
  editor to say. `rebasedPatch` replays instead: seed to the server's document, then apply
  each unsaved command on top in the order it was made. What survives keeps its meaning,
  and what cannot be replayed is named rather than swallowed, because a command that
  vanishes quietly is the same failure in a politer form.

  Three details worth keeping. A dropped command does NOT stop the ones behind it — they
  are independent edits sharing a queue, and refusing the rest because one named a deleted
  node would throw away work for no reason. Replayed entries are renumbered above the
  server's tip, which is what keeps the next `expectedTip` correct rather than spuriously
  stale. And the message moved: the save path knows a write was refused and is the one
  place that cannot know what it cost, so the reporting lives where the answer is.

  Still not a merge and still no CRDT — two people on the same node resolve by whose write
  lands second, which is what the locks are for.

- ~~Sharing a design _to_ an account, as opposed to via a link~~ — **shipped as Phase 14**
  (struck 2026-08-17; the phase says it closes this entry and the entry was never struck)
- ~~Open-sourcing the schema as a format others build on~~ — **declined, 2026-08-07.**
  The schema-as-standard bet needed external adoption of the file format itself — a
  higher bar than registry-as-moat, whose evidence was already negative three phases in.
  See `docs/DESIGN.md` §2. Whether the repo goes open at all, on credibility/portfolio
  value alone, stays open — see `CLAUDE.md`, "Open, deliberately"

- ~~**Deploy a design to a provider, directly from KZKT**~~ (raised 2026-08-19) —
  **resolved the same day, into the git-native arc.** The reverse-the-arrow version won:
  deployment happens in the user's own pipeline via GitOps, as the arc's final slice,
  and rungs 3–4 (KZKT holding credentials and applying) are deferred indefinitely. The
  tension recorded below was real and is what shaped the answer — kept as the record.
  `docs/GIT-NATIVE.md`. The original entry: take the thing
  on the canvas and stand it up on AWS, or somewhere like it. Recorded as raised, and it is
  the one backlog entry that argues with the project's own positioning rather than merely
  being large — so the tension goes here beside it rather than being discovered later.

  **What it collides with.** `CLAUDE.md`'s first paragraph AS IT READ THEN: a reasoning tool,
  not a sizing tool, good enough to find a retry storm and not good enough to say twelve
  instances or fourteen, and _never let the UI imply otherwise_. That disclaimer was retired
  on 2026-08-31 and this entry is kept as written, because the argument below survives the
  claim it leaned on — and one of its observations became load-bearing on the way out.
  "Nothing in a `Design` names a region" was filed here as a reason not to deploy; it is now
  also the measured reason the tool cannot size a distributed system, since a cross-region
  sync chain is priced at exactly what an in-rack one is. Deploying is the strongest possible
  implication otherwise. The moment a design provisions something, every number in it
  becomes a claim about production — and these numbers are deliberately not that. The
  failure mode the positioning was written to avoid is someone checking a figure against
  reality; deploying doesn't just invite that check, it makes reality the figure.

  **And what the model does not contain.** Seven archetypes, on purpose (invariant 9) —
  `datastore` is RDS and DynamoDB and Aurora and neither. Nothing in a `Design` names a
  region, an AZ, a VPC, a subnet, a security group, an IAM role, an image, a secret or a
  health check, and all of them are required to stand anything up. So this is either
  inventing every one of them behind a default, which is how a stack ends up broken or
  open to the world, or putting them in the schema — at which point KZKT is an IaC tool
  with a diagram attached, competing with Terraform and Pulumi and CDK on their ground
  rather than on the solver, which is the only ground it wins on.

  **The version that keeps the value and drops the collision: reverse the arrow.** Phase 8
  imports Kubernetes manifests and Phase 10 imports OTel traces; Phases 12 and 13 can prove
  a fix and apply it. What is missing is the way back out — the fix written to the manifests
  it came from, as a patch. "Set a timeout of 340ms on `checkout → search`" is a change to a
  field the solver actually reasoned about, in a file the user already owns, and handing it
  over as a diff provisions nothing and claims nothing the engine cannot support. It closes
  the import loop instead of opening a deployment one, and it is a phase rather than a
  product pivot.

  If deployment is still wanted after that, the honest shape is **scaffold, never deploy**:
  emit a starting-point stack the user reads, owns and applies themselves, labelled as a
  starting point everywhere it appears. Even that needs the positioning re-argued on the
  record first — the same way the pitched camera and local-only mode were — because it is a
  change to what the tool claims, not a feature added to what it claims today.
