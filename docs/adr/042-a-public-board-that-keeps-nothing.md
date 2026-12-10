---
status: superseded
superseded_by: "ADR-046"
supersedes: "ADR-026"
date: 2026-12-07
deciders:
  - Guilherme Doval
related:
  - Phase 62
  - Phase 26
tags:
  - auth
  - product
---

# ADR-042: A public board that keeps nothing, with two ways in

## Context

ADR-003 removed the signed-out canvas. Phase 26 then removed the last public route into the
board, the scenario preview. Since then, a visitor with no account sees the menu at `/` and
the sign-in page, and nothing more.

ADR-017 accepted that cost for a product. A stranger discovers the product through a video,
and a video needs no account. On 2026-12-07 the product owner decided that KZKT is a showcase
and a tool. A person who reads a portfolio wants to use the board, not only watch a video of
it. A sign-in wall stops that person at the first page.

ADR-026 decided that a share link opens with no account. Nobody built it. It is the same
need from a different source: a stranger must see a design on the board.

## Decision

One public route shows a design on the real board to a visitor with no account. The
visitor can edit the design, change the traffic and apply fixes. The route stores nothing. A
reload returns the design to its start.

The design comes from one of two sources. The first is a starter from the registry. The
second is a design in the URL, which is the share link of ADR-026. To keep the work, the
visitor downloads the design file. After sign-in, the import flow opens that file.

## Consequences

- **This record narrows ADR-003, and does not reverse it.** Its reason was two copies of one
  document that drift. This route keeps no copy, so that reason does not apply. Everything that stores a
  design still needs an account.
- **The storage test of invariant 12 still holds.** The test asks: does this storage let a
  person use the tool across a reload with no account? This route stores nothing, so the
  answer is no.
- **ADR-017 changes for this route only.** It said that discovery needs no canvas. That is
  true for a product. It is not true for a showcase, where the reader judges the work by
  using it.
- **The scene decides what is kept.** The canvas already chooses its storage from the scene:
  a scenario attempt or a design in a workspace. This route adds a third scene that keeps
  nothing. Phase 26 removed a flag that went through each provider. This decision does not
  bring that flag back.
- **Fixes and the solver run in the browser, as before.** The route adds no server work, so
  an anonymous visitor costs nothing more than the menu.
- **A visitor can lose work.** A reload discards each change. The board must say so before
  the visitor loses something, not after.
- **A share link holds the whole design.** A long design makes a long URL. Phase 62 measures
  the limit before it builds the link.

## Alternatives considered

| Option                                      | Why it lost                                                                                     |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Keep the gate, and show a video and the CLI | A reader of a portfolio wants to use the board, and a video does not let them                   |
| A board with no edits                       | It cannot show the result that sells the tool: add a cache and the red node goes back to normal |
| A public scenario attempt with grading      | Grading adds little for a visitor, and it adds a verdict that the route must explain            |
| Keep the visitor's work in browser storage  | That is the signed-out mode that ADR-003 removed, with the drift it caused                      |
| Two decisions, one for each source          | One board serves both sources. Two records would describe one route twice                       |

## Implementation notes

`proxy.ts` gives the route an exemption in `src/proxy-exemptions.ts`. The scene type in
`src/app/scenes.ts` gets the third variant. Phase 62 holds the plan.

## References

- ADR-003: an account is required.
- ADR-017: the funnel is visual.
- `docs/roadmaps/26-a-scenario-attempt-dies-with-the-tab.md`: why the scenario route closed.
- `docs/roadmaps/62-a-board-anyone-can-run.md`: the phase that builds this.
