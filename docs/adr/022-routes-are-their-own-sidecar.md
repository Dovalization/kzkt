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

An pinned edge needs somewhere to keep its waypoints.

`layout` is `Record<string, LayoutHint>` keyed by NODE id. Putting edge ids in it quietly
assumes one namespace for two kinds of thing.

## Decision

A new top-level `routes`, keyed by edge id.

Both invariants bind it the way they bind `layout`. Delete `routes` and every edge falls
back to the generated shape. `routes` stays out of `canonicalDesignForm`, so pinning an edge
does not change what a design compares as.

## Consequences

- **Side pinning is what shipped. `via` is declared and nothing writes one.**
- **The half settled by dragging rather than by argument.** A card dropped onto an
  already-good route gets crossed, and no side pin fixes that, because neither side is
  wrong. The gap was mechanical. So the router avoids cards, and nobody is handed a job with
  no judgement in it.
- **A waypoint is for the day a route needs a reason the router cannot know.**
- **One prediction did not survive.** The original entry assumed a user who can route an
  edge would route around crowding themselves. They do not, and they should not have to.

## Alternatives considered

| Option                                               | Why it lost                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------- |
| Edge ids inside `layout`                             | Assumes one namespace for nodes and edges, silently            |
| Waypoints on the `Edge` itself                       | Puts renderer state in the semantic model, against invariant 5 |
| No sidecar, and a router good enough not to need one | A route sometimes needs a reason the router cannot know        |
