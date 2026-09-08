# System Design Canvas — design doc

> **Superseded 2026-09-08, and kept as the record.** The original design document, written
> 30 July. Its decisions are ADRs now: 007 the target market, 012 the board's two rules,
> 014 the escape hatches, 016 open source, 017 the funnel, 033 the advisory rule, 036 UX as
> capability. Its landscape survey and its risks are `docs/reference/positioning.md`.
>
> Three of its own sections already deferred to other documents before this: §5 said "the
> shipped layout diverged, CLAUDE.md is the authority", §6's art direction was marked
> superseded by UI, and §4's solver is MODEL's subject. Read it for what was thought at the
> start, not for what is true now.

**Status:** binding for product rationale, and amended in place — a decision here carries
the date it was taken, and the ones that were reversed say so rather than being edited away.
The body is current; §1's framing is the original and is kept as written.
**Last updated:** 25 August 2026 (drafted 30 July 2026)
**Companion docs:** [`SCHEMA.md`](../reference/SCHEMA.md),
[`packages/kzkt/src/design/design.ts`](../../packages/kzkt/src/design/design.ts),
[`GIT-NATIVE.md`](./git-native.md), `packages/kzkt/registry/`

---

## 1. What this is

A canvas where you assemble a system from typed building blocks — app servers, caches,
databases, queues, proxies — connect them, and then **run it**. Turn traffic up and
watch what saturates, what queues, what cascades. An advisory layer explains the
tradeoffs you've implicitly accepted.

**Target: real systems, not interview prep.** _(Pivoted 30 Jul.)_ The
practice-with-AI-feedback wedge is occupied by a free product with a working
simulator; competing there means shipping a worse version of something free. This is a
tool for designing and interrogating systems you actually run.

Scenarios survive, **demoted**. Not the product — but they cost nothing (the schema
already carries them) and they solve three problems a real tool otherwise has: the
cold-start demo, onboarding, and test fixtures for the solver. "Try it on Twitter's
feed first" beats an empty canvas as a landing page.

~~**Reasoning tool, not sizing tool.**~~ — **retired 2026-08-31.** The original: closed-form
archetypes and a fixed point are plenty to find structural problems and not enough to answer
"twelve instances or fourteen". What it got wrong is which half was the limit. The arithmetic
runs at single-digit percent; the `rule_of_thumb` defaults are the order-of-magnitude part, so
the tool sizes exactly as well as its inputs deserve — and `provenance` already exists to say
whose a given input is.

The warning survives the claim it was attached to, and applies harder: overclaiming is the
fastest way to lose an engineering team permanently — they check one number against reality,
find it off by 40%, and never open it again. `p50`, `costUnits` and anything resting on a
network hop were excluded on those grounds, and Phase 46 closed two of the three the same
week: a hop is priced by `Edge.networkMs`, and a bill moves with the load for a fleet that
declares `Node.autoscale`. `p50` is still excluded and still overstated by the queueing
approximation. ADR-006; `docs/roadmaps/46-the-three-numbers-the-sizing-claim.md` for what
each of the three turned out to be.

**The exclusions that replaced them are weaker and worth stating**, because a limitation
that changes shape is the kind a document keeps asserting after it has moved. Both are
absences rather than errors: a hop costs nothing until somebody prices it, and a fleet is
fixed until somebody says it grows. Those are the right defaults — a design should say what
was declared and nothing that was not — but they mean the promise about cross-region chains
holds for a design that has been told where its services sit, and not for one that has
not.

**Naming:** resolved 10 August 2026 — **KZKT**, read "Kaskat". "System Design Canvas"
was the working title and survives as this file's name and the `sdc/` schema prefix,
which predates the name and is the committed identifier. `CLAUDE.md` has the reasoning.

---

## 2. Positioning

### The landscape

**Prompt-to-diagram tools** (Lucidchart AI, another project, another project, another project,
Miro). You describe a system in English, an LLM draws it. These are _generation_ tools.
They produce pictures with no model underneath. Not competitors — different product.

**another project** (`another project`). Browser-only canvas: shapes, auto-snapping
lines, ~80 architecture icons, IndexedDB autosave, URL sharing, no backend. PixiJS v8 +
nanostores, no React. **Zero semantics** — Redis is a picture of Redis. This is the
substrate, not a competitor. Architecture reference, and the visual reference for the
dark spatial direction.

⚠️ **No LICENSE file.** Public on GitHub without one means all rights reserved. Fine to
read and learn from; cannot legally fork or lift code into anything commercial. Open an
issue and ask — 15 commits, 29 stars, the author will probably say yes.

**another project** (`another project`). Vector-isometric diagram tool, React + the another project
library (forked to npm as `another project`), PWA, offline, browser-only. **Unlicense** — public
domain. Considered as the isometric reference and rejected (§6). Worth knowing it exists:
the projection maths is five lines and freely takeable if the decision ever reverses.

**another project** (`another project`). The actual competitor, and stronger
than its landing page suggests. Free, no card. Ships:

- Problem library with difficulty tags and concept tags
- Canvas _or_ Mermaid input
- Live traffic simulation: traffic + speed multipliers, workload-specific read/write mix
- Per-node replica counts, utilisation %, latency, `QUEUEING` → `BOTTLENECK` states
- Edge-level `REQ` / `ERROR` / `CACHE` / `DB` / `WORK` / `ASYNC` labelling
- Real failure breakdown (320% capacity, 69% connections rejected, 12% erroring)
- SLOs from the problem spec, checked live, with error-budget burn
- **A genuine hot-partition model** — shard count, partitioning strategy, partition key,
  key skew. Scaling to ×19 and ×53 replicas still shows `BOTTLENECK`. That arc is the
  best teaching moment in the product and it falls out of the model rather than being
  narrated.
