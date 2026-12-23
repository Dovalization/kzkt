import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { useSolution } from "@/components/canvas/solution-provider";

import type { CanvasScene } from "@/app/scenes";
import type { Design, NodeInstance, ObservedFigures } from "kzkt/design/design";
import type { NodeState } from "kzkt/simulation/output";

const components = buildComponentRegistry();

/** One service behind a client, at 100 rps: the board rate of the service is 100. */
const design = (observed?: ObservedFigures): Design => ({
  title: "Checkout",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    {
      id: "api",
      componentId: "app-server",
      replicas: 2,
      label: "checkout",
      ...(observed ? { observed } : {}),
    },
  ],
  edges: [
    { id: "entry", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
  ],
});

const scene = (start: Design): CanvasScene => ({
  name: "design",
  design: {
    id: "design-id",
    design: start,
    workload: { ...buildDefaultWorkload("client"), rps: 100 },
  },
});

interface PanelProps {
  nodeId: string;
}

function Panel({ nodeId }: PanelProps) {
  const store = useDesignStore();
  const held = useDesign((state) => state.design);
  const solution = useSolution();
  const node = held.nodes.find((each) => each.id === nodeId);
  const component = node ? components.get(node.componentId) : undefined;
  if (!node || !component) throw new Error("the design should hold the node");

  const state = solution.nodes[nodeId];
  const written = JSON.stringify({ node, state });

  return (
    <>
      <output aria-label="written">{written}</output>
      <button
        type="button"
        onClick={() => {
          store.getState().undo();
        }}
      >
        Undo
      </button>
      <NodePanel node={node} component={component} state={state} />
    </>
  );
}

const open = (start: Design = design(), nodeId = "api") =>
  render(
    <CanvasProviders scene={scene(start)}>
      <Panel nodeId={nodeId} />
    </CanvasProviders>,
  );

const written = (): { node: NodeInstance; state: NodeState } =>
  JSON.parse(screen.getByLabelText("written").textContent) as {
    node: NodeInstance;
    state: NodeState;
  };

const table = () => screen.getByRole("table", { name: "In production" });

/** The cells of one row, after its name: observed, board, difference. */
const cells = (rowName: string): string[] => {
  const row = within(table()).getByRole("row", { name: new RegExp(`^${rowName}`) });
  return within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
};

const threeDigits = (value: number): string => Number(value.toPrecision(3)).toString();

const sectionLine = () => screen.getByRole("button", { name: /^In production/ });

/** The part that folds: the table and the lines under it. */
const foldedPart = (): HTMLElement => {
  const id = sectionLine().getAttribute("aria-controls");
  const part = id === null ? null : document.getElementById(id);
  if (!part) throw new Error("the line should control the part that folds");
  return part;
};

const pressTheLine = (user: ReturnType<typeof userEvent.setup>) => user.click(sectionLine());

