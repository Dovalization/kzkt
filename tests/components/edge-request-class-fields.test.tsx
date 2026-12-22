import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import type { CanvasScene } from "@/app/scenes";
import type { WorkloadInput } from "kzkt/simulation/workload";

const READS_AND_WRITES: WorkloadInput = {
  rps: 1000,
  requestClasses: [
    { id: "read", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 0.8 } },
    { id: "write", label: "Writes", entryNodeId: "client", kind: "write", traffic: { share: 0.2 } },
  ],
};

/** Reads go to the cache and on to the store. Writes skip the cache. */
const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Reads past a cache",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "cache", componentId: "cache", replicas: 1 },
        { id: "store", componentId: "sql-store", replicas: 1 },
        { id: "unwired", componentId: "app-server", replicas: 1 },
      ],
      edges: [
        {
          id: "client-cache",
          from: { nodeId: "client" },
          to: { nodeId: "cache" },
          mode: "sync",
          fanout: 1,
          carries: ["read"],
        },
        {
          id: "client-store",
          from: { nodeId: "client" },
          to: { nodeId: "store" },
          mode: "sync",
          fanout: 1,
          carries: ["write"],
        },
        {
          id: "cache-store",
          from: { nodeId: "cache" },
          to: { nodeId: "store" },
          mode: "sync",
          fanout: 1,
        },
        {
          id: "unwired-store",
          from: { nodeId: "unwired" },
          to: { nodeId: "store" },
          mode: "sync",
          fanout: 1,
        },
        {
          id: "unwired-cache",
          from: { nodeId: "unwired" },
          to: { nodeId: "cache" },
          mode: "async",
          fanout: 1,
        },
      ],
    },
    workload: READS_AND_WRITES,
  },
};

function PanelOf({ edgeId }: { edgeId: string }) {
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  if (!edge) throw new Error("the design should hold the edge");

  return <EdgePanel edge={edge} state={undefined} />;
}

const open = (edgeId: string) =>
  render(
    <CanvasProviders scene={scene}>
      <PanelOf edgeId={edgeId} />
    </CanvasProviders>,
  );

/** A class's field in its column: "Fan-out, Reads". */
const queryField = (label: string, requestClass: string) =>
  screen.queryByRole("spinbutton", { name: `${label}, ${requestClass}` });

describe("the per-class fields of an edge", () => {
  it("offer only the classes that can reach its source", () => {
    open("cache-store");

    expect(queryField("Fan-out", "Reads")).toBeInTheDocument();
    expect(queryField("Fan-out", "Writes")).not.toBeInTheDocument();
  });

  it("offer only the classes the edge carries", () => {
    open("client-cache");

    expect(queryField("Fan-out", "Reads")).toBeInTheDocument();
    expect(queryField("Fan-out", "Writes")).not.toBeInTheDocument();
  });

  it("give each field its help as the field's description", () => {
    open("unwired-store");

    expect(queryField("Fan-out", "Writes")).toHaveAccessibleDescription(
      expect.stringContaining("Downstream calls per inbound request. 1 is pass-through."),
    );
  });

  it("offer every class where no class reaches the source yet", () => {
    open("unwired-store");

    expect(queryField("Fan-out", "Reads")).toBeInTheDocument();
    expect(queryField("Fan-out", "Writes")).toBeInTheDocument();
  });
});

describe("what the model does not cover about an edge", () => {
  it("is listed under Limits, as a node's caveats are", () => {
    open("unwired-cache");

    const limits = screen.getByRole("heading", { name: "Limits" }).parentElement;
    expect(limits).toHaveTextContent(/Async, so the caller does not wait on this/);
    const callField = screen.getByRole("combobox", { name: "Call" }).parentElement;
    expect(callField).not.toHaveTextContent(/Async, so the caller does not wait on this/);
  });
});