- Per-node implementation notes that the AI judges read
- Two AI judges (rigor vs pragmatism) that debate to consensus
- 27-article learning library

**Unknown:** the `Chaos` tab and `QUICK CHAOS` button. If those already cover node-kill
and blast radius, the failure-analysis gap narrows further. **Watch that section of the
video before committing to anything.**

**another project** (`another project`) — _added 2026-09-02, read from a clone._ "Build a
system, load it until it breaks, and watch why." A canvas, typed components, a traffic
slider, and failure you watch happen. **That is our gesture, near-verbatim**, and it is the
closest thing to this product that exists. React + TypeScript + Vite, hand-rolled SVG canvas,
Bun, on Vercel. **MIT** — so unlike another project it may be borrowed from outright, with no
permission to seek.

**First commit 2026-08-23; 943 stars ten days later**, 146 of 163 commits from one author. It
carries a `CLAUDE.md` and an `AGENTS.md`, which is how 45,000 lines ship in ten days and is
worth knowing when estimating how fast it moves next.

- 33 components against our 15; 23 worked examples against our 4 scenarios, seven of them
  reconstructions of real architectures — Netflix, Spotify, Discord, Uber, Twitter/X, Stripe,
  WhatsApp — labelled "teaching diagrams, not insider knowledge"
- Chaos controls — **advertised and not wired.** The README promises "crash a node, slow it down,
  force an error rate, or cut a specific link"; the engine implements all four as fault kinds, and
  `Canvas.tsx` already draws a crashed or slowed node from `snapshot.activeFailures`. But
  `injectFailure` and `clearFailure` have **no caller anywhere outside `src/sim/`** — the only
  engine methods the interface reaches are `advance`, `reset`, `setTopology`, `snapshot` and
  `updateNodeConfig`. The display side is built and the control side is not, so the "unknown"
  above stands: **nobody has shipped chaos in this category yet.** Checked 2026-09-02 against a
  clone at `3620b5b`
- A real vendor cost catalogue — AWS, GCP, Azure, with instance types, vCPU, memory in the
  vendor's own unit, IOPS, connection ceilings, price per hour, a `pricedOn` date and a
  `source` on every figure. **See "What's left" below; this is the one that costs us
  something**
- Deterministic replay from a seed, and verification of request conservation, failure
  breakdowns summing, and utilisation bounds

**It is a discrete-event simulator, and its headline is aimed at our category**: _"Every
number comes from an actual discrete-event simulation. Nothing is faked, approximated, or
animated to look plausible."_ On a landing page that beats "Kingman in the Allen–Cunneen form",
and there is no answering it with a better approximation.

**It does not touch the argument §4 actually makes.** We never claimed DES was inaccurate — we
said it is far more work, demos beautifully, and is a trap because the inputs cannot be supplied
accurately enough to justify it. another project proves the demos-beautifully half completely and
leaves the input half standing, in its own source:

- `KEYSPACE = 64`, commented _"Deliberately small. The point of a key is that collisions happen
  often enough to be observable in a 30-second run."_ A constant chosen so the lesson appears.
- Its simulation defaults are bare literals with **no provenance of any kind** — a database is
  `capacity: 6, serviceMs: 30, serviceCv: 0.7`, with a comment teaching what to watch rather
  than a note saying where 30ms came from. That is **200 rps per instance** against our
  `storage.sql`'s 4,000: twenty times apart, because theirs is tuned to break on a slider in
  thirty seconds and ours is tuned to describe a Postgres.

So the split is coherent and it is the exact inverse of ours: **real prices, tuned dynamics.**
A student should see what an m5.xlarge costs, and a lesson has to be visible in half a minute.
Both are right for a teaching tool and neither is available to a tool whose claim is your own
system and your own numbers. **The honest half of that comparison**: our registry is 43
`rule_of_thumb`, 17 `estimate`, 13 `vendor_claim` and **zero `measured` or `benchmarked`** — the
machinery is real, and nothing shipped has yet used the tiers that would matter.

**Two things it does not have, and both are ours to keep.** Its README states no limitations at
all, and nothing in the app surfaces a model limit — the code is honest, the user-facing surface
says only that nothing is approximated. And the accuracy claim is softer than it reads:
`percentiles()` sorts at most 512 strided samples from a five-second window, so a p99 rests on
about five exceedances and carries sampling error nobody has bounded. Not a defect in a teaching
tool. It is what `toModelLimits` exists to refuse.

**The architectural line, which is the one that holds.** They have deterministic replay from a
seed; they do not have purity. Their output is a function of (design, seed, elapsed wall-clock)
and ours is a function of (design, workload, traffic) — which is what buys diffing, the solve
cache, run history and a CI gate. You cannot diff two designs by comparing noisy thirty-second
samples, and `kzkt check` needs a verdict. They have also dropped invariant 9 entirely: seven
`behaviour-*.ts` files, about 4,500 lines, contributors writing behaviour per component. That is
how you reach 33 components, and it is a real trade rather than a mistake.

**And the part that is not about the model.** They solved Discover in ten days by being free,
open, and openable with no account, while invariant 12 forecloses that route for us. That is the
conversation this repository actually starts, and `docs/evidence/scope-discover.md` §7's demo
scene is the only scoped answer to it.

### What's left

Honest reading: the "practice system design with AI feedback and a simulator" wedge is
occupied, competently, for free. Price is not a lever. Better scenarios and better judge
prompts are table stakes.

Three axes remain, in descending order of defensibility:

