# Phase 6 — Group authoring

**Goal:** a group stops being schema-only. A user can group nodes into one on the board,
the board draws it, and at least one shipped rule finally reads `inGroup` or
`crossesGroup` — machinery that has been implemented and unreachable since Phase 3.

**Entry gate: passed.** Phase 5 closed 2026-08-06. Nothing here is blocked. Scoping this
phase turned up something Phase 5's own scoping didn't have to deal with: most of the DATA
layer already exists. What's missing is almost entirely UI, rendering, and the one rule this
was always for.

---

## Status

| Step                                                          | State |
| ------------------------------------------------------------- | ----- |
| 0. Schema gaps — `removeGroup`, decide nesting for this phase | done  |
| 1. Board — select, group, dissolve                            | done  |
| 2. Render — the flat group panel                              | done  |
| 3. Inspector — the group panel                                | done  |
| 4. The rule — pick one, ship it                               | done  |
| 5. Corpus and tests                                           | done  |

---

## What is already true, which changes the shape of this phase

**The command layer is roughly 90% built, and nobody could reach it.** `setGroup`
has been a working command since Phase 3.5 — `src/design/commands.ts` validates every child
id against both nodes and groups, validates `parent` exists, computes a `moved` diff
for the dirty set, and upserts by id. `removeNode` already auto-evicts a deleted node from
any group's `children`. `DesignDiff` already carries `groupsAdded` /
`groupsRemoved` / `groupsChanged`, typed and diffed
(`src/design/diff.ts`) — `groupsRemoved` has never fired once, because
nothing that produces one exists yet. `tests/design-diff.test.ts` says why `setGroup`
was built at all, and it wasn't for this: _"`setGroup` is a working command with no UI,
so nobody would have remembered it"_ — it exists for `DesignDiff` completeness, Phase 3.5's
own concern, not because authoring was scoped.

**The one real gap in the command layer: nothing deletes a group.** A group, once
created, persists forever — its `children` can dwindle to `[]` as members are removed, but
the row itself has no way out. `removeGroup` does not exist. Independent of everything
else below, this phase has to add it.

**Content hash and integrity already treat a group as real.** `content-hash.ts` excludes
only `layout` — `groups` is canonical, exactly like nodes and edges. `integrity.ts`
validates dangling child and parent references. What it does NOT check is a cycle in
`parent` chains, because nothing has ever authored `parent` to make one — this phase is what
would first make that check load-bearing rather than theoretical.

**The matcher side is complete and has never been exercised.** `groupFrom()`
(`src/simulation/rules/predicates.ts`) does direct membership only — deliberately, per its
own comment, which names exactly the deferral this phase inherits: _"a node inside a
group nested in a trust zone is not treated as being in the trust zone... When group
authoring lands, decide nesting then — with a design that has nesting in it to decide
against."_ `NodePredicate.inGroup` and `EdgePredicate.crossesGroup` are wired into
`matchesNode`/`matchesEdge` and have been since Phase 3. Zero shipped rules use either.
Zero tests in `tests/rule-predicates.test.ts` exercise either, even in isolation — the
predicate pair itself is untested, not just unused.

**Board and render have exactly zero group-related code.** Not stubbed, not half-built —
absent. `src/board/` never mentions `Design.groups`. The two `Container` hits inside
`src/render/` are PixiJS's own display-list class, unrelated — a naming collision worth
naming, not a lead. `Selection`
(`src/board/store.ts`) already supports multi-select and marquee-drag — a real precondition
for "select several nodes, group them" — but has no `groups` field, so a group can't
be selected, clicked, or targeted at all today. The inspector has no group panel, not
even a disabled stub.

**The visual vocabulary this was originally imagined with no longer fits the camera, and
that got fixed this session rather than carried forward wrong.** CLAUDE.md's aesthetic line
used to say "tilted group planes" — another project-era copy from when the board had a pitched
camera and a real vanishing point, where a tilted floor plane was a literal elevated
surface. The square-on camera reversal (2026-08-03) made that inexpressible on its own
terms: _"Extruded faces are not expressible — from directly above there is no side to
see."_ CLAUDE.md now says "flat group panels," and that correction is this phase's actual
starting constraint, not a nice-to-have: a group renders as an outlined or filled region
on the z = 0 plane, behind its member nodes, the same plane everything else already draws
on. No floor, no elevation, no third dimension to hide state in.

