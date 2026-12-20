import { getSubjectAnchor, getVisibleRect, type SubjectCover } from "@/board/subject-links";
import { components } from "@/components/canvas/registry";

import { seededDesign } from "./harness";

import type { Camera, Point, ScreenSize } from "@/board/projection";
import type { LinkedSubject } from "@/board/subject-links";

/**
 * The cameras that a story for a link needs: a subject whole in view, half in view at one side of
 * what the board leaves visible, and off screen. Built from the real anchor of the subject, so a
 * story and the geometry that draws its marker cannot disagree about where the subject is.
 */

/** The size of the board host that a story mounts: the default of `BoardHost`. */
export const STORY_BOARD_SIZE: ScreenSize = { width: 820, height: 560 };

export const NO_COVER: SubjectCover = { coveredTopPx: 0, coveredBottomPx: 0 };

export type SubjectSide = "left" | "right" | "top" | "bottom";

export type SubjectPlacement =
  { kind: "whole" } | { kind: "half-in"; side: SubjectSide } | { kind: "off"; side: SubjectSide };

/** Far enough past the edge that no part of a subject, a card or a badge, is in view. */
const OFF_SCREEN_GAP_PX = 400;

const getScreenTarget = (
  placement: SubjectPlacement,
  screen: ScreenSize,
  covered: SubjectCover,
): Point => {
  const visible = getVisibleRect(screen, covered);
  const middle = { x: (visible.minX + visible.maxX) / 2, y: (visible.minY + visible.maxY) / 2 };
  if (placement.kind === "whole") return middle;

  const gap = placement.kind === "half-in" ? 0 : OFF_SCREEN_GAP_PX;
  switch (placement.side) {
    case "left":
      return { x: visible.minX - gap, y: middle.y };
    case "right":
      return { x: visible.maxX + gap, y: middle.y };
    case "top":
      return { x: middle.x, y: visible.minY - gap };
    case "bottom":
      return { x: middle.x, y: visible.maxY + gap };
  }
};

/**
 * The camera, at `zoom`, that puts the anchor point of `subject` where `placement` says. A subject
 * half in view has its anchor point on the edge of what the cover leaves visible, so half of a
 * card is past it. The subject is one of the seeded design of `checkout.fan-out`.
 */
export const buildCameraFor = (
  placement: SubjectPlacement,
  subject: LinkedSubject,
  screen: ScreenSize = STORY_BOARD_SIZE,
  covered: SubjectCover = NO_COVER,
  zoom = 1,
): Camera => {
  const anchor = getSubjectAnchor(subject, seededDesign(), components);
  if (!anchor) throw new Error("the seeded design should hold the subject of a story");

  const target = getScreenTarget(placement, screen, covered);

  return {
    focusX: anchor.point.x - (target.x - screen.width / 2) / zoom,
    focusY: anchor.point.y + (target.y - screen.height / 2) / zoom,
    zoom,
  };
};
