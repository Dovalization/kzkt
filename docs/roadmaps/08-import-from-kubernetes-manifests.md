# Phase 8 — Import from Kubernetes manifests

**Goal:** bring a real system onto the canvas in seconds instead of hand-placing every
node. A small, well-known slice of a Kubernetes manifest set — `Deployment`,
`StatefulSet`, `Service` — becomes a `Design` that already runs, the same way a scenario's
`starter` already does.

**Entry gate: passed.** Phase 6 and Phase 7 both closed 2026-08-06. Nothing here is
blocked. Unlike every phase before it, this one has no pre-existing scope to inherit —
`ROADMAP.md` names no Phase 8, and this is picked from its own "Not scheduled" list:
_"Import from a repo, IaC or OTel — shapes the roadmap story more than the code."_ Picking
one of the three, and picking the narrowest honest slice of it, is this doc's actual job.

---

## Status

| Step                                                | State |
| --------------------------------------------------- | ----- |
| 0. Manifest reading — a small YAML subset           | done  |
| 1. Resource → component mapping table               | done  |
| 2. Edge inference from `Service` selectors          | done  |
| 3. `Design` construction, `Provenance`, skip report | done  |
| 4. Entry point — alongside "new design"             | done  |
| 5. Corpus and tests                                 | done  |

---

## Why Kubernetes, not Terraform, OTel or source

**The schema already reserved a field for exactly this.** `Provenance`
(`src/design/design.ts:12-32`) sits on both `NodeInstance` and `Edge`, unused since Phase 0,
with its own comment naming the reason: _"the only states needing storage are the ones
that arrive from outside — and import is post-v1... Adding this later is purely
additive."_ This phase is what that sentence was written for. Shipping import without
finally writing to `provenance` would leave the schema's own stated reason for the field
unmet.

**The component surface is small enough that mapping is a lookup table, not a vendor
catalog.** `Archetype` (`src/registry/component.ts:16-24`) is a closed seven-value enum,
and the registry ships exactly one component per archetype
(`traffic.client`, `compute.app_server`, `storage.nosql`, `cache.redis`, `queue.broker`,
`stream.log`, `net.load_balancer` — `registry/components/*.yaml`). A `Deployment` maps to
`compute.app_server`; a `StatefulSet` running a known datastore image maps to
`storage.nosql`; anything else is unmapped, not guessed into an eighth archetype that
doesn't exist — invariant 9 calls an eighth archetype "an engine change and should be
rare," and inventing an "unknown" bucket to catch overflow would be exactly that.

**Kubernetes gives real edges; Terraform mostly doesn't.** A `Service`'s selector
resolving to a `Deployment`'s pod labels, and a container's env vars naming another
`Service`'s DNS name, are structural facts a manifest set states outright. Terraform
mostly declares resources, not calls between them — an app server "talking to" a database
isn't usually an explicit HCL relationship, only implied by security-group rules or env
vars that reference the resource by ARN. Terraform is a plausible second source once this
pipeline exists; it is not the cheaper first one.

**Zero new dependency.** `package.json` already depends on `yaml` (`^2.9.0`) — the same
library that parses the registry itself (`scripts/build-registry.ts`). Kubernetes
manifests are YAML. Terraform would need a new HCL parser; OTel would need trace
aggregation logic neither of which this phase needs to justify yet.

**OTel is the stronger long-term story and the wrong first bet.** Spans give genuine call
edges _and_ empirical `latencyMs`/error rate — the only source of the three that could
seed a `WorkloadSpec` with real numbers rather than a default. It also needs a
pre-aggregated service-graph export (a raw OTLP trace is span-level and noisy) and gives
no `replicas` at all. Worth returning to once this phase's `Design`-construction pipeline
exists to plug a second source into — not before.

**"Repo import" mostly reduces to this anyway.** Inferring service boundaries from
arbitrary source is the low-confidence case a static analyzer cannot make honest; a
`docker-compose.yml` is itself a manifest format, parseable the same way — a natural
follow-on to the k8s slice, not a distinct bet.

**What this explicitly does not promise.** `docs/evidence/design-doc.md` frames import as a team-mode
concern — real data is what keeps a shared diagram from going stale — and team mode is
still unscheduled (`ROADMAP.md`, "Not scheduled"). This phase promises a good **one-time
starting point**, not staying in sync with a live cluster. That is a narrower, honest claim
consistent with "a reasoning tool, not a sizing tool," and it stands on its own without
team mode existing first.

---

## What is already true, which changes the shape of this phase

**A design-construction function already has a shape to match.** `createSeedDesign` and
`createScenarioSeedDesign` (`src/design/new-design.ts`) are both `(idFactory, source) =>
Design` — pure, client-safe, no store, no auth. An importer is architecturally the same
kind of function, not a new pattern: `createImportedDesign(idFactory, manifests) => {
design: Design; skipped: string[] }`.

