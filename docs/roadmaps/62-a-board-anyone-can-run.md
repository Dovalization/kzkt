# Phase 62 — a board anyone can run

**Status:** superseded on 2026-12-10 by ADR-046 and Phase 70, before the deploy that would
close it. The record below stays as it was. Scoped 2026-12-07, and cut on 2026-12-09. Steps 0 to 3, 5 and 6 were built on
2026-12-09, at `/try`. The README link comes with the README of Phase 63. The phase closes when
the deployed app serves the route, and that needs a deploy. Steps 4 and 7 are Phase 69, after the
repository opens.

**Goal:** a visitor with no account opens a design on the real board, changes it and turns the
traffic up. The route stores nothing. ADR-042 holds the decision.

## Why now

On 2026-12-07 the product owner decided that KZKT is a showcase and a tool (ADR-041). Phase 63
opens the repository. Today a reader who follows a link from the repository meets the sign-in
page. This phase removes that wall for one route, before the repository opens.

## What the product owner decided

| Subject                   | Decision                                                                        |
| ------------------------- | ------------------------------------------------------------------------------- |
| What a visitor can do     | Edit the design, change the traffic, read the inspector, apply fixes, and undo  |
| Where a design comes from | A starter from the registry, or a design in the URL (the share link of ADR-026) |
| What the route keeps      | Nothing. A reload returns the design to its start                               |
| How a visitor keeps work  | A download of the design file. After sign-in, the import flow opens it          |
| What stays out            | Save, git, import, a persisted edit history, and the grading of a scenario      |

The product owner chose this option from three. A board with no edits cannot show the result
that sells the tool. A scenario attempt with grading adds a verdict that a visitor does not need.

**Cut on 2026-12-09.** The product owner decided that the repository opens soon. Before it opens,
a visitor gets the starters, and no design in the URL. So a design comes from a starter only,
until Phase 69. The two starters from incident reports wait for the number pass, and that pass
ends in Phase 68 now. The steps of Phase 59 are built, so this phase can start.

## What the code has today

- **The gate.** `src/proxy-exemptions.ts` lets `/`, the link-preview image and `/sign-in`
  through with no session. Each other route needs one.
- **The scene.** `CanvasScene` in `src/app/scenes.ts` has two variants. A `"scenario"` scene
  holds an `accountId`, and `DesignProvider` reads and writes the attempt with it. A `"design"`
  scene opens a design in a workspace.
- **The scenario route.** `src/app/scenarios/[id]/page.tsx` sends a visitor with no account
  to `/sign-in`. Phase 26 made it do that, and removed the `isSignedIn` flag from each provider.

The third scene is the seam. It keeps nothing, so no provider needs a flag to know that.

## Steps

0. **The investigation.** List each provider and component below `Workspace` that needs a
   session or a store. Measure the share link: the URL length for each starter and for a design
   of 250 nodes. Confirm that the solve worker and the registry need no session.
1. **The third scene.** Add a `CanvasScene` variant that keeps nothing, and a path in
   `DesignProvider` that does not read or write.
2. **The route.** Add the route and its exemption, with a case in
   `tests/app/proxy-exemptions.test.ts`.
3. **The warning and the download.** The board tells the visitor that a reload discards the
   work. A control downloads the design file.
4. **The share link.** Encode the design into the URL, and decode it on the route. _(Phase 69,
   from 2026-12-09, with the measurement of step 0.)_
5. **The links.** The menu and the README link to the route.
6. **The journey.** A Playwright test opens the route with no session. It edits the design,
   turns the traffic up, reloads, and finds the design at its start.
7. **Two starters from public incident reports.** Each starter rebuilds one published outage at
   a small scale, and cites its report. The board shows the design before the fix and after it,
   at a steady state. A blast radius shows the cascade. The starters wait for the number pass of
   Phase 56, because their figures must not move after they ship. _(Added 2026-12-07. Phase 69, from 2026-12-09.)_

## Done when

- A visitor with no session opens a starter on the board, and edits it.
- After a visit, the browser holds no design data. `expectEmptyWorkspace` checks it.
- Each other route still refuses a visitor with no session.
- A share link opens the design that made it. A test does the round trip on each starter.
  _(Phase 69.)_
- The board says that a reload discards the work, before the visitor loses any.
- Two starters rebuild published outages, and each cites its report. _(Phase 69.)_
- The deployed app serves the route to a visitor with no session.

## What the build found

- **The third scene is small.** A scenario scene already runs with no repository, so the git
  controls, the history and the conflict dialog show nothing for it. The new scene changed one
  thing in `DesignProvider`: the first document. Each effect that reads or writes storage already
  skips each scene but its own.
- **A starter is not a scenario attempt.** With a `scenarioId`, the workload of the scenario is
  fixed, and the findings stay hidden until a submission. So the route opens the starter with no
  `scenarioId`. The visitor sees each finding and can change the workload. The downloaded file is
  a plain design, and the import form reads it.
- **The registry and the solve worker need no session.** The worker loads from `_next/static`,
  and the gate does not match that path. No component below `Workspace` calls a Server Action or
  the network.
- **Nothing is stored.** A visit edited the design, placed a component and changed the traffic.
  After it, the browser held no database and no `localStorage` key. A board preference, such as
  whether the inspector opens on a selection, is written when the visitor changes it. It is not
  design data, so the storage test of invariant 12 permits it. The journey does not change one.
- **The first notice covered the title.** "Nothing here is saved. A reload starts over." was too
  wide for the header. "Not saved. A reload starts over." clears the longest starter title at a
  width of 1,440 pixels. A narrower window was not checked.
- **The list offers the starter with one node.** `collab.live-room` has no starter on purpose,
  so it opens as one entry node. The fresh pass of Phase 63 can build on it.
- **Sign-in returns to the menu.** The route uses the sign-in button of each page, and it returns
  to `/`. The work is lost at sign-in, as at a reload. The download is the way to keep it.

## Questions for step 0

- **The route name.** The recommendation is `/try/<starter-id>`, and `/try` for a share link.
- **The fragment or the query.** The recommendation is the fragment. A browser does not send the
  fragment to the server, so the design never reaches a KZKT server. Invariant 12 says that no
  design data is on a KZKT server.
- **Which starters the menu shows.** The fresh pass of Phase 63 needs a design with one node or
  with none.
- **The overlap with Phase 59.** That phase is the first hour of a user. A visitor on this route
  meets the same palette and zoom. Phase 59 lands first, so this phase uses what it built.
