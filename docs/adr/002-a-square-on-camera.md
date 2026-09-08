---
status: accepted
date: 2026-08-03
deciders:
  - Guilherme Doval
related:
  - Phase 0
  - Phase 6
tags:
  - board
  - rendering
---

# ADR-002: A square-on camera, reversing the pitched one

## Context

Phase 0 chose a camera pitched 55 degrees at the board, and argued the case at length. The
vocabulary it wanted — extruded nodes, rim halos, depth fade — is EARNED by a real
vanishing point and reads as decoration without one.

The argument was sound. Nobody built the aesthetic on it.

Three phases produced flat quads on a converging plane. The grid's fade was the only thing
that read depth. Meanwhile every reading of the board fought the projection: two identical
nodes drew at two sizes, and the size depended on where they sat. That is exactly wrong for
a tool whose whole job is to compare nodes at a glance.

## Decision

View the board plane along the axis perpendicular to it. `Camera` is
`{ focusX, focusY, zoom }`. Pitch and yaw are deleted rather than pinned to zero, because a
field nobody can change is state that misleads.

Keep the projection MATHS rather than replace it with an affine transform. It is proven, and its inverse is
exact and tested. Fixing two of its inputs is smaller and more reversible than deleting a
working camera to write another.

## Consequences

Decided with the cost understood.

- **Extruded faces are not expressible.** From directly above there is no side to see, so
  the node-anatomy work sketched in that direction goes with it. `height` survives only as
  a scale change.
- **Depth carries no information.** Every ground point shares one depth, so overlap
  resolves by draw order rather than by distance. `depthAt` is a constant, and no visual
  channel can key on it.
- **Two things broke quietly on the way.** `picking.ts` had to change its tie-break to
  prefer the later node. The grid's depth fade became a function that returned its own
  `bright` argument. The grid fades on distance from the camera focus now, and its minor
  lines fade by screen spacing.
- **A tilted floor plane is inexpressible**, so groups are a flat treatment rather than a
  tilted plane.

## Alternatives considered

| Option                                          | Why it lost                                                       |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| Keep the pitch and build the aesthetic          | Three phases had not, and the reading cost was already being paid |
| Reduce the pitch                                | Two identical nodes still draw at two sizes, only less so         |
| Replace the projection with an affine transform | Deletes a proven exact inverse to write another                   |

## References

- `src/board/projection.ts` holds the maths and the closed-form inverse.
- `src/render/board-layer.ts` records why the grid fades on focus distance.
