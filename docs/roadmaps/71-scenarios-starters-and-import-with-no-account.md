# Phase 71 — scenarios, starters and import with no account

**Status:** built on 2026-12-10, and deployed on the night of 2026-12-10 at `e306c19c`, with the
product owner's yes. ADR-046 holds the decision.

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

**An account action answered `{}` on a public page.** The deploy check called
`listPublishTargets` with no session on `/designs/new`. The answer was 200 with the JSON `{}`.
The worker of that page does not hold the action, so Next sends the call to the first worker that
holds it, `/designs/[...address]`. The proxy sends that call to sign-in.

Next answers each sent call that does not return a component stream with a fixed `{}`. So the
action did not run. On `/designs/unsaved/<name>` and on a scenario page, the workers hold the
action. There it returns its refusal for a call with no session, with the status 401.

## What the fresh pass found

A fresh pass on the deploy of Phase 70 tried to draw an edge about twelve times and did not make
one. A drag from a dot makes an edge. The pass did not find the dot. The product owner chose two
repairs for this build, and three choices in them.

**A dot did not answer a pointer that came from outside its card.** A dot shows on a card that the user
selects or hovers. Half of each dot is outside the card, so a pointer that came to it from
outside did not hover the card. A press there started a marquee. The target was 11 px, the
cursor did not change, and the legend did not name the drag. Five changes (`f9c5569c`):

| Change                                                                                                                                                                       | Story it follows                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| A pointer in a dot's target makes its card the hovered card, so the dots show and a press starts an edge. A press that the board reads must be on a dot that the board draws | E1, and the rule in `picking.ts` that a control nobody can see must be a control nobody can hit |
| The target that starts an edge is 32 px. A drop keeps its target of 22 px                                                                                                    | E3: the dot is a target that the user must hit                                                  |
| The larger target is only off the faces of the cards. On a face, a press 14 px from a dot moves the card                                                                     | E2, and N5: the face is the card, and a drag on it moves the card                               |
| A crosshair shows over a dot                                                                                                                                                 | E1                                                                                              |
| The legend has the row "Connect · Drag from a dot"                                                                                                                           | E1                                                                                              |

The order of the hit test did not change. The end of a selected edge and a bend still win over a
dot. No rule that Phase 49 or Phase 52 decided changed.

**A refused drop did not say that the card was still in hand.** After a refused drop, the card
stays in hand until a click or Esc (Phase 49). The message said what was in the way and did not
say how to put the card down. Its new last sentences, from N4b, are "The card is still in your hand. Click a clear spot, or
press Esc." (`5c5397cf`)

## Done when

The deployed app lets a visitor finish a scenario, open its starter as a design, and import a
file of each kind.
