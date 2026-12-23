import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { ClientTrafficSection } from "@/components/canvas/inspector/client-traffic-section";
import { useInteraction } from "@/components/canvas/interaction-provider";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";
import type { RequestClass } from "kzkt/simulation/workload";

const design: Design = {
  title: "Checkout",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "partner", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 2 },
  ],
  edges: [
    { id: "entry", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
    { id: "feed", from: { nodeId: "partner" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
  ],
};

const atClient: RequestClass[] = [
  { id: "orders", label: "Orders", entryNodeId: "client", kind: "write", traffic: { share: 0.35 } },
  { id: "browse", label: "Browse", entryNodeId: "client", kind: "read", traffic: { share: 0.65 } },
];

const sceneWith = (requestClasses: RequestClass[]): CanvasScene => ({
  name: "design",
  design: { id: "design-id", design, workload: { rps: 1000, requestClasses } },
});

function Probe() {
  const requestClasses = useDesign((state) => state.workload.requestClasses);
  const isStripOpen = useInteraction((state) => state.isTrafficStripOpen);
  return (
    <>
      <output aria-label="request classes">{JSON.stringify(requestClasses)}</output>
      <output aria-label="strip">{isStripOpen ? "open" : "closed"}</output>
    </>
  );
}

const open = (nodeId: string, requestClasses: RequestClass[]) =>
  render(
    <CanvasProviders scene={sceneWith(requestClasses)}>
      <ClientTrafficSection nodeId={nodeId} />
      <Probe />
    </CanvasProviders>,
  );

const readRequestClasses = (): RequestClass[] =>
  JSON.parse(screen.getByRole("status", { name: "request classes" }).textContent) as RequestClass[];

describe("a client's traffic in its inspector", () => {
  it("shows the base rate and the split when the traffic enters only at this client", () => {
    open("client", atClient);

    const baseRate = screen.getByRole("spinbutton", { name: "Base rate" });
    expect(baseRate).toHaveValue("1000");
    expect(baseRate).toHaveAccessibleDescription(/before the traffic multiplier/);
    expect(screen.getByRole("slider", { name: "Reads / writes" })).toHaveValue("65");
    expect(screen.getByText("65%").parentElement).toHaveTextContent("65% reads");
    expect(screen.getByText("35%").parentElement).toHaveTextContent("35% writes");
  });

  it("sets the split of this client's request classes and keeps their ids", () => {
    open("client", atClient);

    fireEvent.change(screen.getByRole("slider"), { target: { value: "80" } });

    const shares = readRequestClasses().map((requestClass) => [
      requestClass.id,
      requestClass.traffic,
    ]);
    expect(shares).toEqual([
      ["orders", { share: 0.2 }],
      ["browse", { share: 0.8 }],
    ]);
  });

  it("sends the strip's split from a client that sends nothing", () => {
    open("partner", atClient);

    expect(screen.getByText("Sends nothing.")).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: "Base rate" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send requests from it" }));

    const added = readRequestClasses().filter(
      (requestClass) => requestClass.entryNodeId === "partner",
    );
    expect(added.map((requestClass) => [requestClass.kind, requestClass.traffic])).toEqual([
      ["read", { share: 0.65 }],
      ["write", { share: 0.35 }],
    ]);
    expect(screen.getByText(/enter at more than one node/)).toBeInTheDocument();
  });

  it("points to the strip, with no rate or split, when the traffic enters at several nodes", () => {
    open("client", [
      ...atClient,
      { id: "feed", label: "Feed", entryNodeId: "partner", traffic: { share: 0.2 } },
    ]);

    expect(screen.getByText(/enter at more than one node/)).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: "Base rate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  });

  it("opens the traffic strip from its link", () => {
    open("client", atClient);

    expect(screen.getByRole("status", { name: "strip" })).toHaveTextContent("closed");
    fireEvent.click(screen.getByRole("button", { name: "Open the traffic strip" }));
    expect(screen.getByRole("status", { name: "strip" })).toHaveTextContent("open");
  });
});