**The type itself was renamed before this phase started building, for a reason worth
recording.** `Container` collided with a real, adjacent concept this tool's whole subject
matter is about — Docker/OCI containers, Kubernetes pods — and the collision was already
visible inside the codebase itself: `src/render/board-view.ts` imports PixiJS's own
`Container` display-list class right alongside the unrelated design-schema type. `Group` is
the term every other diagramming tool already uses for this concept (Figma, Miro, draw.io),
and this was the cheapest possible moment to make the change — nothing in the UI has ever
written to the field, so no real design's data needed migrating, unlike the traffic-segment
rename earlier this session, which did.

**The closed `kind` enum was opened into `Group.tags` at the same moment, for a second,
independent reason.** `Container.kind: "deployment" | "trust_zone" | "ownership" | "logical"`
forced a group to be exactly one of four things. `Group.tags: string[]` is the same
open/closed split `TrafficSegment` already draws between a free `id` and a closed `kind` —
except here one field does both jobs: a user can tag a group with anything
(`"payments-team"`, `"us-east-1"`), and `SUGGESTED_GROUP_TAGS` — the same four values,
`deployment`, `trust_zone`, `ownership`, `logical` — are what the UI offers as starter
chips, not an exhaustive list a group must pick from. A group can now carry several at
once: "trust_zone" and "payments-team" both apply to the same box, which one closed `kind`
could never express. Untagged (`[]`) is what "just a visual grouping, no specific story"
looks like now — no `"logical"` sentinel value is structurally required to say it, though
it stays a suggested tag for a user who wants to say so explicitly.

**Two ownership mechanisms already coexist without ever having been reconciled.**
`NodeInstance.owners: string[]` is per-node, direct, and has existed since the schema was
written — _"unused by the solver, carried anyway... bus factor, unowned services."_
An `"ownership"` tag on a group is per-group. Nothing in `docs/evidence/design-doc.md`, `docs/reference/SCHEMA.md`
or the schema itself says how these two relate, because until authoring exists neither has
been used by a real design. This phase is what will finally have to say something about it,
even if the something is "not yet."

**Nothing group-shaped has ever shipped as a rule, and Phase 3 already named the
candidate.** `docs/roadmaps/03-rules.md` §2 records the specific unfulfilled promise (written when
this concept was still called `Container`): invariant 7 says a questionable topology should
get a Rule finding rather than a hard stop, and the one candidate tried at the time — a
client talking straight to a datastore — was cut for saying nothing the board didn't already
show. Its own conclusion: the rule that WOULD say something new is _"most likely a
container-shaped one."_ The natural sibling already exists in the corpus —
`spof.single-instance-store` and `cache.single-instance` both reason about a single
instance's blast radius, and neither has any notion of "these several single-instance
components share a deployment."

---

## Decisions to confirm at the gate

Confirmed at the Phase 6 gate. Four landed as proposed; nesting landed narrower.

