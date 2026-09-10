---
status: superseded
superseded_by: "ADR-039"
date: 2026-09-08
deciders:
  - Guilherme Doval
related:
  - Phase 51
tags:
  - board
  - edges
---

# ADR-037: The edge default is now fixed, and the router re-picks only what you release

## Context

Every edge end floated. The router chose which side of a card each end left by, and it chose
again on every solve. It used the positions at that moment. A side the reader dragged an edge
onto looked the same as a side the router guessed. The board kept no record of the
difference, so the next thing that moved un-did the reader's choice.

`docs/evidence/scope-edge-placement.md` audited the router. The complaint is not that the
routes are ugly. The complaint is that they do not HOLD. Draw an edge where you want it, add a
node three columns away, and the line moved.

The board did have a way to fix a side — `EdgeRoute.from.side` — and almost nothing wrote it.
So the mechanism existed and the default was the wrong way round.

## Decision

**An edge starts with both ends fixed to the sides it was drawn on.** The router re-picks an
end only when something explicitly releases it. The vocabulary is draw.io's pair, **fixed and
floating**, borrowed rather than invented so that the audience has read it before.

A fixed END keeps its side. It does **not** freeze the path. The slot along that side, the
stub and the corridor stay the router's. Only a bend (`via`) states the path.

## Consequences

- **An edge stays where you put it**, which is the whole point. A board somebody arranged by
  hand survives the next node added to it.
- **Every edge now carries a side nobody chose deliberately.** The side is the cost, and it
  produced a real defect. A card dragged across the board kept its old sides, so its lines
  entered from where the card used to be. The repair is that **a moved card releases its own
  ends.** Measured against three candidates, it matches or beats full floating, and it flips
  no side on a card nobody touched.
- **A mark for a fixed end became necessary, and it is deliberately narrow.** Every edge is
  fixed by default, so a board-wide mark marks everything, which marks nothing. The mark
  shows on SELECTED edges only, which is draw.io's own model.
- **Two documents described behaviour that no longer existed.** The routing preference read
  "Automatic re-routes everything… Manual leaves any edge you touched alone", and the
  inversion made both halves false.
- The grow paths keep the fixed side. A measurement settled it rather than an argument: a top
  or bottom pull loses its side on 80% of the drops a hand can make.

## Alternatives considered

| Option                                         | Why it lost                                                                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep floating, fix only on an explicit drag    | This is what shipped for months. A side is only fixed if the reader knew to drag it there, and nothing on the board said the option existed |
| Track provenance — which sides a human touched | Measured, and it is floating by another name: the set of untouched sides is exactly the set the router re-picks                             |
| Fix the whole PATH, not just the side          | A fixed path cannot route around a card that moved into it, which makes the board wrong rather than stable                                  |
| Fix on release, float on move                  | The half that survives — a moved card releases its own ends — but as the whole rule it loses every side on every drag                       |

## Implementation notes

`connect-edge.ts` writes both sides on `addEdge`. `releasedRoutes` in `drag-nodes.ts` is the
repair for stale sides. `edge-anchors.ts` reads `route.from.side` and `route.to.side`. For a
floating end it uses `facing` instead.

## References

- `docs/roadmaps/51-an-edge-that-stays-where-you-put-it.md` — the phase record.
- `docs/reference/PLACEMENT.md` — E2 and N8 state it as user stories.
- ADR-022 put an edge's route in its own sidecar, which is what made this a default change
  rather than a schema change.