1. **Your own system, your own numbers.** another project is anchored to a fixed problem library
   with preset workloads. No custom modelling, no cost anywhere (53 replicas is a very
   different decision at $/month), no persistence as a living versioned document, no
   ownership layer. This is the team-mode path, it's untouched, and it's the version
   someone pays for. Cost: much longer to a demo; data import is genuinely hard.

   **Amended 2026-09-02: "no cost anywhere" is still true of another project and no longer true of the
   axis.** another project ships dated, sourced vendor pricing, which is the half of this bullet
   that was cheapest to take and is now taken. What remains untouched is the rest of it —
   custom modelling, a living versioned document, ownership — and that is a better wedge than
   cost was, because it is the half that needs the git substrate rather than a price table.
   Our own cost story is the dimensionless unit plus one user rate, decided in
   `docs/roadmaps/05-fallbacks.md` so the engine's claim stays comparative; an absolute one is now a
   competitive gap rather than a deferred nicety.

2. **A deeper failure model.** See §4.
3. **Craft.** See §6.

### The funnel is visual, and the gate is the moat — DECIDED 2026-08-23

**The CI gate is not the wedge, and calling it one had the funnel backwards.** The arc
record says "findings as CI is the wedge — the one thing no adjacent tool can copy without
building a solver first" (`docs/evidence/git-native.md`). The second half is true and is why the gate
matters. The first half describes how somebody would ARRIVE, and as an account of arrival it
does not survive contact with a stranger.

The reason is concrete rather than a matter of taste: **`kzkt check` on a repository with no
designs in it reports nothing.** The gate acts on designs, so it is worthless until a design
exists, and nothing about installing a CLI produces the first one. A tool whose entry point
is inert on every repository that has not already adopted it cannot be the thing that causes
adoption.

What an engineer actually meets first is a picture. They see a canvas with traffic running
through it — a video, a screenshot, a GIF — and understand in one glance that this is a
system design tool. That understanding is the wedge, and it is available before any
install, any account and any repository.

So the order is:

| Step         | What happens                                                    |
| ------------ | --------------------------------------------------------------- |
| **Discover** | a moving picture of a system saturating. No install, no account |
| **Try**      | the hosted canvas. Build something, turn the traffic up         |
| **Keep**     | save it to a repository — now there is a design                 |
| **Defend**   | `kzkt check` in CI, so it cannot silently get worse             |

**The gate is the moat, not the door.** It is what makes the tool impossible to leave and
impossible to copy, and both of those are properties you want acting on somebody who is
already inside. Nothing about the engineering changes — the CLI, the licence split and the
open-sourcing argument all stand exactly as recorded, and the reason open source works is
still that IaC culture reads what gates its builds. What changes is what gets built and said
FIRST, and where effort goes when the two compete.

**The app may stay behind a login.** Discovery is public; use is not. This was asked
explicitly and answered: the picture is the thing that has to be reachable by a stranger,
and nothing about a sign-in wall stops a video being watched.

Three consequences, ~~none of them captured yet~~ **all three settled at Phase 44
(2026-08-29)** — and the first one was settled by being disproved:

- ~~**The board must be a view of the document, not a status display.**~~ — **the premise
  did not survive being tested.** The claim was that "a reader who cannot see the fan-out
  cannot see why the design fails", so the board had to draw `fanout`, `retry`, `timeoutMs`
  and `circuitBreaker`. A chip naming an edge's declared fields was built to satisfy it and
  is not shipping, on four pieces of evidence: **25 of the corpus's 29 `fanout` declarations
  are `1`**, so it says nothing on 86% of edges; `fanout.into-loaded-dependency` already
  states the same fact with its meaning and its repair attached, which a number cannot; the
  EFFECT is already drawn, in the downstream meter and the edge's own rate; and **widening
  the starters had already fixed it**, since a fan-out is topological before it is numeric
  and three branches out of `orders` can be seen.

  What replaces the bullet is a sharper rule: **anything worth seeing on an edge already
  raises a rule**, so board-resident copies of the document's own values duplicate a surface
  that explains them better. The one thing that SHOULD be drawn was `Edge.label` — already in
  the schema, authored, sparse, read in one place and rendered nowhere — and it draws now.
  `docs/roadmaps/45-an-edge-you-can-aim.md`
  `docs/roadmaps/44-the-board-reads-at-every-distance.md`

- ~~**The starter designs have no topological width.**~~ — **done.** Four scenarios with
  real branching, component coverage from 4 of 14 to 12 of 14, every figure re-measured.
  This turned out to be the fix for the bullet above as well as for itself.
- ~~**The README still opens in the old order.**~~ — **done**, canvas → files → gate, with a
  recording at the top. The two landed together as this entry said they should.

### Rejected

- ~~Interview prep as the target market~~ — occupied by a free product with a working
  simulator. Scenarios kept as onboarding; the wedge abandoned.
- ~~Generous free tier as differentiation~~ — the competitor is already free.
- ~~"Systems simulator that ships with interview scenarios"~~ — this positioning was
  based on the belief that another project didn't simulate. It does. Retracted.
- ~~Art direction as primary differentiator~~ — a prettier renderer does not beat a free
  product with the same mechanics and better pedagogy. Aesthetics multiply a
  differentiated product; they don't substitute for one.
- ~~UX polish as differentiation~~ — UX advantage compounds with usage frequency, and a
  practice tool is opened ten times. Superseded by UX-as-capability (§6), which the
  pivot to daily-use team tooling now actually supports.
- ~~Isometric / pixel art~~ — see §6.

### Open source

Not an acquisition lever — most users never look at the repo, and it lets a competitor
read your simulation model while you can't read theirs.

