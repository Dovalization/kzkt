# Positioning

Who else is in this space, what is left that they do not do, and what could still go
wrong. This is what is true about the market rather than about the product.

**The decisions that came out of it are ADRs.** ADR-007 is the target, ADR-016 the
licence, ADR-017 the funnel, ADR-036 what UX has to buy. What stays here is the survey
they rest on, which goes stale on its own schedule and is worth re-reading before any of
them is re-argued.

### The landscape

**Prompt-to-diagram tools** (Lucidchart AI, another project, another project, another project,
Miro). You describe a system in English, an LLM draws it. These are _generation_ tools.
They produce pictures with no model underneath. Not competitors — different product.

**another project** (`another project`). Browser-only canvas: shapes, auto-snapping
lines, ~80 architecture icons, IndexedDB autosave, URL sharing, no backend. PixiJS v8 +
nanostores, no React. **Zero semantics** — Redis is a picture of Redis. This is the
substrate, not a competitor. Architecture reference, and the visual reference for the
dark spatial direction.

**No LICENSE file, and the author gave permission anyway** _(2026-08-29)_. This paragraph
used to end "cannot legally fork or lift code into anything commercial", on the correct
reading that a repository with no LICENSE is all rights reserved: public visibility on
GitHub grants viewing and forking within GitHub, not a licence to copy elsewhere. **The
permission is what changed it, not the repository being public** — do not generalise this
to the next unlicensed repository, where no permission exists. Borrowed code is still
reimplemented against our own types and invariants, for a reason that is not the licence:
this codebase's fences and command model are why its parts compose. `CLAUDE.md` carries
the live version of this rule.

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

## Risks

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
