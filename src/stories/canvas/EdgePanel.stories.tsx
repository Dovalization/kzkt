import { solve } from "kzkt/simulation/solver";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { EdgePanel } from "@/components/canvas/inspector/edge-panel";
import { components, registryVersion } from "@/components/canvas/registry";

import {
  AFTER_THE_SOLVE,
  canvasHarness,
  designScene,
  EDGE,
  NODE,
  seededDesign,
  solveSeeded,
} from "./harness";

import type { CanvasScene } from "@/app/scenes";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Edge } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";
import type { ComponentProps } from "react";

/**
 * Everything about one edge — and edges getting a panel at all is the half most
 * tools skip.
 *
 * The interesting fields live here rather than on a node: mode, retries,
 * timeout, fan-out, and which segments the edge carries. So does the honest
 * part — a note under a field says what the edge DECLARES there that the solver
 * ignores, like a retry's backoff or a circuit breaker's open duration. A panel that
 * showed those as inputs would imply they changed the numbers. The open share
 * of a breaker is an input, because it is the one part of a breaker the solver
 * reads.
 */
const meta = {
  title: "Canvas/Inspector/EdgePanel",
  component: EdgePanel,
  tags: ["autodocs"],
  decorators: [canvasHarness({ className: "w-(--inspector-width) border border-border bg-card" })],
} satisfies Meta<typeof EdgePanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const edgeOrThrow = (id: string): Edge => {
  const edge = seededDesign().edges.find((candidate) => candidate.id === id);
  if (!edge) throw new Error(`the starter should carry an \`${id}\` edge`);
  return edge;
};

const argsFor = (id: string, trafficFactor: number) => ({
  edge: edgeOrThrow(id),
  state: solveSeeded(trafficFactor).edges[id],
});

/**
 * The corpus's flawed edge: three attempts, no timeout — which is what
 * `retry.without-timeout` fires on, and what makes this the one starter
 * that produces a finding without anybody breaking it.
 */
export const RetriesWithoutATimeout: Story = { args: argsFor(EDGE.ordersToRecords, 1) };

/** An edge that carries nothing has nothing to measure, and its caller is the reason. */
export const CarriesNothing: Story = {
  args: argsFor(EDGE.ordersToRecords, 0),
  decorators: [canvasHarness({ trafficFactor: 0 })],
  play: async ({ canvasElement }) => {
    const section = canvasElement.querySelector("[data-slot=status-section]");
    await expect(section).toHaveAttribute("data-compact", "true");
    // The caller's own traffic comes from the solve at 0×, which a worker answers after the mount.
    await waitFor(
      () =>
        expect(section?.querySelector("[data-slot=status-way-out]")).toHaveTextContent(
          /sends nothing$/,
        ),
      AFTER_THE_SOLVE,
    );
    await expect(section?.querySelector("[data-slot=status-corner]")).toBeNull();
    // With no corner, the word and its way out still stand in one column.
    const word = section?.firstElementChild?.children[1]?.getBoundingClientRect();
    const wayOut = section?.querySelector("[data-slot=status-way-out]")?.getBoundingClientRect();
    await expect(wayOut?.left).toBe(word?.left);
  },
};

const unsentCall = { ...edgeOrThrow(EDGE.ordersToRecords), carries: ["refunds"] };
const unsentScene = designScene({
  edges: seededDesign().edges.map((edge) => (edge.id === unsentCall.id ? unsentCall : edge)),
});
const solveUnsent = () => {
  if (unsentScene.name !== "design" || !unsentScene.design.workload) {
    throw new Error("the scene should carry a design and a workload");
  }
  const { design, workload } = unsentScene.design;
  return solve({ design, workload, trafficFactor: 1, registryVersion }, { components });
};

/** The caller serves traffic, but none of its mix takes this call: it sends nothing here. */
export const CarriesNothingFromABusyCaller: Story = {
  args: { edge: unsentCall, state: solveUnsent().edges[unsentCall.id] },
  decorators: [canvasHarness({ scene: unsentScene })],
  play: async ({ canvasElement }) => {
    const section = canvasElement.querySelector("[data-slot=status-section]");
    await expect(section).toHaveAttribute("data-compact", "true");
    await expect(section?.querySelector("[data-slot=status-way-out]")).toHaveTextContent(
      /sends nothing here$/,
    );
  },
};

/** The same edge under load, where the readings turn and the wait shows. */
export const UnderLoad: Story = { args: argsFor(EDGE.ordersToRecords, 12) };

/** The entry edge, whose numbers are the traffic arriving rather than a fan-out. */
export const AtTheEdge: Story = { args: argsFor(EDGE.clientToEdge, 4) };

