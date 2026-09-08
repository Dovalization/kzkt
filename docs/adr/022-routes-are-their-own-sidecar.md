---
status: accepted
date: 2026-08-29
deciders:
  - Guilherme Doval
related:
  - Phase 45
tags:
  - schema
  - board
---

# ADR-022: An edge's route lives in its own sidecar, keyed by edge id

## Context

An edge whose shape somebody chose needs somewhere to keep it.

`layout` is `Record<string, LayoutHint>` keyed by NODE id. Putting edge ids in it quietly
assumes one namespace for two kinds of thing.

## Decision

A new top-level `routes`, keyed by edge id.

Both invariants bind it the way they bind `layout`. Delete `routes` and every edge falls
back to the generated shape. `routes` stays out of `canonicalDesignForm`, so fixing an edge
to a side does not change what a design compares as.

## Consequences

- **Fixed sides are what shipped. `via` is declared and nothing writes one.**
- **The half settled by dragging rather than by argument.** A card dropped onto an
  already-good route gets crossed, and no fixed side repairs that, because neither side is
  wrong. The gap was mechanical. So the router avoids cards, and nobody is handed a job with
  no judgement in it.
- **A waypoint is for the day a route needs a reason the router cannot know.**
- **One prediction did not survive.** The original entry assumed a user who can route an
  edge would route around crowding themselves. They do not, and they should not have to.
- **The DEFAULT inverted on 2026-09-08, and this record is untouched by it.** Every edge is
  born with both sides fixed now, so `routes` carries an entry per edge rather than one per
  edge somebody thought about. That changes how full the sidecar is and nothing about why it
  is a sidecar: both invariants still bind it, deleting it still falls back to the generated
  shape, and it is still outside the canonical form. What it does change is the argument for
  keeping `via` separate from the sides — a side is now the board's answer written down,
  where a bend is only ever a person's. `docs/reference/PLACEMENT.md` E2

## Alternatives considered

| Option                                               | Why it lost                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------- |
| Edge ids inside `layout`                             | Assumes one namespace for nodes and edges, silently            |
| Waypoints on the `Edge` itself                       | Puts renderer state in the semantic model, against invariant 5 |
| No sidecar, and a router good enough not to need one | A route sometimes needs a reason the router cannot know        |
