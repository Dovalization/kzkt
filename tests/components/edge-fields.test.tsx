import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";
import { useSolution } from "@/components/canvas/solution-provider";

import type { CanvasScene } from "@/app/scenes";
import type { Edge } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const ONE_CLASS: WorkloadInput = {
  rps: 100,
  requestClasses: [
    { id: "default", label: "User traffic", entryNodeId: "client", traffic: { share: 1 } },
  ],
};

const TWO_CLASSES: WorkloadInput = {
  rps: 100,
  requestClasses: [
    { id: "read", label: "Reads", entryNodeId: "client", traffic: { share: 0.8 } },
    { id: "write", label: "Writes", entryNodeId: "client", kind: "write", traffic: { share: 0.2 } },
  ],
};

function Panel() {
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === "query"));
  const solution = useSolution();
  if (!edge) throw new Error("the design should hold the edge");
  return (
    <>
      <EdgePanel edge={edge} state={solution.edges.query} />
      <output data-testid="edge">{JSON.stringify(edge)}</output>
    </>
  );
}

const open = (overrides: Partial<Edge> = {}, workload: WorkloadInput = ONE_CLASS) => {
  const scene: CanvasScene = {
    name: "design",
    design: {
      id: "design-id",
      design: {
        title: "Checkout",
        nodes: [
          { id: "client", componentId: "client", replicas: 1 },
          { id: "api", componentId: "app-server", replicas: 2 },
        ],
        edges: [
          {
            id: "query",
            from: { nodeId: "client" },
            to: { nodeId: "api" },
            mode: "sync",
            fanout: 1,
            ...overrides,
          },
        ],
      },
      workload,
    },
  };
  render(
    <CanvasProviders scene={scene}>
      <Panel />
    </CanvasProviders>,
  );
};

const readEdge = (): Edge => JSON.parse(screen.getByTestId("edge").textContent ?? "{}") as Edge;

const THREE_CLASSES: WorkloadInput = {
  rps: 100,
  requestClasses: [
    ...TWO_CLASSES.requestClasses,
    { id: "admin", label: "Admin", entryNodeId: "client", traffic: { share: 0 } },
  ],
};

/** Focus opens a line's panel beside the inspector, which holds its help and its source. */
const openPanel = async (field: HTMLElement, name: string) => {
  act(() => {
    field.focus();
  });
  return screen.findByRole("dialog", { name });
};

const choose = (panel: HTMLElement, source: string) => {
  fireEvent.click(within(panel).getByRole("button", { name: source }));
};

const field = (name: string) => screen.getByRole("spinbutton", { name });

describe("the timeout of an edge", () => {
  const type = (text: string) => {
    fireEvent.change(field("Timeout"), { target: { value: text } });
  };

  it("starts at 1, and an empty field is no timeout", () => {
    open({ timeoutMs: 300 });
    expect(field("Timeout")).toHaveAttribute("aria-valuemin", "1");

    type("0");
    expect(readEdge().timeoutMs).toBe(1);
    expect(field("Timeout")).toHaveValue("1");
    type("-");
    expect(readEdge().timeoutMs).toBe(1);
    type("1.5");
    expect(readEdge().timeoutMs).toBe(1.5);
    type("");
    expect(readEdge()).not.toHaveProperty("timeoutMs");
  });

  it("shows a 0 of the file as None, and no wait that it cuts off", async () => {
    open({ timeoutMs: 0 });
    expect(field("Timeout")).toHaveValue("");
    expect(field("Timeout")).toHaveAttribute("placeholder", "None");

    const [mark] = await screen.findAllByRole("button", { name: /^Why Wait p99 is / });
    if (!mark) throw new Error("the wait should say why");
    fireEvent.click(mark);
    const panel = await screen.findByRole("dialog");
    expect(within(panel).getByText("Timeout").nextSibling).toHaveTextContent(/^None$/);
  });
});

