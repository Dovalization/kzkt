# Pixi v8 notes

**Canonical for the Pixi v8 traps that cost time in this repo.** It defers to `context7` for the API.

Things that cost real debugging time in this repo and are not in any
documentation. For API questions use `context7` — it tracks Pixi releases and
this file does not try to.

Pixi v8 is a hard break from v7. Where an answer you find online uses
`lineStyle` / `beginFill`, the v8 form is a chained
`moveTo().lineTo().stroke({ color, width, alpha })`.

---

## `app.screen`, not `renderer.width`

`renderer.width` and `renderer.height` are **device pixels** — already multiplied
by `resolution`. `app.screen` is the view rectangle in **stage coordinates**,
which is the space `Graphics` actually draws in.

With `resolution: 2` and `autoDensity: true`, feeding `renderer.width` to
anything that expects drawing-space dimensions halves it.

**How it presented:** the projection centre landed at half its correct position,
so the visible board was an off-centre crop of the perspective fan. It rendered
as a one-directional _shear_ — every grid line leaning the same way — rather
than a symmetric fan converging on a single vanishing point.

The camera is square-on now, so no grid converges. The trap still holds: the
half-size centre now shows as a board that sits off-centre.

**Why it was expensive:** both numbers are plausible, nothing throws, and the
projection unit tests all passed because they take an explicit `ScreenSize` and
never touch the renderer. Only looking at the render caught it.

**Rule:** anything that means "the size of the drawing surface, in the units
`Graphics` uses" is `app.screen`. Reach for `renderer.width` only when you
genuinely want the backing buffer.

## Cancel the scheduled frame on destroy, guard the in-flight one

React StrictMode double-mounts in development — mount, unmount, mount. A frame
scheduled by the first mount fires _after_ `app.destroy()`, at which point
`app.renderer` is null and the callback throws
`Cannot read properties of null (reading 'width')`.

Both halves are needed:

- `cancelAnimationFrame` the stored handle in `destroy()`, for the frame that
  is scheduled but has not run
- a `destroyed` flag checked at the top of the frame callback, for the frame
  that is already executing when destroy lands

Cancelling alone leaves the second case. The flag alone leaks a wasted frame.

This is not a dev-only concern dressed up as one: any component that unmounts
its canvas hits the same race in production, StrictMode just makes it fire
every single time instead of occasionally.

## `ResizePlugin` nulls its own methods on destroy

Application plugins install their methods with `Object.defineProperty` during
`init` and tear them down in `destroy` — `ResizePlugin.destroy()` literally does
`this.resize = null`. So a resize handler that fires after teardown does not
quietly no-op, it throws `app.resize is not a function`.

That is the same two-halves rule as the animation frame above: guard the call
site _and_ mark the design destroyed. Guarding only one leaves the other path.

The cause is usually upstream, though. `createBoardView` is async, and React's strict
double-mount runs the effect twice — so the _first_ run's promise can resolve
after the second has taken over and park an already-destroyed design in the ref.
Every later resize then calls into it. A cancellation flag captured per effect
run is what actually fixes it; the guard in `resize` is belt and braces.

## The plugin resizes, but it never draws

`resizeTo` is not redundant with a manual `window` resize listener, and neither
replaces the other.

`ResizePlugin` attaches its own `globalThis` resize listener, throttles to an
animation frame, and calls `renderer.resize()` with the target's client size. It
updates `app.screen` and the canvas dimensions — and stops. It does not render,
because normally the ticker would. Here the ticker is stopped by design.

So this app still needs its own listener to request a frame. Calling `app.resize()`
synchronously inside that handler, rather than letting the plugin's queued resize
land whenever it lands, is what guarantees the frame we then request draws at the
new size rather than the old one.

Check the API against `node_modules/pixi.js/lib/**/*.d.ts`, not just the docs
site: `Application.destroy` is `destroy(rendererDestroyOptions?, options?)` in
8.19, renderer options **first**, while the published docs show a
`{ removeView: true }`-first form from a later branch. Reading the installed
types is what stops a correct call being "fixed" into a wrong one.

## After `fill`, `arc` draws a line from the origin

`Graphics.arc(x, y, radius, from, to)` is a path operation, not a shape: like SVG's
`A`, it connects the current point to the arc's first point before sweeping. `circle`
and `rect` do not — they open their own subpath — so nothing else on this board had
shown it.

The symptom is not subtle and it is not local. Drawing a card's crest as
`.circle(...).fill(...)` then `.arc(...).stroke(...)` left the current point at the
origin after the fill, so **every node on the board trailed a line back to the top-left
of the viewport**. It reads as a camera or projection fault rather than as a path
operation, because the lines converge on a screen corner rather than on anything in the
scene.

`moveTo` the arc's own start immediately before it:

```ts
graphics
  .moveTo(centre.x + radius * Math.cos(from), centre.y + radius * Math.sin(from))
  .arc(centre.x, centre.y, radius, from, to, true)
  .stroke({ color, width });
```

The zero-length segment that `moveTo` makes costs nothing. `arcTo` has the same
property and the same fix.