**Every entry point already pairs a fresh design with `createDefaultWorkload`.** Both the
signed-out local path (`design-provider.tsx:69-70`) and the signed-in server action
(`src/app/designs/actions.ts:45-49`) call `createDefaultWorkload(design.nodes[0]?.id ?? "")`
immediately after building a design. Import needs nothing new here — same call, pointed at
whatever node the importer treats as the entry point.

**Invariant 3 still applies to an imported node exactly as it does to a hand-placed
one.** `NodeInstance.params` is sparse by contract — absence means "use the registry
default." A `Deployment`'s CPU/memory requests are not `rpsPerReplica`, and the importer
must not guess a capacity number from them. An imported node with no `params` is the
normal, expected state, identical to a node dropped from the palette.

**`NodeInstance.replicas` and `Edge.fanout` are the two fields with no default to fall
back on.** `replicas: z.number()` (`design.ts:39`) has no `.optional()` — this is the one
number IaC states with genuine confidence (`spec.replicas` on a `Deployment`/`StatefulSet`),
unlike a hand-placed node's arbitrary default of 1. `fanout: bySegment(NumericValue)`
(`design.ts:116`) is likewise required on every edge — every synthesized edge needs an
explicit value, and `1` (pass-through) is the same safe default a hand-drawn edge starts
at.

**Invariant 6 applies to the importer's output exactly as it does to any other design.**
`assertDesignIntegrity` (`src/design/integrity.ts`) doesn't know or care that a design
came from a manifest set — no dangling edge endpoints, no duplicate ids. Easy to guarantee
mechanically, since the importer controls id minting the same way `createSeedDesign` does.

---

## `createImportedDesign`, step by step

`createImportedDesign(idFactory, manifests)`:

1. **Parse** a small manifest subset — `Deployment`, `StatefulSet`, `Service`,
   `Ingress` — with `yaml`, already vendored. Not a full Kubernetes API client; just the
   fields this phase reads (`kind`, `metadata.name`/`labels`, `spec.replicas`,
   `spec.selector`, `spec.template.spec.containers[].env`).
2. **Map** each workload resource (`Deployment`/`StatefulSet`) through a short
   kind/image-hint → component-id table onto one of the seven registry components.
   Anything unmapped is skipped and named in the returned `skipped` list — never invented
   as an eighth archetype.
3. **Replicas** come straight from `spec.replicas`.
4. **Edges** come from a `Service`'s `spec.selector` resolving to the `Deployment`(s)
   whose pod labels match, plus a best-effort scan of container env vars for another
   `Service`'s name. Every synthesized edge gets `mode: "sync"` and
   `fanout: { bySegment: { default: 1 } }` — the same starting point a hand-drawn edge
   has.
5. **`provenance`** records `{ source: "derived", at: <import timestamp> }` on the fields
   the importer actually set — `replicas`, at minimum. The field's first real
   implementation, not a schema exercise for its own sake.
6. **A synthesized `traffic.client` node** is added as the entry point, the same node
   `createSeedDesign` always adds. A manifest set declares provisioned resources, not "the
   user" — nothing in it names an external caller.
7. **The caller pairs the result with `createDefaultWorkload`**, pointed at the
   synthesized client node — the same call every other entry point already makes.

---

## Decisions to confirm at the gate

Confirmed. All five landed as proposed.

| Question                              | Landed                                                                                                                                                                           | Reasoning                                                                                                                                                                                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An unmapped resource kind             | Skip it, and surface what was skipped to the user after import.                                                                                                                  | No "unknown" archetype exists, and inventing one contradicts invariant 9. A silent drop reads as coverage the corpus test discipline already warns against; a visible one is the honest version of the same gap.                                  |
| New design, or merge into an open one | Always a brand-new `Design`.                                                                                                                                                     | Merging risks id collisions and silently rewrites a document mid-edit. A fresh design with its own undo history is the same guarantee every other entry point already gives.                                                                      |
| Where the entry point lives           | Beside `new-design-button.tsx`'s existing "new design" affordance — a `StartCard` on `/` and a new `/import` route, with `createDesignFrom` as `createDesign`'s generic sibling. | Import is a different way to start a design, not a canvas gesture — it belongs where starting a design already happens, not folded into board interaction.                                                                                        |
| Signed-out support                    | Yes — the importer itself is pure and client-safe, same as `createSeedDesign`.                                                                                                   | Invariant 12: the engine works signed out. Only the OPTION to save to an account needs auth; building the design from a manifest does not.                                                                                                        |
| Manual cleanup expected after import  | Yes, and that's the point, not a gap.                                                                                                                                            | Invariant 6 requires the result to run, not to be complete. Fixing a mis-inferred edge or connecting a skipped resource by hand is the same workflow as building up from a blank client node — import gives a head start, not a finished diagram. |