describe("an edge's numeric field says what its figure rests on", () => {
  it("marks the timeout as measured from its panel", async () => {
    open({ timeoutMs: 300 });

    const panel = await openPanel(field("Timeout"), "Timeout");
    choose(panel, "Measured");

    expect(readEdge().provenance).toEqual({ timeoutMs: { source: "measured" } });
    expect(readEdge().timeoutMs).toBe(300);
    expect(within(panel).getByRole("button", { name: "Measured" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("removes the mark with Stated, and keeps the figure", async () => {
    open({ timeoutMs: 300, provenance: { timeoutMs: { source: "measured" } } });

    choose(await openPanel(field("Timeout"), "Timeout"), "Assumed");

    expect(readEdge().provenance).toBeUndefined();
    expect(readEdge().timeoutMs).toBe(300);
  });

  it("says None in each empty field, in one word", () => {
    open();

    for (const name of ["Timeout", "Retry budget", "Breaker open", "Network"]) {
      expect(field(name)).toHaveAttribute("placeholder", "None");
    }
  });

  it("returns the timeout to none with Default", async () => {
    open({ timeoutMs: 300 });

    const panel = await openPanel(field("Timeout"), "Timeout");
    expect(panel).toHaveTextContent("DefaultNone");
    choose(panel, "Default");

    expect(readEdge().timeoutMs).toBeUndefined();
  });

  it("offers no Stated for a figure the edge does not state", async () => {
    open();

    const panel = await openPanel(field("Timeout"), "Timeout");

    expect(within(panel).queryByRole("button", { name: "Assumed" })).toBeNull();
    expect(within(panel).getByRole("button", { name: "Default" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("marks the attempts and the retry budget as one, and says so", async () => {
    open({ retry: { attempts: 3 } });

    const panel = await openPanel(field("Attempts"), "Attempts");
    expect(
      within(panel).getByText("Marks the attempts and the retry budget together."),
    ).toBeInTheDocument();
    choose(panel, "Measured");

    expect(readEdge().provenance).toEqual({ retry: { source: "measured" } });
    expect(field("Retry budget")).toHaveAccessibleDescription(/Source: Measured\./);
  });

  it("drops a retry policy that only held the attempts when Default returns them to 1", async () => {
    open({ retry: { attempts: 3 } });

    choose(await openPanel(field("Attempts"), "Attempts"), "Default");

    expect(readEdge().retry).toBeUndefined();
  });

  it("says that a mark covers every class when the edge carries several", async () => {
    open({ timeoutMs: { byRequestClass: { read: 300, write: 300 } } }, TWO_CLASSES);

    const reads = within(screen.getByRole("region", { name: "Reads" }));
    const panel = await openPanel(reads.getByRole("spinbutton", { name: "Timeout" }), "Timeout");

    expect(within(panel).getByText("Marks the timeout for every class.")).toBeInTheDocument();
  });

  it("gives each field its help as its description, and no help line", () => {
    open({}, TWO_CLASSES);

    const reads = screen.getByRole("region", { name: "Reads" });
    expect(within(reads).getByRole("spinbutton", { name: "Timeout" })).toHaveAccessibleDescription(
      /Empty means the caller waits forever/,
    );
    const helps = screen.getAllByText(/Empty means the caller waits forever/);
    expect(helps.every((help) => help.classList.contains("sr-only"))).toBe(true);
  });

  it("marks the network and the breaker as their own fields", async () => {
    open({ networkMs: 40, circuitBreaker: { openShare: 0.2 } });

    choose(await openPanel(field("Network"), "Network"), "Measured");
    choose(await openPanel(field("Breaker open"), "Breaker open"), "Measured");

    expect(readEdge().provenance).toEqual({
      networkMs: { source: "measured" },
      circuitBreaker: { source: "measured" },
    });
  });

  it("marks the fallback, and returns it to none with Default", async () => {
    open({ fallback: "stale-cache" });
    const fallback = screen.getByRole("combobox", { name: "Fallback" });

    choose(await openPanel(fallback, "Fallback"), "Measured");
    expect(readEdge().provenance).toEqual({ fallback: { source: "measured" } });

    choose(await openPanel(fallback, "Fallback"), "Default");
    expect(readEdge().fallback).toBeUndefined();
  });

  it("returns the network to the same rack with Default", async () => {
    open({ networkMs: 40 });

    choose(await openPanel(field("Network"), "Network"), "Default");

    expect(readEdge().networkMs).toBeUndefined();
  });
});

describe("an edge that carries two classes", () => {
  it("lists each class with its box, and opens the first class's settings under its row", () => {
    open({}, TWO_CLASSES);

    const rows = within(screen.getByRole("group", { name: "Requests" }));
    expect(rows.getByRole("checkbox", { name: "Carries Reads" })).toBeChecked();
    expect(rows.getByRole("checkbox", { name: "Carries Writes" })).toBeChecked();
    expect(rows.getByRole("button", { name: /^Reads/ })).toHaveAttribute("aria-expanded", "true");
    expect(rows.getByRole("button", { name: /^Writes/ })).toHaveAttribute("aria-expanded", "false");
    const reads = screen.getByRole("region", { name: "Reads" });
    expect(within(reads).getByRole("spinbutton", { name: "Fan-out" })).toBeVisible();
  });

  it("keeps the row of a class it does not carry, with no settings to open", () => {
    open({ carries: ["read"] }, TWO_CLASSES);

    expect(screen.getByRole("checkbox", { name: "Carries Writes" })).not.toBeChecked();
    expect(screen.getByRole("group", { name: "Requests" })).toHaveTextContent(/Writes/);
    expect(screen.queryByRole("button", { name: /^Writes/ })).toBeNull();
  });

  it("opens one class at a time, and closes the open one with a second press", () => {
    open({}, TWO_CLASSES);

    fireEvent.click(screen.getByRole("button", { name: /^Writes/ }));
    expect(screen.getByRole("region", { name: "Writes" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Reads" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Writes/ }));
    expect(screen.queryByRole("region", { name: "Writes" })).toBeNull();
  });

  it("reads each class's rate in the readings only, not in a second block of readings", () => {
    open({}, TWO_CLASSES);

    expect(screen.getAllByText("Carries")).toHaveLength(1);
  });

  it("says what the model does not count at the breaker's own field", () => {
    open({ circuitBreaker: { openShare: 0.2 } }, TWO_CLASSES);

    expect(field("Breaker open")).toHaveAccessibleDescription(
      expect.stringContaining("Not counted: when it opens, and when it closes again."),
    );
  });
});

describe("an edge in a workload of three classes or more", () => {
  it("lists each class with its kind and what the edge carries of it, as with two", () => {
    open({}, THREE_CLASSES);

    expect(screen.getByRole("button", { name: "Reads, read · 80 rps" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Writes, write · 20 rps" })).toBeVisible();
    const reads = screen.getByRole("region", { name: "Reads" });
    expect(within(reads).getByRole("spinbutton", { name: "Fan-out" })).toBeVisible();
  });
});
