import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useInteraction } from "@/components/canvas/interaction-provider";
import { canvasHarness, EDGE, NODE } from "@/stories/canvas/harness";
import { buildCameraFor } from "@/stories/canvas/subject-cameras";

import type { LinkedSubject } from "@/board/subject-links";

/**
 * The harness writes the camera and the linked subject of a story into the interaction store before
 * the story reads them, and writes nothing that the story did not ask for.
 */

function Probe() {
  const camera = useInteraction((state) => state.camera);
  const linked = useInteraction((state) => state.linked);
  const hovered = useInteraction((state) => state.hovered);

  return (
    <output aria-label="board">
      {JSON.stringify({ camera, linked: linked ?? null, hovered: hovered ?? null })}
    </output>
  );
}

const readBoard = () => {
  const text = screen.getByLabelText("board").textContent;
  return JSON.parse(text) as {
    camera: { focusX: number; focusY: number; zoom: number };
    linked: LinkedSubject | null;
    hovered: unknown;
  };
};

describe("the story harness", () => {
  it("seeds the camera and the linked subject it is given", () => {
    const subject: LinkedSubject = { kind: "edge", edgeId: EDGE.clientToEdge };
    const camera = buildCameraFor({ kind: "off", side: "left" }, subject);
    const Decorated = () => canvasHarness({ camera, linked: subject })(Probe);

    render(<Decorated />);

    expect(readBoard().camera).toEqual(camera);
    expect(readBoard().linked).toEqual(subject);
    expect(readBoard().hovered).toBeNull();
  });

  it("leaves the camera and the link as they were when it is given neither", () => {
    const Decorated = () => canvasHarness({ nodeId: NODE.records })(Probe);

    render(<Decorated />);

    expect(readBoard().linked).toBeNull();
    expect(readBoard().camera.zoom).toBeGreaterThan(0);
  });
});
