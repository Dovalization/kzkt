import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { getRefusedShare } from "kzkt/simulation/refused-share";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { buildNodeReadings } from "@/components/canvas/inspector/node-readings";
import { formatErrorRate, formatRps } from "@/shared/lib/format";

import { NodePanelProbe } from "./health-cells-probe";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

/**
 * A fleet behind its own rate limit: the limit admits 5,000 a second and one replica serves
 * 3,000. The two refusals are different, so no figure adds them together.
 */

const components = buildComponentRegistry();

const design: Design = {
  title: "Full behind its limit",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "backend", componentId: "app-server", replicas: 1, rateLimitRps: 5000 },
  ],
  edges: [
    { id: "entry", from: { nodeId: "client" }, to: { nodeId: "backend" }, mode: "sync", fanout: 1 },
  ],
};
const workload = { ...buildDefaultWorkload("client"), rps: 8000 };

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design, workload },
};

const withLimit = (rateLimitRps: number | undefined): Design => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === "backend" ? { ...node, rateLimitRps } : node)),
});

const solveBackend = (panelDesign: Design) => {
  const state = solve(
    { design: panelDesign, workload, registryVersion: "test", trafficFactor: 1 },
    { components },
  ).nodes.backend;
  if (!state) throw new Error("the solve should carry the backend");
  return state;
};

const openPanel = async (panelDesign: Design, reading: "Offered" | "Errors") => {
  render(
    <CanvasProviders
      scene={{ ...scene, design: { id: "design-id", design: panelDesign, workload } }}
    >
      <NodePanelProbe nodeId="backend" />
    </CanvasProviders>,
  );
  await userEvent.click(screen.getByRole("button", { name: new RegExp(`^Why ${reading} is`) }));
  const panel = await screen.findByRole("dialog", { name: reading });
  return (label: string) => within(panel).queryByText(label)?.nextSibling?.textContent ?? null;
};

describe("the Shed reading of a fleet behind its own rate limit", () => {
  it("is a share of what the limit let in, not of what was offered", () => {
    const state = solveBackend(design);
    const admittedRps = state.rateLimit?.conformingRps ?? 0;
    const droppedRps = admittedRps - state.throughputRps;
    expect(droppedRps / admittedRps).not.toBeCloseTo(droppedRps / state.offeredRps, 2);

    const { compact } = buildNodeReadings("service", state);
    expect(compact.find((reading) => reading.label === "Shed")?.value).toBe(
      formatErrorRate(droppedRps / admittedRps),
    );
  });
});

describe("the panels of a fleet behind its own rate limit", () => {
  it("say in Offered what the limit refused, apart from what the fleet refused", async () => {
    const { offeredRps, throughputRps, rateLimit } = solveBackend(design);
    const admittedRps = rateLimit?.conformingRps ?? 0;
    const rowOf = await openPanel(design, "Offered");

    expect(rowOf("Served")).toBe(`${formatRps(throughputRps)} rps`);
    expect(rowOf("Refused by the rate limit")).toBe(`${formatRps(offeredRps - admittedRps)} rps`);
    expect(rowOf("Refused here")).toBe(`${formatRps(admittedRps - throughputRps)} rps`);
  });

  it("say in Errors which share each one refused, of what was offered", async () => {
    const state = solveBackend(design);
    const limitedShare = getRefusedShare(state);
    const ownShare = (state.errorBreakdown?.nodeErrorRate ?? 0) - limitedShare;
    const rowOf = await openPanel(design, "Errors");

    expect(limitedShare).toBeGreaterThan(0.1);
    expect(ownShare).toBeGreaterThan(0.1);
    expect(rowOf("Refused by the rate limit")).toBe(formatErrorRate(limitedShare));
    expect(rowOf("Refused here, no capacity left")).toBe(formatErrorRate(ownShare));
  });

  it("have one row for a fleet that serves all that its limit lets in", async () => {
    const limited = withLimit(2000);
    expect(solveBackend(limited).status).toBe("limited");
    const rowOf = await openPanel(limited, "Offered");

    expect(rowOf("Refused by the rate limit")).toBe("6.0k rps");
    expect(rowOf("Refused here")).toBeNull();
  });
});