| Question                                                  | Landed                                                                                                                                                                                                                                                      | Reasoning                                                                                                                                                                                                                                             |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nesting (`parent`, and what `inGroup` means transitively) | Narrower than proposed: `setGroup` still accepts a group id in `children` (schema-legal), but no UI creates that shape — the inspector adds and removes NODE children only, and nothing sets `parent`. The matcher stays direct-membership-only, unchanged. | The picker this would need has nowhere else in the app to model after, and building one for an authoring path nothing else exposes would be UI for a question nobody can ask through the app yet — a stronger form of the same deferral Phase 3 made. |
| Which tag gets the first rule                             | `deployment`, via `spof.replicas-share-deployment` — a node with `replicas > 1` inside a `deployment`-tagged group.                                                                                                                                         | The most concrete of the four — "these replicas share a box" is a topology fact, and it needed no aggregation across siblings: a node's own replica count against its own group tag says it.                                                          |
| `owners` vs. an `"ownership"` tag                         | Keep both. Authoring treats `"ownership"` identically to any other suggested tag. Not reconciled.                                                                                                                                                           | Reconciling now means answering "is ownership per-node or per-group" with zero real designs using either to learn from. Answering it here would be a product decision dressed as a schema cleanup.                                                    |
| Visual treatment                                          | Flat, rounded, filled-and-outlined region at z = 0, behind member nodes — rounded so a group's panel never reads as an oversized node, since a node's own card is traced with square corners.                                                               | The camera invariant leaves no other option; the correction already landed in `CLAUDE.md` this session.                                                                                                                                               |
| `removeGroup`                                             | New command, same shape as `removeNode` — evict, then delete. Reachable from Backspace/Delete on a selected group; no button in the inspector, matching the node and edge panels, neither of which has one either.                                          | A real, independent gap: a group created today can never be deleted.                                                                                                                                                                                  |

---

## Done when

- A user can select two or more nodes on the board and group them into a group from
  that selection — a real board affordance, not only a command that happens to exist.
- The group renders as a distinguishable region; its member nodes read as belonging to
  it at a glance.
- A group is itself selectable, and the inspector shows its label, tags and children
  when selected — with the suggested tags offered as chips, and free entry for anything else.
- Full CRUD: create, rename, add/remove a child, add/remove a tag, and delete — closing the
  `removeGroup` gap named above.
- At least one shipped rule declares `inGroup` or `crossesGroup`, naming one of the
  suggested tags, and fires on a real corpus design — the reason this phase exists.
- `tests/rule-predicates.test.ts` gains direct coverage of both predicates, closing the
  "implemented and never exercised" gap independent of whether a shipped rule uses them.
- `pnpm check` is green. No hashing change is needed — `groups` already counts toward
  `content-hash` — only confirmation that authoring a group behaves like any other
  mutation: undoable, diffable, and visible in run history.

## Explicitly out of scope

- **Transitive / nested group semantics for the matcher.** Deferred — see the decision
  table. `parent` may be authorable; `inGroup` staying direct-membership-only is not.
- **Reconciling `owners` with an `"ownership"` tag.** Deferred — see the decision table.
- **A second or third rule.** One is the point. The corpus does not need six group rules
  on day one any more than Phase 3 needed sixty rules in total.
- **Any auth or encryption modelling.** A `crossesGroup: "trust_zone"` finding can say
  WHERE a boundary is crossed; nothing here makes it able to say whether the crossing is
  handled.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 6 — Group authoring, and the machinery that was already waiting for it

A group stops being schema-only. Select two or more nodes, press Cmd/Ctrl+G, and they
draw inside a panel; the inspector renames it, tags it, and adds or removes a child;
Backspace/Delete on the group dissolves it; and `spof.replicas-share-deployment` is the
first shipped rule to read a tag a person wrote down.

#### Most of this phase had already been built, by a phase that didn't need it

`setGroup` was a working, tested command since Phase 3.5 — `DesignDiff` needed
`groupsChanged` for its own completeness, and that is the only reason it exists.
`NodePredicate.inGroup` and `EdgePredicate.crossesGroup` were wired into the matcher
since Phase 3. Content hash and integrity already treated a group as real. None of it
had a caller. Scoping this phase mostly meant finding the one real gap in a command
layer that looked finished — nothing deleted a group once created — and then building
three surfaces (board, render, inspector) on top of machinery that had been sitting
there, tested and unreachable, for three phases.

#### The rename that had to happen before this one could start

`Container` collided with the real thing this tool's whole subject matter is about, and
the collision was already visible in the codebase — `board-view.ts` imported PixiJS's
own `Container` display-list class beside the unrelated design-schema type of the same
name. `Group` is what every other diagramming tool already calls this. The closed
`kind` enum opened into `Group.tags: string[]` at the same moment, on the same
`TrafficSegment.id`/`kind` precedent: `SUGGESTED_GROUP_TAGS` are starter chips now, not
an exhaustive list a group has to pick one from. Cheapest possible moment for both —
nothing had ever authored either field, so no real design's data needed migrating.

