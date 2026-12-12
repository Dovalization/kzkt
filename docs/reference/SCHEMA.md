# KZKT — schema v0.1 (draft)

Four schema files — one header, two very different lives. `ComponentDefinition`, `Rule` and
`Scenario` are **registry entries**: contributors write them, the build validates them,
and nothing mutates them at runtime. `Design` is **what the user drew**: authored in the
app, mutated by commands, and the only one of the four with undo, a canonical form and a
save. What they share is `SchemaFileBase` — `schema:`, `id:`, `meta:` — and not much
else, which is why "document" means the `Design` here and nothing else: it is what
`documentSlot` and `StoredDocument` are about.

It was called `Scene` until 2026-08-05. A scene is a screen you are on — the menu, a
draft, a scenario — which is what the word means everywhere else in this app, so the
thing the user authors could not keep it.

All plain data, all diffable, none containing renderer state.

| Kind                  | What it is                  | Who writes it        |
| --------------------- | --------------------------- | -------------------- |
| `ComponentDefinition` | what a block _is_           | contributors         |
| `Rule`                | a static check              | contributors         |
| `Scenario`            | a problem + workload + SLOs | contributors         |
| `Design`              | the system being designed   | the user, in the app |

The engine hardcodes none of them. Adding Elasticsearch, or "Design Dropbox", or a
check for unbounded queues, is a pull request against a folder.

---

## The one constraint that makes this work

A component format that can express arbitrary behaviour is a programming language,
and a programming language in your data files means sandboxing, versioning, and a
contribution bar nobody clears.

So the solver knows how to simulate **seven archetypes**: `client`, `proxy`,
`service`, `datastore`, `cache`, `queue`, `stream`. A contributor adding Memcached
picks `cache` and sets numbers. They never write behaviour.

Adding an eighth archetype is an engine change and should happen roughly never.
If you find yourself wanting one, the honest question is usually whether the thing
you're modelling is really a `service` with unusual parameters.

There was a narrow escape hatch — `Expr`, written `{ expr: "50000 * params.shardCount" }`
and evaluated in a sandbox with only `params`, `replicas` and `workload` in scope. It is
**not implemented**, and as of the Phase 2 gate it stays that way: nothing in `registry/`
used it, and both of its documented examples turned out to be behaviour the archetype
already provides. See `docs/evidence/design-doc.md` §3.

Until then `NumericValue` is a plain number, and the pressure the hatch was meant to
relieve shows up instead as the honest question of whether an archetype is missing.

---

## Traffic segments

Load propagates as a **per-segment vector**, not a scalar. Segments are an open set
declared in the workload — `read`, `write`, `batch`, `analytics`, whatever a scenario
needs — so a third segment never requires a schema change.

Each segment names its **own source node**. This is the part that's easy to miss: batch
and analytics traffic almost never arrives through the front door. It comes from a
scheduler, a worker, a replication process. If load could only enter at one entry
point, you couldn't express the most common third segment even after adding it.

Rates are either a `share` of the headline `workload.rps` or an absolute `rps`. The
traffic slider multiplies the headline, so shares scale with it and absolutes don't —
which is correct: turning up user traffic doesn't make your nightly rollup busier.

Edges declare `carries: string[]` (omit for all), and `ByRequestClass<T>` handles
per-segment `fanout`, `share`, `timeoutMs` and `retry`. One helper rather than
parallel fields. Per-segment fan-out is not a nicety — it's the case that was
inexpressible before: a timeline write fans out to 150 followers, the analytics
rollup reading the same edge fans out once.

Costs roughly 20% more solver code. Buys the finding a scalar can never produce:
_"this store is at 320%, of which 78% is analytics reads."_ That points at a fix.
"320%" alone doesn't.

`share` survives only as a branching mechanism — one node splitting a segment across
two paths — rather than doing double duty as the read/write split.

