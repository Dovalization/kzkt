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

const open = (edgeId: string, entry: Partial<Edge> = {}, extraEdges: Edge[] = [], rps = 100) => {
  const scene: CanvasScene = {
    name: "design",
    design: {
      id: "design-id",
      design: design(entry, extraEdges),
      workload: { ...buildDefaultWorkload("client"), rps },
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

    expect(callOf("Shoppers to Checkout API")).toBe("Synchronous");
    expect(kindLineOf("Shoppers to Checkout API")).toHaveTextContent(/^SynchronousAdd a label/);
  });

  it("closes the list of calls once a call is chosen, so the pill opens it again", async () => {
    const user = userEvent.setup();
    open("query");
    const pill = within(kindLineOf("Checkout API to Orders")).getByRole("button", {
      name: /^Call: /,
    });

    await user.click(pill);
    await user.click(await screen.findByRole("menuitemradio", { name: "Asynchronous" }));
    expect(pill).toHaveAccessibleName("Call: Asynchronous");
    expect(pill).toHaveAttribute("aria-expanded", "false");

    await user.click(pill);
    await user.click(await screen.findByRole("menuitemradio", { name: "Awaited" }));
    expect(pill).toHaveAccessibleName("Call: Awaited");
  });

  it("shows the label after the call, and keeps the ends as the title", () => {
    open("entry", { label: "place an order" });

    const line = kindLineOf("Shoppers to Checkout API");
    expect(line).toHaveTextContent(/^Synchronousplace an order/);
    expect(within(line).getByRole("button", { name: "place an order" })).toBeVisible();
  });

  it("names what this edge carries, muted beside the call, when another edge joins the same ends", () => {
    open("query", {}, [call("query-again", "orders", { carries: ["missing"] })]);

    const qualifier = within(kindLineOf("Checkout API to Orders")).getByText("User traffic");
    expect(qualifier).toHaveClass("text-muted-foreground", "truncate");
  });

  it("leaves the qualifier out where the kind tells two edges apart, since the call says it", () => {
    open("query", {}, [call("query-sent", "orders", { mode: "async" })]);

    expect(kindLineOf("Checkout API to Orders")).toHaveTextContent(/^SynchronousAdd a label/);
  });

  it("counts the edges in document order where nothing else tells them apart", () => {
    open("query", {}, [call("query-again", "orders", { label: "again" })]);

    expect(kindLineOf("Checkout API to Orders")).toHaveTextContent(/^Synchronous1 of 2Add a label/);
  });

  it.each([
    ["queue", "Checkout API to Receipts", "Asynchronous"],
    ["reply", "Checkout API to Mailer", "Awaited"],
  ])("names the kind of the %s edge", (edgeId, title, kind) => {
    open(edgeId);

    expect(callOf(title)).toBe(kind);
  });
});

/** The whole form of the header: the compact one is drawn too, out of reach until it folds. */
const readingsOf = (title: string) => {
  const header = screen.getByRole("region", { name: `${title}, now` });
  const wholeForm = header.querySelector<HTMLElement>("[data-header-form=whole]");
  if (!wholeForm) throw new Error("the header should have its whole form");
  return within(wholeForm);
};

const labelsIn = (readings: ReturnType<typeof readingsOf>): string[] =>
  ["Carries", "Wait p50", "Wait p99", "Errors", "Amplification", "Timeout rate"].filter(
    (label) => readings.queryByText(label) !== null,
  );