~~It _is_ worth doing for two reasons: credibility/portfolio value, and the
schema-as-standard play — declarative files let contributors extend the tool without
touching the engine, and the format itself becomes the thing people build on.~~

**Schema-as-standard is dropped — decided 2026-08-07, alongside registry-as-moat
below.** It was always the weaker of the two claims: registry-as-moat only needed
strangers to contribute files, where schema-as-standard needed strangers to adopt the
file format in tooling of their own — a higher bar, presupposing a level of traction
nothing here has yet, and never subjected to a corpus test the way `Expr` or
`Matcher.path` were. Whatever open-sourcing is worth doing now rests on credibility and
portfolio value alone. **Whether that's still reason enough is open** — see
ADR-016.

#### The moat argument, three phases of evidence later — 2026-08-02, closed 2026-08-07

**It was not being borne out, and the registry stayed anyway, on a narrower
justification.** Recorded rather than edited away, because the reasoning is what
matters.

The claim was that declarative files let contributors extend the tool without touching
the engine. Every rule shipped so far needed an engine change to be expressible.
Phase 3 widened `NodePredicate` from one field to six — _"the rule language could see
less than the user could"_. The second math audit added `NodeState.skewPenalty` so
`datastore.hot-partition` could say what it meant. `cache.on-write-path` needed
`EdgePredicate.carriesKind`, `RuleContext.segmentKinds` and `segmentKindsFrom`. **Zero
rules were ever added as pure data.**

Asked at the 2026-08-02 gate: keep rules as YAML anyway, on a justification that does
not depend on contributors ever existing. `message` and `explain` are prose, the corpus
holds them to an editorial standard (`explain` teaches rather than scolds, and is
longer than `message`, which a test checks), and YAML is a better place to write and
review prose than a TypeScript string literal. That justification survives on its own;
calling it a moat did not.

**Closed 2026-08-07: registry-as-moat is dropped, not re-asked at twenty rules.** The
2026-08-02 note left the question open pending more evidence; three phases at zero
pure-data rules is the evidence, and waiting for seventeen more to confirm the same
result delays saying so without changing the answer. Dropping the moat claim leaves
invariant 9 untouched — `ComponentDef` params set numbers, never behaviour, is a safety
and reviewability call independent of who's contributing. What it does change: no
future effort goes toward making the registry format friendly to strangers — no public
contribution guide, no schema export, no contribution CLI — since neither the registry
nor the schema is carried as a growth lever anymore. That effort is better spent on the
axis §2 already ranks first: your own system, your own numbers.

---

## 3. Schema

Full spec in [`SCHEMA.md`](../reference/SCHEMA.md); schema in [`packages/kzkt/src/design/design.ts`](../../packages/kzkt/src/design/design.ts) — each context owns its own types, and there is no barrel.

Four schema files — three registry entries contributors write (`ComponentDef`, `Rule`,
`Scenario`) and one design the user authors (`Design`). All plain data, all diffable, none
containing renderer state. The engine hardcodes none of them.

**The one constraint that makes it work:** the solver simulates **seven archetypes**
(`client`, `proxy`, `service`, `datastore`, `cache`, `queue`, `stream`). Contributors
pick an archetype and set numbers; they never write behaviour. Without this the
component format becomes a programming language, and then you're sandboxing user code in
a diagram tool. Adding an eighth archetype is an engine change and should be rare.

### The escape hatch, and whether it should exist — OPEN

The schema carried a narrow escape hatch: `Expr`, written `{ expr: "50000 *
params.shardCount" }`, evaluated with only `params` / `replicas` / `workload` in scope.
No loops, calls, or assignment. It let a capacity number be a function of how a node is
configured rather than a constant.

It has been removed rather than implemented, because the evidence for it did not
survive contact with the corpus:

- **Nothing used it.** Every capacity value in every seed component is a plain literal.
- **Both documented examples are already archetype behaviour.** `"50000 *
params.shardCount"` — but the solver already computes datastore capacity as `replicas
× rpsPerReplica × shards ÷ (1 + keySkew)`. `"params.hitRate > 0 ? 200000 : 0"` — but
  the cache archetype already applies `offered × (1 − hitRate)`, and that expression is
  dubious anyway; a cache with a zero hit rate does not have zero capacity.
- **`affects` is the mechanism.** Every param already declares which solver field it
  feeds. That is how `shardCount` and `keySkew` reach the solver today, declaratively,
  with no expression language.

It is also more expensive than the milestone doc assumed. A formula over `params`
depends on a node instance, so it cannot be resolved at load — it means parsing at load
_and_ evaluating at solve, across two layers, with a tokeniser, a parser, an AST and a
sandbox behind it.

So the question is not "how do we build it" but:

> If a component cannot be expressed with an archetype plus `affects`, is that evidence
> of a missing expression language, or of a missing archetype?

`SCHEMA.md` already argues the second — a programming language in your data files means
sandboxing, versioning and a contribution bar nobody clears — which makes the hatch a
hole in the constraint the whole registry design rests on. The counter-argument is real
though: seven archetypes is a bet that seven is enough, and the hatch is the pressure
valve for when it isn't.

**Decided at the Phase 2 gate, 2026-08-01: it stays removed.** Phase 2 applies no pressure
to it — retries, timeouts and breakers are plain numbers on edges, not capacity formulas,
so the archetype question never arises. The answer to the question above is therefore "not
yet demonstrated either way", and the honest thing was to record that rather than build a
sandbox against a hypothetical.