**A `Service` matching more than one workload contributes an edge to each.** An unusual shape
in practice but a real one, and picking one match over another would invent a preference the
manifest never stated. The mirror case is a `Service` matching NO workload in the upload —
its backend was not included, or it routes outside the cluster — which contributes no edges
and is not an error, just nothing this pipeline can connect.

One entry-point detail the central design left open got settled during Step 3: which workload the synthesized client connects to when a manifest set has no `Ingress` at all. Resolved as "every workload with no incoming inferred edge" — nothing else in the set calls it, so external traffic is the only thing left that could reach it. An `Ingress` naming a Service, where one exists, wins outright over that fallback rather than merely agreeing with it.

Step 4 surfaced a real bug the design here did not anticipate: seeding `DesignProvider`'s store directly with an imported document (matching `createSeedDesign`'s own pattern) never triggers `startAutosave`'s change-subscription, because there is no CHANGE for it to see — the store simply opens already holding the value. The fix routes a pending import through `store.getState().load(...)` instead, deferred one microtask so it lands after every effect in the same commit has subscribed, not before. this record has the full account.

---

## Done when

- A representative manifest set (a small multi-tier app: a `Deployment` behind a
  `Service`, calling a `StatefulSet` behind another `Service`) imports to a `Design` that
  passes `assertDesignIntegrity` and solves without edits.
- Replica counts and edges in the imported design match what the manifests actually state,
  not a guess.
- An unmapped resource kind is skipped, named in the result, and does not fail the import
  or invent an eighth archetype.
- Imported nodes carry `provenance: { source: "derived" }` on the fields the importer set;
  hand-edited afterward, the same field reads `"stated"` by the existing absence/presence
  convention — `Provenance`'s first real caller.
- Import is reachable signed out, producing a design the local IndexedDB path can save
  exactly like any other new design. _(No longer true as of Phase 9 — invariant 12 was
  reversed, and this criterion is superseded, not retroactively edited. See
  `docs/roadmaps/09-account-required.md`.)_
- `pnpm check` is green with a corpus of representative manifest fixtures — one clean
  multi-tier app, one with an unmapped resource to exercise the skip path, one with no
  discoverable `Service` edges to exercise invariant 6's always-simulable guarantee on a
  design that is topology-only.

## Explicitly out of scope

- **Terraform HCL.** A plausible second source once this pipeline exists; not this phase.
- **OpenTelemetry, in any form.** Needs trace aggregation and a pre-aggregated
  service-graph input this phase does nothing to provide.
- **Source-code static analysis.** Low-confidence service-boundary inference; a
  `docker-compose.yml` reader is the natural next manifest format, not a different bet.
- **Staying in sync with a live cluster.** A one-time starting point, not a re-sync
  mechanism — that is team-mode territory, and team mode is still unscheduled.
- **Inventing capacity numbers.** An imported node's `params` stays sparse, identical to a
  hand-placed one; nothing here estimates `rpsPerReplica` from CPU/memory requests.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 8 — Import from Kubernetes manifests

Every scoped phase was closed, and `ROADMAP.md` named no Phase 8. First stretch of work
this project picked without inheriting its scope from an earlier phase's own deferral —
chosen from "Not scheduled"'s bundled "import from a repo, IaC or OTel," and scoping which
of the three to build was as much the work as building it.

#### The schema had already decided which source, three phases before anyone asked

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

#### The pipeline is four pure functions, and none of them needed a byte of new schema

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

#### A real bug, and not the one anyone was looking for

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

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 8 — Import from Kubernetes manifests

**Closed 2026-08-07.** Full task breakdown, decisions and acceptance criteria in
`docs/roadmaps/08-import-from-kubernetes-manifests.md`. The first phase without a pre-existing scope to inherit — every
phase through 7 was named by an earlier phase's own deferral or by the original product
sketch, and this one was picked fresh from "Not scheduled" below, once that list stopped
naming anything else more pressing.

`NodeInstance`/`Edge` had carried a `provenance` sidecar since Phase 0, unused, with its
own schema comment naming the reason: "import is post-v1." Of the three sources "Not
scheduled" bundled together — a repo, IaC, OTel — Kubernetes manifests were the narrowest
honest slice: the registry's seven components are a small enough surface that resource
mapping is a lookup table, `Service` selectors give real structural edges Terraform mostly
doesn't, and `yaml` was already a dependency. Terraform, OTel and source analysis all stay
explicitly out of scope for this phase — see `docs/roadmaps/08-import-from-kubernetes-manifests.md`'s own list.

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
nothing had, before this. `docs/roadmaps/03.5-design-diff-and-run-history.md` has the full account.
