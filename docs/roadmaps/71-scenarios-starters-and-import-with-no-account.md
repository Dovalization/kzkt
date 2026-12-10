# Phase 71 — scenarios, starters and import with no account

**Status:** scoped and agreed on 2026-12-10. It starts after the deploy of Phase 70. ADR-046 holds
the decision.

**Goal:** a visitor opens a scenario and the tab keeps the attempt. A visitor opens the starter
of a scenario as an ordinary design, and imports a file.

## What the product owner decided

| Subject                      | Decision                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------- |
| A visitor's scenario attempt | The tab keeps it. A sign-in moves it into the workspace, as Phase 72 builds it    |
| The starter of a scenario    | "Open as a new design" goes to `/designs/new?starter=<id>`, the route of Phase 70 |
| Import                       | Public. A visitor's import becomes an unsaved design                              |
| An import that does not fit  | A message in the form. The page does not move                                     |

The import reads each kind of file in the browser, with no server step. So a public import
adds no work on a server.

## Steps

1. The attempt of a visitor, kept in the tab and keyed by the scenario.
2. The scene says where the attempt is kept: the account or the tab.
3. The scenario routes become public, by exact shape.
4. "Open as a new design" in the header of a scenario.
5. The import writes to the tab for a visitor, or to the workspace for a signed-in user.
6. The menu: Scenarios and Import for everyone. `SECURITY.md` names the new public routes.
7. The journeys with no session.

## Done when

The deployed app lets a visitor finish a scenario, open its starter as a design, and import a
file of each kind.
