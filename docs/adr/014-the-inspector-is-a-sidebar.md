---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
tags:
  - ui
  - board
---

# ADR-014: The inspector is a selection-driven sidebar, never a modal

## Context

A node has properties somebody needs to edit. The obvious surface is a dialog on
double-click.

The board's whole purpose is to show a system under load. A dialog covers it.

## Decision

A sidebar, driven by the selection, for nodes AND edges AND groups. Never a modal.

## Consequences

- **You cannot occlude the system while somebody pokes it.** Changing a replica count and
  watching the board respond is the product. A dialog hides the response.
- **Edges get the same surface as nodes**, which is what makes an edge's timeout and
  retries editable at all.
- **No per-node disclosure either.** The face is 192 by 120 and carries its own figures.
  A popover and a toggling card were both built and both removed.
- **The sidebar opens on a SUBJECT rather than a selection**, as of Phase 47, so a
  highlighted catalogue entry opens it too.

## Alternatives considered

| Option                         | Why it lost                                                           |
| ------------------------------ | --------------------------------------------------------------------- |
| A modal on double-click        | Covers the thing the edit is meant to change                          |
| Properties on the node face    | The face is 192 by 120 and already carries five figures               |
| A popover anchored to the node | Built and removed. It moves with the camera and covers its neighbours |
