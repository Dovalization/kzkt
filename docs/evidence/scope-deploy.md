# Scoping: the deploy junction (git-native arc, slice 10)

Read-only investigation, 2026-08-19. Nothing in the repo was modified.

---

## 0. The headline, first

**Exactly one Kubernetes field is patch-outable today: `spec.replicas`.**

Five of the ten fix-bearing rules resolve to a command whose target is a replica count,
and `spec.replicas` on a `Deployment`/`StatefulSet` is the only field the importer both
_reads_ and a fix _writes_. The other five resolve to `timeoutMs`, `mode` or `fanout` —
and of those, `mode` and `fanout` have no home in **any** Kubernetes YAML, because they
describe application behaviour, not provisioning.

This inverts the ROADMAP's own motivating example. `ROADMAP.md:1521` argues the slice
with _"Set a timeout of 340ms on `checkout → search`"_ — that is the **non**-patchable
case. Meanwhile `replicas`, the one field that does patch out, is precisely the
_"twelve instances or fourteen"_ number `CLAUDE.md`'s opening paragraph says the tool is
deliberately not good enough to answer.

That does not kill the slice. It reshapes it: **patch-out coverage is bounded above by
import coverage**, so the lever that widens it is widening what the importer _reads_, not
building a bigger writer. And the fixes that cannot be patched must degrade to a stated
claim in the PR body rather than to silence. Section 3 has the full mapping.

---

## 1. What is actually in the code

### 1.1 `Provenance` is not source provenance — confirmed

`src/design/design.ts:32-43`:

```ts
const Provenance = z.record(
  z.string(), // ← keyed by PARAM NAME, not by file
  z.object({
    source: z.enum(["measured", "derived"]),
    createdAt: z.string().optional(),
  }),
);
```

It records the **epistemic status of a number** — "this replica count was back-computed,
not observed" — keyed by field name. There is no file, no path, no offset, no document
index. It sits on `NodeInstance` (`design.ts:62`) and `Edge` (`design.ts:163`).

Its only two writers are the importers:

- `kubernetes-import/import-manifests.ts:91` — `{ replicas: { source: "derived", createdAt: now() } }`
- `otel-import/import-traces.ts:28` — `{ fanout: { source: "measured", createdAt: now() } }`

**Nothing reads it.** A repo-wide grep for `provenance` outside `design.ts` returns the
two writers, two tests asserting the writers, and one unrelated comment in
`issues-panel.tsx:272` using the word in its ordinary sense. The schema's own docblock
admits this: _"Written but not yet read."_

Conclusion: source provenance is a **new type**, not an extension of this one. They answer
different questions (`how do I know this number?` vs. `which file did this come from?`)
and only the second one can be patched back.

### 1.2 The Kubernetes importer discards everything patch-out needs

`kubernetes-import/manifest.ts:144-153`:

```ts
export const parseManifests = (yamlText: string): K8sResource[] =>
  parseAllDocuments(yamlText).flatMap((document) => {
    if (document.errors.length > 0) return [];
    const value: unknown = document.toJS();     // ← the Document dies here
    ...
    return result.success ? [result.data] : [];
  });
```

Three losses, in order of how expensive they are to retrofit:

1. **The `Document` is built and thrown away on line 148.** `yaml`'s `Document` nodes
   carry `range: [start, value-end, node-end]` character offsets. The parse that would
   give patch-out its byte offsets already happens; only `.toJS()` discards it. This is
   the identical argument `docs/roadmaps/19-the-file-format.md:237-243` makes for retaining source
   positions in the format parser — cheap while the parse is being written, expensive
   once it has consumers.

2. **There is no filename.** `parseManifests` takes one `yamlText: string`. The UI is
   worse: `import-form.tsx:152-158` does `event.target.files?.[0]` then `file.text()`,
   keeping the text and discarding the `File`. Single file, name dropped on the floor.
   Real manifest sets are a directory of files.

3. **`skipped` is the only surviving trace of source identity** — a `"Deployment/checkout-api"`
   string in `ImportResult` (`import-result.ts`), and only for things that _failed_ to map.

What patch-out would need retained, precisely:

| Needed                                           | Where it exists today                                                |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| File name / repo-relative path                   | Nowhere — dropped in `import-form.tsx:154`                           |
| Document index within the file (`---` separated) | Implicit in `parseAllDocuments`' array index, discarded by `flatMap` |
| Resource identity (`kind` + `metadata.name`)     | Parsed, kept on `K8sResource`, not carried onto the node             |
| Field path (`spec.replicas`)                     | Known statically at `import-manifests.ts:89`                         |
| Character range of that field's value            | On the discarded `Document` node                                     |

