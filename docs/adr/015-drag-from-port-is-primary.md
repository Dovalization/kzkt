---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 3
  - Phase 47
tags:
  - ui
  - board
---

# ADR-015: Drag from a port is the primary way to add a node

## Context

There are two ways to put a node on a board. You place it and then connect it, or you pull
from something that exists and answer what it reaches.

## Decision

Dragging from a port is primary. A keyboard route exists as an accelerator, and the full
palette is closed by default.

## Consequences

- **The gesture is fast, contextual, and creates the edge in one motion.** A place-then-
  connect flow is two gestures and an aim.
- **A port dot does two things.** Dragging arms an edge. CLICKING says the same thing about
  a node that does not exist yet. Adding a connected node is then two clicks, rather than
  arm, choose and aim.
- **The keyboard route went unbuilt for 44 phases.** ROADMAP said "with `/` as the keyboard
  route" at Phase 3. The board bound two keys, and neither was slash. Phase 47 built it as
  ⌘⇧P.
- **Placement by pointer now lives only on this path**, since Phase 47's palette is a modal
  and you cannot drag out of one. That path is also the one that knows where the edge
  should go.

## Alternatives considered

| Option                            | Why it lost                                                                                  |
| --------------------------------- | -------------------------------------------------------------------------------------------- |
| A palette always open at the side | A docked catalogue covers a corner permanently, and a panel always up is one you stop seeing |
| Double-click the board to add     | Places a node with no edge, so the connection is a second gesture                            |
| A toolbar of component buttons    | Nineteen components, and the list grows                                                      |
