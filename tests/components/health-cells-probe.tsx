import { useEffect } from "react";

import { screen, within } from "@testing-library/react";

import { hasNoAnswers } from "@/board/node-figures";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { CompactHealthCard, HealthCard } from "@/components/canvas/inspector/health-card";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { STATUS_LABEL } from "@/components/canvas/inspector/status";
import { useBlastRadius } from "@/components/canvas/inspector/use-blast-radius";
import { useHealthCells } from "@/components/canvas/inspector/use-health-cells";
import { components } from "@/components/canvas/registry";
import { useSolution } from "@/components/canvas/solution-provider";

type DesignStore = ReturnType<typeof useDesignStore>;

/** The store of the mounted probe, so a test can dispatch an edit. */
export const probeTap: { store?: DesignStore } = {};

/**
 * The health card of one node, full and compact, built the way the node panel builds it. A node
 * with no capacity, as a client, asks for no blast radius.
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
  const { cells, compactCells } = useHealthCells({
    nodeId,
    status,
    statusLabel: STATUS_LABEL[status],
    statusValue: "10% utilisation",
    compactStatusValue: "10%",
    limits: {
      utilisation: solution.nodes[nodeId]?.utilisation ?? 0,
      shedAbove: 0.95,
      hasCeiling: true,
      rateLimitNote: undefined,
    },
    hasNoAnswers: nodeState !== undefined && hasNoAnswers(nodeState),
    failedShare: undefined,
    cause: undefined,
    blastRadius,
  });

  return (
    <>
      <div data-testid="full">
        <HealthCard cells={cells} />
      </div>
      <div data-testid="compact">
        <CompactHealthCard cells={compactCells} />
      </div>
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

/** One cell of the full card, or of the compact card. */
export const cellOf = (kind: CellKind, card: "full" | "compact" = "full"): HTMLElement => {
  const cell = within(screen.getByTestId(card))
    .getAllByRole("button")
    .find((each) => each.dataset.cell === kind);
  if (!cell) throw new Error(`the ${card} card should have a ${kind} cell`);
  return cell;
};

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