The field-path half is the easy half: `import-manifests.ts:89` already writes
`workload.spec.replicas ?? 1` at one site. The node → source binding is one map entry
away, in a function (`nodeIdByWorkload`) that already exists.

### 1.3 The OTel importer has no source to point at

`otel-import/import-traces.ts:39-46`:

```ts
const serviceNode = (idFactory, serviceName): NodeInstance => ({
  ...
  // No signal in a trace says how many replicas serve a request, where
  // Kubernetes' `spec.replicas` was a stated fact.
  replicas: 1,
});
```

A trace is an **observation**, not a declaration. There is no file, no field, no line — a
span names a service and a duration. So:

- **Provenance means something for traces**, but only as a citation: service name, span
  attributes, the trace batch it came from, and honestly `measured` rather than `derived`.
- **Patch-out means nothing for traces.** There is no file to patch. A trace-derived node
  has no `spec.replicas` anywhere.

This is a load-bearing asymmetry, and it is the reason the provenance type must
distinguish _a source I can write back to_ from _a source I can only cite_. Get that
distinction wrong and every patch-out call site has to guess.

### 1.4 What a `fix` is, and what it changes

`src/registry/rule.ts:253-309` — a `Fix` is `{ field: string, valueFrom?: ... }`, where
`field` is bare (`"replicas"`, `"mode"`) or dotted onto an edge endpoint
(`"to.replicas"`). `src/design/fix.ts:595-612` turns that into `Command`s, and only three
ops are ever emitted (`fix-preview.tsx:156-158` confirms): `setReplicas`, `setParam`,
`patchEdge`.

`resolveFix` is a proof, not a suggestion: `capacityForUtilisation` inverts the closed-form
capacity formula, `capacityForTimeoutRate` inverts the exceedance formula, `capacitySearch`
bisects over real `solve()` calls, and `FixUnreachable` (`fix.ts:22`) is thrown when no
capacity clears. That rigour is exactly what makes a patch defensible — the diff carries a
derivation, not a guess.

### 1.5 `canonicalDesignForm` excludes only `layout`

`src/design/canonical-form.ts:72-75`:

```ts
const semantic = Object.fromEntries(Object.entries(design).filter(([key]) => key !== "layout"));
```

So today's `Provenance` **is** in the canonical form, and therefore in the diff and in the
solve cache key. See §5.1 — this is a live contradiction with the arc's sidecar reasoning.

### 1.6 `yaml` already ships what surgical writes need — verified

`package.json:53` — `"yaml": "^2.9.0"`. Two write paths, both present:

- **Document API** — `parseDocument` + `setIn` + `toString()`. Preserves comments attached
  to nodes; re-emits everything else from the AST, so untouched quoting/wrapping can drift.
- **CST API** — `new Parser().parse()`, `CST.visit`, `CST.setScalarValue`, `CST.stringify`.
  The docs state it plainly: it _"retains every character of the input, including
  whitespace."_ `CST.setScalarValue` overwrites one token's value and _"attempts to retain
  associated comments."_

**Foreign manifests must use the CST path.** A reviewer looking at a PR that touched
`spec.replicas: 3 → 6` must see a one-line diff, not a 200-line reflow of a file they
maintain. The Document API is not good enough for that; the CST API is exactly built for
it. Zero new dependency either way — the same argument `docs/roadmaps/08-import-from-kubernetes-manifests.md` used to pick
Kubernetes over Terraform in the first place.

---

## 2. Provenance as a third sidecar — the reasoning holds

**Does it affect `solve()`?** No. `solve()` reads `nodes`, `edges`, `groups` and the
pinned workload. Nothing walks `provenance`, and invariant 1's purity is untouched by data
nothing reads.

**Does it affect comparison?** It must not. Two designs that differ only in which file
their nodes were imported from are the same design. A node hand-placed and a node imported
solve identically, and a diff that reports "changed" for a re-import that produced the same
graph is diff noise in a review — precisely what invariant 5's layout exclusion exists to
prevent.

So provenance meets the sidecar test on both axes, and the third-sidecar call is correct.
The consequence is that `canonical-form.ts:73`'s filter needs a second excluded key — or,
better, source provenance never enters `Design` at all and lives only in its own file.

