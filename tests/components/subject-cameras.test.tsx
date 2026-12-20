import { describe, expect, it } from "vitest";

import { buildProjector } from "@/board/projection";
import {
  getMarkerPlacement,
  getSubjectAnchor,
  getVisibleRect,
  isSubjectInView,
} from "@/board/subject-links";
import { components } from "@/components/canvas/registry";
import { EDGE, NODE, seededDesign } from "@/stories/canvas/harness";
import {
  buildCameraFor,
  NO_COVER,
  STORY_BOARD_SIZE,
  type SubjectPlacement,
  type SubjectSide,
} from "@/stories/canvas/subject-cameras";

import type { LinkedSubject, SubjectCover } from "@/board/subject-links";

/**
 * The cameras that the SubjectLink stories use say what they claim: a subject placed whole is in
 * view, one placed half in view or off screen is not, and the marker for it points the way the
 * placement names. The check is made with the same geometry that draws the marker, so a story
 * cannot drift from it.
 */

const INSPECTOR_PX = 360;
const WITH_INSPECTOR: SubjectCover = { ...NO_COVER, coveredRightPx: INSPECTOR_PX };

const SUBJECTS: ReadonlyArray<readonly [string, LinkedSubject]> = [
  ["a node", { kind: "node", nodeId: NODE.records }],
  ["an edge", { kind: "edge", edgeId: EDGE.clientToEdge }],
];

const isInViewAt = (
  subject: LinkedSubject,
  placement: SubjectPlacement,
  covered: SubjectCover = NO_COVER,
  cameraCover: SubjectCover = covered,
): boolean => {
  const anchor = getSubjectAnchor(subject, seededDesign(), components);
  if (!anchor) throw new Error("the seeded design should hold the subject");
  const camera = buildCameraFor(placement, subject, STORY_BOARD_SIZE, cameraCover);

  return isSubjectInView(anchor, camera, STORY_BOARD_SIZE, covered);
};

describe.each(SUBJECTS)("%s", (_name, subject) => {
  it("is in view when placed whole", () => {
    expect(isInViewAt(subject, { kind: "whole" })).toBe(true);
  });

  it.each<SubjectSide>(["left", "right", "top", "bottom"])(
    "is not in view when placed half in view at the %s",
    (side) => {
      expect(isInViewAt(subject, { kind: "half-in", side })).toBe(false);
    },
  );

  it.each<SubjectSide>(["left", "right", "top", "bottom"])(
    "is not in view when placed off screen at the %s, and its marker points that way",
    (side) => {
      expect(isInViewAt(subject, { kind: "off", side })).toBe(false);

      const anchor = getSubjectAnchor(subject, seededDesign(), components);
      if (!anchor) throw new Error("the seeded design should hold the subject");
      const camera = buildCameraFor({ kind: "off", side }, subject);
      const { angle } = getMarkerPlacement(anchor, camera, STORY_BOARD_SIZE, NO_COVER);
      const expectedAngle = { left: Math.PI, right: 0, top: -Math.PI / 2, bottom: Math.PI / 2 }[
        side
      ];

      expect(angle).toBeCloseTo(expectedAngle, 8);
    },
  );

  it.each<SubjectSide>(["left", "right", "top", "bottom"])(
    "has no part in view when placed off screen at the %s, and some part in view when half in",
    (side) => {
      const anchor = getSubjectAnchor(subject, seededDesign(), components);
      if (!anchor) throw new Error("the seeded design should hold the subject");
      const visible = getVisibleRect(STORY_BOARD_SIZE, NO_COVER);
      const overlaps = (placement: SubjectPlacement): boolean => {
        const camera = buildCameraFor(placement, subject);
        const projector = buildProjector(camera, STORY_BOARD_SIZE);
        const corner = projector.project({ x: anchor.rect.minX, y: anchor.rect.minY });
        const opposite = projector.project({ x: anchor.rect.maxX, y: anchor.rect.maxY });
        return (
          Math.max(corner.x, opposite.x) > visible.minX &&
          Math.min(corner.x, opposite.x) < visible.maxX &&
          Math.max(corner.y, opposite.y) > visible.minY &&
          Math.min(corner.y, opposite.y) < visible.maxY
        );
      };

      expect(overlaps({ kind: "off", side })).toBe(false);
      expect(overlaps({ kind: "half-in", side })).toBe(true);
    },
  );

  it("keeps the zoom it is given", () => {
    expect(buildCameraFor({ kind: "whole" }, subject, STORY_BOARD_SIZE, NO_COVER, 0.7).zoom).toBe(
      0.7,
    );
  });
});

describe("a node half in view at the right, under an inspector the width of the real one", () => {
  const subject: LinkedSubject = { kind: "node", nodeId: NODE.records };

  it("is not in view under the inspector", () => {
    expect(isInViewAt(subject, { kind: "half-in", side: "right" }, WITH_INSPECTOR)).toBe(false);
  });

  it("would be wholly in view if the board had no inspector over it", () => {
    expect(isInViewAt(subject, { kind: "half-in", side: "right" }, NO_COVER, WITH_INSPECTOR)).toBe(
      true,
    );
  });
});
