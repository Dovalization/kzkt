# Phase 11 — A richer registry, and the first free rule

**Closed 2026-08-07.**

**Goal:** narrow the gap between "the seven archetypes this engine can solve" and "the
named things a real system is actually built from" — without adding an eighth archetype,
without inventing a decorative component class the solver ignores, and without touching
the engine at all. Everything here is either a new `ComponentDef` mapped onto an existing
archetype, an import-table correction, or one rule expressed entirely in data.

**Entry gate: not from "Not scheduled."** Picked directly out of a live competitive
walkthrough of another project (`another project`, `docs/evidence/design-doc.md` §2) on
2026-08-07 — not a backlog item, a finding. another project's canvas palette carries 44 named
component types across 9 categories against this registry's 8. Read closely, almost none
of that is engine breadth: most of it is a handful of archetypes wearing different icons,
default numbers and `caveats` text, plus at least two categories (Observability, Network)
that are near-certainly decorative — boxes with no capacity math, there so a diagram reads
like a real system design answer. That distinction is what this phase is scoped around:
take the registry-content depth that earns its place, leave the decoration, and turn the
one genuinely load-bearing idea underneath another project's "Network" category into a rule instead of
a static box, since this project already has the machinery to make that a finding rather
than a picture.

A related, larger idea from the same conversation — a Rule finding carrying a `Command` it
can preview as a diff and apply on confirm, so "add a replica" stops being a sentence a
Rule prints and starts being a button — is **not** this phase. It touches the Command
system and the findings UI, not the registry, and deserves its own gate. Noted here so it
isn't lost, scoped separately.

---

## Status

| Step                                              | State                 |
| ------------------------------------------------- | --------------------- |
| 0. Candidate list confirmed at the gate           | done                  |
| 1. New `ComponentDef`s authored                   | done                  |
| 2. Import-table corrections and additions         | done                  |
| 3. `network.cross-zone-sync-call` — the free rule | done                  |
| 4. Corpus and tests                               | done, folded into 1–3 |

---

## Why "free rule" is not marketing

`docs/evidence/design-doc.md`'s own moat post-mortem, closed at the Phase 9 gate, is blunt about this:
_"Zero rules were ever added as pure data"_ — every rule shipped so far needed a schema or
engine change to be expressible, which is exactly what killed registry-as-moat as a claim.
`network.cross-zone-sync-call` (step 3) is the first one that doesn't. `SUGGESTED_GROUP_TAGS`
already ships `"trust_zone"` (`src/design/design.ts`), and `EdgePredicate.edge.mode` and
`EdgePredicate.edge.crossesGroup` already exist and already compose —
`ownership.crosses-into-datastore` is the proof, matching `crossesGroup: ownership`
against an edge landing on a datastore. The new rule is the same shape against a
different tag and a different edge condition:

```yaml
schema: sdc/rule@1
id: network.cross-zone-sync-call
severity: warn
title: A synchronous call crosses a trust zone

message: >-
  This call is synchronous and crosses into a different trust zone — the
  caller's latency budget now depends on a boundary it does not control.

explain: >-
  A trust-zone boundary usually means a network hop this design cannot see —
  a different VPC, a different region, a different security posture — and a
  synchronous call pays for all of it on the caller's own budget. Nothing
  here reasons about actual network topology, only about a `trust_zone` tag
  someone chose to write down, the same honesty
  `ownership.crosses-into-datastore` already owes its own tag. Making the call `async` (with
  `awaited: false`) or fronting it with something the caller can retry
  against independently are the two ways this stops being on the budget.

match:
  kind: edge
  where:
    edge:
      mode: sync
      crossesGroup: trust_zone
```

No new predicate, no new tag, no schema migration — a fourth YAML file next to
`spof.replicas-share-deployment` and `ownership.crosses-into-datastore`. This is also the
honest answer to what another project's decorative "VPC / Subnet / NAT Gateway / Service Mesh" category
is actually gesturing at: not a box on the canvas, a fact about which edges cross a
boundary someone already named. A static VPC node the solver ignores is strictly less
useful than this, and cost is not the reason to prefer it.

---

## Candidate components

Not a port of another project's 44. Each candidate below has to clear a bar: it either **fixes an
existing miscategorization**, or **is inferable from a real import signal** (a container
image, an OTel semantic-convention value) with a `caveats` genuinely distinct from every
existing component sharing its archetype. Reskins that clear neither bar stay out — see
"Explicitly out of scope."

1. **`storage.search`** (datastore archetype). Elasticsearch and OpenSearch currently
   resolve to `storage.nosql` in `kubernetes-import/component-mapping.ts`'s
   `IMAGE_MAPPINGS` — the same kind of pre-existing miscategorization Phase 10 found and
   fixed for `postgres`/`mysql`/`mariadb` against `storage.sql`. A search index has its own
   honest `caveats` — no ACID transactions, near-real-time rather than real-time indexing,
   not a source of truth — distinct from both existing datastore components. **Fixes a
   real bug, same as Phase 10's SQL/NoSQL split.**