**Where the file goes.** `docs/evidence/git-native.md:53-56` says a design is a directory of three
fixed names, discovered by globbing `**/design.yaml`. A fourth name — `provenance.yaml` —
fits that shape, and note it must **not** be discoverable as a design, which the
content-based `schema:` line check already handles.

Two rules the format has to state:

- **Paths are repo-relative.** `k8s/checkout/deployment.yaml`, not an absolute path and not
  a browser upload name. A design directory that moves keeps working; a design forked into
  another repo does not, and that is correct.
- **An unresolvable path degrades, never errors.** Invariant 6's posture: a design whose
  provenance points at a deleted file is still a valid, simulable design that simply offers
  no patch. Provenance is advisory metadata, and the moment it can block anything it has
  become a validation gate — which `CLAUDE.md`'s "Do not" list forbids outright.

---

## 3. The fix-to-manifest mapping, honestly

Ten of fourteen shipped rules declare a `fix` (`registry/rules/*.yaml`). Here is every one,
against the resource surface the importer actually parses — `Deployment`, `StatefulSet`,
`Service`, `Ingress`, and within those only the fields in `manifest.ts:17-96`.

| Rule                             | `fix.field`                 | Command                     | Kubernetes home                                                                                                                                                                                        |
| -------------------------------- | --------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `spof.single-instance-store`     | `replicas`                  | `setReplicas`               | **`spec.replicas`**                                                                                                                                                                                    |
| `cache.single-instance`          | `from.replicas`             | `setReplicas`               | **`spec.replicas`**                                                                                                                                                                                    |
| `datastore.hot-partition`        | `replicas` + shard param    | `setReplicas` (+`setParam`) | `spec.replicas`; **shard param: no home**                                                                                                                                                              |
| `breaker.would-be-tripping`      | `to.replicas` + shard param | `setReplicas` (+`setParam`) | `spec.replicas`; **shard param: no home**                                                                                                                                                              |
| `solve.retry-storm`              | `to.replicas` + shard param | `setReplicas` (+`setParam`) | `spec.replicas`; **shard param: no home**                                                                                                                                                              |
| `retry.without-timeout`          | `timeoutMs`                 | `patchEdge`                 | **Not in the parsed surface.** Istio `VirtualService.spec.http[].timeout`, Gateway API `HTTPRoute.spec.rules[].timeouts.request`, Linkerd `ServiceProfile` — or, most often, the app's own HTTP client |
| `sync.no-timeout-into-saturated` | `timeoutMs`                 | `patchEdge`                 | Same as above                                                                                                                                                                                          |
| `network.cross-zone-sync-call`   | `mode` (sync→async)         | `patchEdge`                 | **None, anywhere.** Making a call asynchronous means introducing a queue and rewriting the call site. No YAML expresses it                                                                             |
| `realtime.held-connection-sync`  | `mode`                      | `patchEdge`                 | **None, anywhere**                                                                                                                                                                                     |
| `fanout.into-loaded-dependency`  | `fanout`                    | `patchEdge`                 | **None, anywhere.** Downstream calls per inbound request is application code                                                                                                                           |

Four further rules ship no fix at all (`cache.on-write-path`,
`ownership.crosses-into-datastore`, `service.blocked-not-busy`,
`spof.replicas-share-deployment`) and are out of scope by construction. Worth noting the
irony that `spof.replicas-share-deployment` — the most Kubernetes-shaped rule in the
registry, keyed on a `deployment` group tag — has no fix to patch.

### The tally

- **5/10 rules → `spec.replicas`.** One field.
- **3/10 rules → nothing in Kubernetes at all** (`mode` ×2, `fanout`).
- **2/10 rules → a field in a CRD the importer does not parse** (`timeoutMs`).
- **The shard param** (`shardCount`, or `partitions` for `stream.log` —
  `fix.ts:189-194` resolves the key through `affects` rather than hardcoding it) rides
  along with three of the replica fixes and has no home in the four parsed kinds. Kafka
  partitions live in a Strimzi `KafkaTopic.spec.partitions`; SQL sharding lives nowhere
  declarative.

### What this means for the slice

1. **Patch-out coverage is bounded above by import coverage.** The importer can only write
   back to a field it read. Widening the read surface widens patch-out _and_ improves
   import fidelity in the same change — an Istio `VirtualService.spec.http[].timeout` read
   on the way **in** would set `Edge.timeoutMs` from a stated fact rather than leaving it
   absent, which is a better import even if nothing is ever patched out.
