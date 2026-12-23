import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { afterEach, describe, expect, it } from "vitest";

import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import { buildNodeSelection, createInteractionStore } from "@/board/store";
import { createDesignStore } from "@/design/store";

const attach = () => {
  const interaction = createInteractionStore();
  const design = createDesignStore(
    {
      title: "Keys",
      nodes: [
        { id: "api", componentId: "app-server", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [],
      layout: { api: { x: 0, y: 0 }, db: { x: 10, y: 0 } },
    },
    { rps: 100, requestClasses: [] },
  );
  const button = document.createElement("button");
  document.body.append(button);
  const detach = attachKeyboardControls({ interaction, design, components: COMPONENT_REGISTRY });
  const press = (
    key: string,
    modifiers: KeyboardEventInit = {},
    target: HTMLElement = document.body,
  ) => {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...modifiers,
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const cleanup = () => {
    detach();
    button.remove();
  };
  const nodes = () => design.getState().design.nodes;
  const layerOf = (id: string) => design.getState().design.layout?.[id]?.layer ?? 0;
  return { interaction, nodes, layerOf, button, press, cleanup };
};

const mounted: { cleanup?: () => void } = {};
afterEach(() => {
  mounted.cleanup?.();
  delete mounted.cleanup;
});

const open = () => {
  const board = attach();
  mounted.cleanup = board.cleanup;
  return board;
};

describe("the keys that the board's menu shows", () => {
  it.each([{ metaKey: true }, { ctrlKey: true }])("duplicates with D and %o", (modifier) => {
    const board = open();
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));

    expect(board.press("d", modifier)).toBe(true);

    expect(board.nodes()).toHaveLength(3);
  });

  it("duplicates once for a key that is held", () => {
    const board = open();
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));

    board.press("d", { metaKey: true });
    board.press("d", { metaKey: true, repeat: true });

    expect(board.nodes()).toHaveLength(3);
  });

  it("selects every node with the accelerator and A", () => {
    const board = open();

    expect(board.press("a", { metaKey: true })).toBe(true);

    expect([...board.interaction.getState().selection.nodes]).toEqual(["api", "db"]);
  });

  it("moves the selection to the front with ] and to the back with [", () => {
    const board = open();
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));

    board.press("]");
    expect(board.layerOf("api")).toBeGreaterThan(board.layerOf("db"));

    board.press("[");
    expect(board.layerOf("api")).toBeLessThan(board.layerOf("db"));
  });

  it("takes a bracket that a layout writes with AltGr", () => {
    const board = open();
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));

    expect(board.press("]", { ctrlKey: true, altKey: true })).toBe(true);
  });

  it("leaves the browser its back and forward keys", () => {
    const board = open();
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));

    expect(board.press("[", { metaKey: true })).toBe(false);
  });

  it("leaves a control that has the keyboard alone", () => {
    const board = open();

    expect(board.press("a", { metaKey: true }, board.button)).toBe(false);
    expect(board.interaction.getState().selection.nodes.size).toBe(0);
  });
});
