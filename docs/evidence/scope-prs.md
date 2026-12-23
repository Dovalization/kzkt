# Scoping — "PRs in the product" (arc slice 8)

Read-only investigation, 2026-08-19. Nothing in the repo was modified.

Source of truth read first: `docs/evidence/git-native.md`, `CLAUDE.md`, `docs/roadmaps/19-the-file-format.md`,
`docs/roadmaps/21-the-document-forgets-the-room.md`, `docs/roadmaps/14-permissioned-designs.md`, `docs/roadmaps/20-multiplayer-comes-out.md`.

---

## Part 1 — what the code actually has today

### The structural diff is a pure function over two values, and that is the whole story

`src/design/diff.ts` — `diffDesigns(before: Design, after: Design): DesignDiff`. It takes
**two in-memory `Design` values and nothing else**: no store, no registry, no async, no
clock. It is id-keyed already (`byId`, line 20), it uses `canonicalJson` for field equality
(line 17), and it excludes `layout` by construction.

`DesignDiff` (line 96) carries: `nodesAdded/Removed`, `paramsChanged`, `replicasChanged`,
`edgesAdded/Removed/Changed` (as a minimal `EdgePatch` with cleared fields present as
`undefined`), `groupsAdded/Removed/Changed`, and an optional `impact` block.

**What it would take to diff two refs rather than two in-memory designs: nothing, in this
file.** `diffDesigns` is already ref-agnostic. The entire retrofit cost sits in the shell
above it, and it is three specific things:

1. **`design-diff.tsx` reconstructs its "before" from the command log**, not from a
   document. `src/components/canvas/design-diff.tsx:154` calls
   `designAt({ base, basePosition, history }, comparisonPosition)`. A PR has two refs, not
   two log positions. Swap `designAt(...)` for `parse(readFileAtRef(...))` and `diffDesigns`,
   `compareSolves` and `compareFindings` all apply unchanged.
2. **`changeLines` is trapped in a client component.** `design-diff.tsx:107-138` is the
   sentence generator that turns a `DesignDiff` into readable lines. It is pure —
   `(diff, before, after, components)` — and it is the exact function a PR summary comment
   needs. Same for `describeCommand`/`describeMutation` in `fix-preview.tsx:137-175`, which
   is the function a pre-drafted PR body needs, and `nodeLabel`/`edgeLabel` in
   `src/components/canvas/node-label.ts`, which is pure and takes the registry as an
   argument. All three sit under `src/components/` and would have to move for the CLI, the
   App comment and the PR view to say the same words.
3. **`useSolveInput()` carries `trafficFactor`**, which is interaction-store state (a
   slider). See "Open questions" — a PR view has no slider and Phase 21 already settled that
   CI gates on declared `gateProfiles`.

### Yes — three places already solve two designs and compare, and a fourth solves N

This is the "simulate both resolutions" prerequisite, and it is fully built.