/** Before a solve. Editable throughout — incompleteness never blocks anything. */
export const Unsolved: Story = {
  args: { ...argsFor(EDGE.ordersToRecords, 1), state: undefined },
};

const fromAnImport = argsFor(EDGE.ordersToRecords, 1);

/**
 * An edge that an import made.
 *
 * A manifest gives the address of a callee and states no mode, and for a broker
 * it states no direction. The import chooses both, and each line shows the
 * import's mark. The line's panel confirms it, and `Reverse` or a choice of mode
 * makes the value the user's. A stated edge has no Direction line.
 */
export const FromAnImport: Story = {
  args: {
    ...fromAnImport,
    edge: {
      ...fromAnImport.edge,
      provenance: {
        mode: { source: "assumed" },
        from: { source: "assumed" },
        to: { source: "assumed" },
        fanout: { source: "assumed" },
        retry: { source: "assumed" },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(
      panel.getByRole("button", { name: "Call: Synchronous" }),
    ).toHaveAccessibleDescription(expect.stringContaining("Source: Filled in."));
    await expect(panel.getByRole("button", { name: "Reverse" })).toBeVisible();
  },
};

/** The status of an edge is a section as a node's is: what it carries, its reads and writes, its waits. */
export const StatusHasTheReadsAndWrites: Story = {
  args: argsFor(EDGE.ordersToLedger, 1),
  play: async ({ canvasElement }) => {
    const section = canvasElement.querySelector<HTMLElement>("[data-slot=status-section]");
    if (!section) throw new Error("the edge should have a status section");
    const status = within(section);
    await expect(status.getByRole("img", { name: /^(Reads|Writes) [\d.]+k? rps/ })).toBeVisible();
    for (const label of ["Carries", "Wait p50", "Wait p99", "Errors"]) {
      await expect(status.getByText(label)).toBeVisible();
    }
  },
};

/** Nobody waits on an async call, so its wait is words rather than a figure. */
export const AsyncSaysNobodyWaits: Story = {
  args: argsFor(EDGE.ordersToNotify, 1),
  play: async ({ canvasElement }) => {
    const section = canvasElement.querySelector<HTMLElement>("[data-slot=status-section]");
    if (!section) throw new Error("the edge should have a status section");
    const status = within(section);
    await expect(status.getByText("Wait").nextSibling).toHaveTextContent(/^None$/);
    await expect(status.queryByText("Wait p99")).toBeNull();
    await expect(status.getByText("Errors")).toBeVisible();
  },
};

const bentScene = designScene({
  routes: {
    [EDGE.ordersToLedger]: {
      from: { side: "right", slot: 0 },
      waypoints: [
        { x: 480, y: 96 },
        { x: 480, y: 240 },
      ],
    },
  },
});

/** A route drawn by hand says so under the edge's direction, with the way back to the board's. */
export const RouteDrawnByHand: Story = {
  args: argsFor(EDGE.ordersToLedger, 1),
  decorators: [canvasHarness({ scene: bentScene })],
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector<HTMLElement>("[data-slot=edge-route]");
    if (!row) throw new Error("a route drawn by hand should have its row");
    await expect(row).toHaveTextContent(/^Routedrawn by you, 2 bendsReset$/);

    await userEvent.click(within(row).getByRole("button", { name: "Reset route" }));
    await waitFor(() => expect(canvasElement.querySelector("[data-slot=edge-route]")).toBeNull());
  },
};

/** The board's own route needs no row. */
export const RouteOfTheBoard: Story = {
  args: argsFor(EDGE.ordersToRecords, 1),
  play: async ({ canvasElement }) => {
    await waitFor(
      () => expect(inTheLiveHeader(canvasElement).getByText("Wait p99")).toBeInTheDocument(),
      AFTER_THE_SOLVE,
    );
    await expect(canvasElement.querySelector("[data-slot=edge-route]")).toBeNull();
  },
};

const awaited = argsFor(EDGE.ordersToNotify, 1);

/** An asynchronous call that the caller still waits on, as a request and its reply. */
export const AwaitedAsync: Story = {
  args: { ...awaited, edge: { ...awaited.edge, mode: "async", awaited: true } },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("button", { name: "Call: Awaited" })).toHaveTextContent("Awaited");
  },
};

const failing = argsFor(EDGE.ordersToRecords, 1);

/**
 * A breaker stated by its open share, and a fallback, under "When it fails". The help of
 * each is in the panel beside the line, and Limits says the rest of the breaker is
 * not modelled.
 */
