import { render, screen, within } from "@testing-library/react";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";
import { useSolution } from "@/components/canvas/solution-provider";

import type { CanvasScene } from "@/app/scenes";
import type { Design, Edge } from "kzkt/design/design";

const call = (id: string, to: string, overrides: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: "api" },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...overrides,
});

const design = (entry: Partial<Edge>, extraEdges: Edge[]): Design => ({
  title: "Checkout",
  nodes: [
    { id: "client", componentId: "client", replicas: 1, label: "Shoppers" },
    { id: "api", componentId: "app-server", replicas: 2, label: "Checkout API" },
    { id: "orders", componentId: "app-server", replicas: 2, label: "Orders" },
    { id: "receipts", componentId: "app-server", replicas: 2, label: "Receipts" },
    { id: "mailer", componentId: "app-server", replicas: 2, label: "Mailer" },
  ],
  edges: [
    { ...call("entry", "api", entry), from: { nodeId: "client" } },
    call("query", "orders"),
    call("queue", "receipts", { mode: "async" }),
    call("reply", "mailer", { mode: "async", awaited: true }),
    ...extraEdges,
  ],
});

function Panel({ edgeId }: { edgeId: string }) {
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  const solution = useSolution();
  if (!edge) throw new Error("the design should hold the edge");
  return <EdgePanel edge={edge} state={solution.edges[edgeId]} />;
}

const open = (edgeId: string, entry: Partial<Edge> = {}, extraEdges: Edge[] = []) => {
  const scene: CanvasScene = {
    name: "design",
    design: {
      id: "design-id",
      design: design(entry, extraEdges),
      workload: { ...buildDefaultWorkload("client"), rps: 100 },
    },
  };
  return render(
    <CanvasProviders scene={scene}>
      <Panel edgeId={edgeId} />
    </CanvasProviders>,
  );
};

const subtitleOf = (title: string): string | null | undefined =>
  screen.getByRole("heading", { level: 2, name: title }).nextElementSibling?.textContent;

describe("the edge inspector's header", () => {
  it("titles an edge with no label by its ends, with its kind under it", () => {
    open("entry");

    expect(subtitleOf("Shoppers → Checkout API")).toBe("Sync call");
  });

  it("titles an edge by its ends even when it has a label", () => {
    open("entry", { label: "place an order" });

    expect(subtitleOf("Shoppers → Checkout API")).toBe("Sync call");
  });

  it("adds the label, muted, when another edge joins the same ends", () => {
    open("query-reads", {}, [call("query-reads", "orders", { label: "reads" })]);

    const title = screen.getByRole("heading", { level: 2, name: "Checkout API → Orders · reads" });
    expect(within(title).getByText("· reads")).toHaveClass("text-muted-foreground");
  });

  it("counts the edges in document order when another edge joins the same ends with no label", () => {
    open("query", {}, [call("query-again", "orders")]);

    expect(subtitleOf("Checkout API → Orders (1 of 2)")).toBe("Sync call");
  });

  it.each([
    ["queue", "Checkout API → Receipts", "Async"],
    ["reply", "Checkout API → Mailer", "Awaited"],
  ])("names the kind of the %s edge", (edgeId, title, kind) => {
    open(edgeId);

    expect(subtitleOf(title)).toBe(kind);
  });
});

describe("the edge inspector's readings", () => {
  it("are a named region with the percentile in the label and the node's precision", () => {
    open("entry");

    const readings = screen.getByRole("region", { name: "Shoppers → Checkout API, now" });
    const labels = [
      "Carries",
      "Amplification",
      "Timeout rate",
      "Caller wait p99",
      "Caller wait p50",
    ];
    labels.forEach((label) => {
      expect(within(readings).getByText(label)).toBeInTheDocument();
    });
    expect(within(readings).queryByText("Attempted")).not.toBeInTheDocument();
    expect(within(readings).getByText("0.0%")).toBeInTheDocument();
    expect(within(readings).queryByText(/ms p\d\d$/)).not.toBeInTheDocument();
  });

  it("say which call the caller waits on directly under the caller wait p99", () => {
    open("entry");

    const sentence = screen.getByText(/This is the call Shoppers is waiting on/);
    expect(sentence.previousElementSibling).toHaveTextContent(/^Caller wait p99/);
  });
});