| Where                                                 | What it does                                                                                                                                                                                       |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/components/canvas/design-diff.tsx:157-162`       | Solves a reconstructed historical design, then `compareSolves(beforeSolution, solution)`. Shares `useSolveInput()` with **only `design` replaced** — the attributability property made structural. |
| `src/components/canvas/fix-preview.tsx:221-234`       | Applies a candidate `Command`, `solve`s it, then `compareSolves` + `compareFindings` against the live answer. **This is the conflict assistant, with one candidate instead of two.**               |
| `src/components/canvas/inspector/blast-radius.tsx:87` | Counterfactual `withNodeDown`, then `compareSolves`.                                                                                                                                               |
| `src/components/canvas/history-timeline.tsx:121-141`  | Solves **N** historical designs through `createSolveCache`. Its own comment measures a solve at **~1.7 ms at 31 nodes**, which is the budget number for anything server-side.                      |

`compareSolves` (`src/simulation/solve-diff.ts:73`) already handles the design-diff case
specifically: `appeared`/`disappeared` were added because a design diff is _about_ nodes
arriving and leaving (lines 56-70). `compareFindings`
(`src/simulation/rules/findings-pipeline.ts:162`) returns `{ cleared, appeared }` keyed by
`ruleId` — that is the findings-delta, already written, already tested
(`tests/simulation/rule-findings-pipeline.test.ts:400`).

**So the differentiator — board diff + solve diff + findings delta — is three existing pure
functions plus a forge read path.** That is the single most important finding in this
document, and it should be said out loud in the milestone: this slice does not build the
diff, it moves it out of the store.

### `reconcile.ts` is a rebase primitive, not a merge primitive

`src/design/reconcile.ts` is worth reading closely and then reading carefully _for what it
is not_.

`rebasedPatch` (line 144) is the interesting one. It seeds to the server's document, then
replays each unsaved `Command` on top in order, catching `CommandError` and reporting the
dropped ones by label rather than swallowing them (lines 160-197). Its own doc comment is
explicit: _"Not a merge, and still not a CRDT. Two people editing the same node resolve by
whose write lands second, which is what the locks are for."_

What it gives the conflict assistant:

- **The replay-onto-a-new-base shape**, proven and tested. Commands are values (invariant 8),
  so "apply theirs, then replay mine" is real code today.
- **The drop-and-report discipline** — a command that no longer applies is reported by label,
  not silently lost. That is exactly the grammar a conflict list wants.

What it does **not** give:

- **No three-way anything.** It knows `theirs` and `mine`; it never sees a base and never
  compares two candidate resolutions.
- **It is command-based, not document-based.** A structural three-way merge of two
  `Design` values has no commands in it.
- It lives under an impure seam: it imports `designAt`/`pendingHistory` from `store.ts`
  (line 9) and is typed against `DesignStoreState`.

Note the fork this creates, because the arc has not noticed it: `docs/evidence/git-native.md` says
_"structural three-way merge in pure TypeScript"_ — but it also says _"Phase 16's
fine-grained command log attaches per-commit as git notes (`refs/notes/kzkt`)"_. If both
branches carry notes, **a command-replay merge is available too**, and `rebasedPatch` is
already 80% of it. Two candidate algorithms, and the arc names only one. See Open Questions.

### `findIntegrityProblems` is the right floor, and it has three holes

`src/design/integrity.ts:141`. Checks, in order: duplicate ids across nodes/edges/groups;
`node.component` present in the registry; edge endpoints resolve to nodes; port keys exist
on the component; group `children` and `parent` resolve.

`edgeProblems` (line 98) is **exactly** the case `docs/evidence/git-native.md` names — _"git can
textually merge an edge to a node the other branch deleted, and the check catches what text
merge cannot see."_ It returns `{ subject, detail }` where `subject` is the offending id, so
a caller can highlight it (line 19). That is a conflict list, already shaped.

Three things it does **not** check, all of which a text merge can produce:

1. **Param keys are never validated against the component.** Branch A changes a node's
   `component`; branch B sets a param that only exists on the old one. Text-merges clean,
   integrity passes, and the merged design carries a param the component has never heard of.
2. **Duplicate entries within `group.children`.** M19 keeps `children` as an ordered array
   of plain strings. Two branches each appending the same node id text-merge into two copies,
   and nothing rejects it.
3. **The `schema:` version line.** See conflict type G below — this one only KZKT can fix.

### `canonicalDesignForm` is the equality test, not the identity

`src/design/canonical-form.ts:72`. Filters `layout`, recursive key sort, id-bearing arrays
sorted, non-finite numbers throw. `canonicalJson` is exported specifically so the diff and
the solve cache cannot disagree about what "different" means (line 60-64).

For a three-way merge this is the **field-equality primitive**, not the base pointer: it is
how you decide that both branches setting `replicas: 6` is not a conflict.

### `issues-panel.tsx` is the grammar a conflict list should reuse

`src/components/canvas/issues-panel.tsx`. Grouped by **subject**, not by rule or severity,
"because the subject is where you would go to act on it" (line 30). `groupBySubject`
(line 103) keys on `${subject.kind}:${subject.id}`; `endpointsFor` (line 80) resolves an edge
into two named endpoints with type icons; pressing a row selects every subject and the board
lights them up (line 149). `SeverityOrFix` (line 230) puts an action in the severity slot on
hover.

A conflict is a subject with a problem and two candidate actions. That is the same row, with
"ours / theirs" where the wrench is. `bottom-panel.tsx` has a `TabId` union of exactly two
(`"issues" | "timeline"`) and a `tabs` array built inline — adding a third tab is a
two-line change.

### Nothing solves server-side today, and nothing forbids it

Every `solve()` call site is a client component or a pure module a client component calls:
`solution-provider.tsx`, `design-diff.tsx`, `fix-preview.tsx`, `blast-radius.tsx`,
`traffic-sweep.tsx`, `history-timeline.tsx` (via `simulation/cache.ts`), plus the pure
`src/design/fix.ts` and `src/scenario/verdict.ts`.

The ESLint fence forbids the pure contexts from importing `node:*`; it says nothing about
Node importing them. `src/components/canvas/registry.ts` is a plain re-export of
`@/registry/loader` with no `"use client"`. **So a Server Component calling `solve()` is
legal and would be the first one.** The only boundary in the way is `BD001` in
`scripts/check-code-style.ts:2067` — a server component may not import `@/render/` — which
is precisely the line between the server-rendered summary and the client board island.

---

## Part 2 — the merge base

**Invariant 11 dropped the content hash; the merge base is a commit sha the forge computes,
and KZKT must ask for it rather than derive it.**

Precisely:

- The base of a three-way merge is `(merge_base_commit_sha, design_directory_path)`. Path is
  the identity (M19, "A design has no `id`; its path is its identity"); the sha is the
  version.
- **KZKT never computes it.** `docs/evidence/git-native.md`: _"KZKT never runs git."_ On GitHub it is
  `GET /repos/{o}/{r}/compare/{base}...{head}` → `merge_base_commit.sha`. On GitLab it is
  `GET /projects/:id/repository/merge_base?refs[]=…&refs[]=…`.
- The **base design** is then the three files read at that sha, parsed by Phase 19's parser.
  Three blob reads, cacheable in the KV layer keyed by `(sha, path)` — content-addressed, so
  the cache can never be stale.
- **It moves.** The merge base changes whenever the base branch moves, so it must be
  re-fetched per view, not pinned at PR open. A summary comment quoting a stale base is worse
  than no comment.
- `canonicalDesignForm` is **not** the base identifier. Its job here is the equality test
  inside the merge: "did both sides change this field to the same value."

The other two shas this slice needs, and they are the trigger for the whole conflict layer:

- **`refs/pull/{N}/merge`** — GitHub's own git text-merge result. Its existence _is_ layer 1's
  verdict. If it exists, git merged cleanly and KZKT reads the merged design straight out of
  it, runs the check, and is done. If it does not exist, git found conflicts and layer 3 is
  required. GitLab's nearest equivalent is the `/merge_ref` endpoint returning `commit_id`,
  and it is **not** identical — see Contradictions.
- **`refs/pull/{N}/head`** — theirs, for the structural merge when layer 1 failed.

This maps the three layers onto three concrete, cheap forge reads. The arc describes the
three layers conceptually; it has never said what triggers layer 3, and this is the answer:
**layer 3 runs when the merge ref does not exist, or when the check on it fails.**

---

## Part 3 — conflict taxonomy

Seven kinds. The column that matters is who catches it.

| #     | Kind                             | Example                                                                                                                                                   | Git text merge                                                      | Who catches it                                                                                                                                                                                            |
| ----- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A** | **Same-field, both sides**       | Both set `params.rpsPerReplica` on one node; both set `replicas`; both patch `timeoutMs` on one edge; both change `title`                                 | **Conflicts loudly.** Correct behaviour                             | Git. KZKT resolves it structurally — same path, two scalars, pick one                                                                                                                                     |
| **B** | **Disjoint fields, same object** | A sets `replicas: 6`, B sets `params.keySkew: 0.6`, same node                                                                                             | **Merges cleanly and correctly**                                    | Nobody needs to. This is the payoff of sparse params (invariant 3) + id-keyed maps (M19)                                                                                                                  |
| **C** | **Referential**                  | A adds an edge to node X; B deletes X. Or A adds X to group G's `children`; B deletes X                                                                   | **Merges cleanly and WRONGLY**                                      | `findIntegrityProblems` — `edgeProblems` (integrity.ts:98) and `groupProblems` (line 111). This is the case GIT-NATIVE names                                                                              |
| **D** | **Ordered string arrays**        | Both append a child to one group's `children`, or a tag to `tags`                                                                                         | Merges plausibly; can produce **duplicates**                        | **Nobody.** Integrity has no duplicate-within-`children` check                                                                                                                                            |
| **E** | **Emergent finding**             | A adds a retry; B removes a downstream's headroom. Neither branch fires `solve.retry-storm`; the merge does                                               | Merges cleanly and correctly at every textual and referential level | **Only `solve()` + `collectFindings`.** This is the differentiator, and it is invisible to every other tool in the category                                                                               |
| **F** | **Layout-only**                  | Both drag the same node                                                                                                                                   | Conflicts in `layout.yaml` — noisily, for nothing                   | Should never reach a human. Invariant 5 says deleting `layout` leaves a valid design, so **either side is a correct resolution**. Wants a `.gitattributes` policy and an auto-resolve rule                |
| **G** | **Schema version line**          | M19: a document declares the **lowest** version that can read it, and it can go **down**. A adds an `@3` field; B removes the last use of an `@2` feature | Text-merges the `schema:` line, and is wrong either way it lands    | **Only KZKT**, by recomputing the declared version from the merged content. This is the strongest argument that a KZKT-assisted merge must **re-serialise** the file rather than accept git's text output |

Two conclusions the milestone should state:

- **The layers are not "git tries, then we try." They catch disjoint classes.** Git handles B
  and flags A. Integrity handles C. Only the solver sees E. Only KZKT can fix G. A merge that
  passes git and passes integrity can still be wrong in the way this product exists to catch.
- **F and G are conflict classes the arc has not named**, and both are cheap. F is a
  `.gitattributes` line plus a resolution rule; G is one function that reruns the
  version-derivation over the merged document. Both belong in the conflict phase.

---

## Part 4 — server-side vs. canvas

**Server-side, no Pixi, no client bundle:**

- Forge reads (base / head / merge-base / merge-ref blobs) — needs a token; server only.
- Parse + migrate (M19), `findIntegrityProblems`, two `solve()` calls, `diffDesigns`,
  `compareSolves`, `compareFindings`. All pure. ~1.7 ms per solve at 31 nodes
  (`history-timeline.tsx:103`), so two solves is noise against one forge round trip.
- The whole textual summary: metric deltas, `changeLines` output, findings introduced /
  resolved, the versions triple. **This is byte-for-byte the same artefact as the App's
  summary comment** — one markdown renderer, two destinations. That is the argument for
  building the PR view and the comment in one phase.

**Client-only, `next/dynamic` + `ssr: false`:**

- The board diff. Pixi touches `window` at import (`BD001`,
  `scripts/check-code-style.ts:2088`), and `render/` takes a fully-resolved `BoardViewState`
  and nothing else — so "tint this node added / removed / changed" must be resolved in
  `board/`, upstream of the renderer, never inside it.
- The conflict assistant, since "both candidate resolutions simulable side by side" means two
  live solves driven by a control.

**So the PR view is a Server Component page with one client board island.** That shape also
means the review view degrades gracefully: if the board island fails to mount, the reader
still has the numbers and the change list.

---

## Part 5 — phase decomposition

Numbering follows the arc's ten slices mapping to Phases 19–28; this slice is 26–28, which
pushes GitLab to 29 and the deploy junction to 30. Provisional.

---

### Phase 26 — propose from the canvas, and the pull request answers back

**Scope.** A session branch becomes a pull request from inside KZKT, with a title and body
pre-drafted from the command log — the same mechanism GIT-NATIVE already names for checkpoint
messages, and `describeCommand` (`fix-preview.tsx:164`) is the function that writes the
sentences. A `/pr/[owner]/[repo]/[number]` route reads the three files at the merge base and
at head, parses both, solves both under the profiles named in `kzkt.config.yaml`, and renders
one page: the metric deltas from `compareSolves`, the findings delta from `compareFindings`
grouped as introduced / resolved, the structural change list from `changeLines`, and a client
board island painting added / removed / changed. The GitHub App posts the same content as one
markdown comment, upserted on push rather than appended, stamped with the engine, registry
and rules versions. `changeLines`, `describeCommand` and `node-label.ts` move out of
`src/components/` into the package so the CLI, the comment and the view say identical words.
No merging, no conflicts, no threads.

**Why separately landable.** The read half has standalone value with no write half at all: a
team using only the Phase 21 CI gate can open any PR — one raised from an IDE, from the CLI,
from a bot — and see the board diff and the solve diff. It is also the phase that proves the
forge port's read operations before anything writes through them. If schedule pressure hits,
**propose is the cuttable step** and the phase still lands as "read any PR"; that is the same
argument Phase 21 makes for shipping the CLI before the App.

**Dependencies.**

- **Hard, in-slice:** Phase 19 (parse three files at a ref; source positions), Phase 24 (the
  GitHub App, installation tokens, the forge port), Phase 25 (branch-per-session with commits
  — for the propose half only).
- **Hard, cross-slice:** `RULES_VERSION` from Phase 21 (`docs/roadmaps/21-the-document-forgets-the-room.md`, "Version
  stamping"). A comment that cannot say whether their design got worse or our rules got
  stricter is the ambiguity the arc names as disqualifying. If this lands before the CLI,
  pull `RULES_VERSION` forward.
- **Soft:** Phase 20 (the package move) — only if the shared sentence-generators land in the
  package rather than in `src/`. Phase 23 (Demolition II) — this phase must **not** read
  `designRoleFor`; PR permissions are the repo's.
- **Must not depend on:** `src/design/storage/permissions.ts`, `share-panel.tsx`,
  `DesignCollaborator`. Phase 14's model is replaced, not extended.

**Size: L.** Three genuinely new things (a forge read path with token handling; the first
server-side `solve()`; a board render driven by two designs instead of one) plus one move
that touches many imports. The diff engine itself is free — `diffDesigns`, `compareSolves`
and `compareFindings` are already written and tested. Would be M if the board diff were cut.

**Unblocks.** Phases 27 and 28 (both need the two-refs read path and the PR route). The
GitLab adapter's read half. The deploy junction's "design and infra in one PR" — that phase
needs a PR view that can show both halves.

---

### Phase 27 — a conflict is two designs you can run

**Scope.** When `refs/pull/{N}/merge` does not exist, or when it exists and fails the check,
KZKT offers to resolve. The structural three-way merge takes base / ours / theirs as parsed
`Design` values and returns a merged design plus a list of conflicts; `canonicalJson` decides
field equality, so both sides making the same change is not a conflict. Every conflict is a
subject with two candidate resolutions, listed in a third bottom-panel tab reusing
`issues-panel.tsx`'s subject grammar. Picking one **solves it** — `fix-preview.tsx` is
already this exact machine with one candidate, so the two-candidate version is a widening
rather than a new mechanism: two `solve()`s, two `compareFindings`, one pinned input. The
resolved design is re-serialised by KZKT (never accepted as git's text output — see conflict
type G) and pushed as an ordinary commit. Layout conflicts (type F) auto-resolve and never
reach the list. `findIntegrityProblems` gates the result, and the referential-conflict
classes it does not yet cover (types C-adjacent and D) get their checks here.

**Why separately landable.** It is reached only from a state Phase 26 can already detect and
report — a PR that git cannot merge is a red banner on the PR view long before there is an
assistant behind it. And it is the phase with the highest chance of discovering that the
taxonomy is wrong, which is a reason to keep it out of the phase that establishes the read
path.

**Dependencies.**

- **Hard:** Phase 26 (the two-refs read path, the PR route, the forge port). Phase 19's
  version-derivation function, called again over the merged document.
- **Hard, and easy to miss:** a **write** path to a branch — commit a merged tree via the Git
  Data API. Phase 24 provides the primitive; this is its first non-linear use.
- **Soft but real:** Phase 22 (Demolition I). `CanvasProviders` mounts `RealtimeProvider`
  keyed on the row id (`canvas-providers.tsx:80`); two candidate boards side by side would
  otherwise join two rooms or need `designId: undefined` threaded twice. Cheap either way,
  but it is a trap.
- **Blocks nothing it does not also depend on.**

**Size: L.** The merge algorithm is the first genuinely new algorithm in the whole arc —
everything else has been plumbing over existing pure functions. Seven conflict classes, three
of which nothing currently catches. Two-candidate simulation is M on its own (it is
`fix-preview` widened); the merge and the taxonomy are the L.

**Unblocks.** The CLI's `merge-driver` and `diff-driver` for `.gitattributes` — same
algorithm, different shell, and it is the thing that makes local power users first-class. The
deploy junction, where a manifest patch and a design change in one PR will conflict routinely.

---

### Phase 28 — a thread hangs on a node, and lives on the forge

**Scope.** Selecting a node or an edge in the PR view offers a comment; posting it creates a
**forge review comment** anchored to that subject's block in `kzkt/design.yaml`. Reading goes
the other way: pull the PR's review comments, map each `(path, line, commit_id)` back to a
node or edge id, and hang the thread on the mark. One store, theirs — nothing is persisted by
KZKT. This needs Phase 19's position map **inverted**: Phase 21 uses `path → line` for
annotations, and this needs `line → subject`. The resolution must be done against the file at
the comment's own `commit_id`, not at head, because node ids are stable and line numbers are
not.

**Why separately landable.** It touches a disjoint forge API surface (review comments) from
26 (contents, compare, checks) and 27 (git data, refs). It shares exactly one piece of code
with the rest of the slice — the inverse position map — and nothing at all with the merge.
The PR view is complete and useful without it; a reader who wants to comment falls back to
the forge's own diff view, which is the same store.

**Dependencies.**

- **Hard:** Phase 26 (the PR route and the parsed-at-a-ref designs). Phase 19's position map,
  in both directions.
- **Cross-slice, and worth acting on now:** Phase 19 is **unbuilt**. Making
  `positions.ts` bidirectional while it is being written costs nothing; retrofitting the
  inverse into "the module every other module imports" is exactly the wide-blast-radius
  change M19's own reasoning says not to defer (`docs/roadmaps/19-the-file-format.md`, "The parser retains
  source positions, before anything reads them"). **Feed this back into Phase 19 before it
  starts.**
- **Soft:** none. Independent of Phase 27 entirely.

**Size: M.** No new algorithm; no new solve; no merge. The work is the inverse map, the
comment lifecycle (create / read / resolve / outdated), the per-commit re-parse for stale
anchors, and one UI affordance on a mark. The unknown is the unchanged-node case — see Open
Questions — which could turn M into L if the answer is "we need our own comment store after
all", and that would be a reversal of an arc decision rather than a phase overrun.

**Unblocks.** Nothing downstream depends on it. It is the phase that makes the PR view a
place people work rather than a place they look.

---

## Part 6 — parallelism

**Can run alongside, starting now, with no arc dependency at all:**

- Every item in Contradictions below. The `setTitle` diff hole in particular is a correctness
  bug in shipped code and does not need a single line of git-native work to fix.
- Extracting `changeLines`, `describeCommand`/`describeMutation` and `node-label.ts` out of
  `src/components/`. Pure functions in the wrong folder; the move is mechanical and Phase 20
  wants it anyway.
- Enriching `DesignDiff.groupsChanged` from bare ids to membership detail (see below).

**Can run in parallel with each other, once Phase 26 lands:**

- **27 and 28.** Disjoint forge APIs, disjoint UI, one shared inverse map that 28 owns.
  Genuinely two-person work.

**Cannot run in parallel:**

- **26 with 27 or 28.** Both consume 26's read path and its route.
- **The GitLab adapter with any of these.** It proves the port, and this slice is what
  _defines_ four of the port's operations (merge base, merged-ref read, comment create,
  comment read). Running them together means designing the port against one forge while
  claiming it is the intersection — the exact mistake `docs/evidence/git-native.md` says the port
  exists to avoid.
- **26 with Phase 25.** Propose needs a branch with commits on it.

**Trap worth naming:** Phase 22 (Demolition I) should land before 27, or 27 inherits
`RealtimeProvider` in `CanvasProviders` for two boards that are not documents.

---

## Part 7 — contradictions found in the code

Ordered by value.

### 1. `diffDesigns` is blind to `setTitle`, and its own completeness guard is stale

`src/design/diff.ts:96` declares `DesignDiff` **"Complete with respect to
`canonicalDesignForm`, and tested as a property rather than field by field: if two designs
differ in canonical form, this reports something."** It is not.

- `canonicalDesignForm` (`canonical-form.ts:73`) excludes **only** `layout`. `title` is in.
- `setTitle` is a real command that writes `design.title` (`commands.ts:496-505`) and is
  dispatched by the UI (`workspace-header.tsx:198`, `"renamed design"`).
- `DesignDiff` has no title field and `diffDesigns` never reads `title`.

**Consequence:** rename a design, pin the earlier point, and `design-diff.tsx` prints
_"Nothing. Whatever happened between these two points cancelled out — this is the same
design."_ (`design-diff.tsx:299`) — which that component's own doc comment calls _"the one
answer this panel must never get wrong"_ (line 293).

The guard was supposed to catch this. `tests/design/design-diff.test.ts:188` is titled _"covers every
command arm that touches the design"_ and reasons: _"a ninth command added without a case here
would ship with the diff blind to it, and this file would still read as complete."_ But `arms`
(line 197) is a **hand-written string literal list of 11**, and `Command`
(`src/design/history.ts:23-56`) has **14 arms**. Missing from the guard: `unsetParam`
(behaviourally covered — `paramChangesFor` unions both sides' keys), `unsetLayout` (correctly
excluded, layout), and **`setTitle`** (not covered, not excluded, not noticed). The guard on
the guard is itself the thing it warned about.

**Why it matters for this slice specifically:** git will show `title:` changed in
`design.yaml`. KZKT's PR view would say "no changes". Two independent implementations of the
same format disagreeing in review is precisely the failure the arc cannot afford — and
`docs/evidence/git-native.md` makes the CLI and the app the two implementations by name.

### 2. `DesignDiff.impact` is declared, populated nowhere, read nowhere

`src/design/diff.ts:107-112`:

```ts
  /** Both sides solved under one pinned workload. This is the payoff. */
  impact?: {
    workload: WorkloadSpec;
    before: SolveResult["system"];
    after: SolveResult["system"];
  };
