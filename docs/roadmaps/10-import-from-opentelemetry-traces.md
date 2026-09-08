# Phase 10 — Import from OpenTelemetry traces

**Closed 2026-08-07.**

**Goal:** a second import source, alongside Kubernetes manifests (Phase 8) — a `Design`
built from real observed calls between services rather than declared configuration. Not a
replacement: the two answer different questions. Kubernetes says what's deployed; a trace
export says what's actually calling what, right now, including whatever config drifted
away from describing.

**Entry gate: passed.** Phase 9 closed 2026-08-07. Nothing here is blocked. Picked from
`ROADMAP.md`'s "Not scheduled" — "Import from a repo, IaC or OTel" — the same list Phase 8
picked Kubernetes from, and named there as the harder, stronger-long-term half: "OTel is
the stronger long-term story and the wrong first bet... needs a pre-aggregated
service-graph export... worth returning to once this phase's Design-construction pipeline
exists to plug a second source into — not before." That pipeline exists now.

---

## Status

| Step                                                                       | State |
| -------------------------------------------------------------------------- | ----- |
| 0. Parse a batch of OTLP trace JSON into a flat, resource-tagged span list | done  |
| 1. Cross-service edge inference from parent/child span pairs               | done  |
| 2. Component mapping from `db.system`/`messaging.system`, not image names  | done  |
| 3. `Design` construction, `Provenance`, skip report                        | done  |
| 4. Entry point — beside Kubernetes import, one form, a source picker       | done  |
| 5. Corpus and tests                                                        | done  |

---

## Correcting the record before scoping this

**The pitch that got this phase prioritized overclaimed what a service graph can
honestly support, and the correction changes the scope, not just the wording.** Two
turns ago, before this doc existed, OTel import was recommended as "the first source
that upgrades a `rule_of_thumb` capacity number to `measured`." That doesn't survive
contact with what a trace actually contains:

- **Confidence tiers live on `ComponentDef.capacity.confidence`** (`src/registry/component.ts`)
  — a registry-wide default shared by every instance of that component. A single
  imported node has no mechanism to touch it, and shouldn't: one team's observed
  throughput is not evidence about a component every team's designs resolve against.
- **A `NodeInstance.params` override on the specific imported node** — `params.rpsPerReplica`
  with `provenance: { source: "measured" }` — is the mechanism that actually exists. But
  even that overclaims: normal production traffic runs well under capacity by
  construction, so "service A served 340 req/s" is evidence of a floor, not of A's
  ceiling. Writing it into `rpsPerReplica` anyway states a maximum the data never
  measured — exactly the invention Phase 8 refused for the same field: "the importer
  must not guess a capacity number" from data that doesn't speak to capacity.