**`cockroach` stays under `storage.nosql`, on the call the import table already made.**
CockroachDB is distributed SQL and fits neither component's `caveats` claims perfectly —
`storage.sql` assumes a single writer per shard, `storage.nosql` does not offer the
cross-shard transactions Cockroach does. Left where it was rather than relitigated here;
naming it so the next person finds a decision instead of an oversight.

2. **`storage.vector`** (datastore archetype). Not in the registry at all today. A vector
   store's `caveats` is genuinely different from `storage.nosql`'s — approximate rather
   than exact results, no relational structure, recall/latency trade off against index
   size — which is a real capacity-curve difference, not a label change. Import signal:
   common self-hosted image names (`weaviate`, `milvus`, `qdrant`, `chroma`) for
   Kubernetes; `db.system(.name)` for OTel, **pending the same verification Phase 10 did**
   for `db.system` values before trusting a spelling (see step 2).

3. **`compute.worker`** (service archetype). Structurally different from
   `compute.app_server`, not just relabeled: its `ports.in.accepts` excludes `client`, so a
   worker cannot be an entry point the way an app server can — it only ever takes work from
   a queue or a stream. **Import inference is out of scope for this phase** (see below);
   ships hand-placeable only, the same way `net.load_balancer` already does per
   `kubernetes-import/component-mapping.ts`'s own comment that it "is never returned here."