describe("the observed figures of a node, in the inspector (A59)", () => {
  it("shows each observed figure in a field that a user can change", () => {
    open(design({ rps: 100, latencyP50Ms: 12.5, latencyP99Ms: 95.9 }));

    expect(screen.getByRole("spinbutton", { name: "Dashboard rate" })).toHaveValue("100");
    expect(screen.getByRole("spinbutton", { name: "Dashboard p50" })).toHaveValue("12.5");
    expect(screen.getByRole("spinbutton", { name: "Dashboard p99" })).toHaveValue("95.9");
  });

  it("shows the figure of the board beside each, in the same unit", () => {
    open(design({ rps: 100, latencyP50Ms: 12.5, latencyP99Ms: 95.9 }));
    const { state } = written();

    expect(cells("Rate")[1]).toBe("100");
    expect(cells("p50")[1]).toBe(threeDigits(state.latencyP50Ms));
    expect(cells("p99")[1]).toBe(threeDigits(state.latencyP99Ms));
  });

  it("shows the difference in percent, with its sign", () => {
    open(design({ rps: 100, latencyP50Ms: 10, latencyP99Ms: 1000 }));
    const { state } = written();
    const p50Percent = Math.round((state.latencyP50Ms / 10 - 1) * 100);
    const p99Percent = Math.round((1 - state.latencyP99Ms / 1000) * 100);

    expect(cells("Rate")[2]).toBe("0%");
    expect(cells("p50")[2]).toBe(`+${String(p50Percent)}%`);
    expect(cells("p99")[2]).toBe(`−${String(p99Percent)}%`);
  });

  it("gives the multiple of the rate, and no percentage, when the board is at a different rate", () => {
    open(design({ rps: 25, latencyP50Ms: 10, latencyP99Ms: 1000 }));

    expect(cells("Rate")[2]).toBe("+300%");
    expect(cells("p50")[2]).toBe("at 4×");
    expect(cells("p99")[2]).toBe("at 4×");
    expect(
      screen.getByText("The board is at 4× the observed rate, so the latency is not comparable."),
    ).toBeVisible();
  });

  it("gives no latency difference when the node has no observed rate, and says why", () => {
    open(design({ latencyP99Ms: 1000 }));

    expect(cells("p99")[2]).toBe("—");
    expect(screen.getByText("Type the observed rate to compare the latency.")).toBeVisible();
  });

  it("shows empty fields for a node with no observed figure, so a user can type them", async () => {
    const user = userEvent.setup();
    open();
    await pressTheLine(user);

    expect(screen.getByRole("spinbutton", { name: "Dashboard rate" })).toHaveValue("");
    expect(cells("Rate")).toEqual(["rps", "100", "—"]);
    expect(written().node).not.toHaveProperty("observed");
  });

  it("writes a typed figure on the node, and one undo removes the typing", async () => {
    const user = userEvent.setup();
    open();
    await pressTheLine(user);

    await user.type(screen.getByRole("spinbutton", { name: "Dashboard p99" }), "95.9");

    expect(written().node.observed).toEqual({ latencyP99Ms: 95.9 });

    await user.click(screen.getByRole("button", { name: "Undo" }));

    expect(written().node).not.toHaveProperty("observed");
  });

  it("keeps the other figures when a user changes one", async () => {
    const user = userEvent.setup();
    open(design({ rps: 100, latencyP50Ms: 12.5 }));

    await user.type(screen.getByRole("spinbutton", { name: "Dashboard p99" }), "80");

    expect(written().node.observed).toEqual({ rps: 100, latencyP50Ms: 12.5, latencyP99Ms: 80 });
  });

  it("removes a figure when a user empties its field", async () => {
    const user = userEvent.setup();
    open(design({ rps: 100, latencyP50Ms: 12.5 }));

    await user.clear(screen.getByRole("spinbutton", { name: "Dashboard p50" }));

    expect(written().node.observed).toEqual({ rps: 100 });

    await user.clear(screen.getByRole("spinbutton", { name: "Dashboard rate" }));

    expect(written().node).not.toHaveProperty("observed");
  });

  it("holds back the p50 difference for 4 requests, and says why (T3, O2.2)", () => {
    open(design({ rps: 100, latencyP50Ms: 5.3, requestCount: 4 }));

    expect(cells("p50")[2]).toBe("too few");
    expect(
      screen.getByText(
        "The observed p50 comes from 4 requests. That is too few for an interval, so the board shows no difference.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the interval, and holds back the difference when the board's p50 is inside it", () => {
    open(design({ rps: 100 }));
    const boardP50 = written().state.latencyP50Ms;
    cleanup();
    open(
      design({
        rps: 100,
        latencyP50Ms: boardP50,
        latencyP50LowMs: boardP50 / 2,
        latencyP50HighMs: boardP50 * 2,
        requestCount: 18,
      }),
    );

    expect(cells("p50")[2]).toBe("inside");
    expect(
      screen.getByText(
        `The observed p50 comes from 18 requests. Its 90% interval is ${threeDigits(boardP50 / 2)} to ${threeDigits(boardP50 * 2)} ms.`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/inside that interval/)).toBeInTheDocument();
  });

  it("shows the difference when the board's p50 is outside the interval", () => {
    open(design({ rps: 100 }));
    const boardP50 = written().state.latencyP50Ms;
    cleanup();
    open(
      design({
        rps: 100,
        latencyP50Ms: boardP50 * 2,
        latencyP50LowMs: boardP50 * 1.5,
        latencyP50HighMs: boardP50 * 3,
        requestCount: 18,
      }),
    );

    expect(cells("p50")[2]).toBe("−50%");
    expect(screen.queryByText(/inside that interval/)).not.toBeInTheDocument();
  });

  it("removes the count and the interval of the import when a user types the p50 (T3)", async () => {
    const user = userEvent.setup();
    open(
      design({
        rps: 100,
        latencyP50Ms: 12.5,
        latencyP50LowMs: 9,
        latencyP50HighMs: 16,
        requestCount: 18,
      }),
    );

    await user.clear(screen.getByRole("spinbutton", { name: "Dashboard p50" }));
    await user.type(screen.getByRole("spinbutton", { name: "Dashboard p50" }), "14");

    expect(written().node.observed).toEqual({ rps: 100, latencyP50Ms: 14 });
  });

  it.each([
    { field: "Dashboard rate", change: { rps: 80 } },
    { field: "Dashboard p99", change: { latencyP99Ms: 80 } },
  ])("keeps the count and the interval when a user types in $field", async ({ field, change }) => {
    const user = userEvent.setup();
    const imported = {
      rps: 100,
      latencyP50Ms: 12.5,
      latencyP50LowMs: 9,
      latencyP50HighMs: 16,
      requestCount: 18,
    };
    open(design(imported));

    const input = screen.getByRole("spinbutton", { name: field });
    // Over what the field holds, so that the typed figure replaces the imported one.
    await user.type(input, "80", { initialSelectionStart: 0, initialSelectionEnd: 99 });

    expect(written().node.observed).toEqual({ ...imported, ...change });
  });

  it("does not write a figure that is not above zero", async () => {
    const user = userEvent.setup();
    open();
    await pressTheLine(user);

    await user.type(screen.getByRole("spinbutton", { name: "Dashboard rate" }), "0");

    expect(written().node).not.toHaveProperty("observed");
  });

  it("changes no figure of the board", async () => {
    const user = userEvent.setup();
    open();
    await pressTheLine(user);
    const before = written().state;

    await user.type(screen.getByRole("spinbutton", { name: "Dashboard p99" }), "5");

    expect(written().state).toEqual(before);
  });

  it("is one line while it is empty, and a press opens it", async () => {
    const user = userEvent.setup();
    open();

    expect(sectionLine()).toHaveAttribute("aria-expanded", "false");
    expect(sectionLine()).toHaveTextContent(/^In productionCompare with your dashboard$/);
    expect(foldedPart()).toHaveAttribute("inert");

    await pressTheLine(user);

    expect(sectionLine()).toHaveAttribute("aria-expanded", "true");
    expect(sectionLine()).toHaveTextContent(/^In production$/);
    expect(foldedPart()).not.toHaveAttribute("inert");
  });

  it("stays open while it has figures, and folded it names the largest difference", async () => {
    const user = userEvent.setup();
    open(design({ rps: 100, latencyP50Ms: 12.5, latencyP99Ms: 95.9 }));

    expect(sectionLine()).toHaveAttribute("aria-expanded", "true");
    const differences = ["Rate", "p50", "p99"].map((name) => {
      const percent = cells(name)[2] ?? "";
      return { name, percent, size: Number(percent.replace(/[+−%]/g, "")) };
    });
    const largest = differences.reduce((found, each) => (each.size > found.size ? each : found));
    const direction = largest.percent.startsWith("+") ? "higher" : "lower";

    await pressTheLine(user);

    expect(foldedPart()).toHaveAttribute("inert");
    expect(sectionLine()).toHaveTextContent(
      `In production${largest.name} is ${String(largest.size)}% ${direction} here`,
    );
  });

  it("counts its figures when folded, where none can be compared", async () => {
    const user = userEvent.setup();
    open(design({ latencyP99Ms: 95.9 }));

    await pressTheLine(user);

    expect(sectionLine()).toHaveTextContent(/^In production1 figure from your dashboard$/);
  });

  it("is absent for a client, which has no figure to compare", () => {
    open(design(), "client");

    expect(screen.queryByRole("table", { name: "In production" })).not.toBeInTheDocument();
  });
});
