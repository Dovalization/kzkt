import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

/** The line under the title: the call, what tells this edge from another with the same ends, and the label. */
const kindLineOf = (title: string): HTMLElement => {
  // The title shares its row with the ⋯ menu, and the kind's line follows that row.
  const line = screen.getByRole("heading", { level: 2, name: title }).parentElement
    ?.nextElementSibling;
  if (!(line instanceof HTMLElement)) throw new Error("the title should have a line under it");
  return line;
};

const callOf = (title: string): string | null =>
  within(kindLineOf(title)).getByRole("button", { name: /^Call: / }).textContent;

describe("the edge inspector's header", () => {
  it("titles an edge with no label by its ends, with its call and an offer of a label under it", () => {
    open("entry");

    expect(callOf("Shoppers to Checkout API")).toBe("Sync");
    expect(kindLineOf("Shoppers to Checkout API")).toHaveTextContent(/^SyncAdd a label/);
  });

  it("closes the list of calls once a call is chosen, so the pill opens it again", async () => {
    const user = userEvent.setup();
    open("query");
    const pill = within(kindLineOf("Checkout API to Orders")).getByRole("button", {
      name: /^Call: /,
    });

    await user.click(pill);
    await user.click(await screen.findByRole("menuitemradio", { name: "Async" }));
    expect(pill).toHaveAccessibleName("Call: Async");
    expect(pill).toHaveAttribute("aria-expanded", "false");

    await user.click(pill);
    await user.click(await screen.findByRole("menuitemradio", { name: "Awaited" }));
    expect(pill).toHaveAccessibleName("Call: Awaited");
  });

  it("shows the label after the call, and keeps the ends as the title", () => {
    open("entry", { label: "place an order" });

    const line = kindLineOf("Shoppers to Checkout API");
    expect(line).toHaveTextContent(/^Syncplace an order/);
    expect(within(line).getByRole("button", { name: "place an order" })).toBeVisible();
  });

  it("names what this edge carries, muted beside the call, when another edge joins the same ends", () => {
    open("query", {}, [call("query-again", "orders", { carries: ["missing"] })]);

    const qualifier = within(kindLineOf("Checkout API to Orders")).getByText("User traffic");
    expect(qualifier).toHaveClass("text-muted-foreground", "truncate");
  });

  it("leaves the qualifier out where the kind tells two edges apart, since the call says it", () => {
    open("query", {}, [call("query-sent", "orders", { mode: "async" })]);

    expect(kindLineOf("Checkout API to Orders")).toHaveTextContent(/^SyncAdd a label/);
  });

  it("counts the edges in document order where nothing else tells them apart", () => {
    open("query", {}, [call("query-again", "orders", { label: "again" })]);

    expect(kindLineOf("Checkout API to Orders")).toHaveTextContent(/^Sync1 of 2Add a label/);
  });

  it.each([
    ["queue", "Checkout API to Receipts", "Async"],
    ["reply", "Checkout API to Mailer", "Awaited"],
  ])("names the kind of the %s edge", (edgeId, title, kind) => {
    open(edgeId);

    expect(callOf(title)).toBe(kind);
  });
});

describe("the edge inspector's readings", () => {
  it("are a named region with the percentile in the label and the node's precision", () => {
    open("entry");

    const readings = screen.getByRole("region", { name: "Shoppers → Checkout API, now" });
    const labels = ["Carries", "Amplification", "Timeout rate", "Caller wait p99"];
    labels.forEach((label) => {
      expect(within(readings).getByText(label)).toBeInTheDocument();
    });
    expect(within(readings).queryByText("Attempted")).not.toBeInTheDocument();
    expect(within(readings).queryByText("Caller wait p50")).not.toBeInTheDocument();
    expect(
      within(readings).getByRole("button", { name: /^Caller wait p99/ }),
    ).toHaveAccessibleDescription(/^p50 [\d.]+ms$/);
    expect(within(readings).getByText("0.0%")).toBeInTheDocument();
    expect(within(readings).queryByText(/ms p\d\d$/)).not.toBeInTheDocument();
  });

  it("say which call the caller waits on directly under the caller wait p99", () => {
    open("entry");

    const caller = screen.getByRole("button", { name: "Shoppers" });
    const sentence = caller.closest("p");
    expect(sentence).toHaveTextContent(/^This is the call Shoppers is waiting on/);
    expect(sentence?.previousElementSibling).toHaveTextContent(/^Caller wait p99/);
  });
});
