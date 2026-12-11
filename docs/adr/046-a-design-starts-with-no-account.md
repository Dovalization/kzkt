---
status: superseded
superseded_by: "ADR-047"
supersedes: "ADR-042"
date: 2026-12-10
deciders:
  - Guilherme Doval
related:
  - Phase 70
  - Phase 71
  - Phase 72
  - Phase 62
  - Phase 26
tags:
  - auth
  - product
---

# ADR-046: A design starts with no account, and the tab keeps it until sign-in

## Context

ADR-042 gave a visitor with no account one public route: a board that keeps nothing. The
visitor opens a starter from the registry, edits it, and a reload returns it to its start.
Phase 62 built it.

On 2026-12-10 the product owner found four problems with that route:

- **The name is wrong for the content.** "Playground" tells a visitor to build something
  new. The route opens a starter.
- **It repeats the scenarios.** The starters are the starters of the scenarios, without the
  objectives. Two routes show one thing under two names.
- **A reload loses the work.** A visitor who reloads by accident loses each change.
- **Sign-in loses the board.** A visitor who likes the result and signs in to keep it comes
  back to an empty menu.

The reason for ADR-042 stays: KZKT is a showcase and a tool. A person who reads a portfolio
must be able to use the board with no account.

## Decision

A visitor with no account can start a design, open a scenario, and import a file. `/designs/new` gives a new design a generated name, for example `incandescent-banana`, and replaces itself with the address `/designs/unsaved/<name>`. The session storage of the tab keeps a visitor's work: a reload keeps it, and closing the tab discards it. When the visitor signs in, the work moves into the workspace and becomes an ordinary design. A signed-in user starts a design at the same `/designs/new`, and the playground route goes. The share link of ADR-042 stays decided, and a design in the URL opens as an unsaved design.

## Consequences

- **The storage test of invariant 12 changes.** It asked: does this storage let a person use
  the tool across a reload with no account? Session storage does that, so the test becomes:
  does this storage keep work after the tab closes, with no account? The test forbids
  storage that does. That is the durable signed-out mode that ADR-003 removed, and this
  record does not bring it back.
- **The reason for ADR-003 does not apply.** ADR-003 removed two copies of one design that
  drift. Here a design has one copy at a time: in the tab before sign-in, and in the
  workspace after it. The move deletes the copy in the tab only after the workspace has the
  design.
- **This record reverses two removals of Phase 26.** Phase 26 removed the signed-out scenario attempt, and the code that carried an attempt across the sign-in round trip. This record brings both back, under one storage rule. ADR-042 rejected both for two reasons: the drift of ADR-003, and a verdict that the route must explain. The item above answers the first. The verdict is the purpose of a scenario, so the second does not apply to it.
- **A visitor's address works only in the tab that made it.** A link that a visitor sends,
  or opens again after the tab closed, finds nothing. That page must say why, and give a
  way to start a new design.
- **Session storage has limits that the board must not hide.** A duplicated tab gets a copy.
  A browser that restores its last session can bring the work back after a restart. The
  quota is small, so an import that does not fit gets a message, not a silent failure.
- **More routes are public.** Each exemption in `src/proxy-exemptions.ts` matches an exact
  shape, and a test walks the other paths. The Server Actions and the git proxy stay closed
  to a visitor. The solver and the import run in the browser, so a visitor adds no server
  work.
- **Sign-in must come back to the page where it started.** If the provider returns in a
  different tab, the work stays in the first tab. The board says this before the visitor
  signs in.
- **A design has one name and one home, in one dialog.** On the first open, a dialog over
  the board shows the generated name and the place where the design is kept. The visitor
  can close it with no change, so it is not a step before the board runs. Phase 72 builds
  it.

## Alternatives considered

| Option                                         | Why it lost                                                                              |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Keep the board that keeps nothing (ADR-042)    | It repeats the scenarios, a reload loses the work, and sign-in loses the board           |
| A playground beside New design                 | Two names for one thing: an empty board is what a new design is                          |
| Local storage for a visitor                    | It keeps work after the tab and the browser close. That is the mode that ADR-003 removed |
| Tell the visitor that sign-in loses the work   | It stops the visitor at the moment that they decide to use the product                   |
| Scenarios public, New design for accounts only | A reader of a portfolio wants to build something, not only grade an existing design      |

## Implementation notes

The scene type in `src/app/scenes.ts` decides what is kept, as in ADR-042. The visitor's
scene keeps its work in session storage, parsed with Zod when it is read. Phase 70 builds
`/designs/new`, the unsaved address and the menu, and removes the playground. Phase 71 opens
the scenarios, the starters and the import. Phase 72 builds the dialog.

## References

- ADR-003: an account is required.
- ADR-042: a public board that keeps nothing. This record supersedes it.
- `docs/roadmaps/26-a-scenario-attempt-dies-with-the-tab.md`: the two removals that this
  record reverses.
- `docs/roadmaps/62-a-board-anyone-can-run.md`: the board that this record replaces.
