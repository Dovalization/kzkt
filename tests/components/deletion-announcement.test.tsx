import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { buildStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { planGroup, removeSelection } from "@/board/interaction/keyboard-controls";
import { buildEdgeSelection, buildGroupSelection, buildNodeSelection } from "@/board/store";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { DeletionAnnouncement } from "@/components/canvas/deletion-announcement";
import { useDesignStore } from "@/components/canvas/design-provider";
import { useInteractionStore } from "@/components/canvas/interaction-provider";

import type { InteractionStore, Selection } from "@/board/store";
import type { DesignStore } from "@/design/store";

const tap: { design?: DesignStore; interaction?: InteractionStore } = {};

function StoreTap() {
  const design = useDesignStore();
  const interaction = useInteractionStore();
  useEffect(() => {
    Object.assign(tap, { design, interaction });
  }, [design, interaction]);
  return null;
}

const openBoard = () => {
  const starter = buildScenarioRegistry().get("checkout.fan-out");
  if (!starter) throw new Error("the corpus should have checkout.fan-out");
  const design = buildStarterDesign(starter);
  const { workload } = starter;
  render(
    <CanvasProviders scene={{ name: "design", design: { id: "deletions", design, workload } }}>
      <StoreTap />
      <DeletionAnnouncement />
    </CanvasProviders>,
  );
  const { design: designStore, interaction } = tap;
  if (!designStore || !interaction) throw new Error("the board should give its stores");
  const remove = (selection: Selection) => {
    act(() => {
      interaction.getState().setSelection(selection);
      removeSelection({ interaction, design: designStore });
    });
  };
  return { designStore, remove };
};

const pass = (forMs: number) => {
  act(() => {
    vi.advanceTimersByTime(forMs);
  });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("what a screen reader hears of a deletion", () => {
  it("is one word in a region that was there before, and again for the next one", () => {
    const { designStore, remove } = openBoard();
    const region = screen.getByRole("status");
    expect(region).toBeEmptyDOMElement();
    const [edge] = designStore.getState().design.edges;
    const node = designStore.getState().design.nodes.at(-1);
    if (!edge || !node) throw new Error("the design should have an edge and a node");

    remove(buildEdgeSelection(edge.id));
    pass(300);
    expect(region).toHaveTextContent(/^Deleted$/);
    const first = screen.getByText("Deleted");

    remove(buildNodeSelection([node.id]));
    pass(300);
    expect(region).toHaveTextContent(/^Deleted$/);
    expect(screen.getByText("Deleted")).not.toBe(first);

    pass(3000);
    expect(region).toBeEmptyDOMElement();
  });

  it("is another word for a group alone, whose nodes stay", () => {
    const { designStore, remove } = openBoard();
    const { design, dispatch } = designStore.getState();
    const nodes = design.nodes.map(({ id }) => id);
    const grouping = planGroup(design, buildNodeSelection(nodes), "zone");
    if (!grouping) throw new Error("the nodes should make a group");
    act(() => {
      dispatch(grouping.command, grouping.label);
    });
    remove(buildGroupSelection("zone"));
    expect(designStore.getState().design.groups ?? []).toEqual([]);
    expect(designStore.getState().design.nodes).toHaveLength(nodes.length);
    pass(300);
    expect(screen.getByRole("status")).toHaveTextContent(/^Ungrouped$/);
  });

  it("is nothing where nothing was selected", () => {
    const { remove } = openBoard();
    remove(buildNodeSelection([]));
    pass(300);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