**A node's fleet can grow with the load.** `autoscale: { maxReplicas, targetUtilisation? }`
is opt-in and absent means a fixed fleet — which is what every design was, and why the
traffic slider used to move latency and errors and never the bill.

The scaler sizes for the load it is OFFERED against a per-replica rate, and is deliberately
blind to the shard skew and the replication cost `toCapacity` knows about. That blindness is
the point rather than a simplification: a planner cannot see that one partition is taking
most of the traffic, so a hot-partition store scales to a sensible count and still
saturates. Chasing the penalised figure instead would scale to the ceiling forever.

So autoscaling REVEALS. The tiers that can grow stop being red and the one that cannot is
the only thing left, where a fixed fleet at high traffic reports a wall everywhere and says
nothing about which one to touch.

**A value can say what it rests on, and a node can hold what production shows.**
`provenance` has three sources: `measured`, `derived` and `assumed`. An import writes
`assumed` on each value that its input does not state, and an edit removes the entry, because
the value then rests on the user (ADR-040). `Provenance` lives in `primitives.ts`, because
the design and the workload both carry one.

`observed: { rps?, p50Ms?, p99Ms? }` on a node is an output of the real system. The solver
never reads it, and `tests/solve.test.ts` holds a solve identical with it present and
absent. The board shows the figures beside its own.

**`networkMs` is the one numeric field on an edge that is deliberately NOT `ByRequestClass`.**
Propagation delay belongs to the link: reads and writes to the same replica in the same
region pay the same round trip, and a per-segment control would invite somebody to state
that their writes take a longer route than their reads. Payload size does differ by
segment, which is what `ByRequestClass` would be right for — that is a bandwidth model, and
there isn't one.

It exists because the tool claims to find "sync chains that can't meet a latency budget"
and could not: the same design in one rack and split across an ocean solved to the same
p99, since every hop was free. It is spent INSIDE `timeoutMs` rather than added to it,
because a caller's timer starts when it sends — so a budget at or below the round trip is
a call that cannot succeed, and the board flags that pairing rather than waiting for the
error rate to say it.

---

## The solver, and why retries change everything

Without retries, load propagation is a single forward pass: start at the entry node,
multiply by each edge's fan-out, compare against each node's ceiling, mark what
saturates. Sum the synchronous path for latency. A few hundred lines, instant, and
it already beats a whiteboard.

**With retries it stops being a forward pass and becomes a fixed point.**

Offered load on a node depends on the failure rate of its downstream services. The failure rate
of its downstream services depends on their offered load. So you iterate:

```
attempted(e) = base(e) × (1 + expectedRetries(e, failureRate(target)))
```

until the numbers stop moving. Three consequences, all good:

1. **Cascading failure is emergent, not scripted.** Saturate a node → its latency
   rises past the caller's timeout → the caller retries → offered load rises →
   deeper saturation. You don't write a "cascade" feature. It falls out.

2. **The retry storm is amplification at a converged solution, not non-convergence.**
   Bounded attempts and bounded capacity mean a retry storm _converges_ — to a
   terrible fixed point, not a runaway. `retry.storm` fires when `status` is
   `"converged"` and some edge's amplification is over threshold into an already-
   saturated node. Non-convergence (`status: "diverging"`) is the narrower, less
   interesting case: a cycle with no capacity ceiling anywhere in it, reported as
   `solve.did-not-converge`. It comes free with the algorithm either way. Corrected
   from the original claim ("non-convergence is the retry storm") once
   `docs/roadmaps/02-retries.md`'s step 4 landed and the closed-form arithmetic showed the
   claim didn't survive contact with it.

3. **Circuit breakers become legible.** A breaker is the thing that caps the
   iteration. Add one and watch the same design converge. That's a lesson no amount
   of LLM prose delivers as well.

Backpressure works the same way: bounded `concurrency` and `queueDepth` mean a
saturated node rejects rather than queueing forever, and the rejection propagates
upstream as error rate. Little's Law does most of the work.

