import { useEffect } from "react";

import { act, render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";
import { useSolution } from "@/components/canvas/solution-provider";

import { NodePanelProbe } from "./health-cells-probe";

import type { CanvasScene } from "@/app/scenes";
import type { Design, NodeInstance } from "kzkt/design/design";

/** A status with nothing to measure folds its bar and its figures, and says why in its place. */

const call = (id: string, from: string, to: string): Design["edges"][number] => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
});

const sceneOf = (
  rps: number,
  patch: Partial<NodeInstance> = {},
  storeCallPatch: Partial<Design["edges"][number]> = {},
): CanvasScene => ({
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Shop",
      nodes: [
        { id: "client", componentId: "client", label: "Shoppers", replicas: 1 },
        { id: "admin", componentId: "client", label: "Admins", replicas: 1 },
        { id: "api", componentId: "app-server", label: "Shop API", replicas: 2, ...patch },
        { id: "store", componentId: "sql-store", label: "Orders", replicas: 1 },
        { id: "spare", componentId: "app-server", label: "Spare API", replicas: 1 },
      ],
      edges: [
        call("client-api", "client", "api"),
        { ...call("api-store", "api", "store"), ...storeCallPatch },
        call("admin-store", "admin", "store"),
      ],
    },
    workload: {
      rps,
      requestClasses: [
        { id: "browse", label: "Browse", entryNodeId: "client", traffic: { share: 1 } },
      ],
    },
  },
});

const storeTap: { store?: ReturnType<typeof useDesignStore> } = {};

function StoreTap() {
  const store = useDesignStore();
  useEffect(() => {
    storeTap.store = store;
  }, [store]);
  return null;
}

function EdgePanelOf({ edgeId }: { edgeId: string }) {
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  const state = useSolution().edges[edgeId];
  if (!edge) throw new Error("the design should hold the edge");
  return <EdgePanel edge={edge} state={state} />;
}

const sectionOf = (container: HTMLElement) => {
  const section = container.querySelector<HTMLElement>("[data-slot=status-section]");
  const wayOut = section?.querySelector<HTMLElement>("[data-slot=status-way-out]");
  if (!section || !wayOut) throw new Error("the panel should have a status section");
  const corner = section.querySelector<HTMLElement>("[data-slot=status-corner]");
  const cornerName = section.querySelector<HTMLElement>("[data-slot=status-corner-name]");
  const measures = section.querySelector<HTMLElement>("[data-slot=status-measures]");
  return { section, wayOut, corner, cornerName, measures };
};

const openNode = (nodeId: string, scene: CanvasScene) =>
  sectionOf(
    render(
      <CanvasProviders scene={scene}>
        <NodePanelProbe nodeId={nodeId} />
      </CanvasProviders>,
    ).container,
  );

describe("a node with no traffic", () => {
  it("folds, names the caller that sends nothing, and gives its capacity in the corner", () => {
    const { section, wayOut, corner, cornerName, measures } = openNode("api", sceneOf(0));

    expect(section).toHaveAttribute("data-compact", "true");
    expect(measures).toHaveAttribute("inert");
    expect(wayOut).toHaveTextContent(/^Shoppers\s*sends nothing$/);
    expect(within(wayOut).getByRole("button", { name: /Shoppers/ })).toBeInTheDocument();
    expect(corner).toHaveTextContent(/^6\.0k\s*rps$/);
    expect(cornerName).toHaveTextContent(/^Capacity$/);
  });

  it("counts its callers when more than one sends nothing", () => {
    const { wayOut } = openNode("store", sceneOf(0));
    expect(wayOut).toHaveTextContent(/^2 callers send nothing$/);
  });

  it("says that nothing calls it when no edge reaches it", () => {
    const { wayOut } = openNode("spare", sceneOf(100));
    expect(wayOut).toHaveTextContent(/^nothing calls it$/);
  });

  it("says that a source has no traffic in the workload", () => {
    const { wayOut } = openNode("admin", sceneOf(100));
    expect(wayOut).toHaveTextContent(/^no traffic in the workload$/);
  });

  it("keeps its full form while traffic arrives", () => {
    const { section, measures } = openNode("api", sceneOf(100));
    expect(section).toHaveAttribute("data-compact", "false");
    expect(measures).not.toHaveAttribute("inert");
  });
});

describe("a node that is down", () => {
  it("folds, says that no replicas run, and fails everything in the corner", () => {
    const { section, wayOut, corner, cornerName } = openNode("api", sceneOf(100, { replicas: 0 }));

    expect(section).toHaveAttribute("data-compact", "true");
    expect(wayOut).toHaveTextContent(/^no replicas running$/);
    expect(corner).toHaveTextContent(/^100%$/);
    expect(cornerName).toHaveTextContent(/^Errors$/);
  });

  it("has an empty corner when nothing is offered to it", () => {
    const { corner } = openNode("api", sceneOf(0, { replicas: 0 }));
    expect(corner).toBeNull();
  });
});

describe("a fold while a name in it has the focus", () => {
  it("gives the focus to the status word, and not to the page", () => {
    const { container } = render(
      <CanvasProviders scene={sceneOf(20_000)}>
        <StoreTap />
        <NodePanelProbe nodeId="api" />
      </CanvasProviders>,
    );
    const { measures } = sectionOf(container);
    const name = measures?.querySelector<HTMLElement>("button");
    if (!name) throw new Error("the figures of a node under load should have a dotted name");
    act(() => {
      name.focus();
    });

    act(() => {
      storeTap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "api", replicas: 0 }, "test");
    });

    const word = container.querySelector("[data-slot=status-section] button");
    expect(sectionOf(container).section).toHaveAttribute("data-compact", "true");
    expect(document.activeElement).toBe(word);
  });
});

describe("an edge that carries nothing", () => {
  it("folds, names its caller, and has nothing in the corner", () => {
    const { section, wayOut, corner, measures } = sectionOf(
      render(
        <CanvasProviders scene={sceneOf(0)}>
          <EdgePanelOf edgeId="client-api" />
        </CanvasProviders>,
      ).container,
    );

    expect(section).toHaveAttribute("data-compact", "true");
    expect(section).toHaveTextContent(/^No traffic/);
    expect(section).not.toHaveTextContent("Healthy");
    expect(wayOut).toHaveTextContent(/^Shoppers\s*sends nothing$/);
    expect(corner).toBeNull();
    expect(measures).toHaveAttribute("inert");
  });
  it("says its caller sends nothing here, where the caller has traffic of its own", () => {
    const { section, wayOut } = sectionOf(
      render(
        <CanvasProviders scene={sceneOf(100, {}, { carries: ["checkout"] })}>
          <EdgePanelOf edgeId="api-store" />
        </CanvasProviders>,
      ).container,
    );

    expect(section).toHaveAttribute("data-compact", "true");
    expect(wayOut).toHaveTextContent(/^Shop API\s*sends nothing here$/);
  });
  it("keeps its full form and names the breaker when the breaker is always open", () => {
    const breakerScene = sceneOf(100, {}, { circuitBreaker: { openShare: 1 } });
    const { section, wayOut, corner } = sectionOf(
      render(
        <CanvasProviders scene={breakerScene}>
          <EdgePanelOf edgeId="api-store" />
        </CanvasProviders>,
      ).container,
    );

    expect(section).not.toHaveAttribute("data-compact", "true");
    expect(wayOut).toHaveTextContent(/^breaker open 100% of the time/);
    expect(wayOut).not.toHaveTextContent(/sends nothing/);
    expect(corner).toHaveTextContent(/^0/);
  });
});