Reinstating stays additive — one arm on the `NumericValue` union, which is kept as a named
alias at every position such a value could occupy precisely so this stays a one-line change.
Until then a component that writes one gets a loud failure naming the field, which is the
honest behaviour for a hatch that does not exist. **Re-ask when a real component cannot be
expressed by an archetype plus `affects` — not on a schedule.**

### The same precedent, applied to `Matcher.path` — REMOVED at the Phase 3 gate

_(2026-08-01.)_ `Matcher` carried a `path` arm — a sequence of alternating node and edge
predicates, matched by walking the graph. It was declared in the first schema draft, before
there was a rule corpus to test it against, and nothing ever imported it.

Cut on the same basis as `Expr`, and it is worth naming the pattern rather than treating
this as a second isolated incident. Both were general mechanisms specified ahead of the
concrete need. Both survived review because generality is hard to argue against in the
abstract. Both fell the moment someone wrote down what the corpus actually required — for
`Expr`, that every capacity value was a literal; for `path`, that every candidate rule wanted
exactly one thing from it: the node at each end of an edge.

So `EdgePredicate` gained `from` and `to` instead. That is the fixed node → edge → node shape,
at the one position it is wanted, with no walker and no backtracking — and the net schema
change is smaller than the arm it replaces. Longer paths stay unexpressible.

**Re-ask when a real rule cannot be written without a walk.** Reinstating is one arm, the same
as `Expr`. The general lesson is the one worth keeping: in a data format, the cost of a
mechanism nobody has used yet is not the code, it is that contributors can write documents
against it which parse, validate, and do nothing.

Notable decisions:

- **`caveats`** on components — what the thing does _not_ do. Cheapest known defence
  against fluent nonsense. Stolen from another project. Named `doesNot` until renamed at the Phase 11
  gate; same field, same job.
- **`affects`** on params — every parameter declares which solver inputs it feeds. Params
  affecting nothing are annotation only, and honestly labelled as such.
- **Text params never touch the solver.** Implementation notes bridge the deterministic
  layer and the language layer. The grader reads them; the maths ignores them. Keeping
  that boundary sharp stops LLM plausibility leaking into the numbers.
- **`keySkew`** on sharded datastores — makes "just add replicas" visibly fail, up to
  the shard count. Past it each partition gains a copy and machines start counting
  again; `docs/reference/SCHEMA.md` has the correction and why two earlier formulas could not
  express it.
- **Groups carry tags** (`deployment`, `trust_zone`, `ownership`, `logical` suggested,
  never exhaustive). An untagged group is a rectangle. Half the interesting checks need
  this and it can't be inferred later.
- **`owners`** on nodes — unused by the solver, carried anyway. Bus factor, unowned
  services, boundaries that cut across teams. One optional field now; a migration later.
- **Layout is a sidecar.** Test: deleting `layout` entirely must leave a valid, simulable
  design.
- **Capacity numbers carry a confidence tier** (`benchmarked | vendor_claim |
rule_of_thumb | estimate`, + optional url/note), scoped to `capacity` only. Motivated
  by contribution review more than user trust: `rpsPerReplica: 40000` in a PR is
  unreviewable without one, and an open registry that accepts everything is unreliable.
  Surfaces on request in the derivation panel (§6); hedging findings by tier later.
- **Share links are a dense export.** ~~With a content hash~~ — the hash was dropped 2026-08-11; see ADR-004. Sparse storage needs the
  registry, so exports embed the resolved capacity actually used — reproducible forever,
  no infrastructure, and recipients see what the sender saw. Hash covers the canonical
  semantic form with `layout` excluded, which also gives free diff short-circuiting and
  a solve cache key. Recipients stay pinned until they explicitly take current defaults.
  The hash is an identifier, **not** a capability.
- **Traffic is a per-segment vector**, not a scalar. Open set of segments declared in the
  workload, each naming its own source node so batch and analytics can enter mid-graph.
  `BySegment<T>` carries per-segment fanout, share, timeout and retry.
- **Params are sparse.** _(RESOLVED 30 Jul.)_ A design stores only what the user touched;
  registry defaults resolve at solve time. Defaults then improve retroactively, diffs
  stay readable, and `default` vs `stated` provenance is free as absence vs presence.
  Cost: designs aren't self-contained, hence `registryVersion` pinned in `SolveInput`.
  A self-contained design is an export format, not the storage format.
- **Provenance is deferred, not rejected.** Only `measured` and `derived` need storing,
  and import is post-v1. Shape agreed — a sparse sidecar map on `NodeInstance` and
  `Edge`, with timestamps so stale imports can be greyed out rather than presented with
  false confidence. Purely additive, so it costs nothing to wait. _(My earlier claim
  that this was an expensive retrofit was wrong — it only would have been under the
  dense convention.)_

---

## 4. The solver

Without retries, load propagation is a single forward pass: from the entry node,
multiply by each edge's fan-out, compare against ceilings, mark saturation, sum the
synchronous path for latency. A few hundred lines. Already beats a whiteboard.

**With retries it becomes a fixed point.**

```
attempted(e) = base(e) × (1 + expectedRetries(e, failureRate(target)))
```

Offered load depends on downstream failure rate; downstream failure rate depends on
offered load. Iterate until stable. Three consequences:

1. **Cascading failure is emergent, not scripted.** Node saturates → latency passes the
   caller's timeout → caller retries → load rises → deeper saturation. You don't build a
   "cascade" feature.