export const BreakerAndFallback: Story = {
  args: {
    ...failing,
    edge: { ...failing.edge, circuitBreaker: { openShare: 0.2 }, fallback: "stale-cache" },
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const breaker = panel.getByRole("spinbutton", { name: "Breaker open" });

    await expect(breaker).toHaveValue("20");
    await expect(panel.getByRole("combobox", { name: "Fallback" })).toHaveTextContent(
      "Stale cache",
    );
    await expect(panel.getByText(/the tripping itself/)).toBeVisible();
    await expect(breaker).toHaveAccessibleDescription(
      expect.stringContaining("The model cannot trip or close a breaker."),
    );
    await expect(
      panel.queryByText("Your estimate of how often it is open, as a percent."),
    ).toBeNull();
  },
};

const openSource = async (canvasElement: HTMLElement, reading: string, panelName = reading) => {
  const mark = await within(canvasElement).findByRole(
    "button",
    { name: new RegExp(`^Why ${reading} is`) },
    AFTER_THE_SOLVE,
  );
  mark.focus();
  return within(await screen.findByRole("dialog", { name: panelName }));
};

/**
 * The third retry lets nearly all calls through, so the edge is retrying and not failing. The load
 * that the retries add is behind the mark on Carries.
 */
export const Retrying: Story = {
  args: argsFor(EDGE.ordersToLedger, 8),
  decorators: [canvasHarness({ trafficFactor: 8 })],
  play: async ({ canvasElement }) => {
    const status = await within(canvasElement).findByRole(
      "button",
      { name: "Retrying, 1.16× amplification, 1.16× calls to Order ledger" },
      AFTER_THE_SOLVE,
    );
    await expect(status).toBeVisible();

    const carries = await openSource(canvasElement, "Carries");
    await expect(carries.getByText("Retries").nextSibling).toHaveTextContent("281 rps");
    await expect(carries.getByText("Sent in all").nextSibling).toHaveTextContent("2.0k rps");

    await userEvent.keyboard("{Escape}");
    const wait = await openSource(canvasElement, "Wait p99", "Caller wait p99");
    await expect(wait.getByText("Attempts, at most").nextSibling).toHaveTextContent("3");
    await expect(wait.getByText(/waits longest on this call for Orders\.$/)).toBeVisible();
  },
};

const timingOut: Edge = {
  ...edgeOrThrow(EDGE.ordersToLedger),
  timeoutMs: 250,
  retry: { attempts: 1 },
};
const timingOutScene = designScene({
  edges: seededDesign().edges.map((edge) => (edge.id === timingOut.id ? timingOut : edge)),
});
const solveTimingOut = () => {
  if (timingOutScene.name !== "design" || !timingOutScene.design.workload) {
    throw new Error("the scene should carry a design and a workload");
  }
  const { design, workload } = timingOutScene.design;
  return solve({ design, workload, trafficFactor: 8, registryVersion }, { components });
};

/** Most calls reach the timeout before the store answers, so the cause is the timeout. */
export const TimingOut: Story = {
  args: { edge: timingOut, state: solveTimingOut().edges[timingOut.id] },
  decorators: [canvasHarness({ scene: timingOutScene, trafficFactor: 8 })],
  play: async ({ canvasElement }) => {
    const status = await within(canvasElement).findByRole(
      "button",
      { name: "Failing, 87% errors, timed out at 250ms" },
      AFTER_THE_SOLVE,
    );
    await expect(status).toBeVisible();

    const errors = await openSource(canvasElement, "Errors");
    await expect(errors.getByText("Timed out at 250ms").nextSibling).toHaveTextContent("74%");
  },
};

const breaking: Edge = { ...edgeOrThrow(EDGE.ordersToLedger), timeoutMs: 10, circuitBreaker: {} };
const breakingScene = designScene({
  edges: seededDesign().edges.map((edge) => (edge.id === breaking.id ? breaking : edge)),
});
const solveBreaking = () => {
  if (breakingScene.name !== "design" || !breakingScene.design.workload) {
    throw new Error("the scene should carry a design and a workload");
  }
  const { design, workload } = breakingScene.design;
  return solve({ design, workload, trafficFactor: 1, registryVersion }, { components });
};

/** The timeout takes the way out, so the panel of the status gives the issues after it. */
export const TimingOutNamesItsIssuesInThePanel: Story = {
  args: { edge: breaking, state: solveBreaking().edges[breaking.id] },
  decorators: [canvasHarness({ scene: breakingScene, trafficFactor: 1 })],
  play: async ({ canvasElement }) => {
    const status = await within(canvasElement).findByRole("button", { name: /^Failing, / });
    await userEvent.click(status);
    const panel = await screen.findByRole("dialog", { name: "Status" });
    const line = panel.querySelector<HTMLElement>("[data-slot=status-issues]");
    await expect(line).toHaveTextContent(/^\d+ issues?$/);
  },
};

