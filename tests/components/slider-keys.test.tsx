import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { afterEach, describe, expect, it } from "vitest";

import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import { buildNodeSelection, createInteractionStore } from "@/board/store";
import { createDesignStore } from "@/design/store";

const attach = () => {
  const interaction = createInteractionStore();
  const design = createDesignStore(
    {
      title: "Slider",
      nodes: [{ id: "api", componentId: "app-server", replicas: 1 }],
      edges: [],
      layout: { api: { x: 0, y: 0 } },
    },
    { rps: 100, requestClasses: [] },
  );
  const slider = document.createElement("input");
  slider.type = "range";
  document.body.append(slider);
  const detach = attachKeyboardControls({ interaction, design, components: COMPONENT_REGISTRY });
  const press = (key: string) => {
    slider.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  };
  const cleanup = () => {
    detach();
    slider.remove();
  };
  return { interaction, design, press, cleanup };
};

const mounted: { cleanup?: () => void } = {};
afterEach(() => {
  mounted.cleanup?.();
  delete mounted.cleanup;
});

describe("a key on the traffic slider", () => {
  it("lets Delete reach the board", () => {
    const board = attach();
    mounted.cleanup = board.cleanup;
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));

    board.press("Delete");

    expect(board.design.getState().design.nodes).toHaveLength(0);
  });

  it("keeps the arrow keys on the slider", () => {
    const board = attach();
    mounted.cleanup = board.cleanup;
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));
    const before = board.design.getState().design;

    board.press("ArrowRight");

    expect(board.design.getState().design).toBe(before);
  });
});
