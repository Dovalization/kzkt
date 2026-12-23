import { useEffect } from "react";

import { screen, within } from "@testing-library/react";

import { hasNoAnswers } from "@/board/node-figures";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { Announcements } from "@/components/canvas/inspector/health-card";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { StatusWord } from "@/components/canvas/inspector/node-status";
import { ResilienceSection } from "@/components/canvas/inspector/resilience-section";
import { STATUS_LABEL } from "@/components/canvas/inspector/status";
import { useBlastRadius } from "@/components/canvas/inspector/use-blast-radius";
import { useHealthCells } from "@/components/canvas/inspector/use-health-cells";
import { components } from "@/components/canvas/registry";
import { useSolution } from "@/components/canvas/solution-provider";

type DesignStore = ReturnType<typeof useDesignStore>;

/** The store of the mounted probe, so a test can dispatch an edit. */
export const probeTap: { store?: DesignStore } = {};

/**
 * The cells of one node, drawn as the node panel draws them: the status word with its panel, the
 * rows of Resilience, and one set of live regions. A node with no capacity, as a client, asks for no
 * blast radius.
 */
export function HealthCellsProbe({ nodeId }: { nodeId: string }) {
  const store = useDesignStore();
  useEffect(() => {
    probeTap.store = store;
  }, [store]);

  const node = useDesign((state) => state.design.nodes.find((each) => each.id === nodeId));
  const solution = useSolution();
  const nodeState = solution.nodes[nodeId];
  const status = nodeState?.status ?? "idle";
  const component = node && components.get(node.componentId);
  const hasCapacityToLose = (component?.baseline.replicaCapacityRps ?? 0) > 0;
  const blastRadius = useBlastRadius(hasCapacityToLose ? nodeId : undefined);
  const { cells } = useHealthCells({
    nodeId,
    status,
    statusLabel: STATUS_LABEL[status],
    statusValue: "10% utilisation",
    limits: {
      utilisation: solution.nodes[nodeId]?.utilisation ?? 0,
      shedAbove: 0.95,
      rateLimitNote: undefined,
      classesAboveTheirLimit: [],
    },
    hasNoAnswers: nodeState !== undefined && hasNoAnswers(nodeState),
    failedShare: undefined,
    cause: undefined,
    blastRadius,
  });

  const nowCell = cells.find((cell) => cell.kind === "now");
  const laterCells = cells.filter((cell) => cell.kind !== "now");
  // As the node panel: a node that is down or has no traffic has nothing to look ahead at.
  const hasResilience = hasCapacityToLose && status !== "down" && status !== "idle";

  return (
    <>
      <div data-testid="full">{hasResilience && <ResilienceSection cells={laterCells} />}</div>
      <div data-testid="status">{nowCell && <StatusWord now={nowCell} bar={null} />}</div>
      <Announcements cells={cells} />
    </>
  );
}

/** The node panel itself, which decides which nodes get a card at all. */
export function NodePanelProbe({ nodeId }: { nodeId: string }) {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === nodeId));
  const state = useSolution().nodes[nodeId];
  const component = node && components.get(node.componentId);
  if (!node || !component) return null;

  return <NodePanel node={node} component={component} state={state} />;
}

type CellKind = "now" | "headroom" | "dies";

/** A row of Resilience. */
export const cellOf = (kind: Exclude<CellKind, "now">): HTMLElement => {
  const cell = within(screen.getByTestId("full"))
    .getAllByRole("button")
    .find((each) => each.dataset.cell === kind);
  if (!cell) throw new Error(`Resilience should have a ${kind} row`);
  return cell;
};

/** The status word, which opens the panel of the status. */
export const statusWord = (): HTMLElement =>
  within(screen.getByTestId("status")).getByRole("button");

export const workingSweepsIn = (cell: HTMLElement): number =>
  cell.querySelectorAll("[data-slot=working-sweep]").length;

/** The elements that show a text on screen: not the live regions a screen reader hears. */
export const visibleWithText = (text: string): HTMLElement[] =>
  screen.queryAllByText(text).filter((element) => element.closest(".sr-only") === null);

/** The texts announced to a screen reader. */
export const announced = (): string[] =>
  screen
    .queryAllByRole("status")
    .map((region) => region.textContent)
    .filter((text) => text !== "");