const inScroller = (args: ComponentProps<typeof EdgePanel>) => (
  <div data-slot="sidebar-content" className="h-[30rem] overflow-auto">
    <EdgePanel {...args} />
  </div>
);

const scrollTo = (canvasElement: HTMLElement, top: number): void => {
  const scroller = canvasElement.querySelector<HTMLElement>("[data-slot=sidebar-content]");
  if (!scroller) throw new Error("the story should mount the scroller");
  scroller.scrollTop = top;
};

/** Far enough that the header has folded all the way. */
const FOLDED_PX = 300;

/** A scroll only starts the change: the header has changed once it stands at the form's height. */
const waitForTheHeader = async (
  canvasElement: HTMLElement,
  form: "whole" | "compact",
): Promise<void> => {
  const header = canvasElement.querySelector<HTMLElement>("section[aria-label$=', now']");
  const formElement = header?.querySelector(`[data-header-form=${form}]`);
  await waitFor(() => {
    expect(header).not.toHaveAttribute("data-changing");
    expect(header?.getBoundingClientRect().height).toBeCloseTo(
      formElement?.getBoundingClientRect().height ?? NaN,
      0,
    );
  });
};

/** The form of the header that has the pointer and the keys: both are drawn while it folds. */
const inTheLiveHeader = (canvasElement: HTMLElement) => {
  const form = canvasElement.querySelector<HTMLElement>(
    "section[aria-label$=', now'] [data-header-form]:not([inert])",
  );
  if (!form) throw new Error("the header should have one live form");
  return within(form);
};

/**
 * Scrolled past the fold, the header folds as the one of a node: the two names, the status with its
 * figure, and three readings. The call, the label and the p50 fold away.
 */
export const HeaderCompact: Story = {
  args: argsFor(EDGE.ordersToLedger, 8),
  decorators: [canvasHarness({ trafficFactor: 8, className: "w-(--inspector-width)" })],
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    await panel.findByRole("button", { name: /^Why Carries is/ }, AFTER_THE_SOLVE);

    scrollTo(canvasElement, FOLDED_PX);
    await waitForTheHeader(canvasElement, "compact");
    await expect(inTheLiveHeader(canvasElement).queryByText("Wait p50")).toBeNull();
    await expect(
      panel.getByRole("heading", { level: 2, name: "Checkout API to Order ledger" }),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", {
        name: "Retrying, 1.16× amplification, 1.16× calls to Order ledger",
      }),
    ).toHaveTextContent(/^Retrying$/);
    for (const label of ["Wait p99", "Errors"]) {
      await expect(
        inTheLiveHeader(canvasElement).getByText(label, { selector: "dt" }),
      ).toBeVisible();
    }
    await expect(
      inTheLiveHeader(canvasElement).queryByText("Carries", { selector: "dt" }),
    ).toBeNull();
    await expect(panel.queryByRole("button", { name: /^Call: / })).toBeNull();

    scrollTo(canvasElement, 0);
    await waitForTheHeader(canvasElement, "whole");
    await expect(inTheLiveHeader(canvasElement).getByText("Wait p50")).toBeVisible();
  },
};

/** A label that is being typed holds the header whole through a scroll. It folds when the focus leaves. */
export const ALabelBeingTypedHoldsTheHeader: Story = {
  args: argsFor(EDGE.ordersToLedger, 1),
  decorators: [canvasHarness({ className: "w-(--inspector-width)" })],
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    await userEvent.click(panel.getByRole("button", { name: "record the sale" }));
    const field = panel.getByRole("textbox", { name: "Label" });
    await userEvent.type(field, " twice");

    scrollTo(canvasElement, FOLDED_PX);
    await userEvent.type(field, " a day");
    await expect(panel.getByRole("textbox", { name: "Label" })).toHaveValue(
      "record the sale twice a day",
    );
    await expect(inTheLiveHeader(canvasElement).getByText("Wait p50")).toBeVisible();

    // The focus goes back to the label, so the header holds its form until the focus leaves it.
    await userEvent.keyboard("{Enter}");
    const label = panel.getByRole("button", { name: "record the sale" });
    await waitFor(() => expect(label).toHaveFocus());
    await expect(inTheLiveHeader(canvasElement).getByText("Wait p50")).toBeVisible();
    await expect(canvasElement.querySelector("[data-slot=sidebar-content]")?.scrollTop).toBe(
      FOLDED_PX,
    );

    label.blur();
    await waitForTheHeader(canvasElement, "compact");
    await expect(inTheLiveHeader(canvasElement).queryByText("Wait p50")).toBeNull();
  },
};

