---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
  - Phase 47
tags:
  - ui
  - board
---

# ADR-012: The board never occludes the system, and never blocks the drawing

## Context

Two interface questions from the same Phase 0 session, with one principle under both.

A node has properties somebody needs to edit, and the obvious surface is a dialog on
double-click. A board needs a way to add nodes, and the obvious way is to place one and
then connect it.

The board's whole purpose is to show a system under load.

## Decision

**The inspector is a sidebar, driven by the selection**, for nodes AND edges AND groups.
Never a modal.

**Dragging from a port is the primary way to add a node.** A keyboard route exists as an
accelerator, and the full palette is closed by default.

## Consequences

- **You cannot occlude the system while somebody pokes it.** Changing a replica count and
  watching the board respond IS the product. A dialog hides the response.
- **Edges get the same surface as nodes**, which is what makes an edge's timeout and
  retries editable at all.
- **No per-node disclosure either.** The face is 192 by 120 and carries its own figures. A
  popover and a toggling card were both built and both removed.
- **A port dot does two things.** Dragging arms an edge. Clicking says the same thing about
  a node that does not exist yet. Adding a connected node is then two clicks, rather than
  arm, choose and aim.
- **The keyboard route went unbuilt for 44 phases.** ROADMAP said "with `/` as the keyboard
  route" at Phase 3. The board bound two keys, and neither was slash. Phase 47 built it as
  ⌘⇧P.
- **The sidebar opens on a SUBJECT rather than a selection**, as of Phase 47, so a
  highlighted catalogue entry opens it too.

## Alternatives considered

| Option                               | Why it lost                                                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------- |
| A modal inspector on double-click    | Covers the thing the edit is meant to change                                                 |
| Properties on the node face          | The face is 192 by 120 and already carries five figures                                      |
| A palette always open at the side    | A docked catalogue covers a corner permanently, and a panel always up is one you stop seeing |
| Double-click the board to add a node | Places a node with no edge, so the connection is a second gesture                            |
