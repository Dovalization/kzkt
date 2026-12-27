"use client";

import { findCrowdings } from "@/board/clearance";
import { buildLandingPositions, withMovedNodes } from "@/board/interaction/move-landing";
import { resolvePositions } from "@/board/layout";
import { type ScreenRect, toScreenRect } from "@/board/picking";
import { HELD_CARD_ID } from "@/render/held-card";

import type { SnapStep } from "@/board/grid";
import type { Point } from "@/board/projection";
import type { Gesture } from "@/board/store";
import type { BoardViewState } from "@/render/board-view-state";
import type { Design } from "kzkt/design/design";

export const getHeldComponent = (
  gesture: Gesture,
  design: Design,
): { component: string; at: Point; isRefused: boolean } | undefined =>
  gesture.kind === "placement"
    ? {
        component: gesture.component,
        at: gesture.at,
        isRefused:
          findCrowdings(resolvePositions(design), new Map([[HELD_CARD_ID, gesture.at]])).length > 0,
      }
    : undefined;

/**
 * What the board SHOWS while a selection is moved, which is not what the
 * document says.
 *
 * A move writes nothing until it lands, so the arrangement the drop would leave
 * exists only here: the design is rebuilt with the moved cards at their
 * landing and lifted above everything, and the eight readers that take positions
 * from a design — edges, group panels, edge labels, highlights — follow it
 * without knowing a gesture is running.
 *
 * `isRefused` is the same `findCrowdings` the release itself will ask, so the red
 * the user sees and the refusal they get cannot disagree.
 */
export const buildMovedBoard = (
  gesture: Gesture,
  document: Design,
  step: SnapStep,
): Pick<BoardViewState, "design" | "move"> => {
  if (gesture.kind !== "move") return { design: document, move: undefined };

  const landing = buildLandingPositions(gesture, gesture.travel, step);
  if (landing.size === 0) return { design: document, move: undefined };

  return {
    design: withMovedNodes(document, landing, step),
    move: {
      nodeIds: new Set(landing.keys()),
      isRefused: findCrowdings(resolvePositions(document), landing).length > 0,
    },
  };
};

/**
 * Whether an END is looking for a side to land on.
 *
 * `pending` is not the same question: it is also set while a chosen component
 * follows the pointer, and there the click PLACES the node — so a card offering
 * its ports as targets would take that click. `pickAt` gates on the same two
 * gestures, which is what keeps the dots the eye sees and the targets the
 * pointer takes one set.
 */
/**
 * Whether the board is holding something the document does not have yet.
 *
 * All three gestures that put something in the air: a new edge pulled from a
 * port, an end lifted off an existing one, and a component held from the
 * palette. What it gates is that the board draws the arrangement the drop
 * WOULD leave rather than the one it has.
 *
 * It was two predicates under two names — `isConnecting` on the hit test's side
 * and `isAiming` on the renderer's — computing the identical expression in two
 * files. One concept spelled two ways across exactly the two halves that have
 * to agree about what is drawn and what is hittable is the drift `BoardShowing`
 * exists to stop.
 */
export const isHoldingSomething = (gesture: Gesture): boolean =>
  gesture.kind === "newEdge" || gesture.kind === "edgeEnd" || gesture.kind === "placement";

/**
 * The edge whose own line is hidden while one of its ends is being held.
 *
 * Two gestures hold one, not one: the end follows the pointer, and then — if it
 * was let go over empty board — it follows the held card of the node the palette
 * was asked for. Missing the second left the old connection drawn beside the
 * one being aimed, which is the thing hiding it exists to prevent.
 */
export const getHeldEdgeId = (gesture: Gesture): string | undefined => {
  if (gesture.kind === "edgeEnd") return gesture.edgeId;

  return gesture.kind === "placement" ? gesture.from?.repoints?.edgeId : undefined;
};

export const getMarqueeRect = (gesture: Gesture): ScreenRect | undefined =>
  gesture.kind === "marquee"
    ? toScreenRect(gesture.startScreenPoint, gesture.currentScreenPoint)
    : undefined;