Cap iterations (~50) and treat the cap as divergence rather than failure.

---

## Notes on specific decisions

**`caveats` on components.** A list of what the thing does _not_ do — "a cache does
NOT help writes". Cheapest known defence against fluent nonsense, and it teaches
more per word than three paragraphs of definition. Named `doesNot` until the Phase 11
rename; the field's job never changed, just its name.

**`affects` on params.** Every parameter declares which solver inputs it feeds.
Params affecting nothing are annotation only. This keeps the simulation honest:
you can always tell which knobs move the numbers and which are commentary.

**Text params never touch the solver.** The "implementation notes" field is the
bridge between the deterministic layer and the language layer. The grader reads it;
the maths ignores it. Keeping that boundary sharp is what stops the LLM's
plausibility from leaking into your numbers.

**`keySkew` on sharded datastores.** The parameter that makes "just add replicas"
visibly fail to fix a hot partition. Worth having on day one, and **true in the range
anyone is actually in rather than universally** — a correction the model only became
able to express on 2026-08-31.

A partition is readable from every machine holding a copy of it, and copies are
`replicas / shardCount`. So on a four-partition store the second, third and fourth
machine do nothing for the hot one — the claim above, exactly — and the eighth is the
first that gives it a second copy, from which capacity scales linearly. What never
scales is the WRITE: one leader per partition, charged as `writeCostMultiplier`.
Two formulas preceded this one and neither could say the difference: the first let
replicas relieve skew all the way, the second let them relieve it not at all.
`docs/evidence/scope-sharding.md`.

**Rule predicates are local, and `hasDownstream` is the third exception.** Every clause
on `NodePredicate`/`EdgePredicate` asks about one node or one edge — a document field, or
a figure the solver put on it. Three ask about a relationship: `crossesGroup`, which
compares the groups its two endpoints belong to, `crossesOwnership`, which asks whether they
share an owner (ADR-048), and `hasDownstream`, which asks whether a node has an outgoing edge at all.

`crossesGroup` and `crossesOwnership` read document fields, so they never touch the graph. `hasDownstream`
does, and it is the one predicate about SHAPE — which is why it is a boolean rather than
the `outDegree` a generaliser would reach for. Nothing has asked for the number; what the
asks after a number would be are reachability and path length, and the matcher is set
algebra over the design in document order (`matcher.ts`), not a traversal. Phase 6
declined the same widening for group nesting, on the same reasoning: untested machinery
answering a question nobody has asked.

**Reachability arrived at phase 54 (A34, A42), and it lives in the context, not in the
matcher.** Six clauses ask about request types: `carries`, `carriesKind`, `fanout`,
`hasRetry`, `hasTimeout` and `timeoutHeadroomMs`. They read only the types that reach the
edge, and one type must meet all of them. `rules/reach.ts` walks from the source of each type
over the edges whose `getEdgeReach` is above zero. The rule context builds it once for each
evaluation, so the matcher stays set algebra. No rate enters the walk, so its answer is the
same at each position of the slider.

**Group nesting arrived at phase 54 too (A11).** A node is in the nearest group with the tag
that holds it, directly or through nested groups. `network.cross-zone-sync-call` asked the
question that Phase 6 waited for.

It exists because one rule could not be said without it. `cache.on-write-path` promised
every user that "every one of those writes still reaches the datastore behind it", and
on a cache with nothing behind it that is false — the writes reach nothing, because the
cache is where the data lives. That is `cache.is-the-store`, a different finding with a
different repair, and `Rule.message` is a plain string on purpose, so one rule cannot say
both. **Widen it when a rule needs the number, not because a number is more general.**

