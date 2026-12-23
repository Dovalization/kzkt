---
name: working-on-the-board
description: How to change the board — the Pixi canvas in src/board and src/render — and how to see what a change did. Covers what to read first, the rules the board keeps (projection, picking in world space, no depth channel, the two rendering modes, the one kind of HTML allowed over the canvas), placement behaviour, Storybook stories, and driving or reading the board from a browser or Playwright. Use when editing src/board, src/render, a canvas component or a board story, or when checking the board by eye. Not for the solver's figures (changing-the-solver) or for the React frame alone.
---

# Working on the board

The board is drawn in Pixi and hit-tested in world space. React draws the frame around it, never
anything anchored to a node. `docs/reference/UI.md` is canonical for how it looks, and its
section 7, Placement, for what it does when you place things.

## 1. Read first

- `docs/reference/pixi-notes.md` before you touch the renderer. It holds the Pixi v8 traps found
  here. Use the Pixi documentation (context7) for the API; the notes do not repeat it.
- `docs/reference/UI.md` for the surfaces, colour and motion, and its section 7 for placement:
  Placement §9 lists where today's board differs from the stories, and Placement §12 covers
  labels on an edge.
- `docs/adr/002-a-square-on-camera.md`: pan and zoom, never rotate or tilt.
- Invariant 5 in `CLAUDE.md`: layout is a sidecar, and paint order lives in it.

## 2. Before you start

- **The running board is the witness.** A unit test checks that a value is passed on, not that
  it is worth drawing. Budget a look at the board for anything only the board can show. See the
  arrowhead entry under "Do not" in `CLAUDE.md`.
- **State a placement rule in one sentence that a user could be told.** Placement §1 in UI.md is
  the bar: the board changes what you changed, and it does not un-choose what you chose.
  `docs/evidence/scope-edge-model.md` found that the automation that surprises is the board
  clearing a pin, a side or a bend behind you. Prefer deleting an automatic clearing rule to
  adding a case. A new trigger that rewrites a route the user did not touch needs the product
  owner's sign-off.

## 3. Rules the board keeps

- **All projection goes through `src/board/projection.ts`.** It has an exact closed-form inverse.
  Pick by unprojecting the pointer into world space and intersecting there
  (`src/board/picking.ts`), never by projecting every candidate to the screen. Do not use Pixi's
  event tree for hit-testing.
- **There is no depth.** From directly above there is no side face to draw, and every point on
  the board has the same depth, so overlap resolves by draw order. Do not key a visual cue on
  depth. The grid fades by distance from the camera's focus, and its minor lines by their spacing
  on screen (`src/render/board-layer.ts`). Use one of those two.
- **Two rendering modes.** While you edit, the board redraws a dirty set on demand with the
  ticker stopped. While it simulates, the ticker runs (`src/render/board-view.ts`).
- **`src/render/` draws a resolved `BoardViewState` and nothing else**: no store, no solve, no
  registry load. ESLint enforces it. Decide upstream and hand the result down.
- **A control on a node is drawn in Pixi**, not mounted as HTML over the canvas. The one
  exception is a hover panel that names a Pixi-drawn mark. It is one element, anchored to a
  screen point captured on hover, and it exists only while hovering. Use the shell in
  `src/components/canvas/hover-panel.tsx`, and measure the rect in
  `src/board/interaction/hover-target.ts`, never in a component. `docs/reference/UI.md` §2
  gives the test a new panel has to pass.

## 4. Stories

- A canvas story mounts the real app. `src/stories/canvas/harness.tsx` wraps it in
  `CanvasProviders` over a scene seeded from the registry, so an inspector story runs a real
  `solve()`. The scene is `checkout.fan-out`, because it fires a rule with nothing broken by
  hand.
- `.storybook/stubs/` stubs the leaf modules that cannot run in a browser, not the Server
  Actions above them, so a new action needs no new stub.
- `.storybook/preview.tsx` assigns a global `Buffer`, which `isomorphic-git` needs and Vite does
  not supply. Without it the working copy throws on its first write, silently.
- It also puts the font variables on the document root. A custom property resolves where it is
  declared, so on a descendant the typefaces fall back without an error.
- Every story is also a test (`pnpm test:stories`, with axe). CI runs it:
  `docs/adr/053-ci-runs-every-check-and-a-pull-request-runs-what-its-change-can-reach.md`.

## 5. Reading the board from a browser

The board is pixels, so read its state from the stores, not from a screenshot.

- A development build puts the stores on `window`: `window.designStore` and
  `window.interactionStore`. `tests/journeys/board.ts` selects a node or an edge through them,
  with the same `setSelection` a click calls. A hot reload drops any handle you added; set it
  again.
- The interaction store's camera gives world to screen:
  `x = left + width / 2 + zoom × (worldX − focusX)` and
  `y = top + height / 2 − zoom × (worldY − focusY)`, from the canvas's bounding rect.
- To restore the board after a test, save `JSON.stringify` of the design first and undo until it
  matches.
- A dispatched `addNode` needs `replicas`. Commands do not validate, so the node is added
  without it. The card's label throws a `TypeError` each time the board draws, and autosave
  writes the node to the design file. From then on the design does not open: "could not be
  read", with `nodes.<id>.replicas` expected a number. Undo at once if you forget it.

## 6. Driving a gesture

- **Playwright's mouse needs no workaround.** It sends real input, so pointer capture works. To
  find a target, move the mouse over a grid and read the store: the card face is where
  `hovered` is that node, a port dot is where `hovered.kind` is `"port"`, and an edge end is
  where the canvas parent's cursor is `grab` (Layout mode, edge selected). The hover area of a
  card is taller than the card, because it takes in the badge row.
- **A drop that misses a dot is abandoned**, and that looks exactly like a broken gesture. Aim at
  a dot you recorded.
- **To see a frame while the button is held**, dispatch `PointerEvent`s from page script. First
  replace `setPointerCapture`, `hasPointerCapture` and `releasePointerCapture` on
  `HTMLElement.prototype` with no-ops, because the board captures the pointer and the browser
  has no record of a synthetic one. Dispatch on the `<canvas>` with `pointerId: 1`,
  `isPrimary: true` and `buttons: 1`, with two animation frames between steps. Move over the
  source card first, or no card offers ports. Release over the source card to abandon without
  writing anything.
- **Scale screenshot coordinates** by `window.innerWidth / screenshotWidth`. Unscaled
  coordinates do not fail: they land a few pixels off, so a drag connects to the face instead of
  the dot, or moves the node instead of drawing an edge.

## 7. Traps when you look

- **A hidden tab freezes the board, and nothing errors.** With the window covered or on another
  desktop, `document.visibilityState` is `"hidden"`, animation frames stop, and the board shows
  its last frame while the document changes. Check `visibilityState` before you trust a
  screenshot. Timers are throttled too, so yield with a `MessageChannel` in a scripted gesture.
- **A headless Chromium screenshot shows a white band** at the top of the canvas, as tall as the
  open bottom panel. It is an artefact of the headless capture, not a layout bug. Run headed when
  the top of the board matters.
- **A label that does not fit beside its edge becomes an icon.** A layout change that narrows a
  column can turn a label into an icon, so look at the labels after you move a starter's nodes.
