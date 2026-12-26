import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { getNodeDisplayName } from "kzkt/design/display-name";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { EdgeOverlayPanel } from "@/components/canvas/edge-panel-overlay";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { NodeCardBody } from "@/components/canvas/node-card";
import { useSolution, useSolvedDesign } from "@/components/canvas/solution-provider";

import type { CanvasScene } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";

/** An app server whose threads all wait on a slow third party. */
const fullPool: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "A full pool",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        {
          id: "api",
          componentId: "app-server",
          label: "Checkout API",
          replicas: 4,
          params: { concurrency: 8 },
        },
        {
          id: "pay",
          componentId: "external-api",
          label: "Payments",
          replicas: 1,
          params: { serviceTimeP50Ms: 2000, serviceTimeP99Ms: 4000 },
        },
      ],
      edges: [
        { id: "in", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
        { id: "out", from: { nodeId: "api" }, to: { nodeId: "pay" }, mode: "sync", fanout: 1 },
      ],
      layout: { client: { x: 0, y: 0 }, api: { x: 300, y: 0 }, pay: { x: 600, y: 0 } },
    },
    workload: {
      rps: 500,
      requestClasses: [
        { id: "read", label: "Read", kind: "read", entryNodeId: "client", traffic: { share: 1 } },
      ],
    },
  },
};

const tap: { store?: InteractionStore } = {};

function CaptureInteraction() {
  const store = useInteractionStore();

  useEffect(() => {
    tap.store = store;
  }, [store]);

  return null;
}

function ApiCard() {
  const design = useSolvedDesign();
  const state = useSolution().nodes["api"];
  const node = design.nodes.find((each) => each.id === "api");
  const component = COMPONENT_REGISTRY.get("app-server");
  if (!node || !component || !state) return null;

  return (
    <div data-testid="node-card">
      <NodeCardBody
        node={node}
        component={component}
        state={state}
        title={getNodeDisplayName("api", design, COMPONENT_REGISTRY)}
      />
    </div>
  );
}

/** What a screen reader has of an element: its text without what is inert or hidden from it. */
const readAloud = (element: Element): string => {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll("[inert], [aria-hidden=true]").forEach((hidden) => {
    hidden.remove();
  });
  return copy.textContent ?? "";
};

const hostRef = { current: null };

describe("what a screen reader has of a card", () => {
  it("is the status, its reason, the rate and the three figures of an edge's card", async () => {
    render(
      <CanvasProviders scene={fullPool}>
        <CaptureInteraction />
        <EdgeOverlayPanel hostRef={hostRef} />
      </CanvasProviders>,
    );
    act(() => {
      tap.store?.getState().setKept({
        mark: {
          kind: "edge",
          edgeId: "in",
          screen: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
          panelSide: "top",
        },
        isFromKeyboard: true,
      });
    });

    const panel = await screen.findByRole("dialog");
    const words = readAloud(panel);

    expect(panel.querySelector("[inert]")).toBeNull();
    expect(words).toMatch(/Failing/);
    expect(words).toMatch(/from\s*Checkout API/);
    expect(words).toMatch(/\d\s*rps/);
    // The call fails, so its figures are past the break, and a screen reader hears "about".
    expect(words).toMatch(/Wait p50about \d/);
    expect(words).toMatch(/Wait p99about \d/);
    expect(words).toMatch(/Errorsabout \d/);
    expect(words).not.toMatch(/≈/);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("is the status, its reason, the rate and the three figures of a node's card", async () => {
    render(
      <CanvasProviders scene={fullPool}>
        <ApiCard />
      </CanvasProviders>,
    );

    const words = readAloud(await screen.findByTestId("node-card"));

    expect(words).toMatch(/Thread pool full/);
    expect(words).toMatch(/waits on\s*Payments/);
    expect(words).toMatch(/Utilisation/);
    expect(words).toMatch(/\d\S* rps/);
    expect(words).toMatch(/p50\d/);
    expect(words).toMatch(/p99\d/);
    expect(words).toMatch(/Errors\d/);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