const LONG_LABEL = "queue the receipt for the nightly export to the finance ledger";
const longNamed = seededDesign();
const longEdge: Edge = { ...edgeOrThrow(EDGE.ordersToRecords), mode: "async", label: LONG_LABEL };
const longNodes = longNamed.nodes.map((node) => {
  if (node.id === NODE.orders) return { ...node, label: "Checkout API for the storefront" };
  if (node.id === NODE.records) return { ...node, label: "Order records in the primary region" };
  return node;
});
const longEdges = longNamed.edges.map((edge) => (edge.id === longEdge.id ? longEdge : edge));

/** A long label and long node names: the title wraps, and the label is cut with its whole text kept. */
export const LongLabelAndNames: Story = {
  args: { edge: longEdge, state: undefined },
  decorators: [canvasHarness({ scene: designScene({ nodes: longNodes, edges: longEdges }) })],
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("button", { name: "Call: Asynchronous" })).toBeVisible();
    await expect(panel.getByRole("button", { name: LONG_LABEL })).toBeVisible();
  },
};

const twin: Edge = { ...edgeOrThrow(EDGE.ordersToRecords), id: "orders-records-again" };
const labelled: Edge = { ...edgeOrThrow(EDGE.ordersToRecords), label: "fetch line items" };
const twinEdges = [
  ...seededDesign().edges.map((edge) => (edge.id === labelled.id ? labelled : edge)),
  twin,
];

/** Two edges join the same ends, so the call has a qualifier beside it, and the label follows. */
export const TwoBetweenTheSameEnds: Story = {
  args: { edge: labelled, state: undefined },
  decorators: [canvasHarness({ scene: designScene({ edges: twinEdges }) })],
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const line = canvasElement.querySelector("[data-slot=edge-kind]");

    await expect(line).toHaveTextContent(/of 2/);
    await expect(panel.getByRole("button", { name: "fetch line items" })).toBeVisible();
  },
};

const ownValues: Edge = {
  ...edgeOrThrow(EDGE.ordersToRecords),
  trafficShare: { byRequestClass: { orders: 1 }, default: 1 },
  timeoutMs: { byRequestClass: { orders: 5000 }, default: 800 },
  retry: { byRequestClass: { orders: { attempts: 1, budgetShare: 1 } }, default: { attempts: 3 } },
  circuitBreaker: { openShare: 1 },
  fallback: "default-value",
  provenance: {
    trafficShare: { source: "assumed" },
    timeoutMs: { source: "assumed" },
    circuitBreaker: { source: "assumed" },
  },
};
const ownValuesEdges = seededDesign().edges.map((edge) =>
  edge.id === ownValues.id ? ownValues : edge,
);

/**
 * Orders keeps its own share, timeout and retries, so their links are broken. The widest figures
 * a field takes are here, with an import's mark in three of them: 5000 ms, 100 %, a breaker open
 * all the time, and Default value.
 */
export const AClassWithItsOwnValues: Story = {
  args: { edge: ownValues, state: undefined },
  decorators: [canvasHarness({ scene: designScene({ edges: ownValuesEdges }) })],
  play: async ({ canvasElement }) => {
    const orders = within(within(canvasElement).getByRole("region", { name: "Orders" }));

    await expect(
      orders.getByRole("button", {
        name: "Attempts and retry budget are only for Orders. Click to use the shared values.",
      }),
    ).toBeVisible();
    await expect(orders.getByRole("spinbutton", { name: "Timeout" })).toHaveValue("5000");
  },
};

const seededScene = designScene();
const ONE_CLASS: WorkloadInput = {
  rps: 1200,
  requestClasses: [
    { id: "orders", label: "Orders", entryNodeId: NODE.client, traffic: { share: 1 } },
  ],
};
const oneClassScene: CanvasScene =
  seededScene.name === "design"
    ? { ...seededScene, design: { ...seededScene.design, workload: ONE_CLASS } }
    : seededScene;

/** With one class there is nothing to share, so the fields stand on the grid with no links. */
export const OneRequestClass: Story = {
  args: argsFor(EDGE.ordersToRecords, 1),
  decorators: [canvasHarness({ scene: oneClassScene })],
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("spinbutton", { name: "Attempts" })).toBeVisible();
    await expect(panel.queryByRole("button", { name: /^Attempts and retry budget/ })).toBeNull();
  },
};
