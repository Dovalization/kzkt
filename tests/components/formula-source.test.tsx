import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { useSolution } from "@/components/canvas/solution-provider";

import type { CanvasScene } from "@/app/scenes";
import type { Design, Edge } from "kzkt/design/design";

/** Where the formula of the utilisation says that a node's load came from. */

const components = buildComponentRegistry();

const call = (from: string, to: string, overrides: Partial<Edge> = {}): Edge => ({
  id: `${from}-${to}`,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...overrides,
});

const design = (stockCall: Partial<Edge>): Design => ({
  title: "Checkout",
  nodes: [
    { id: "client", componentId: "client", replicas: 1, label: "Shoppers" },
    { id: "api", componentId: "app-server", replicas: 4, label: "Checkout API" },
    { id: "admin", componentId: "app-server", replicas: 4, label: "Admin" },
    { id: "stock", componentId: "app-server", replicas: 9, label: "Stock" },
  ],
  edges: [
    call("client", "api"),
    call("client", "admin", { trafficShare: 0.5 }),
    call("admin", "stock"),
    call("api", "stock", { trafficShare: 0.4, ...stockCall }),
  ],
});

function StockPanel() {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "stock"));
  const solution = useSolution();
  const component = node && components.get(node.componentId);
  if (!node || !component) throw new Error("the design should hold the node");
  return <NodePanel node={node} component={component} state={solution.nodes.stock} />;
}

/** The words of the formula of the stock service, which the API calls 400 times a second and the admin 500. */
const openFormula = async (stockCall: Partial<Edge> = {}): Promise<string> => {
  const scene: CanvasScene = {
    name: "design",
    design: {
      id: "design-id",
      design: design(stockCall),
      workload: { ...buildDefaultWorkload("client"), rps: 1000 },
    },
  };
  render(
    <CanvasProviders scene={scene}>
      <StockPanel />
    </CanvasProviders>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Formula for utilisation" }));
  return (await screen.findByRole("dialog", { name: "Formula" })).textContent;
};

/** Each call times out, so each of the three attempts is made. */
const RETRIED: Partial<Edge> = { timeoutMs: 0.01, retry: { attempts: 3 } };

describe("the sources of a node's load, in the formula of its utilisation", () => {
  it("are the calls on each edge, the largest first", async () => {
    expect(await openFormula()).toMatch(
      /Served900 rpsWhere it came fromAdmin.*Stock.*500 rps · 56%.*Checkout API.*Stock.*400 rps · 44%/,
    );
  });

  it("count the retries, as the load of the node does", async () => {
    const formula = await openFormula(RETRIED);

    expect(formula).toMatch(/Offered1\.7k rps/);
    expect(formula).toMatch(
      /Where it came fromCheckout API.*Stock.*1\.2k rps · 71%800 rps are retries.*Admin.*Stock.*500 rps · 29%/,
    );
  });
});