describe("the edge inspector's readings", () => {
  it("say how much, how long and how it fails, under a status", () => {
    open("entry");

    const readings = readingsOf("Shoppers → Checkout API");
    expect(labelsIn(readings)).toEqual(["Carries", "Wait p50", "Wait p99", "Errors"]);
    expect(readings.getByRole("button", { name: "Healthy" })).toBeInTheDocument();
  });

  it("say that nobody waits on a call that nobody waits on", () => {
    open("queue");

    const readings = readingsOf("Checkout API → Receipts");
    expect(labelsIn(readings)).toEqual(["Carries", "Errors"]);
    expect(readings.getByText("Wait").nextSibling).toHaveTextContent(/^None$/);
  });

  it("say on a healthy edge too which caller waits longest on it", async () => {
    open("entry");

    const readings = readingsOf("Shoppers → Checkout API");
    const marks = readings.getAllByRole("button", { name: /^Why / });
    expect(marks.map((mark) => mark.getAttribute("aria-label"))).toEqual([
      expect.stringMatching(/^Why Wait p99 is [\d.]+ms$/),
    ]);

    await userEvent.click(marks[0] as HTMLElement);
    const panel = await screen.findByRole("dialog", { name: "Caller wait p99" });
    expect(panel).toHaveTextContent(/Shoppers waits longest on this call\.$/);
  });

  const readWaitRows = async (entry: Partial<Edge>) => {
    open("entry", entry);
    const wait = readingsOf("Shoppers → Checkout API");
    const mark = wait.getByRole("button", { name: /^Why Wait p99 is/ });
    await userEvent.click(mark);
    const panel = within(await screen.findByRole("dialog", { name: "Caller wait p99" }));
    const valueOf = (label: string) => panel.queryByText(label)?.nextSibling?.textContent;
    return { reading: mark.getAttribute("aria-label")?.split(" is ")[1], valueOf };
  };

  it("give the wait for the slowest of the calls that the caller makes at once", async () => {
    const { reading, valueOf } = await readWaitRows({ fanout: 3 });

    expect(valueOf("Slowest of 3 calls")).toBe(reading);
    expect(valueOf("Calls at once")).toBeUndefined();
  });

  it("take the fan-out of the class that the caller waits longest for", async () => {
    const classId = buildDefaultWorkload("client").requestClasses[0]?.id ?? "";
    const { valueOf } = await readWaitRows({
      fanout: { byRequestClass: { [classId]: 4 }, default: 2 },
    });

    expect(valueOf("Slowest of 4 calls")).toBeDefined();
  });

  it("say how many calls there are where retries leave the slowest without a figure", async () => {
    const { valueOf } = await readWaitRows({ fanout: 3, retry: { attempts: 2 }, timeoutMs: 60 });

    expect(valueOf("Calls at once")).toBe("3");
  });

  it("leave the fan-out out for one call", async () => {
    const { valueOf } = await readWaitRows({});

    expect(valueOf("Slowest of 1 calls")).toBeUndefined();
    expect(valueOf("Calls at once")).toBeUndefined();
  });

  it("count the late answers apart from the calls that time out", async () => {
    // 2,000 rps on one replica of 3,000 rps that waits on a slow call: the pool refuses some calls.
    open(
      "entry",
      { timeoutMs: 60 },
      [{ ...call("slow", "orders"), id: "slow", to: { nodeId: "mailer" }, networkMs: 500 }],
      2000,
    );
    const readings = readingsOf("Shoppers → Checkout API");
    const readPercent = async (reading: string, row: RegExp) => {
      await userEvent.click(
        readings.getByRole("button", { name: new RegExp(`^Why ${reading} is`) }),
      );
      const panel = await screen.findByRole("dialog", { name: reading });
      const percent = Number(row.exec(panel.textContent)?.[1]);
      await userEvent.keyboard("{Escape}");
      return percent;
    };

    expect(await readPercent("Carries", /Responses later than 60ms([\d.]+)%/)).toBe(100);
    const refused = await readPercent("Errors", /Fails at Checkout API([\d.]+)%/);
    const timedOut = await readPercent("Errors", /Timed out at 60ms([\d.]+)%/);
    expect(refused).toBeGreaterThan(1);
    expect(Math.round(refused + timedOut)).toBe(100);
  });

  it("leave the mark out on a call that another call outlasts", () => {
    open("query", {}, [
      { ...call("slow", "orders"), id: "slow", to: { nodeId: "mailer" }, networkMs: 500 },
    ]);

    expect(readingsOf("Checkout API → Orders").queryByRole("button", { name: /^Why / })).toBeNull();
  });
});
