import { Text } from "pixi.js";

import { type Point, type Projector } from "@/board/projection";
import { cursorColourFor } from "@/shared/lib/colours";

import { PALETTE, TEXT_SIZE, themeColour, themeFont } from "./theme";

import type { Container, Graphics } from "pixi.js";

/**
 * Other people's pointers, drawn on the board rather than over it.
 *
 * `CLAUDE.md` grants one HTML-over-canvas exception and its test is three
 * conditions: one element, anchored to a screen point captured on hover, alive
 * only while hovering. N continuously-moving cursors fail all three, so this is
 * Pixi like everything else on the board.
 *
 * **The interpolation state lives here**, which is the one place in `render/`
 * that holds something across frames besides the pooled display objects. That is
 * the same licence `elapsed` already takes: a tween is not an opinion about what
 * to draw, it is the mechanics of drawing a thing that was decided upstream. The
 * alternative — pushing an interpolated position per frame from `board.tsx` —
 * needs a second `requestAnimationFrame` loop running beside this one.
 */

/**
 * How long a cursor takes to travel to its newest known position.
 *
 * Matched to the publish interval (`CURSOR_INTERVAL_MS`, 5Hz) so a cursor
 * arrives just as the next sample does — any shorter and it lands early and
 * waits, which reads as stepping. **This is why interpolation always renders
 * slightly in the past**, and the gate recorded the consequence: if it ever
 * feels laggy the fix is to raise the publish rate, not to shorten this.
 */
const TRAVEL_MS = 200;

/**
 * The pointer glyph, in screen pixels — cursors do not scale with the camera.
 *
 * The classic asymmetric arrow rather than a symmetric dart. The dart was tried
 * first and read as a chevron: with the tip at the top and equal shoulders it
 * has no handedness, so nothing about it says "pointer". These are offsets from
 * the tip, which is the point being reported.
 */
const ARROW: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 17],
  [4.4, 12.9],
  [7.4, 19],
  [10.4, 17.6],
  [7.5, 11.7],
  [12.6, 11.2],
];

const CHIP_PADDING_X = 6;
const CHIP_PADDING_Y = 3;
const CHIP_OFFSET = { x: 12, y: 16 };
const CHIP_RADIUS = 4;

/**
 * One person's pointer, resolved before it crosses this seam.
 *
 * No colour field: both this layer and the roster in the frame call
 * `cursorColourFor`, so the two cannot disagree about who is which colour —
 * where a colour threaded through here could drift from the one an avatar drew.
 */
export interface RemoteCursor {
  connectionId: string;
  /** World space, so a cursor stays on the board point it was over during a pan. */
  at: Point;
  /** Absent when the reader is a viewer and may not be told who this is. */
  name?: string | undefined;
}

interface PooledCursor {
  label: Text;
  /** Where the glyph was when the newest target arrived. */
  from: Point;
  to: Point;
  startedAt: number;
}

export type CursorPool = Map<string, PooledCursor>;

const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount;

/**
 * Where a cursor is right now, between the last two known positions.
 *
 * Exported for its own test: it is the whole of the smoothing, and a tween that
 * overshoots or never settles is invisible in a screenshot.
 */
export const interpolatedAt = (cursor: PooledCursor, timestamp: number): Point => {
  const progress = Math.min(1, Math.max(0, (timestamp - cursor.startedAt) / TRAVEL_MS));
  return {
    x: lerp(cursor.from.x, cursor.to.x, progress),
    y: lerp(cursor.from.y, cursor.to.y, progress),
  };
};

/** True while a cursor has not yet reached the position it is travelling to. */
const isTravelling = (cursor: PooledCursor, timestamp: number) =>
  timestamp - cursor.startedAt < TRAVEL_MS;

const buildLabel = () =>
  new Text({
    text: "",
    style: {
      fill: PALETTE.errorGlyph,
      fontFamily: themeFont(),
      fontSize: TEXT_SIZE.cursorChip,
      fontWeight: "700",
    },
  });

/**
 * Draw every cursor, and say whether any is still moving.
 *
 * The return value is what re-arms the frame loop. Cursors move while the board
 * is otherwise idle — editing runs render-on-demand with the ticker stopped —
 * so without it a cursor would advance only when something else happened to
 * schedule a frame, which is the pointer's own movement and nobody else's.
 */
export const renderCursors = (
  graphics: Graphics,
  container: Container,
  pool: CursorPool,
  projector: Projector,
  cursors: readonly RemoteCursor[],
  timestamp: number,
): boolean => {
  graphics.clear();

  const live = new Set(cursors.map((cursor) => cursor.connectionId));
  [...pool.entries()].forEach(([connectionId, pooled]) => {
    if (live.has(connectionId)) return;
    container.removeChild(pooled.label);
    pooled.label.destroy();
    pool.delete(connectionId);
  });

  return cursors.reduce((anyTravelling, cursor) => {
    const existing = pool.get(cursor.connectionId);

    // A new target restarts the tween FROM WHERE THE GLYPH IS, not from the
    // previous target — otherwise a cursor that changed direction mid-travel
    // would jump backwards to a point it never finished reaching.
    const pooled: PooledCursor =
      existing === undefined
        ? { label: buildLabel(), from: cursor.at, to: cursor.at, startedAt: timestamp }
        : existing.to.x === cursor.at.x && existing.to.y === cursor.at.y
          ? existing
          : {
              ...existing,
              from: interpolatedAt(existing, timestamp),
              to: cursor.at,
              startedAt: timestamp,
            };

    if (existing === undefined) container.addChild(pooled.label);
    pool.set(cursor.connectionId, pooled);

    const screen = projector.project(interpolatedAt(pooled, timestamp));
    const colour = themeColour(cursorColourFor(cursor.connectionId));

    /*
     * An arrow in SCREEN pixels rather than world units: a pointer is a piece
     * of interface, not a thing on the board, so it stays the same size at
     * every zoom the way the real cursor beside it does.
     *
     * Stroked BEFORE the fill, and thinner than it looks like it should be. A
     * centred stroke splits itself across the outline, so 1.5px on a shape this
     * narrow left a sliver of colour inside a dark border — the glyph read as
     * hollow. Filling last puts the colour back on top of its own outline.
     */
    const [tip = [0, 0], ...rest] = ARROW;
    graphics.moveTo(screen.x + tip[0], screen.y + tip[1]);
    for (const [x, y] of rest) graphics.lineTo(screen.x + x, screen.y + y);
    graphics
      .closePath()
      // Outlined in the field colour so a cursor stays readable crossing a node
      // face, which is the lightest surface it can be over.
      .stroke({ color: PALETTE.field, width: 2, alignment: 0.5 })
      .fill({ color: colour });

    const { label } = pooled;
    if (cursor.name === undefined || cursor.name === "") {
      label.visible = false;
    } else {
      label.visible = true;
      label.text = cursor.name;

      const chipX = screen.x + CHIP_OFFSET.x;
      const chipY = screen.y + CHIP_OFFSET.y;
      graphics
        .roundRect(
          chipX,
          chipY,
          label.width + CHIP_PADDING_X * 2,
          label.height + CHIP_PADDING_Y * 2,
          CHIP_RADIUS,
        )
        .fill({ color: colour });

      label.position.set(chipX + CHIP_PADDING_X, chipY + CHIP_PADDING_Y);
    }

    return anyTravelling || isTravelling(pooled, timestamp);
  }, false);
};