2. **The retry storm is amplification at a settled solution — not non-convergence.**
   `expectedRetries` is bounded by the attempt budget and `served` is bounded by
   capacity, so a cycle containing anything with a ceiling is bounded too. A retry
   storm **converges**, to a terrible fixed point: failure high, multiplier pinned at
   the budget, mutual saturation. `solve()` reports a four-way `outcome`
   (`"settled" | "growing" | "oscillating" | "unfinished"`); `solve.retry-storm` fires
   when `outcome === "settled"` and some edge's amplification is over threshold into
   an already-saturated node. Non-convergence — `outcome: "growing"`, reported as
   `solve.did-not-converge` — means something narrower and less interesting: a cycle
   with no ceiling anywhere. Either way this is the single most valuable output the
   engine can produce, and it comes free with the algorithm. See `docs/roadmaps/02-retries.md`
   §4, landed.

3. **Circuit breakers become legible.** A breaker caps the iteration. Add one, watch the
   same design converge. No LLM prose teaches that as well.

Backpressure works the same way — bounded `concurrency` and `queueDepth` mean a saturated
node rejects rather than queueing forever, and rejection propagates upstream as error
rate. Little's Law does most of the work.

**Explicitly not building:** discrete-event simulation with real queues and packets. Far
more work, demos beautifully, and is a trap — the input parameters can't be supplied
accurately enough to justify it.

**Also declined: an OOP rewrite (Node/Edge/Graph classes wrapping the computation).**
Floated during the Milestone 5 `solver/` file consolidation as a way to fix files whose
names didn't say what they held, then explored briefly and dropped before any code
landed — too large and too high-risk to bundle with a reorganization: it would touch the
shape of the solving algorithm itself, not just where code lives, and it contradicts the
pure-function convention held everywhere else in `design/`, `board/`, `render/`,
`scenario/`, `registry/` and the rest of `simulation/`. The file-level fix — group
functions by role rather than surface topic — landed instead: `graph.ts`/`edge.ts`/
`node.ts`. If OOP is revisited, it needs its own deliberate decision and its own plan,
not a ride-along on a file move.

---

## 5. Architecture

Structure borrowed from another project, which got it right:

```
state/        types, store, mutation actions      ← the document
render/       design, view builders, geometry      ← swappable
interaction/  pointer/keyboard state machine, camera
persistence/  local store, autosave, share encode
ui/           frame (React)
solve/        propagation, fixed point, rules     ← the differentiated part
```

_Left as proposed. The shipped layout diverged — `engine/` (with `solver/` inside it),
`render/`, `store/`, `components/`, `lib/` — and `CLAUDE.md` is the authority on it. What
survived from this sketch is the part that mattered: the renderer is swappable, the
document is headlessly mutable, and the solver is fenced away from both._

- **Renderer-agnostic by discipline.** No sprite coordinates in the model. Keeps the
  pixel-art-vs-vector decision reversible.
- **PixiJS for the canvas, React for the frame.** another project avoids React deliberately
  for perf, but their frame is trivial and ours isn't (scenario picker, inspector,
  advisory panel, grading view). React shell + Pixi canvas is the right split here.
- **Diverge on the ticker.** another project stops the Pixi ticker and renders on demand from
  a dirty set. Correct for a static editor, wrong the moment simulation runs. Need both:
  dirty-set for editing, live ticker for sim, switching between them. Annoying to
  retrofit — decide now.
- **Deterministic engine runs entirely client-side.** Only LLM narration needs a server.
  AI is an enhancement, not a dependency. _(The engine half holds and is invariant 12's
  reason for keeping the registry in the bundle. "Works fully offline" does not — see
  below.)_
- ~~**No-backend v1** (IndexedDB + compressed-URL sharing) is right for practice mode:
  zero infra, instant load, shareable designs.~~ **Reversed twice, and both are on the
  record.** Phase 1.5 added Next, Auth.js and Postgres; Phase 9 then removed the
  signed-out mode altogether, so an account is required and IndexedDB is gone from the
  codebase. The reasoning for both is in `ROADMAP.md` under "Reopened once, on the
  record", and the current rule is `CLAUDE.md` invariant 12. Kept here rather than
  deleted, because this section is the 30 July design as it stood and a rationale
  document that quietly loses its reversals stops being one.

---

## 6. Interface

**Inspector is a sidebar, not a modal.** In a static editor a popup is annoying; in a
simulator it's disqualifying. The reason to touch a parameter is to watch what it does to
everything else — another project's own screenshots show the hit-rate slider covering the graph while
the DB drops 169% → 92%. You cannot occlude the system while the user pokes it.

- **Selection-driven, not node-driven.** Nodes, _edges_, and groups all get the same
  panel with different contents. Edges matter more here than anywhere else — timeouts,
  retries, breakers, fan-out and traffic segment all live on them. another project's edges appear to
  have no properties at all.
- **Show the derivation, not just the inputs.** `320%` is a claim.
  `38.4k rps ÷ (4 replicas × 3k) = 320%`, with contributing upstream edges listed and
  clickable, is an argument. Same anti-fortune-cookie principle as `caveats`, applied to
  UI. This is what makes people trust the numbers.
- **Insertion.** _(RESOLVED 30 Jul.)_ Drag from a node's output port and release on empty
  canvas → a menu filtered by that port's `accepts`. Primary affordance. `/` command
  palette as the accelerator. A full categorised panel exists but is closed by default.

  Rationale is frequency: in a drawing tool you add shapes constantly, so a palette is
  hot and deserves space. Here you place ~15 nodes and then spend the session tuning,
  running and reading. The palette is a _setup_ tool, not a working tool — it shouldn't
  hold 280px for the 90% of the session you're not adding anything. Contextual insertion
  also matches how people build: you rarely place an orphan, you extend from something.

  Three consequences, all now in the schema:
  - **`ports` is required.** It's load-bearing UI, not validation — without it the
    insertion menu has nothing to filter on.
  - **`accepts` ranks, never forbids.** Valid targets sort to the top, `show all` sits
    below. Blocking a connection is a gate, and gates contradict always-simulable. Let
    someone wire a cache to a load balancer, then have a Rule say it's odd.
  - **New designs are seeded with a `client` node.** Contextual insertion can't place the
    first one, and `TrafficSegment.source` must name a node — an empty design can't carry a
    workload at all. Schema-implied, not convenience.

