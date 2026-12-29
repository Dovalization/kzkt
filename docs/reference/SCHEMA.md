# Schema

**Canonical for how the schema works and why.** It defers to `FORMAT.md` for the file on disk and
to `MODEL.md` for the arithmetic of the solver. It defers to `GLOSSARY.md` for the name of each
domain term.

Read it before you change the types. The context folders hold the types.

## Four kinds of file

Three kinds are registry entries. Contributors write them, the build validates them, and nothing
changes them at runtime. The fourth kind is the design, which the user draws. Only the design has
undo, a canonical form and a save. In this file, "document" means the design and nothing else.

| Kind                  | What it is                                | Who writes it        | Schema line            |
| --------------------- | ----------------------------------------- | -------------------- | ---------------------- |
| `ComponentDefinition` | what a block is                           | contributors         | `kzkt/component@1`     |
| `Rule`                | a static check                            | contributors         | `kzkt/rule@1`          |
| `Scenario`            | a problem, with its workload and its SLOs | contributors         | `kzkt/scenario@1`      |
| `Design`              | the system that the user designs          | the user, in the app | `kzkt/design@1` (file) |

The three registry kinds extend `SchemaFileBase`, which gives each a `schema` line and an `id`. A
design has no `id` and no `schema` field in its type. The file adds the schema line
(`DesignDocument`), and FORMAT §8 has its versions. A design with an id would let two copies claim
to be one design.

Each kind is plain data. Each kind can be compared, and none holds renderer state. The engine
hardcodes none of them. A new component, a new scenario or a new check is a change to a folder of
`packages/kzkt/registry/`.

## Seven archetypes

A component format that can express any behaviour is a programming language. A programming
language in a data file needs a sandbox, versions of its own, and a high bar for each contributor.

So the solver knows seven archetypes: `client`, `proxy`, `service`, `datastore`, `cache`, `queue`
and `stream` (`registry/component.ts`, ADR-008). A contributor who adds Memcached picks `cache` and
sets numbers. A contributor never writes behaviour. An eighth archetype is a change to the engine.
When a component seems to need one, first ask if it is a `service` with unusual parameters.

An expression in a parameter was the escape hatch, and it was not built (ADR-014). Its two examples
were behaviour that an archetype already gives. `NumericValue` is a plain number.

## Request classes

Load moves through the graph as a vector with one entry for each request class, and never as one
number (ADR-009). The request classes are an open set in the workload, so a new class needs no
change to the schema.

- **Each class has its own entry node** (`entryNodeId`). Batch and analytics traffic seldom comes
  through the front door. It comes from a scheduler, a worker or a replication process.
- **A class has a share or a fixed rate.** The traffic factor multiplies each share, and a fixed
  rate does not change with it. More user traffic does not make a nightly rollup busier.
- **`kind` is `read` or `write`**, and absent means read. A cache reads it to decide if it can
  absorb a request.
- **An edge states the classes it carries** (`carries`, absent for all). `fanout`, `trafficShare`,
  `timeoutMs` and `retry` are `ByRequestClass`: one value, or one value for each class. A timeline
  write fans out to 150 followers, and an analytics read on the same edge fans out once.

The vector costs more solver code. It gives the issue that one number cannot give: "this store
is at 320%, and 78% of that is analytics reads." That issue shows where to repair.

**`networkMs` is the one numeric field on an edge that is not `ByRequestClass`.** The delay belongs
to the link: a read and a write on the same route take the same round trip. The size of a payload
does change with the class, but the model has no bandwidth. The delay is spent inside `timeoutMs`,
because the timer of the caller starts when it sends. A timeout at or below the round trip is a
call that cannot succeed, and the board shows that pair.

**An async edge adds nothing to the latency of its caller, unless it is `awaited`.** An awaited
async edge is in the same walk as a sync edge (`docs/roadmaps/07-async-latency-semantics.md`). On a
sync edge, `awaited` has no effect.

