# Phase 71 — scenarios, starters and import with no account

**Status:** built on 2026-12-10, and not deployed. The deploy waits for the product owner. ADR-046
holds the decision.

**Goal:** a visitor opens a scenario and the tab keeps the attempt. A visitor opens the starter
of a scenario as an ordinary design, and imports a file.

## What the product owner decided

| Subject                      | Decision                                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| A visitor's scenario attempt | The tab keeps it. A sign-in moves it into the workspace, as Phase 72 builds it                                                             |
| The starter of a scenario    | "New design from this example" goes to `/designs/new?starter=<id>`, the route of Phase 70                                                  |
| Import                       | Public. A visitor's import becomes an unsaved design                                                                                       |
| An import that does not fit  | A message in the form. The page does not move                                                                                              |
| The name of an import        | A manifest set or a trace gets a drawn name, as a blank design does. A design file keeps its title, and its name is the slug of that title |

The label says "example" and not "starter", because each screen calls these examples. The
button opens the example, and not the visitor's attempt with its edits. "Starter" stays the
word of the code.

The import reads each kind of file in the browser, with no server step. So a public import
adds no work on a server.

## Steps

1. The attempt of a visitor, kept in the tab and keyed by the scenario.
2. The scene says where the attempt is kept: the account or the tab.
3. The scenario routes become public, by exact shape.
4. "New design from this example" in the header of a scenario.
5. The import writes to the tab for a visitor, or to the workspace for a signed-in user.
6. The menu: Scenarios and Import for everyone. `SECURITY.md` names the new public routes.
7. The journeys with no session.

## What the build found

**A scenario id has dots in it.** The exemption of a visitor's design takes words joined by
hyphens, and a scenario id such as `checkout.fan-out` does not match that. So a scenario has a
pattern of its own, with dots or hyphens between the words. A test holds every scenario in the
registry to the exemption. A new scenario with an id that the pattern refuses fails that test,
and it does not send visitors to sign-in.

**The findings gate needed no change.** A scenario withholds its findings until the
user submits it, and the gate reads the scene, not the account. The test of the gate now runs for an
attempt in the tab and for an attempt of an account.

**A visitor's attempt is not one of the tab's designs.** The attempt uses the record of a
visitor's design, under a key of its own. So the list at `/designs/unsaved` does not show it.

**`SECURITY.md` named `/playground` after Phase 70 removed it.** It now names each route that
needs no account.

**The header of a scenario at 1,024 px.** "New design from this example" takes about 230 px. So
at 1,024 px the title of the scenario shows as one word and an ellipsis, as Phase 70 decided for
a long title.

## Done when

The deployed app lets a visitor finish a scenario, open its starter as a design, and import a
file of each kind.