- **Pan on selection** so the selected node clears the panel — otherwise occlusion is
  reinvented with better manners.

**Advisory must not nag.** Severity-ranked, collapsed by default, plus explicit
interrogation modes: _what breaks if this dies_, _where's my bottleneck at 10×_, _compare
this to before I added the queue_. Ship six rules, not sixty.

### UX as capability, not polish

Polish is a weak wedge here. UX advantages compound with usage frequency — Linear beat
Jira because people live in Jira daily, so 5% less friction is worth thousands of hours.
A candidate opens a practice tool maybe ten times before an interview loop. Nobody
switches from a free tool that works to a smoother one they'll use twice more.

The defensible version is UX that **unlocks capability**. The modal isn't ugly, it stops
you performing the core loop. Missing edge properties isn't a rough edge, it means
timeouts, retries and breakers cannot be expressed at all. Test every idea against: does
this let someone do something they couldn't, or does it just feel nicer?

Committed:

1. **Edge properties** — where the whole failure model lives
2. **Derivation on demand** — why is this 320%
3. **Design diff** — two topologies, one pinned workload, side by side
4. **Run history** — six changes ago p99 was 340ms; here's how it moved
5. **Your own numbers** — still the biggest

### Undo, diff and history are one mechanism

(3), (4) and real undo need the same thing: an append-only log of serialisable commands
over a snapshottable design. Built the usual way — an ad-hoc stack of inverse operations —
you get undo, then rebuild the machinery twice more.

This forces two structural decisions:

- **`solve` must be pure.** `solve(design, workload, registryVersion, trafficFactor)` with
  no ambient state, no clock, no unseeded RNG. Then results are never stored, only
  re-derived, so history stays small and diffs are exactly attributable. Pin the registry
  version or a contributor editing `cache.yaml` silently rewrites recorded history.
- **Workload is not part of the Design.** Corrected from the first schema draft. "Same
  workload, different topology" and "same topology, different workload" are both
  first-class; embedding the workload makes each require surgery. It's a pinned input to
  `solve`.

Also from day one: the solver emits a `Derivation` per node — equation, named terms,
contributing upstream edges — not just the final number. Retrofitting means re-running
instrumented, and by then trace and computation have drifted.

### Art direction — SUPERSEDED by `docs/reference/UI.md`

> **`docs/reference/UI.md` is canonical for the visual language.** This section is kept because it
> records the reasoning that chose vector over isometric and pixel art, which still holds —
> but **its camera decision is dead.** It says "DECIDED: pitched, not flat top-down" and lists
> three consequences as "all now live": a grid converging to a vanishing point, tilted group
> planes as literal elevated floors, and zoom as a dolly at constant focal length. The pitched
> camera went on 2026-08-03 (ADR-002) and none of the
> three survives. Read the text below as the record of a decision that was reversed, not as a
> description of the code.

### Art direction — DECIDED 30 Jul, camera REVERSED 2026-08-03

_(30 Jul.)_ another project's direction: dark, spatial, grid-backed, tilted group planes,
a frame that collapses to a contextual bar. Isometric and pixel-art both dropped.

**Camera — DECIDED: pitched, not flat top-down.** _(30 Jul, after reading the
reference.)_ This section ruled out isometric and pixel art but never actually settled
whether the canvas is flat. It is not. The board plane is z = 0 in a 3D world, projected
through a pinhole camera pitched down at it, so the grid converges to a genuine vanishing
point and "tilted group planes" are literal elevated floors rather than a metaphor.

The reason this had to be decided rather than deferred: another project's entire visual
vocabulary — the glow, the extruded pedestals, the rim halos, the depth fade — is _earned_
by its camera. Each effect encodes real spatial information. Imported into a flat
top-down tool the same vocabulary reads as decoration, which is the failure mode where a
systems tool looks like a screensaver. Taking the aesthetic without the camera would have
been taking the part that doesn't work.

Three consequences, all now live:

- **Everything derives screen geometry from a projector.** There is no single container
  transform that expresses a perspective projection, so the world container stays at
  identity and views reproject when the camera changes. Retrofitting that onto a
  transform-based renderer is a rewrite.
- **Picking stays in world space, as an unprojected ray.** another project hit-tests in
  _screen_ space because a ground-plane test is wrong once tokens are elevated — but that
  couples picking to the projector and forces every candidate through a projection.
  Unprojecting the pointer at the relevant height and intersecting in world space keeps
  the invariant and avoids the coupling.
- **Zoom is a dolly at constant focal length**, not a change of field of view. That pins
  the horizon so the board does not appear to fold while zooming.

This follows from the pivot rather than from taste. Isometric caps usable density
around ~30 nodes and reads as playful — which suited practice mode, which is gone.
Vector goes dense, prints, embeds in docs, and scales past 80 nodes, which is what a
team tool needs.

**⚠️ Reimplement, don't copy.** another project has no LICENSE (all rights reserved). The
aesthetic direction is free to take — dark canvas, grid, contextual property bar and
keyboard-first tooling are generic UI vocabulary, and the state/render/interaction
split is a pattern, not expression. The code is not. Note the irony: another project, the one
released under the Unlicense, is the one we're not using.