**A fleet can grow with its load.** `autoscale: { maxReplicas, targetUtilisation? }` is opt-in, and
absent means a fixed fleet. The scaler sizes the fleet for the load that comes to the node, against the rate that one replica serves. It does not see the shard skew or the write cost that the capacity includes,
and a real scaler does not see them either.

So a store with a hot partition scales to a sensible count and still saturates. The tiers that can grow are no longer red, and the tier that cannot grow stays red.

**A value can state what it rests on.** `provenance` gives each field a source: `measured`,
`derived` or `assumed` (ADR-040). An import writes `assumed` on each value that its input does not
state. An edit removes the entry, because the value then rests on the user. The solver reads it: a
service time that is `measured` can take a tail below exponential (MODEL §2). `Provenance` is in
`primitives.ts`, because the design and the workload both have one.

**A node can hold what production shows.** `observed` has `rps`, `latencyP50Ms`,
`latencyP50LowMs`, `latencyP50HighMs`, `latencyP99Ms` and `requestCount`. The solver never reads
it, and `tests/simulation/solve.test.ts` holds a solve that is the same with it and without it. The board
shows the figures beside its own.

## The solve is a fixed point

With no retries, the solve is one pass forward. Start at each entry node, multiply by the fan-out
of each edge, and compare each load with the capacity of its node.

**With retries, the solve becomes a fixed point.** The load on a node depends on the failures of the
nodes it calls, and those failures depend on their load. So the solver iterates until the numbers
stop moving. MODEL.md has each equation. Three results come from this shape:

1. **A cascade comes out of the arithmetic.** A full node gets slower than the timeout of its
   caller. The caller retries, the load increases, and the node gets fuller. No feature writes a
   cascade.
2. **A retry storm is a fixed point, and not a solve that never stops.** Attempts are bounded and
   capacity is bounded, so a storm settles at a bad answer. `retry.storm` finds it. A solve that
   does not settle is the narrower case: its status is `diverging`, `oscillating` or `unfinished`,
   against `converged` (`SolveStatus`, `simulation/output.ts`), and `solve.did-not-converge` finds
   it.
   The threshold of the storm rule is data in `retry-storm.yaml`, which a reviewer can read.
3. **A breaker becomes visible.** A breaker caps the iteration. Add one, and the same design
   settles. A breaker is a rule and not a field (ADR-018).

The solver stops after 64 iterations (`simulation/solver/graph.ts`). A solve that reaches the cap
has a status other than `converged`.

A rule that reads a solved figure lists the issues of an unsettled solve in `supersededBy`, because
an unsettled solve stops at figures that prove nothing. Those hide the rule in the whole design. A
rule in the list hides it only on the nodes and edges that the other rule is about. An issue on an
edge is also about the node that it calls.

## Decisions on the shape

**`caveats` on a component** lists what it does not do: "a cache does not help writes". A caveat is
the cheapest defence against fluent nonsense.

**The inspector prints the words of a component as written.** The inspector and the palette show `summary`,
`caveats`, each `help` and each confidence `note` as plain text. A backtick or `**` gets to the screen
as itself, so the schema refuses them at load. Name another component by its title, not by its id.

**`affects` on a parameter** names the solver inputs that the parameter feeds. A parameter that
affects nothing is a note. So a reader can see which controls move the numbers.

**Each setting has a scope: the whole node, or each replica.** `SOLVER_FIELD_SCOPE` gives the scope
of each solver field, and a parameter takes the scope of the fields that it affects. Shards and key
skew hold for the node, because the solver splits the keys across all of its machines. Each other
field is a figure of one replica, which the solver multiplies by the replicas that run. A parameter
that affects nothing states `scope`, and the schema refuses `scope` beside `affects`. The inspector
reads the scope to put a setting in Fleet or in Performance, so the layout has no list of its own.

**A text parameter never reaches the solver.** It is for the language layer. That boundary stops
the plausibility of a language model from going into the numbers (CLAUDE.md, invariant 10).