**Groups carry tags.** An open set — `deployment`, `trust_zone`, `ownership` and
`logical` are suggested starters (`SUGGESTED_GROUP_TAGS`), not an exhaustive enum, the
same open/closed split `TrafficSegment.id`/`kind` already draws. A group can carry
several at once ("trust_zone" and "payments-team" both apply to the same box), which a
single closed `kind` could not express. Tagged, it lets you ask what fails together,
what crosses a trust boundary, who owns this. Untagged, it is a rectangle. Half the
interesting checks need the field, and it cannot be inferred later.

**`owners` on nodes.** Unused by the solver. Carried anyway, because a graph that
knows which team owns which service can answer questions no other tool in this space
can — bus factor, unowned services, boundaries that cut across teams. Costs one
optional field now; costs a migration later.

**Layout is a sidecar.** Positions live apart from semantics, so a second renderer
keeps its own hints without forking the document. Test: deleting `layout` entirely
must leave a valid, simulable design.

**Params are sparse.** A design stores only what the user touched; registry defaults
resolve at solve time. Three consequences: defaults improve retroactively instead of
freezing at whatever they were the day a design was drawn; diffs stay readable rather
than noisy with untouched values; and `default` vs `stated` provenance is free as
absence vs presence. The cost is that a design isn't self-contained — it needs the
registry to be interpretable, which is why `SolveInput` pins `registryVersion`. A
self-contained design is an _export_ format, not the storage format.

**Provenance is written but not yet read.** Only `measured` and `derived` need storing
(the other two are encoded by absence/presence). Both importers stamp it — Kubernetes
`derived` on `replicas`, OTel `measured` on `fanout` — as a sparse sidecar map on
`NodeInstance` and `Edge`, timestamped with when the import ran rather than when the
value was observed. What is still unbuilt is the reader: the UI that greys out a stale
imported value rather than presenting it with false confidence.

**Ports are required, and `accepts` ranks rather than forbids.** Drag-from-port is the
primary insertion affordance, so ports are load-bearing UI and not just validation —
a component without them degrades the insertion menu to the full catalogue. But
`accepts` sorts the menu; it never blocks a connection. Hard-blocking is a gate, and
gates contradict the always-simulable principle. Let someone wire a cache to a load
balancer, then have a Rule say it's odd.

**Baseline numbers carry a confidence tier** — `benchmarked | vendor-claim |
rule-of-thumb | estimate`, plus optional `url` and `note`. Scoped to `baseline` only;
confidence is meaningless for an eviction policy. The real reason isn't user trust,
it's **contribution review**: a PR containing `rpsPerReplica: 40000` is unreviewable on
its own. Without a tier you either accept everything and the registry becomes
unreliable, or accept nothing and the openness is theatre. A tier is also more honest
than a bare citation — five years of running Redis justifies `rule-of-thumb` truthfully,
and that beats a stale benchmark URL presented authoritatively. Surfaces on request in
the derivation panel; hedging findings by tier can come later.

**A new design is seeded with a `client` node.** Contextual insertion can't place the
first node, and `TrafficSegment.source` must name one — so an empty design can't carry a
workload at all. Seeding is schema-implied, not a UI convenience.

**Both modes read the same Design.** Practice mode takes `workload` and `slos` from
the Scenario and withholds findings until submission. Team mode takes them from the
Design itself and streams findings live. Mode is a session concern, not a schema one —
if it ever leaks into the document format, something has gone wrong.

---

## Sharing and content addressing

Storage is sparse and needs the registry. **A share link is an export**, so it
dense-resolves — the capacity actually used gets embedded, and the link reproduces
forever with no infrastructure. Hosting every past registry version instead would be a
permanent operational burden for a benefit recipients don't want: if I open your link, I
want to see what you saw. A recipient's copy stays pinned until they explicitly choose
current defaults; neither silent default is acceptable.

Every design has a **canonical semantic form** — sorted keys, sorted id-bearing arrays,
normalised numbers, **`layout` excluded**. Nudging a node 4px must not change what a
design compares as; rearranging isn't redesigning.