**What this costs, and how to compensate.** The strongest argument for isometric was
that a system _behaving_ wants to be watched, and vector diagrams want to be read. That
argument still stands — so buy the motion back deliberately:

- animated dash offset along edges, rate proportional to RPS
- edge weight proportional to throughput, colour temperature for utilisation
- the node face as the instrument: fill bar + % + latency

another project's screenshots prove flat vector is perfectly legible for state — their saturation
reads instantly off a plain rectangle with a bar. What's lost is charm and
screenshot-shareability, not clarity. Given the target is now teams rather than
candidates, that's the right trade.

**Freed up:** no art pipeline (weeks), and density headroom for large graphs. The
renderer-agnostic discipline in §5 stays, but as insurance rather than a live plan.

---

## 7. Build order

**The sequence and its current state live in [`ROADMAP.md`](../../ROADMAP.md).** This
section keeps only the reasoning behind the order, so the two cannot drift.

**Why solver before everything.** Steps 1–2 — forward-pass propagation, then retries
and the fixed point — are the differentiated part. Everything after is table stakes a
competitor already ships. Building rules or scenarios first would produce a worse
version of a free product with none of the thing that makes this one worth using.

**Why per-segment from the very first commit.** Scalar→vector is the one retrofit that
touches every line of the solver. Doing it later is not a refactor, it is a rewrite,
and it buys the finding a scalar can never produce: _"this store is at 320%, of which
78% is analytics reads."_

**Why the fixed point is step 2 and not step 5.** It is where cascading failure stops
being a feature you build and starts being something the algorithm produces. Deferring
it means shipping a forward-pass toy and discovering late that the interesting output
was always downstream of iteration.

**Why the first milestone is deliberately unambitious.** It exists to answer one
question — is watching a database saturate fun to poke at? — before anything is built
on the assumption that it is.

---

## 8. Risks

- **The interview-prep wedge is occupied by a free product with a working simulator.**
  This is the big one. Every plan should be tested against "why wouldn't they just use
  another project?"
- **"Execution" is a bet on yourself, not a moat.** It's a real category — Linear beat
  Jira on it — but it usually wins with distribution or capital behind it. Solo dev
  out-executing solo dev is a coin flip. Mitigate by making it concrete: the three axes
  in §2, not a vibe.
- **The `Chaos` tab is unexamined.** May already close the failure-analysis gap.
- **Team mode needs real data to be useful**, and repo/IaC import is hard. Without it the
  diagram goes stale in a month and gets abandoned like every other one.
- **Scope is large for one person.** §7 exists to keep steps 1–2 shippable alone.
- **another project has no licence.** Resolve before lifting anything.

---

## 9. Open questions

All three prototype-blocking decisions are resolved (traffic segments, sparse params,
insertion affordance). What's left is answerable better with something running.

_**The 30 July list, kept whole and struck as it was answered** — the same treatment §5 gets,
and for the same reason: a rationale document that quietly loses its history stops being one.
`docs/adr/` holds what these settled into; this is where they started. Read a struck
line for what it was asked about, not for what is open now._

**Schema**

- ~~Migration strategy for `schema: "sdc/thing@1"`~~ — **investigated 2026-08-30, and it named
  the wrong file.** Components, rules and scenarios never leave the package, so their literal is
  the right shape for a file shipping inside the build that reads it. The design format was
  already finished. What is load-bearing and unversioned is `kzkt.config.yaml`, which is in every
  adopting repository. `docs/evidence/scope-format-versions.md`.
- ~~Registry validator~~ — **resolved, as schema checks rather than a separate script.** A
  malformed component fails at build naming the file and field, where a contributor sees it,
  rather than in review.
- Canonicalisation spec: key ordering, number normalisation, float handling. **Narrowed, not
  closed** — `design/canonical-form.ts` settles the storage path, and what is still open is
  agreement across independent implementations, which the CLI and the app now are.
- ~~Async latency~~ — **resolved.** `Edge.awaited` puts a genuinely-waited-on async edge
  back on the caller's budget, widening the walk's own recursion set rather than adding a
  second mechanism next to it. `docs/roadmaps/07-async-latency-semantics.md`.
- Stream fan-out: one message to N consumers doesn't cleanly express as `fanout` on a
  single edge. Only matters if streams are in v1.

**Product**

- ~~Name.~~ — **KZKT, 2026-08-10.** `CLAUDE.md` has why the vowels are missing.
- ~~Do scenarios survive as onboarding and demo material?~~ — **yes, scoped narrower than
  "onboarding" implies.** Phase 4 shipped `Scenario` as a loadable problem; Phase 4.5 added the
  withhold-until-submit gate. `docs/roadmaps/04-a-scenario-becomes-a-loadable-problem.md`.
- Does team mode ever import from anywhere — repo, IaC, OTel? Shapes the roadmap story
  more than the v1 code. _(Half-answered by events: Phases 8 and 10 shipped Kubernetes and OTel
  import for everyone, so the question is now only about team mode's own story.)_
- ~~Where does cost modelling sit: day one, or after the solver settles?~~ — **Phase 5, as
  dimensionless units rather than currency.** `solve()` never sees a currency; `scenario/slo.ts`
  converts. `docs/roadmaps/05-fallbacks.md`.

**Housekeeping**

- ~~Ask another project about the another project licence.~~ — **asked, and permission given**, recorded
  2026-08-29. `CLAUDE.md`'s "Do not" section has what the permission does and does not license,
  including that borrowed code is still reimplemented against our own types.
- Watch the `Chaos` / `QUICK CHAOS` section of the another project video — it may already close the
  failure-analysis gap this bets on.