```

Grepped across `src/` and `tests/`: the only `impact` in the codebase is `NodeImpact` in
`blast-radius.tsx`. Nothing writes this field; nothing reads it. `design-diff.tsx` computes
the same information separately via `compareSolves` and never attaches it.

Contradicts the global instruction _"Delete unused code immediately. Trust git for history."_
It is also the exact field this slice would want, which makes it worth a decision rather than
a deletion: **either the PR view populates it and it becomes the transport shape for the
summary comment, or it goes.** Deciding it now, in Phase 26's scoping, is cheaper than
inheriting a field that looks designed for you and was never exercised. Note the shape is
already slightly wrong for the new world — it carries `workload` but not `trafficFactor` or
the profile name, and after Phase 21 a comparison is per-profile.

### 3. `groupsChanged` is ids only, which is not enough for a PR review

`src/design/diff.ts:151` — `groupsChanged: changedPairs(...).map(({ current }) => current.id)`.
`design-diff.tsx:136` renders it as `` `regrouped ${id}` `` — a raw group id, unresolved,
where every other line in that function goes through `nodeLabel`.

Group membership is a first-class conflict class (taxonomy C and D). A PR view that says
"regrouped 7f3a…" about a change that moved three nodes between trust zones is not a review
artefact. `groupsChanged` wants the shape `edgesChanged` already has: which fields moved, and
for `children`, which members arrived and left.

### 4. The forge port's two most forge-specific reads are the two this slice needs most

`docs/evidence/git-native.md`: _"Design to the intersection, decorate per-forge."_ The merge-base read
is genuinely intersectional (GitHub `compare`, GitLab `merge_base` — both return a sha). The
**merged-ref** read is not: GitHub materialises `refs/pull/{N}/merge` as a real ref whose
existence is itself the mergeable verdict; GitLab exposes a `/merge_ref` endpoint whose
availability and semantics vary by version and by self-hosted deployment — and self-hosted is
named in the arc as where the paying enterprises are.

This is not a contradiction in shipped code; it is a contradiction between an architecture
rule and the cheapest implementation of the feature that rule governs. Flagging it because
the decision has to be taken in Phase 26 — either the port exposes `mergedDesignAt(pr)` and
each adapter earns it however it can, or KZKT does its own structural merge unconditionally
and never asks git whether it could have. The second is more work and more honest.

### 5. `SolveInput.trafficFactor` is UI state on a pinned input

`src/simulation/output.ts:30-31` — `/** Traffic slider. Multiplies workload.rps. */`. It is
sourced from the interaction store (`solution-provider.tsx:100`) and it participates in the
solve cache key (`history-timeline.tsx:105`).

`docs/roadmaps/21-the-document-forgets-the-room.md` settled that the gate never takes a traffic flag: _"a finding quoted
without its factor is a misleading finding."_ A PR view and a summary comment are quoted
findings. So on the server this field must come from `gateProfiles`, and a PR view that keeps
the slider will quote numbers the comment does not. Not a bug today — a decision Phase 26
must take rather than inherit.

---

## Part 8 — open questions this slice forces

**On the merge base and the merge:**

1. **Which merge algorithm?** `docs/evidence/git-native.md` says "structural three-way merge in pure
   TypeScript" and, separately, that the command log rides along as git notes
   (`refs/notes/kzkt`). Those enable two different algorithms — document-structural, and
   command-replay via `rebasedPatch` (`reconcile.ts:144`), which already exists. Command
   replay preserves intent ("scale to 6" means the same on a document someone else edited);
   structural merge works when notes are absent, which is any commit made outside KZKT — by
   the CLI, by a hand edit, by a bot. **Recommendation: structural is the floor and must be
   the only thing correctness depends on; notes, if present, are a decoration that improves
   conflict _descriptions_, never the resolution.** But the arc has not said this.
2. **Does the merge base need to be cached, and where?** Content-addressed by sha, so caching
   is safe — but `docs/evidence/git-native.md` allows KZKT only "tokens and caches it could lose
   without losing anything," and a parsed base design is Design data sitting in a KV store.
   Ephemeral and rebuildable, so probably fine under invariant 12 v3 — but it is the first
   case that tests the wording, and `pending-attempt.ts` is the precedent the invariant text
   points at.
3. **Who resolves the `schema:` version line (type G), and does that make every
   KZKT-assisted merge a re-serialisation?** If yes — and it looks like yes — then KZKT never
   accepts git's merged text for `design.yaml`, which is a stronger claim than "conflict
   assistant" and should be written as such.
4. **What is the merged design's declared version when the two sides disagree, and can it go
   down across a merge?** M19 says a document's version can go down when the last use of a
   feature is removed. Across a merge that is a diff line nobody wrote.
5. **Does the type-C floor grow?** Param keys unknown to the component, and duplicates within
   `group.children`, are both text-mergeable and neither is checked. If `findIntegrityProblems`
   is the floor for a merged design, it needs both — and adding them changes what the CLI's
   exit code 1 means for existing repos.
6. **Layout conflicts: `.gitattributes` policy, or resolved in the assistant, or both?**
   `linguist-generated` is already planned (M19). `merge=ours` or `-merge` on `layout.yaml`
   would stop type F from ever reaching a human, at the cost of one branch's drags being
   dropped silently.

**On comments:**

7. **What happens when someone comments on an unchanged node?** Forge review comments anchor
   to lines in a diff. A node nobody touched has no diff line, so "one comment store, theirs"
   cannot express it — the fallbacks are a plain issue comment with no anchor (loses the node
   link on the forge) or a KZKT-side store (reverses an arc decision). This is the question
   most likely to force a reversal, and it should be answered before Phase 28 starts, not at
   its gate.
8. **Whose identity posts?** A comment written in KZKT and posted by the App appears as the
   App, not as the person. GitHub's user-to-server tokens can post as the user; that changes
   the OAuth scope story from Phase 24.
9. **Comment anchor drift.** Resolving `(path, line, commit_id) → node id` correctly requires
   parsing the file at that commit, not at head. Cost is one extra blob read per distinct
   commit in the thread set — bounded and cacheable, but it must be designed in, because
   resolving at head silently attaches threads to the wrong nodes.

**On the view:**

10. **Does the PR view have a traffic control?** See contradiction 5. If yes, the comment and
    the view can disagree. Recommendation: profile switching only, no free slider, and the
    comment names its profile.
11. **What does the summary comment do on force-push?** Upsert on the same comment id keeps
    one thread and loses the history of what the design used to say; appending is the nagging
    `docs/evidence/design-doc.md` rules out. Upsert is almost certainly right, and it should be recorded
    as a decision rather than a default.
12. **Is the PR view reachable without a KZKT session?** `docs/evidence/git-native.md` resolved the
    analogous share-link question with "viewing does not require an account; forking does."
    A PR view reads a possibly-private repo, so it cannot inherit that answer — but a public
    repo's PR view arguably can, and it is the best possible advertisement for the tool.