2. **The non-patchable half must not go silent.** Three of ten fixes describe application
   changes. A PR that says _"and this one needs a code change: make `checkout → search`
   asynchronous, here is why"_ is still the git-native payoff — the finding reaches the
   reviewer where the review happens. Silence would read as coverage, which this codebase
   already treats as a defect (`manifest.ts:135-142` on silent drops,
   `rule.ts:32-41` on rules that always fire).
3. **`spec.replicas` under an HPA is a trap.** A `HorizontalPodAutoscaler` with a
   `scaleTargetRef` at the workload makes `spec.replicas` an ignored field that the cluster
   overwrites. The importer does not parse HPAs, so today it cannot see this. A patch that
   the cluster silently reverts is worse than no patch — this is the strongest single
   argument for widening the parsed surface, ahead of the timeout argument.

---

## 4. Phase decomposition

### Phase A — a node remembers where it came from

**Scope.** The importers retain source identity end to end. `import-form.tsx` accepts
multiple files and keeps their names; `parseManifests` keeps the `Document` it already
builds and carries each resource's document index and value ranges; `import-manifests.ts`
binds each placed node to a `SourceRef` — repo-relative path, document index,
`kind/metadata.name`, field path, character range — at the site where it already reads
`workload.spec.replicas`. The refs are written to a fourth sidecar file, never into
`design.yaml`, so they stay out of `canonicalDesignForm`. The OTel importer gets the
honest variant: a citation with a service name and a trace batch, no file and no field,
which is what forces the type to separate _writable source_ from _cited source_. The
inspector's node panel shows it: `k8s/checkout/deployment.yaml · Deployment/checkout-api ·
spec.replicas`.

**Why separately landable.** It has standalone value with no patch-out anywhere. A team
importing a directory of forty manifests today gets a board of unlabelled nodes and a
`skipped` list; afterwards every node names its file. That is a real feature — "where did
this come from" is the first question anyone asks of an imported diagram — and it ships
without a single byte being written back.

**Dependencies.** Phase 19 (the format), for the design-directory shape and the fourth
file's name. Soft rather than hard — provenance could land into the current Postgres
storage first — but landing it before 19 means writing the persistence twice. Nothing else.
Does **not** depend on the CLI, the forge slices, or either demolition.

**Size: M.** Breadth, not depth. Two importers, the import form (single→multi file),
one new type, one new format file, one inspector panel, corpus fixtures. No new dependency,
no new algorithm, and the hardest part — retaining a `Document` that is already
constructed — is deleting a `.toJS()` call and threading what it discarded.

**Unblocks.** Phase B, entirely. Also node-anchored review comments (`GIT-NATIVE.md:81-84`
wants node ↔ file-line mapping for _our_ files; this is the same mechanism for theirs), and
re-import reconciliation — "this manifest changed under you" — which nothing else enables.

---

### Phase B — a proven fix, written back as a patch

**Scope.** A resolved `Command` becomes a unified diff against the original file bytes, via
`yaml`'s CST layer: `new Parser().parse()`, `CST.visit` to the token the `SourceRef` names,
`CST.setScalarValue`, `CST.stringify`. Comments, key order, indentation and quoting outside
the changed token survive byte-for-byte, which is the difference between a reviewable diff
and an unreviewable one. Only commands whose target carries a writable `SourceRef` produce
a patch; everything else produces a **stated claim** — the rule's message, the derivation,
and what the fix would have been — so the non-patchable majority is visible rather than
absent. The HPA guard lands here: a workload under an autoscaler either refuses the patch
or redirects it to `spec.minReplicas`, never silently emits a change the cluster reverts.

**Why separately landable.** "Preview the patch, copy the diff" is the ROADMAP's own
promise (`ROADMAP.md:1522` — _"handing it over as a diff provisions nothing and claims
nothing the engine cannot support"_) and it needs no forge, no PR, no repo connection. A
user downloads a `.patch` and applies it themselves.

**Dependencies.** Phase A, hard — there is nothing to write without a field path. Phase 19
only for the writer-boundary question (§5.4). Independent of every forge slice.

**Size: M, or L if it widens the importer.**
_M_ if scoped to `spec.replicas` alone: one field, one CST write path, the HPA guard, the
stated-claim fallback, and diff rendering.
_L_ if it widens the parsed resource surface to buy the timeout fixes — Istio
`VirtualService`, Gateway API `HTTPRoute`, and HPA for the guard. That is three new schemas,
new edge-attribution logic (a `VirtualService` route maps to an _edge_, not a node, which is
a genuinely new binding shape), and a decision about which service mesh to support first.

**Recommendation: land M, then decide.** The widening is a separate argument that deserves
its own evidence, and it is additive — the `SourceRef` shape does not change when the
importer learns a fourth kind. Splitting also keeps the honest finding visible instead of
burying it: shipping M makes "we can patch one field" a fact on the ground that the widening
argument then has to justify itself against.

**Unblocks.** Phase C.

---

### Phase C — design and infra in one pull request

**Scope.** The manifest patch from Phase B is committed onto the same branch as the design
change and rides one PR. The PR body carries the solve-diff, the findings delta, the
derivation behind the number, the model-limits statement, and the non-patchable findings as
prose. Argo or Flux watching the repo converges the cluster on merge — KZKT holds no
credentials, runs no apply, reads no cluster state, and does not know the deployment
happened. Rungs 3–4 stay deferred (`GIT-NATIVE.md:114-116`).

**Why separately landable.** It is the only part that cannot ship early, and it is also the
smallest. It composes two mechanisms that already exist by then.

**Dependencies.** Hard, and total, on the forge slices: 6 (repo connect), 7 (repo-backed
editing), 8 (PRs in the product). Without a PR mechanism there is nothing to attach a
manifest patch to. This is the **only** cross-slice dependency in the whole decomposition.

**Size: S.** No new mechanism. Phase B produces the file change; slice 8 produces the PR;
this puts one in the other. The genuinely new work is copy — the PR body, and the section
that says which findings could not be patched and why. Small in code, and the part most
worth getting right in words.

**Unblocks.** Nothing. It is the arc's terminus.

---

## 5. Contradictions and tensions in the arc's assumptions

### 5.1 `Provenance` is already in the canonical form, and shares a name

`canonical-form.ts:73` excludes `layout` and nothing else, so today's `Provenance` — on
`NodeInstance` (`design.ts:62`) and `Edge` (`design.ts:163`) — is inside
`canonicalDesignForm`, inside `differs`, and inside the solve cache key. The arc's sidecar
reasoning ("affects neither solve nor comparison") is **true of the existing field too**,
and it is in the form anyway.

Worse, it carries a wall-clock `createdAt` (`design.ts:41`, stamped by `now()` at both
importers). Two imports of an identical manifest set produce designs that compare as
different — which is currently invisible and becomes git-visible diff noise the moment
designs are files.

Two decisions needed, and neither is mine to take:

- Does the existing `Provenance` move to the sidecar with the new source refs, or stay?
- If it stays, does `createdAt` stay in the canonical form?

And the naming collision needs settling before either type is written down: `provenance`
currently means _how do I know this number_, and the arc uses it to mean _which file did
this come from_. Two types called the same thing in one codebase is how a `SourceRef` ends
up merged into a `Record<string, {source, createdAt}>` by someone tidying up.

### 5.2 The arc's motivating example is the one that does not work

`ROADMAP.md:1521` argues the whole reverse-the-arrow move with the timeout example. Per §3,
`timeoutMs` has no home in the parsed manifest surface, and `mode` and `fanout` have no home
in Kubernetes at all. What _does_ patch out is `replicas` — the number
`CLAUDE.md`'s opening paragraph specifically disclaims.

The ROADMAP's tension paragraph (`ROADMAP.md:1501-1507`) argued that deploying makes every
number a claim about production. Patch-out was accepted as the version that dodges this,
on the grounds that a timeout is _"a field the solver actually reasoned about."_ A replica
count is also a field the solver reasoned about — and it is reasoned about through
`capacityForUtilisation`, a closed-form inversion with a derivation attached, not a guess.
So the defence survives, but it now has to be made about the field the positioning names
explicitly, which is a harder argument than the one that was actually made at the gate.

**This should be re-argued on the record before Phase B is scoped**, the way the pitched
camera and local-only mode were. Two things make it winnable: `resolveFix` proves its
number rather than estimating it, and `FixUnreachable` means the tool says "no amount of
capacity clears this" instead of inventing one. But it must be argued, not assumed.

### 5.3 Provenance requires reopening the import UI, which the arc does not budget

`GIT-NATIVE.md:168` lists "import provenance" as one of four items in one slice, implying
a field addition. It is not. The importer takes a single `yamlText: string`
(`manifest.ts:144`) fed by a single-file input whose name is dropped
(`import-form.tsx:152-158`). Provenance to _a file_ requires multi-file or
directory upload, name retention, and a document index. That is a UI change, an
`ImportResult` shape change, and a new persistence file — which is why Phase A is M and not S.

### 5.4 Two YAML writers with opposite contracts

`docs/roadmaps/19-the-file-format.md:211-231` decides our format is **not** comment-preserving, explicitly
handing surgical writes to this slice for foreign files, and naming the consequence (inline
`# kzkt-disable` is foreclosed). That is coherent. But it leaves the codebase with
`design/format/text.ts` emitting fresh text and a patch-out module preserving every byte —
two writers over the same library with opposite promises.

