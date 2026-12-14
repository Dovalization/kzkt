import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { afterEach, describe, expect, it } from "vitest";

import {
  attachKeyboardControls,
  PLACEMENT_FOCUS_ATTRIBUTE,
} from "@/board/interaction/keyboard-controls";
import { buildNodeSelection, createInteractionStore } from "@/board/store";
import { createDesignStore } from "@/design/store";

/**
 * A placement focuses the new card's name, and until the user types there, Escape, Delete and undo
 * still reach the board. A field the user chose keeps every key.
 */

const detachers: (() => void)[] = [];

afterEach(() => {
  detachers.splice(0).forEach((detach) => {
    detach();
  });
  document.body.replaceChildren();
});

const attach = () => {
  const interaction = createInteractionStore();
  const design = createDesignStore(
    { title: "Placed", nodes: [], edges: [], layout: {} },
    { rps: 100, requestClasses: [] },
  );
  design.getState().dispatch(
    {
      op: "addNode",
      node: { id: "placed", componentId: "app-server", replicas: 1 },
      layout: { x: 0, y: 0 },
    },
    "added app server",
  );
  interaction.getState().setSelection(buildNodeSelection(["placed"]));
  detachers.push(
    attachKeyboardControls({ interaction, design, components: COMPONENT_REGISTRY }),
  );

  return { interaction, design };
};

const nameField = (isLentToBoard: boolean) => {
  const input = document.createElement("input");
  if (isLentToBoard) input.setAttribute(PLACEMENT_FOCUS_ATTRIBUTE, "");
  document.body.append(input);
  input.focus();
  return input;
};

const press = (target: HTMLElement, key: string, init: KeyboardEventInit = {}) => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
};

const hasPlacedNode = (design: ReturnType<typeof attach>["design"]) =>
  design.getState().design.nodes.some((node) => node.id === "placed");

describe("the keys in the name field of a card just placed", () => {
  it("undo the placement with Cmd+Z", () => {
    const { design } = attach();

    press(nameField(true), "z", { metaKey: true });

    expect(hasPlacedNode(design)).toBe(false);
  });

  it("delete the card with Delete", () => {
    const { design } = attach();

    press(nameField(true), "Delete");

    expect(hasPlacedNode(design)).toBe(false);
  });

  it("drop the selection with Escape", () => {
    const { interaction } = attach();

    press(nameField(true), "Escape");

    expect(interaction.getState().selection.nodes.size).toBe(0);
  });

  it("stay in a field the user chose", () => {
    const { interaction, design } = attach();
    const field = nameField(false);

    press(field, "z", { metaKey: true });
    press(field, "Delete");
    press(field, "Escape");

    expect(hasPlacedNode(design)).toBe(true);
    expect(interaction.getState().selection.nodes.size).toBe(1);
  });
});
