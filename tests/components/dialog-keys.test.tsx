import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { afterEach, describe, expect, it } from "vitest";

import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import { attachViewportControls } from "@/board/interaction/viewport-controls";
import { buildEdgeSelection, buildNodeSelection, createInteractionStore } from "@/board/store";
import { CommandDialog } from "@/components/ui/command";
import { DestructiveDialog, Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { createDesignStore } from "@/design/store";

import type { Design } from "kzkt/design/design";
import type { ReactNode } from "react";

/**
 * A key that somebody presses in a dialog is not for the design behind it. Delete on a button of
 * "Title and location" took the selected node away, with no word.
 */

const DESIGN: Design = {
  title: "Behind a dialog",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 1 },
    { id: "db", componentId: "nosql-store", replicas: 1 },
  ],
  edges: [{ id: "calls", from: { nodeId: "api" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 }],
  layout: { api: { x: 0, y: 0 }, db: { x: 600, y: 0 } },
};

const attachBoard = () => {
  const interaction = createInteractionStore();
  const design = createDesignStore(DESIGN, { rps: 100, requestClasses: [] });
  // Something to undo, which the test can see go.
  design
    .getState()
    .dispatch({ op: "setNodeLabel", nodeId: "api", label: "Named" }, "named the node");
  const host = document.createElement("div");
  document.body.append(host);
  const detachers = [
    attachKeyboardControls({ interaction, design, components: COMPONENT_REGISTRY }),
    attachViewportControls({
      host,
      interaction,
      design,
      components: COMPONENT_REGISTRY,
      solution: () => undefined,
      edgeBadges: () => new Map(),
      nodeFindings: () => new Map(),
      openFooterNodeIds: () => new Set(),
      onEdgeReleased: () => undefined,
      onBareBoardDoubleClicked: () => undefined,
      onPlaced: () => undefined,
      onRefused: () => undefined,
    }),
  ];
  const detach = () => {
    detachers.forEach((each) => {
      each();
    });
    host.remove();
  };
  const readBoard = () => {
    const { selection, kept, isPaletteOpen } = interaction.getState();
    const selected = [...selection.nodes, ...selection.edges];
    return {
      design: design.getState().design,
      selected,
      isKept: kept !== undefined,
      isPaletteOpen,
    };
  };
  return { interaction, detach, readBoard };
};

const mounted: { detach?: () => void } = {};
afterEach(() => {
  mounted.detach?.();
  delete mounted.detach;
});

const openBoard = () => {
  const board = attachBoard();
  mounted.detach = board.detach;
  return board;
};

const press = (target: Element, init: KeyboardEventInit) => {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  });
};

/** Each key acts on the board where no dialog is open, which the last step of the test shows. */
const KEYS: { name: string; init: KeyboardEventInit; selects?: "edge" }[] = [
  { name: "Delete", init: { key: "Delete" } },
  { name: "Backspace", init: { key: "Backspace" } },
  { name: "Cmd+Z", init: { key: "z", metaKey: true } },
  { name: "Cmd+D", init: { key: "d", metaKey: true } },
  { name: "Cmd+A", init: { key: "a", metaKey: true } },
  { name: "an arrow", init: { key: "ArrowRight" } },
  { name: "a bracket", init: { key: "]" } },
  { name: "Enter", init: { key: "Enter" }, selects: "edge" },
  { name: "Escape", init: { key: "Escape" } },
  { name: "Cmd+Shift+P", init: { key: "P", code: "KeyP", metaKey: true, shiftKey: true } },
];

const Inside = () => <button type="button">Inside</button>;
const WINDOWS: { name: string; draw: (isOpen: boolean) => ReactNode }[] = [
  {
    name: "a dialog",
    draw: (isOpen) => (
      <Dialog open={isOpen}>
        <DialogContent>
          <DialogTitle>Title and location</DialogTitle>
          <Inside />
        </DialogContent>
      </Dialog>
    ),
  },
  {
    name: "a dialog over a dialog",
    draw: (isOpen) => (
      <Dialog open={isOpen}>
        <DialogContent>
          <DialogTitle>Not on this branch any more</DialogTitle>
          <Dialog open={isOpen}>
            <DialogContent>
              <DialogTitle>Remove them?</DialogTitle>
              <Inside />
            </DialogContent>
          </Dialog>
        </DialogContent>
      </Dialog>
    ),
  },
];

describe.each(WINDOWS)("the keys of the board under $name", ({ draw }) => {
  it.each(KEYS)(
    "do nothing, and work again when it is closed: $name",
    async ({ init, selects }) => {
      const board = openBoard();
      const selection =
        selects === "edge" ? buildEdgeSelection("calls") : buildNodeSelection(["api"]);
      board.interaction.getState().setSelection(selection);
      const view = render(draw(true));
      const before = board.readBoard();

      press(await screen.findByRole("button", { name: "Inside" }), init);
      // A step in a dialog can take the focused control away, and the focus is then on the page.
      press(document.body, init);
      expect(board.readBoard()).toEqual(before);

      view.rerender(draw(false));
      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "Inside" })).toBeNull();
      });
      press(document.body, init);
      expect(board.readBoard()).not.toEqual(before);
    },
  );
});

describe("a key that closes a dialog", () => {
  it("does not reach the board as well", async () => {
    const board = openBoard();
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));
    render(
      <DestructiveDialog
        trigger={<button type="button">Ask</button>}
        title="Delete it?"
        consequences="It goes."
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        onConfirm={() => undefined}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByRole("dialog");

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(board.readBoard().selected).toEqual(["api"]);
  });
});

describe("the palette, which is a part of the board", () => {
  const openPalette = async () => {
    const board = openBoard();
    const { setSelection, setGesture, setPaletteOpen } = board.interaction.getState();
    setSelection(buildNodeSelection(["api"]));
    setGesture({
      kind: "edgeEnd",
      edgeId: "calls",
      end: "to",
      pinnedEndNodeId: "api",
      pinnedEndSide: "right",
      currentScreenPoint: { x: 300, y: 0 },
      candidateNodeId: undefined,
    });
    setPaletteOpen(true);
    render(
      <CommandDialog open>
        <Inside />
      </CommandDialog>,
    );
    return { board, inside: await screen.findByRole("button", { name: "Inside" }) };
  };

  it("keeps its shortcut, which closes it", async () => {
    const { board, inside } = await openPalette();
    press(inside, { key: "P", code: "KeyP", ctrlKey: true, shiftKey: true });
    expect(board.readBoard().isPaletteOpen).toBe(false);
  });

  it.each(["Delete", "Backspace", "ArrowRight"])("takes nothing away with %s", async (key) => {
    const { board, inside } = await openPalette();
    const before = board.readBoard();
    press(inside, { key });
    expect(board.readBoard()).toEqual(before);
  });
});

describe("a panel that is not modal", () => {
  it("leaves the board its keys", async () => {
    const board = openBoard();
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));
    render(
      <Popover open>
        <PopoverContent anchor={document.body}>
          <Inside />
        </PopoverContent>
      </Popover>,
    );

    press(await screen.findByRole("button", { name: "Inside" }), { key: "Delete" });
    expect(board.readBoard().design.nodes.map(({ id }) => id)).toEqual(["db"]);
  });
});