**`keySkew` on a sharded store** shows that more replicas do not repair a hot partition, until there
are more replicas than partitions. Copies are `max(1, replicas / shardCount)`, as a share of a copy
for each machine. On four partitions, the second, third and fourth machines add nothing for the hot
one. Each machine after them adds a quarter of a copy, and the write never scales
(`docs/evidence/scope-sharding.md`, MODEL.md).

**`inboundEdgeMode` on a component** sets how a new edge into it starts. A queue, a log and a topic
start `async`, because handing work over is their purpose. A held connection starts `async` too,
because a `sync` edge puts the whole session on the call wait of the caller. A caller that waits for
the answer sets `awaited`.

**The two rules for a refused write read the ends of an edge differently.** `async.silent-loss` fires
when the target is `shedding` or `saturated`, because a refused publish is gone. It has no bound on the
archetype of the target: a producer that does not wait loses a write to a saturated service as to a
broker. `queue.consumer-cannot-keep-up` fires for a saturated consumer, and for a consumer that the
node clause `refusesCalls` matches. That clause is true where a node refuses 1% or more of what it is
offered, the share at which a node is failing (`FAILING_ERROR_SHARE`). It compares the offered and
the served rate and does not read the status. So the rule fires for a full thread pool, a rate limit
and a consumer with no replicas. Below 1% the consumer keeps up, and a short queue drops a burst.
The rule does not fire where a consumer fails by its own error rate, or fails because a call that it
makes fails. It does not say that the messages are lost: most brokers keep a message that the
consumer does not take.

**A rule predicate asks about one node or one edge.** Four predicates ask about a relationship:

- `crossesGroup` compares the groups of the two ends of an edge.
- `crossesOwnership` asks if the two ends share an owner (ADR-048).
- `repeatsCall` asks if another edge makes the same call.
- `hasDownstream` asks if a node has an outgoing edge. It is the one question about shape, so it
  is a boolean and not a count. Make it a number when a rule needs the number.

`autoscales` asks only if a node declares `Node.autoscale`, because a rule cannot know if `maxReplicas`
suits the platform of the user. The edge predicate `awaited` reads the solver's `isAwaited`, so the
rules and the solver agree on which edges a caller waits on.

Two clauses read what `solveWithRetryStorm` finds, and a plain solve sets neither:

- The edge clause `retryStorm` is `storm` where the usual changes in traffic start a retry storm on
  the call, and `burst` where it takes a burst.
- The node clause `heldByStorm` is true where a retry storm alone fills a node that keeps up in the
  calm state. The rules about the capacity of a node say `heldByStorm: false`, so that the storm is
  the one issue there.

A rule can also give a `messageInStorm`. It follows the `message` where the figures are those of a
retry storm. It names both shares of failed requests, `{inStorm}` and `{beforeStorm}`, and the solve
fills them in. A share below 1% before the storm reads "fewer than 1%".

Six clauses ask about request classes: `carries`, `carriesKind`, `fanout`, `hasRetry`,
`hasTimeout` and `timeoutHeadroomMs`. They read only the classes that reach the edge, and one class
must meet all of them. `rules/reach.ts` walks from the entry node of each class, and the rule
context builds the walk once for each evaluation. So the matcher (`rules/matcher.ts`) stays set
algebra over the design. No rate goes into the walk, so its answer is the same at each traffic
factor.

**Groups nest, and they carry tags.** For a tag, a node is in the nearest group with that tag that holds it, directly or through nested groups (`parentId`, `childIds`). The tags are an open set, and
`SUGGESTED_GROUP_TAGS` gives `deployment`, `trust-zone`, `external` and `logical` as starters. One group can
carry more than one tag. Tags let a rule ask what fails together and what crosses a trust boundary.
`network.cross-zone-sync-call` is a rule that needs them (`docs/roadmaps/06-group-authoring.md`).