A bundle used to carry a SHA-256 over that form. **It no longer does** — the hash was
dropped 2026-08-11 once an audit found nothing verified it (`ROADMAP.md`, "Reopened
once, on the record"). The form itself is unchanged and is what the diff and the solve
cache compare on, so reinstating a digest later is additive.

That one canonicalisation pays for two things:

- `DesignDiff`'s `differs` compares exactly this form, so an edit that cancels out
  reports as no change
- `solve` is pure, so the form is its cache key — and semantically identical history
  entries collapse without special handling

The two the hash used to pay for — integrity-checked share links, and a quotable
six-character prefix — went with it.

One accepted limit: node ids are part of the form, so regenerating ids changes what a
design compares as even when it is otherwise identical. Id-independent comparison is
graph isomorphism.

**Implemented** in `packages/kzkt/src/design/canonical-form.ts` as `toCanonicalDesignForm` (the whole
document, `layout` excluded) and `toCanonicalJson` (any value). Recursive key sort;
non-finite numbers throw rather than compare inconsistently.

**Id-bearing arrays are sorted**, which is what the paragraph above means by "sorted
id-bearing arrays". This was added in Phase 15: `removeNode`'s inverse re-adds a node by
appending, so without the sort an undo produced a design that compared as different from
the one it restored. Arrays whose elements carry no `id` keep their order — there is no
key to sort on, and order may itself be meaningful.

---

## Build order

**Sequencing and status live in [`ROADMAP.md`](../../ROADMAP.md)**, and the reasoning behind
the order in [`docs/evidence/design-doc.md`](../evidence/design-doc.md) §7. This file used to carry a five-step list of
its own, which is one more place for the plan to drift out of step with itself.

Phases 1 and 2 are the differentiated part. Everything after is table stakes.

---

## Open questions

_(Traffic segments, sparse params, insertion affordance, confidence tiers and
share/content-addressing: resolved — see above.)_

- **Versioning.** Every file carries `schema: "sdc/thing@1"`. Migration strategy
  still needed before anyone else's files exist in the wild — cheap now, expensive
  once there are contributions.
- ~~**Async latency.**~~ Resolved. `Edge.awaited` — a genuinely-waited-on async edge
  widens `DesignIndex.waitEligibleEdges`, the walk's own recursion set, exactly as if it
  were `sync`. Unawaited async is untouched: the field is absent by default, and it stays
  a no-op on a `sync` edge rather than a rejected one. `docs/roadmaps/07-async-latency-semantics.md`.
- **Stream fan-out semantics.** One message to N consumers multiplies load in a way
  `fanout` on a single edge doesn't cleanly express. May need consumer groups.
- ~~**Registry validator.**~~ Resolved. `ComponentDefinition` is a Zod schema, and the rules
  the shape cannot express — confidence coverage in both directions, and a component
  declaring no ports — are checks on it. They fail at build rather than in CI, so a
  contributor sees them before opening a PR rather than after.

  **A design's integrity checks go the other way, and the contrast is the point.**
  `packages/kzkt/src/design/integrity.ts` is a function, not a schema, because every problem it finds is
  well-shaped: a node naming a component that does not exist is a perfectly good string, an
  edge pointing at a deleted node is a perfectly good reference, and Zod parses both happily.
  Resolving a component id also needs the registry, which arrives as an argument — and a
  schema has nowhere to put one. So the registry's rules live on its schema and a design's
  live beside it, for reasons that are about what each can see rather than about taste.

- **Canonicalisation spec** — narrowed, not closed. `packages/kzkt/src/design/canonical-form.ts` pins
  key ordering (recursive sort), the `layout` exclusion, and float handling (non-finite
  values throw). What remains open is agreement across _independent_ implementations:
  nothing yet says a second implementation must produce the same bytes. Until that is
  written down, treat the file as the spec — changing it changes what every stored design
  compares as.