4. **`cache.cdn`** (cache archetype, decided at the gate). Checked against the actual
   mechanism rather than guessed: `cache.redis`'s `hitRate` absorbs a fraction of traffic
   at the node's own latency and only forwards misses downstream
   (`edge.ts`'s `1 - hitRate` scaling) — exactly CDN behavior, and exactly what a `proxy`
   archetype cannot do since it has no absorption mechanism at all. `component.ts`'s own
   docblock already used a CDN as the worked example for why `cache` exists ("A contributor
   adding Memcached, Varnish or a CDN doesn't write behaviour — they pick `cache` and set
   numbers"); a separate inline comment on the `Archetype` enum listed CDN under `proxy`
   instead, contradicting the docblock two lines above it. Fixed as a same-file
   consistency correction, not a reopened decision — differs from `cache.redis` in
   position, not mechanism: `in.reads.accepts: [client]` rather than `[service, proxy]`,
   `out.misses.accepts: [proxy, service]` rather than `[datastore]`.

5. **`net.api_gateway`** (proxy archetype). Resolving (4) unblocks this rather than
   competing with it — both clear the bar independently. Distinct from
   `net.load_balancer` on real per-request cost: auth, rate limiting and request
   transformation are CPU-bound work a raw L4/L7 load balancer never does, which means a
   lower `rpsPerReplica` ceiling and a higher `serviceTimeMs` than the load balancer's,
   not just a different name on the same numbers.

Every one of these is a new file in `registry/components/`, authored to the same bar the
existing eight are held to — three honest `caveats` bullets, a `confidence` tier and note
per capacity field, no invented precision. That authorship is the actual work of step 1,
not a mechanical template fill.

## Step 1 — the five `ComponentDef`s

All five are live: `search-index.yaml` (`storage.search`), `vector-store.yaml`
(`storage.vector`), `worker.yaml` (`compute.worker`), `cdn.yaml` (`cache.cdn`), and
`api-gateway.yaml` (`net.api_gateway`) — the registry now ships 13 components, up from 8.
Every capacity number is set relative to its nearest existing sibling rather than picked
independently, so the corpus stays internally consistent: `storage.search` and
`storage.vector` both cost more and answer slower than `storage.nosql`, since a search
query does real scoring work and an ANN query is a graph walk, neither of which a point
lookup pays for; `compute.worker`'s defaults assume heavier, more occasional work than
`compute.app_server`'s steady request handling; `cache.cdn` reuses `cache.redis`'s
`hitRate` mechanism exactly, just aimed at the client edge instead of a datastore, with a
lower default hit rate reflecting a more realistic mixed static/dynamic traffic profile;
`net.api_gateway` sits meaningfully below `net.load_balancer`'s throughput ceiling and
above its latency floor, pricing in real per-request policy evaluation a raw forwarding
hop never pays for.

One same-file inconsistency found and fixed while authoring `cache.cdn`:
`src/registry/component.ts`'s `Archetype` enum carried an inline comment listing CDN under
`proxy`, directly contradicting the file's own docblock four lines above it, which already
used a CDN as the worked example for why the `cache` archetype exists. Fixed as a
consistency correction, not a reopened decision — see the candidate list above for the
actual mechanism check.

## Step 2 — import-table corrections and additions

`elasticsearch`/`opensearch` moved out of `storage.nosql` in both importers —
`kubernetes-import/component-mapping.ts`'s `IMAGE_MAPPINGS` and
`otel-import/component-mapping.ts`'s `DB_SYSTEM_MAPPINGS` — to the new `storage.search`.
Both values were already verified registered `db.system(.name)` values from Phase 10's own
pass; this move is about which component they resolve to, not whether the values
themselves hold up. `storage.vector` picked up Kubernetes image hints
(`weaviate`, `milvus`, `qdrant`, `chroma` — common self-hosted image names for each
project) but no OTel mapping at all, and that absence was checked, not assumed: the
current OpenTelemetry semantic-conventions registry has no registered `db.system.name`
value for any vector database. The enum is documented as extensible — a custom value is
allowed — but a custom string has no spec behind its spelling the way every other value in
that table does, and guessing one would be exactly the invented precision this project has
already refused to ship for an unrecognized `StatefulSet`. Both mapping files' own
docblocks record the reasoning, not just the tables.

`tests/kubernetes-component-mapping.test.ts` and `tests/otel-component-mapping.test.ts`
both cover the move — asserting `storage.search`, not `storage.nosql`, for the same values
— plus new cases for `storage.vector`'s image hints. 909 tests, up from 906.

## Step 3 — `network.cross-zone-sync-call`

Shipped exactly as sketched above — `registry/rules/network-cross-zone-sync-call.yaml`,
matching `crossesGroup: trust_zone` against a `mode: sync` edge. 13 rules, up from 12.

Writing the corpus case surfaced something worth recording, in the test fixture rather
than the engine. `crossesGroup`'s existing semantics — proven by
`ownership.crosses-into-datastore`, unchanged here — read "no zone stated" as different
from "zone A," not as "unknown, skip it": `groupFrom` returns `undefined` for an untagged
node, and `undefined !== "zone-a"` is `true`. The first draft of this rule's fixtures left
`client` untagged while `api` carried `zone-a`, so the untouched `client → api` edge
satisfied `crossesGroup` on every version of the fixture — trips, repaired, even the
same-zone case — because that edge alone was enough to keep the rule firing regardless of
what changed downstream. `ownership.crosses-into-datastore` never exposed this: its match
also requires `to.node.archetype: datastore`, which a client's own outbound edge never
satisfies, so the asymmetric-tagging case was sitting untested there too, just masked by a
second condition this rule doesn't have. Fixed by scoping every fixture so the only sync
edge crossing a zone boundary is the one actually under test — `client` joins whichever
zone `api` is in throughout — rather than by changing `crossesGroup` itself, which is
doing exactly what `ownership.crosses-into-datastore` already relies on it to do.
Three direct tests pin the boundary: quiet once the crossing edge turns `async`, quiet
when both ends share one zone, quiet when neither carries the tag at all. 914 tests, up
from 909.

---

## Explicitly out of scope

- **An eighth archetype.** Invariant 9 stays; every candidate above maps onto one of the
  seven that already exist.
- **A decorative component class.** No component ships with zero effect on `solve()`.
  another project's Observability category (Metrics, Logs, Tracing, Alerting, Health Check) and the
  rest of its Network category beyond the trust-zone idea already absorbed into step 3's
  rule are not becoming inert boxes here.
- **AI & Agents** (LLM Gateway, Orchestrator, Tool Registry, Memory Fabric, Safety Mesh).
  another project chasing the current system-design-interview trend is not evidence a real imported
  system needs these archetype-compatible components yet. Revisit if an actual import ever
  produces an unmapped node that is obviously one of these — driven by a real skip report,
  not by matching a competitor's catalog.
- **External** (3rd Party API, Payment, Email) and the rest of Traffic & Edge/Compute/
  Storage/Messaging not named above (DNS, WAF, Ingress, Data Warehouse, Object Store,
  Pub/Sub, Kafka-as-distinct-from-`stream.log`, Auth Service, Search-as-compute,
  Scheduler, Notifications, Analytics). Some of these may clear the bar later; none did
  the read in this pass closely enough to include on the first slice.
- **Import inference for `compute.worker`, `cache.cdn` and `net.api_gateway`.** All three
  ship hand-placeable only this phase. Wiring a Kubernetes Deployment with no `Service`
  route but an inferred queue-consume edge to `compute.worker` is a real pipeline change
  in `create-imported-design.ts`'s assembly step, not a lookup-table entry — worth its own
  slice once the component exists to target.
- **The one-click "apply this rule's fix" idea.** Related, larger, its own gate — see
  above.

---

## Done when

- Every new `ComponentDef` loads, has a unique `id`, and carries three honest `caveats`
  bullets and a `confidence` tier + note on every capacity field — the same bar
  `tests/registry-corpus.test.ts` already holds the existing eight to.
- `storage.search` exists and `kubernetes-import`'s `elasticsearch`/`opensearch` hints
  point at it instead of `storage.nosql`, with `tests/kubernetes-component-mapping.test.ts`
  updated the same way Phase 10 updated it for the SQL/NoSQL split.
- `storage.vector`'s import hints (image names, and `db.system(.name)` values if any exist)
  are checked against source — OpenTelemetry semantic conventions and each project's own
  documented client — before being trusted, not shipped from recollection.
- `network.cross-zone-sync-call` fires on a synchronous edge crossing a `trust_zone`-tagged
  group boundary and does not fire on an async one or one stated within the same zone,
  with direct rule tests matching `ownership.crosses-into-datastore`'s own test shape.
- `pnpm check` is green throughout.
