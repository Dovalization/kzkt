import { fireEvent, render, screen, within } from "@testing-library/react";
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

const openMenu = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  return screen.getByRole("dialog");
};

const choose = (menu: HTMLElement, source: RegExp) => {
  fireEvent.click(within(menu).getByRole("radio", { name: source }));
};

describe("an edge's numeric field says what its figure rests on", () => {
  it("marks the timeout as measured from its ⋯", () => {
    open({ timeoutMs: 300 });

    choose(openMenu("Options for Timeout: stated"), /^Measured/);

    expect(readEdge().provenance).toEqual({ timeoutMs: { source: "measured" } });
    expect(readEdge().timeoutMs).toBe(300);
    expect(screen.getByRole("button", { name: "Options for Timeout: measured" })).toBeVisible();
  });

  it("removes the mark with Stated, and keeps the figure", () => {
    open({ timeoutMs: 300, provenance: { timeoutMs: { source: "measured" } } });

    choose(openMenu("Options for Timeout: measured"), /^Stated/);

    expect(readEdge().provenance).toBeUndefined();
    expect(readEdge().timeoutMs).toBe(300);
  });

  it("returns the timeout to none with Default", () => {
    open({ timeoutMs: 300 });

    choose(openMenu("Options for Timeout: stated"), /^Default/);

    expect(readEdge().timeoutMs).toBeUndefined();
  });

  it("offers no Stated for a figure the edge does not state", () => {
    open();

    const menu = openMenu("Options for Timeout: default");

    expect(within(menu).queryByRole("radio", { name: /^Stated/ })).toBeNull();
    expect(within(menu).getByRole("radio", { name: /^Default · none/ })).toBeChecked();
  });

  it("marks the attempts and the retry budget as one, and says so", () => {
    open({ retry: { attempts: 3 } });

    const menu = openMenu("Options for Attempts: stated");
    expect(
      within(menu).getByText("Marks the attempts and the retry budget together."),
    ).toBeInTheDocument();
    choose(menu, /^Measured/);

    expect(readEdge().provenance).toEqual({ retry: { source: "measured" } });
    expect(
      screen.getByRole("button", { name: "Options for Retry budget: measured" }),
    ).toBeVisible();
  });

  it("drops a retry policy that only held the attempts when Default returns them to 1", () => {
    open({ retry: { attempts: 3 } });

    choose(openMenu("Options for Attempts: stated"), /^Default/);

    expect(readEdge().retry).toBeUndefined();
  });

  it("says that a mark covers every class when the edge carries several", () => {
    open({ timeoutMs: { byRequestClass: { read: 300, write: 300 } } }, TWO_CLASSES);

    const reads = screen.getByRole("region", { name: /^Reads · / });
    fireEvent.click(within(reads).getByRole("button", { name: "Options for Timeout: stated" }));
    const menu = screen.getByRole("dialog");

    expect(within(menu).getByText("Marks the timeout for every class.")).toBeInTheDocument();
  });

  it("shows a per-class field's help line once, under the group", () => {
    open({}, TWO_CLASSES);

    expect(screen.getAllByText(/Empty means the caller waits forever/)).toHaveLength(1);
  });

  it("marks the network and the breaker as their own fields", () => {
    open({ networkMs: 40, circuitBreaker: { openShare: 0.2 } });

    choose(openMenu("Options for Network: stated"), /^Measured/);
    choose(openMenu("Options for Circuit breaker, open share: stated"), /^Measured/);

    expect(readEdge().provenance).toEqual({
      networkMs: { source: "measured" },
      circuitBreaker: { source: "measured" },
    });
  });

  it("marks the fallback, and returns it to none with Default", () => {
    open({ fallback: "stale-cache" });

    choose(openMenu("Options for Fallback: stated"), /^Measured/);
    expect(readEdge().provenance).toEqual({ fallback: { source: "measured" } });

    choose(openMenu("Options for Fallback: measured"), /^Default/);
    expect(readEdge().fallback).toBeUndefined();
  });

  it("returns the network to the same rack with Default", () => {
    open({ networkMs: 40 });

    choose(openMenu("Options for Network: stated"), /^Default/);

    expect(readEdge().networkMs).toBeUndefined();
  });
});

describe("an edge that carries several classes", () => {
  it("heads each class's fields with the class, its kind and what the edge carries of it", () => {
    open({}, TWO_CLASSES);

    expect(screen.getByRole("heading", { name: "Reads · read · 80 rps" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Writes · write · 20 rps" })).toBeVisible();
  });

  it("reads each class's rate in its heading, not in a second block of readings", () => {
    open({}, TWO_CLASSES);

    expect(screen.getAllByText("Carries")).toHaveLength(1);
  });

  it("lists what the model does not cover under Limits", () => {
    open({ circuitBreaker: { openShare: 0.2 } }, TWO_CLASSES);

    const limits = screen.getByRole("heading", { name: "Limits" }).parentElement;
    expect(limits).toHaveTextContent(/A circuit breaker is declared here/);
  });
});