**What a service graph actually, honestly gives you: real edges and real fanout.**
`Edge.fanout` (`src/design/design.ts`) has been a guessed pass-through constant (`1`) for
every inferred edge since Phase 8, because k8s manifests carry no fanout signal at all —
Service selectors and env vars say two things call each other, never how often. A trace
export answers exactly that: for every request into A, how many calls did it actually make
to B. That's a number this pipeline can set with a straight face, `provenance: { source:
"measured" }` attached, and it is more than Phase 8's importer has ever been able to claim
about any field it writes.

So the corrected goal, and the one this doc scopes to: **real edges and real fanout,
derived from observed behavior — not real capacity, not real replica counts, not a real
workload volume.** Narrower than the original pitch. Honest is the point.

---

## What is already true, which changes the shape of this phase

**The pipeline shape is already proven, twice.** `createSeedDesign`,
`createScenarioSeedDesign`, and `createImportedDesign` (`src/design/kubernetes-import/`)
are all `(idFactory, ...) => Design`-shaped, pure, client-safe, no store, no auth. This
phase adds a fourth constructor of the same shape — `createOtelImportedDesign(idFactory,
now, traceJson)` — not a new pattern.

**`Provenance` already has the right shape for a per-instance measured override.**
`z.record(paramOrFieldName, { source: "measured" | "derived", at? })`
(`src/design/design.ts`) sits on both `NodeInstance` and `Edge`. Phase 8 only ever wrote
`derived` (replicas, back-computed from a k8s spec with no ambiguity). This phase writes
the schema's first `measured` entries — `Edge.fanout`, specifically, because a call ratio
observed in a trace is closer to a fact than anything Phase 8 imported.

**Component identification has a real signal here that k8s import doesn't: OTel semantic
conventions, not image-name guessing.** `component-mapping.ts`'s whole approach — matching
a container image against `IMAGE_MAPPINGS` hints — has no analogue here, because a span
carries no image name. What it carries instead is standardized and more precise: a CLIENT
span representing a database call sets `db.system` (`"postgresql"`, `"redis"`,
`"mongodb"`, …); one representing a messaging call sets `messaging.system` (`"kafka"`,
`"rabbitmq"`, …). These attributes exist specifically to say what kind of thing is being
called — closer to Phase 8's `IMAGE_MAPPINGS` hint table in spirit than to its `Deployment`
default, and arguably a stronger signal than a substring match against a container tag.

**A datastore or a queue usually has no span of its own.** Unlike a service-to-service
call, which needs both a CLIENT span and (if the downstream service is instrumented) a SERVER span, a
database or broker is typically inferred purely from the CLIENT side — Postgres does not
emit its own OTel spans in the common case. So a datastore/queue node is synthesized from
CLIENT-span attributes (`db.system` + `server.address`/`net.peer.name`, or
`messaging.system` + `messaging.destination.name`) rather than discovered as a service
with its own resource attributes, the mirror image of how `entryPointWorkloads` in
`create-imported-design.ts` synthesizes a `traffic.client` node nothing in the input
actually described.

**Zero new dependency, same as Phase 8's own argument for itself.** OTLP's JSON encoding
is JSON — `JSON.parse` and a Zod schema, nothing else. Phase 8 got the same benefit from
`yaml` already being a dependency; this phase gets it for free without even that.

---

## `createOtelImportedDesign`, step by step

`createOtelImportedDesign(idFactory, now, traceJson)`:

1. **Parse** a batch of OTLP trace JSON — the standard
   `{ resourceSpans: [{ resource, scopeSpans: [{ spans }] }] }` shape. Flatten every span
   across every `resourceSpans`/`scopeSpans` entry into one list, each tagged with its
   resource's `service.name` attribute. **Done** — `src/design/otel-import/trace.ts`.
   Revised during implementation: a resource with no `service.name` is silently absent
   from the result, not a reported skip. There is nothing nameable to report — unlike an
   unmapped Kubernetes workload, which at least has a `kind`/`name` to name in the
   report, an anonymous resource is closer to `parseManifests`' own silent posture toward
   a YAML document that isn't one of the four kinds it reads. The reportable case starts
   at step 2, once there is a component table to fail against.
2. **Index** every span by `spanId` across the whole batch, so a child span can look up
   its parent's service name in one map lookup rather than a tree walk. **Done**, folded
   into step 3 below rather than its own function — `src/design/otel-import/edges.ts`
   builds the index as its first line, and nothing else needed it on its own.
3. **Infer service-to-service edges** from spans whose `parentSpanId` resolves to a span
   in the batch with a _different_ `service.name`. A parent that resolves to the _same_
   service is an internal call, not an edge. A `parentSpanId` that resolves to nothing in
   the batch means the parent fell outside this export — skipped, not guessed into an
   edge with a made-up other end (invariant 6 needs an edge naming two real nodes, not a
   plausible one). **Done** — `inferEdges` in `src/design/otel-import/edges.ts`.
4. **The mapping table itself is done** — `dependencyMappingFor` in
   `src/design/otel-import/component-mapping.ts`, matching `db.system`/`messaging.system`
   exactly against a closed vocabulary rather than substring-matching an image tag. Split
   narrower than originally planned: this step is the lookup only, returning
   `{ system, componentId }` (`componentId` undefined when unrecognized) or `undefined`
   when a span names no dependency at all — the actual node synthesis, the (system,
   target name) grouping so two Postgres instances don't collapse into one node, and the
   skip report all move to step 3, where there's a `Design` being built to report against.
   An unrecognized value is still never invented into an eighth archetype — the caller
   just has more to do with that information than this step does.

   **Found and fixed while researching this:** `kubernetes-import/component-mapping.ts`
   had `postgres`/`mysql`/`mariadb` all resolving to `storage.nosql` — stale since before
   `storage.sql` existed as a separate component, never updated when it landed. Fixed
   there too, with its own tests, since shipping Phase 10 with the correct split while
   Phase 8's importer kept the wrong one would leave two siblings disagreeing about the
   same image names.

   **A second correction, caught before it shipped rather than after:** the first version
   of this file's `db.system` value table was recollection, flagged in its own comment as
   unverified. Checked against the current OpenTelemetry semantic-conventions registry
   rather than left that way — `db.system` was renamed to `db.system.name` between
   semconv v1.24.0 and v1.33.0, with several values moving to a `<vendor>.<product>`
   pattern in the same change (`oracle` → `oracle.db`, `dynamodb` → `aws.dynamodb`, SQL
   Server is `microsoft.sql_server`, never the `mssql` this file first shipped with). The
   deprecated `db.system` name "still exists as an older alias" per that same registry,
   and instrumentation adopts a renamed attribute over years, not on the spec's release
   date — so the fix wasn't just correcting the values, it was reading both attribute
   keys and both value vocabularies, old and current, rather than assuming every export
   already speaks the latest spelling. `messaging.system`'s values, checked at the same
   time, were already correct — that attribute was never renamed, though OTel still rates
   its whole enum "Development" stability rather than "Stable," worth remembering if a
   value there turns out to move later.

   **The deferred half — node synthesis, (system, target name) grouping, the skip
   report — is done too**, in `src/design/otel-import/dependencies.ts`'s
   `inferDependencies` and assembled in `create-imported-design.ts`. One refinement
   surfaced by building it: fanout for a dependency call needs the identical
   denominator `inferEdges` already computes for service-to-service calls — "how many
   times was the caller entered from outside itself" doesn't care which kind of downstream service
   is on the other end. Rather than duplicate that computation a second time,
   `edges.ts` now exports `invocationCountsFor` for both to share. Not the pattern Rule
   of Three warns against extracting early — that rule is about not sharing a _shape_
   across two uses pre-emptively; this is computing one _fact_ once and asking for it
   twice, the same distinction `docs/evidence/design-doc.md` already draws elsewhere. `edges.ts`
   also gained `entryServiceFor` for step 7 below, on the identical reasoning: the
   count it needs (root-like spans per service) is close to but narrower than
   `invocationCountsFor`, not a re-derivation of a k8s-side concept.

5. **Every plain service node maps to `compute.app_server`** — no per-service signal
   distinguishes one from another the way an image name sometimes does for Kubernetes, so
   this is the honest default for all of them, the same status `Deployment` gets in
   `component-mapping.ts` absent a more specific hint. **Done** —
   `DEFAULT_SERVICE_COMPONENT_ID` in `otel-import/component-mapping.ts`; step 3 is where
   it's actually applied.
6. **Fanout, per edge:** count of A→B calls observed, divided by count of calls _into_ A
   observed in the same batch. A global ratio across the whole export, not a per-trace
   average — simpler, and named as an approximation rather than a per-request truth (see
   the gate table). Written to `Edge.fanout` with `provenance: { source: "measured", at:
now() }` — the schema's first `measured` entry. **Done, denominator refined during
   implementation.** "Calls into A" turned out to be the wrong count on its own — it
   undercounts A's own root spans, which are exactly how the entry service (nothing
   external is itself a span) would get _any_ outbound fanout computed at all. `inferEdges`
   counts _invocations_ of A instead: a root span, an unresolvable-parent span, and a
   cross-service-parent span all count identically, since all three mean "entered from
   outside A." An internal, same-service-parent span counts as neither an edge nor an
   invocation. `edges.ts`'s own comment carries the proof that this denominator is never
   zero for a pair the function actually returns.
7. **The entry point** is the service with the most root-like spans — spans whose
   `parentSpanId` is absent or unresolvable in the batch — the trace-derived analogue of
   `entryPointWorkloads`'s "nothing else in this set calls it" fallback, except positive
   (most-called-from-outside) rather than negative (nothing calls it). **Done** —
   `entryServiceFor` in `edges.ts`.
8. **Replicas default to `1` for every node**, same as a hand-placed one. A trace carries
   no replica-count signal at all — there is nothing here to derive, and defaulting is
   honest where Phase 8's `spec.replicas` read was a fact. **Done** — every node
   constructor in `create-imported-design.ts` writes `replicas: 1` and no `provenance`
   for it, since an undifferentiated default isn't a claim of derivation the way
   Kubernetes' real `spec.replicas` read was.
9. **The caller pairs the result with `createDefaultWorkload`**, pointed at the
   synthesized entry node — unchanged from every other entry point, including this one's
   sibling. `WorkloadSpec.rps` estimation from trace volume is explicitly out of scope
   (see below); the number a reader gets is the same default a hand-placed client starts
   with. **Done** — `ImportForm`'s `onConfirm` builds the workload from
   `preview.design.nodes[0]` exactly as it already did for the Kubernetes path, since
   `ImportedDesign` is the same shape from either source.

## Step 4 — the source picker

`ImportForm` (`src/components/designs/import-form.tsx`) gained a `SourceConfig` lookup
table keyed by `ImportSource` (`"kubernetes" | "otel"`), each entry naming its label, file
extension, textarea placeholder and `parse` function. Both `parse` functions dynamically
`import()` their respective `create*ImportedDesign` module — unchanged for Kubernetes,
added for OTel — so neither parser's weight (the YAML parser, in Kubernetes' case) ships
to a page load that ends up using the other source. Switching sources clears whatever was
typed and any pending preview; re-selecting the already-active source is a no-op rather
than clearing text the user hasn't changed anything about. One form, one preview/confirm
flow, both already source-agnostic since `createImportedDesign` and
`createOtelImportedDesign` return the identical `{ design, skipped }` shape — the picker
only has to decide which `parse` to call and what label/placeholder to show.

`/import`'s copy and `/`'s Import card blurb both now name a trace export alongside
Kubernetes manifests. `tests/components/import-form.test.tsx` covers the switch itself:
defaults to Kubernetes, switching updates the label/placeholder, switching clears typed
text, re-selecting the current source doesn't, and the Preview button stays disabled with
nothing typed.

## Step 5 — corpus and tests

Every unit along the pipeline already had its own test file from steps 0–3
(`otel-trace.test.ts`, `otel-edges.test.ts`, `otel-component-mapping.test.ts`,
`otel-dependencies.test.ts`) — step 5 checked that the three fixtures this doc's "Done
when" section names are actually exercised end to end in
`tests/otel-create-imported-design.test.ts`, not just at the unit level:

- **A clean multi-service chain** (`CLEAN_BUNDLE` — checkout calls inventory, inventory
  calls Postgres, ten repetitions so fanout is a real ratio rather than trivially `1`)
  already built a design that passes `assertDesignIntegrity` and solves. Present since
  step 3.
- **An unrecognized `db.system`** already had its own case — skipped, named in the result,
  the rest of the import unaffected. Present since step 3.
- **A partial capture — a span's `parentSpanId` naming a span outside the batch** — was
  covered at the unit level (`otel-edges.test.ts`, "does not invent an edge for a parent
  outside the batch") but not end to end. Added: a two-service trace where the entry
  span's parent is an id this export never captured, asserting no phantom node gets
  created for it, the real checkout→inventory edge is still inferred correctly, and the
  resulting design passes integrity and solves. This is the corpus fixture this doc's
  "Done when" section named and step 3 hadn't yet closed.

No separate fixture directory — matching Phase 8's own precedent, where the Kubernetes
corpus lives as template literals inside its test files rather than as checked-in YAML
under `registry/` (that folder is the component/rule/scenario corpus,
`tests/registry-corpus.test.ts`'s corpus, a different thing). `messaging.system`'s
unrecognized-value path and every other "Done when" line were already covered by the
existing unit suites; nothing else was missing.

`pnpm check` is green: 906 tests, no lint/style/format findings, a clean production build.

---

## Decisions to confirm at the gate

| Question                                                                                                               | Proposed                                                                                                                                                                                                                                                                                                                        | Reasoning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Raw OTLP trace JSON, or a pre-aggregated service-graph export (the OTel Collector's `servicegraph` connector metrics)  | **Raw trace JSON.**                                                                                                                                                                                                                                                                                                             | The connector's metrics are simpler to parse (already-aggregated counters and histograms, no span-pairing logic) but require a specific, less commonly configured Collector component most OTel setups don't run. A trace export is closer to "the thing everyone already has" — any backend (Jaeger, Tempo, a Collector's `file` exporter) produces OTLP trace JSON — matching Phase 8's "narrowest thing most people already have" framing for Kubernetes manifests over Terraform. The cost is real: this pipeline has to do its own (simple) span-pairing, which the Kubernetes importer never needed. |
| Does this pipeline reconstruct full trace trees                                                                        | **No — flat parent lookup only.**                                                                                                                                                                                                                                                                                               | Full tree reconstruction would let fanout be computed per-trace and averaged, a more honest number than one global ratio. It also requires materially more code (tree building, per-trace walks) for a first slice. Flagged as an approximation in the design output rather than built precisely — narrower and honest about the gap, the same trade Phase 8 made choosing manifests over a live cluster read.                                                                                                                                                                                             |
| Precision of "this is a cross-service call" — matching CLIENT/SERVER span kind pairs, or just differing `service.name` | **Differing `service.name` between parent and child.**                                                                                                                                                                                                                                                                          | Matching `span.kind` pairs precisely is the more correct signal (a real call boundary, not just "these two spans happen to be in different resources") but depends on instrumentation consistently emitting both sides, which varies across languages and libraries. Differing-service-name is coarser and will occasionally be wrong in ways kind-matching wouldn't — accepted for a first slice, named as a known limitation rather than silently assumed correct.                                                                                                                                       |
| An unrecognized `db.system`/`messaging.system` value                                                                   | **Skip it, and report what was skipped**, exactly Phase 8's answer for an unmapped Kubernetes resource.                                                                                                                                                                                                                         | No "unknown datastore" archetype exists, and inventing one contradicts invariant 9 for the same reason it did in Phase 8.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `WorkloadSpec.rps` from trace volume                                                                                   | **Not in this phase.** A trace export's time window is often short and arbitrary — treating a raw call count over an uncontrolled window as a steady-state rps is a statistical claim this pipeline has no business making. `createDefaultWorkload`'s existing default is the honest fallback, same as every other entry point. | Consistent with the corrected scope above: real edges and fanout, not invented precision anywhere else.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

---

## Done when

- A representative OTLP trace batch (a small multi-service call chain: a root service
  calling two downstream services, one of which makes a `db.system: postgresql` call)
  imports to a `Design` that passes `assertDesignIntegrity` and solves without edits.
- Inferred edges match calls actually present in the trace batch, not a guess — and an
  edge's `fanout` carries `provenance: { source: "measured" }`.
- A `db.system`/`messaging.system` value with no mapping is skipped, named in the result,
  and does not fail the import or invent an eighth archetype.
- Every node defaults to `replicas: 1` and carries no capacity `params` at all — this
  pipeline writes topology and fanout, never a number it cannot honestly measure.
- Reachable from the same entry point Kubernetes import uses, distinguished by a source
  picker rather than a second route — see step 4.
- `pnpm check` is green with a corpus of representative trace fixtures — one clean
  multi-service chain, one with an unrecognized `db.system` to exercise the skip path, one
  where a span's parent falls outside the batch to exercise invariant 6 on a
  partial capture.

## Explicitly out of scope

- **Full trace-tree reconstruction and per-trace fanout averaging.** A flat parent lookup
  and a global ratio are this phase's answer — see the gate table.
- **The OTel Collector's `servicegraph` connector as an alternate input.** Decided against
  for v1; worth returning to if raw trace JSON turns out to be harder to source in
  practice than assumed.
- **`WorkloadSpec.rps` or any per-segment rate estimated from trace volume.** See the gate
  table — a real statistical claim this phase has no basis to make.
- **Any capacity `params` on an imported node, measured or otherwise.** Corrected out of
  the original pitch above — production traffic below capacity is not evidence about
  capacity.
- **Replica counts.** No signal exists in trace data; every node defaults to `1`.
- **Live or streaming import — staying in sync with an OTel Collector.** A one-time
  snapshot, same as Kubernetes import and for the same reason: that is team-mode
  territory, and team mode is still unscheduled.
- **CLIENT/SERVER span-kind precision matching.** Differing-service-name is this phase's
  signal for a cross-service call — see the gate table.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 10 — Import from OpenTelemetry traces

Picked up the other half of Phase 8's own bundle — "import from a repo, IaC or OTel" —
the day after Phase 8 and Phase 9 both closed. Phase 8's doc had already named OTel "the
stronger long-term story and the wrong first bet," worth building only once a
Design-construction pipeline existed to plug a second source into. It did now, so this
phase is mostly that pipeline's second instantiation rather than new ground.

#### The pitch overclaimed, and the correction changed the scope before a line was written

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

#### One flat parent lookup, and a proof that lives in a comment instead of a guard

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

#### Two corrections, caught by checking rather than assuming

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

#### One form, a picker, and nothing new to build past it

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

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 10 — Import from OpenTelemetry traces

**Closed 2026-08-07.** Full task breakdown, decisions and acceptance criteria in
`docs/roadmaps/10-import-from-opentelemetry-traces.md`. Picked from "Not scheduled" the same way Phase 8 was — the two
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
`docs/roadmaps/10-import-from-opentelemetry-traces.md` states plainly rather than glossing over.

Two corrections surfaced and fixed during implementation, both recorded in
`docs/roadmaps/10-import-from-opentelemetry-traces.md` rather than silently patched: `kubernetes-import/component-mapping.ts`
had `postgres`/`mysql`/`mariadb` all resolving to `storage.nosql`, stale since before
`storage.sql` existed as its own component — fixed there too, so Phase 8's importer and
Phase 10's don't disagree about the same image names. And the first `db.system` value
table was recollection flagged as unverified in its own comment; checked against the
current OpenTelemetry semantic-conventions registry, which had renamed `db.system` to
`db.system.name` with several values moved to a `<vendor>.<product>` pattern — the fix
reads both the old and current attribute keys and value vocabularies rather than assuming
every export already speaks the latest spelling. Every item in `docs/roadmaps/10-import-from-opentelemetry-traces.md`'s
"Done when" list is verified, including the three corpus fixtures step 5 named: a clean
multi-service chain, an unrecognized `db.system`, and a partial capture — a span whose
parent falls outside the batch — exercising invariant 6 end to end.