#### Multi-node drag didn't exist, and group-drag needed it to

`Gesture.move` carried a single `nodeId`. Grabbing a node already inside a
multi-selection dragged only that one node out from under the others — a real, general
gap flagged directly rather than discovered by testing groups. Widening `nodeId` to
`nodeIds: readonly string[]` fixed both problems in one move: a marquee-selected group
of nodes now drags together, and a board-drawn group's own region drags its members
through the exact same gesture, resolved once at pointer-down via
`groupMemberNodeIds` and handed to the same code path. Group-drag needed no dragging
logic of its own because ordinary multi-select drag hadn't been finished yet.

#### Picking a group's region has to lose to everything drawn on top of it

`groupAt` is the last thing `pickAt` checks, after every node and edge, because a group
draws behind everything else — paint order and pick order have to agree, or clicking a
node you can see hits the group hidden behind it instead. An early pass had this
backwards. The same discipline caught a real gap one layer up: `groupBounds` and
`groupMemberNodeIds` both recurse, because `Group.children` can name another group and
`setGroup` validates a named `parent` exists but never that `children` stays acyclic — a
hand-built or corrupted design can have A contain B contain A. Invariant 6 says every
design stays renderable regardless, so both functions carry a `visited` set and return
`null` / `[]` on re-entry rather than recursing forever, tested against exactly that
cycle.

#### One shape decision, forced by a camera invariant from three phases ago

The square-on camera has no side to extrude a group into — CLAUDE.md's aesthetic line
used to say "tilted group planes," written when the board still had a pitched camera and
a real vanishing point, and that phrase stopped being expressible the day the camera
went square-on. A group is a flat, rounded, filled-and-outlined region at z = 0, and
rounded is the one deliberate shape difference from a node's own square-cornered card —
the thing that keeps a group's panel from reading as an oversized node once one sits
behind several.

#### Selecting a group did not, at first, look like it addressed anything

The panel highlighted on selection; its member nodes did not, and clicking a group read
as a click that missed. `highlightedNodeIds` is a render-only union of the true node
selection and every selected group's members, resolved in `board-view.ts`'s own frame
loop and never written back into `InteractionState.selection.nodes` — the actual
selection stays exactly what was clicked, so the inspector, Delete and the undo log
never learn that a node was merely painted as addressed rather than selected. Two
things that look like the same fact — "this is selected" and "this is drawn as
selected" — turned out to need staying two facts.

#### The rule needed no counting, once the milestone's own phrase was read literally

The matcher has no way to count siblings — `NodePredicate` sees one node at a time, on
purpose, and "if a check can't be expressed here it probably belongs in the solver as a
derived metric, not in a rule." The scoping note's own phrase was "these REPLICAS share
a box," and read literally rather than as "these several components," that is a claim
about one node's own `replicas` against its own group tag — no second node required,
no aggregation, no solver work. `spof.replicas-share-deployment` fires on a node with
`replicas > 1` inside a `deployment`-tagged group: the count that was supposed to buy
availability is undermined by the box it was declared to share. It is deliberately
disjoint from `spof.single-instance-store` (`replicas: { eq: 1 }` there,
`{ gt: 1 }` here) rather than a stricter version of it, so the two never have to
arbitrate which one a node's face should show. Shipping it also retired a stale claim:
`groupFrom`'s own doc comment said no shipped rule would ever declare `inGroup`, and it
was wrong the moment this one did.

11 rules, up from 10. `tests/rule-predicates.test.ts` gained direct coverage of both
`inGroup` and `crossesGroup`, in isolation, closing the "implemented and never
exercised" gap independent of whether a shipped rule used either — which, now, one does.

821 tests, up from 774. Phase 6 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 6 — Group authoring

**Closed 2026-08-06.** Full task breakdown, decisions and acceptance criteria in
`docs/roadmaps/06-group-authoring.md`.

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
