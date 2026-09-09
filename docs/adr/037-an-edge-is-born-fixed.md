---
status: accepted
date: 2026-09-08
deciders:
  - Guilherme Doval
related:
  - Phase 51
tags:
  - board
  - edges
---

# ADR-037: An edge is born fixed, and the router only re-picks what you release

## Context

Every edge end floated. The router chose which side of a card each end left by, from the
positions at that moment, and re-chose on every solve. A side the reader had deliberately
dragged an edge onto was stored the same way as a side the router had guessed — which meant
it was not stored at all, and the next thing that moved on the board un-did it.

`docs/evidence/scope-edge-placement.md` audited this and found the complaint was not that the
routes are ugly. It is that they do not HOLD. Draw an edge where you want it, add a node
three columns away, and the line has moved.

The board did have a way to fix a side — `EdgeRoute.from.side` — and almost nothing wrote it.
So the mechanism existed and the default was the wrong way round.

## Decision

**An edge is born with both ends fixed to the sides it was drawn on.** The router re-picks an
end only when something explicitly releases it. The vocabulary is draw.io's pair, **fixed and
floating**, borrowed rather than invented so that the audience has read it before.

A fixed END is held to a side. It does **not** freeze the path: the slot along that side, the
stub and the corridor stay the router's, and only a bend (`via`) states the path.

## Consequences

- **An edge stays where you put it**, which is the whole point, and a board somebody arranged
  by hand survives the next node added to it.
- **Every edge now carries a side nobody chose deliberately.** That is the cost, and it
  produced a real defect: a card dragged across the board kept entering from the side it used
  at its old position. The repair is that **a moved card releases its own ends** — measured
  against three candidates, it matches or beats full floating with zero flips on untouched
  cards.
- **A mark for a fixed end became necessary and is deliberately narrow.** Once every edge is
  born fixed, a board-wide mark marks everything, which marks nothing. It shows on SELECTED
  edges only — draw.io's own model.
- **Two documents described behaviour that no longer existed** until they were caught: the
  routing preference's copy ("Automatic re-routes everything… Manual leaves any edge you have
  touched alone") was false in both halves.
- The grow paths keep the fixed side, settled by measurement rather than argument: a top or
  bottom pull would lose its side on 80% of the drops a hand could make.

## Alternatives considered

| Option                                         | Why it lost                                                                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep floating, fix only on an explicit drag    | This is what shipped for months. A side is only fixed if the reader knew to drag it there, and nothing on the board said the option existed |
| Track provenance — which sides a human touched | Measured, and it is floating by another name: the set of untouched sides is exactly the set the router re-picks                             |
| Fix the whole PATH, not just the side          | A fixed path cannot route around a card that moved into it, which makes the board wrong rather than stable                                  |
| Fix on release, float on move                  | The half that survives — a moved card releases its own ends — but as the whole rule it loses every side on every drag                       |

## Implementation notes

`connect-edge.ts` writes both sides on `addEdge`. `drag-nodes.ts`'s `releasedRoutes` is the
ageing repair. `edge-anchors.ts` reads `route.from.side` / `route.to.side` and falls back to
`facing` for a floating end.

## References

- `docs/roadmaps/51-an-edge-that-stays-where-you-put-it.md` — the phase record.
- `docs/reference/PLACEMENT.md` — E2 and N8 state it as user stories.
- ADR-022 put an edge's route in its own sidecar, which is what made this a default change
  rather than a schema change.