This needs to be structural, not conventional. A comment saying "do not unify these" is
exactly the kind of comment `CLAUDE.md`'s conventions section rejects. The ESLint fence or a
`scripts/check-code-style.ts` boundary is the right home, given BD001/BD002 already live
there for boundaries paths cannot express.

### 5.5 What `positions.ts` covers, and what it does not

`MILESTONE-19.md:312` puts `positions.ts` in `design/format/` — a source position map for
**our** files, so the CLI can annotate `kzkt/design.yaml:47`. The same need exists here for
**their** files, and the same `yaml` `range` field answers both. Worth deciding at Phase 19
whether the position map is a generic utility or format-specific, because discovering the
duplication during Phase B — after `packages/kzkt/` has drawn a licence boundary through the
middle of it — is the expensive time to find out.

### 5.6 Provenance is unread metadata, which this codebase distrusts

`MILESTONE-19.md:245-247` states the rule directly: _"An unused field is the classic thing
that rots, so it is held to the same bar as everything else."_ The existing `Provenance` is
the proof — three phases old, written by two importers, read by nothing.

Phase A must not repeat it. The inspector display is not decoration on the phase; it is the
reader that keeps the data honest, and it is why Phase A has standalone value at all.

---

## 6. Parallelism

**Phase A is the most parallelizable work in the arc.** It touches
`src/design/kubernetes-import/*`, `src/design/otel-import/*`,
`src/components/designs/import-form.tsx` and the inspector's node panel. Cross-checking the
other slices: 19 creates `src/design/format/`; 21 creates `packages/` and CI; demolition I
deletes realtime; demolition II deletes Prisma. **None of them touch the importers.**