**`owners` is on a node and on a group** (ADR-048). The owners of a node are its own, or else those
of the nearest group around it that names some. The solver does not read them.

**The layout is a sidecar.** Positions are apart from the semantics. A design with no `layout` is
valid and simulable (CLAUDE.md, invariant 5). The routes of the edges are a second sidecar
(ADR-022).

**Parameters are sparse.** A design stores only what the user touched, and the registry defaults
resolve at solve time (ADR-009). So a better default reaches each old design, and a diff shows
only the changes. The cost is that a design needs the registry, so `SolveInput` pins
`registryVersion`.

**Ports are required, and `accepts` ranks and never forbids** (ADR-011). The insertion menu reads
the ports, so a component with no ports gives the full catalogue. `accepts` sorts the menu, and it
never blocks a connection. A rule says when a connection is odd.

**Each baseline number has a confidence tier**: `benchmarked`, `vendor-claim`, `rule-of-thumb` or
`estimate`, with an optional `url` and `note` (ADR-008). The tier makes a contribution reviewable.
A reviewer cannot judge `rpsPerReplica: 40000` alone. The tier is only on `baseline`, because confidence
has no meaning for an eviction policy. A citation with a `url` must give `readOn`, the day someone
read the page, because a page can change after that day. `queueCapacity` must cite a tier, because at
capacity the drain plateau, not the congestion curve, sets the latency of the node.

**A new design has a `client` node** (`design/new-design.ts`). Each request class must name an entry
node, so an empty design cannot carry a workload.

**A scenario attempt and a design read the same `Design`.** An attempt takes its workload and its
SLOs from the scenario, and it holds the issues until the user submits it
(`scenario/issues-gate.ts`). A design shows its issues at once. The difference is in the
session, and not in the document.

Every objective of a scenario design that sends no request class out of an entry node grades as not
modelled. The check reads the edges, not the solved figures. An attempt keeps the registry version
that it was solved against, so a later registry change to its figures can be found. Nothing reads it
yet.

## The canonical form

Each design has one canonical form (`design/canonical-form.ts`):

- The keys are sorted, at each depth.
- An array whose elements all carry an `id` is sorted by id. An undo that adds a node again appends
  it, and the sort makes the result compare as the design it restored.
- An array with no ids keeps its order, because the order can have a meaning.
- A number that is not finite throws.
- `layout` is excluded. A node moved by 4 px is the same design.

`toCanonicalDesignForm` gives the form of a design, and `toCanonicalJson` gives the form of any
value. The diff compares this form, so an edit that cancels out is no change. The solve is pure, so
the form is also the key of the solve cache.

Node ids are part of the form. New ids change what a design compares as, even when nothing else
changes. A comparison with no ids is a graph isomorphism.

A hash over the form went on 2026-08-11, because nothing read it (ADR-004). An agreement between two
implementations is still open, and CLAUDE.md lists it.

## Two kinds of check

**The registry checks are on its Zod schema.** A rule that the shape cannot express is a check on
the schema. Each baseline number cites a confidence tier, each tier names a number that the
component sets, and each component declares ports. So the build fails when a contributor breaks
one, before a pull request.

**The checks of a design are a function** (`design/integrity.ts`). Each problem that it finds is
well-shaped. A node can name a component that does not exist, and an edge can name a deleted
node, and Zod parses both. The check also needs the registry, which comes as an argument, and a
schema has no place for one.

The loader checks that each starter edge names a starter node and each starter node names a
component, because the schema has no registry. Each `supersededBy` entry must name a rule or a solver
issue, because an unknown name suppresses nothing and hides the typo.

## Open questions

- **The fan-out of a stream.** One message to N consumers multiplies the load in a way that one
  edge's `fanout` does not express well. It can need consumer groups.
- **The version of a registry file.** The design format has its rules (FORMAT §8). A registry file
  stays at `@1`, because it ships in the build that reads it. CLAUDE.md lists when that changes.
