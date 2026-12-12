import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import { createInteractionStore } from "@/board/store";
import { createDesignStore } from "@/design/store";

/**
 * Escape puts a carried card back and writes nothing (N4, 49.5).
 *
 * The half a unit test can reach: the DOCUMENT is untouched and the gesture is
 * over. What it cannot reach is that the ghost stops being drawn, which is one
 * `gesture.kind` away and is what the renderer already keys on.
 *
 * Worth pinning because the carry now survives a pointer-up — a refused landing
 * keeps the card in hand — so Escape is the only thing that ends it, and an
 * escape hatch that silently stopped working would leave a card stuck to the
 * cursor with no way off.
 */

/** A board with one card on it, which is all a carry needs to be refused or escaped. */
const attach = () => {
  const interaction = createInteractionStore();
  const design = createDesignStore(
    {
      schema: "sdc/design@1",
      title: "Carrying",
      nodes: [{ id: "api", component: "compute.app_server", replicas: 1 }],
      edges: [],
      layout: { api: { x: 0, y: 0 } },
    },
    { rps: 100, segments: [] },
  );

  return {
    interaction,
    design,
    detach: attachKeyboardControls({ interaction, design, components: COMPONENT_REGISTRY }),
  };
};

const escape = () => {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
};

describe("escaping a carried card", () => {
  it("ends the gesture and writes nothing to the document", () => {
    const { interaction, design, detach } = attach();
    const before = design.getState().design;

    interaction.getState().setGesture({
      kind: "placement",
      component: "compute.app_server",
      at: { x: 96, y: 48 },
      from: undefined,
    });
    escape();

    expect(interaction.getState().gesture).toEqual({ kind: "idle" });
    expect(design.getState().design).toBe(before);
    detach();
  });

  it("writes nothing on an idle board either", () => {
    const { design, detach } = attach();
    const before = design.getState().design;

    escape();

    expect(design.getState().design).toBe(before);
    detach();
  });
});