One real conflict, and it is mechanical rather than logical: **Phase 20 (the move) relocates
every pure context**, including `src/design/`. Phase A adds files to exactly the directories
20 moves. Land A wholly before 20 or wholly after it — never across. Given A's soft
dependency on 19 and 20's position immediately after 19, **after 20 is the clean slot**, and
from there A runs happily alongside 21.

| Work                      | Alongside Phase A                             | Alongside Phase B | Alongside Phase C                      |
| ------------------------- | --------------------------------------------- | ----------------- | -------------------------------------- |
| 19 — the format           | Conflicts (A needs its file-shape decision)   | Fine              | Fine                                   |
| 20 — the move             | **Hard conflict** — relocates A's directories | **Hard conflict** | Fine                                   |
| 21 — CLI + CI gate        | Fine — disjoint files                         | Fine              | Fine                                   |
| Demolition I (realtime)   | Fine                                          | Fine              | Fine                                   |
| Demolition II (Postgres)  | Fine unless A persists to Postgres first      | Fine              | Fine                                   |
| 6–8 — forge, editing, PRs | Fine                                          | Fine              | **C depends on all three**             |
| 9 — GitLab adapter        | Fine                                          | Fine              | Fine (C targets the port, not a forge) |

**Within the slice:** A → B is a hard serial edge (no field path, no patch). B → C is a hard
serial edge. So the slice itself is a chain — but the chain's first two links float freely
against the rest of the arc, and only the third is pinned to the end.

**The scheduling consequence worth acting on:** Phase A can start as soon as Phase 19
settles the design-directory shape, which is a decision rather than an implementation. It
does not have to wait for the CLI, the demolitions, or any forge work. Given that A is also
where the honest finding in §3 gets confirmed against real manifests — is `spec.replicas`
really all there is? — running it early converts the riskiest assumption in the slice into a
fact while there is still time to reshape B around the answer.
