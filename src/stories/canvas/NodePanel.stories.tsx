import { buildDesignWithNodeDown } from "kzkt/simulation/blast-radius";
import { solveWithRetryStorm } from "kzkt/simulation/solver";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { useInteraction } from "@/components/canvas/interaction-provider";
import { components, registryVersion } from "@/components/canvas/registry";

import {
  AFTER_THE_SOLVE,
  canvasHarness,
  designScene,
  NODE,
  seededDesign,
  solveSeeded,
} from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Design, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { ComponentProps, ReactNode } from "react";

/**
 * Everything about one node, in the sidebar rather than a modal.
 *
 * Node properties in a modal is on the "do not" list, and so is hiding them
 * behind a disclosure — the card on the board is 192x120 and already carries
 * its own figures, so the panel is where the rest goes, always visible for
 * whatever is selected.
 *
 * `state` is the solver's answer and arrives as a prop, so these stories can
 * show a saturated node without waiting for one: the states below come from a
 * REAL solve of the seeded design at a chosen traffic factor, rather than from
 * numbers typed here that no solver would produce together.
 */
const PANEL_CLASS = "w-(--inspector-width) border border-border bg-card";

const meta = {
  title: "Canvas/Inspector/NodePanel",
  component: NodePanel,
  tags: ["autodocs"],
  decorators: [canvasHarness({ className: PANEL_CLASS })],
} satisfies Meta<typeof NodePanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const nodeOrThrow = (design: Design, id: string): NodeInstance => {
  const node = design.nodes.find((candidate) => candidate.id === id);
  if (!node) throw new Error(`the starter should carry a \`${id}\` node`);
  return node;
};

const componentOrThrow = (id: string): ComponentDefinition => {
  const component = components.get(id);
  if (!component) throw new Error(`the registry should carry \`${id}\``);
  return component;
};

const argsFor = (id: string, trafficFactor: number) => {
  const node = nodeOrThrow(seededDesign(), id);
  return {
    node,
    component: componentOrThrow(node.componentId),
    state: solveSeeded(trafficFactor).nodes[id],
  };
};

/** An app server keeping up: params, readings, derivation, caveats. */
export const Healthy: Story = { args: argsFor(NODE.orders, 1) };

/** An empty In production is one line, as wide as the panel lets it be, and nothing on it is cut. */
export const InProductionEmptyIsOneLine: Story = {
  args: argsFor(NODE.orders, 1),
  play: async ({ canvasElement }) => {
    const heading = within(canvasElement).getByText("In production", { exact: true });
    const line = heading.closest("button");
    const folded = line?.querySelector<HTMLElement>(".truncate");
    if (!line || !folded) throw new Error("an empty In production should be a folded line");

    await expect(folded).toHaveTextContent("Compare with your dashboard");
    await expect(folded.scrollWidth).toBeLessThanOrEqual(folded.clientWidth);
    const oneLineHeight = Number.parseFloat(getComputedStyle(heading).lineHeight);
    await expect(heading.getBoundingClientRect().height).toBeLessThanOrEqual(oneLineHeight);
  },
};

/**
 * An empty "Scales to hold" shows the default figure "70", with "% util" beside it in one column. The
 * figure is mono and the word is sans, and a screen reader hears "% utilisation".
 */
export const AutoscaleTargetPlaceholderFits: Story = {
  args: argsFor(NODE.orders, 1),
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const hold = panel.getByRole("textbox", { name: "Scales to hold" });

    await expect(hold).toHaveAttribute("placeholder", "70");
    await expect(hold).toHaveAccessibleDescription(/% utilisation/);
    const field = hold.parentElement;
    if (!field) throw new Error("the field should have its unit beside it");
    await expect(within(field).getByText("util")).toBeVisible();
  },
};

const HEADROOM_TIMEOUT_MS = AFTER_THE_SOLVE.timeout;

const healthCell = (canvasElement: HTMLElement, name: RegExp) =>
  within(canvasElement).getByRole("button", { name });

/** The ladder has settled: the row of more traffic is named with a factor, and no run is at work. */
const waitForSettledHeadroom = (canvasElement: HTMLElement) =>
  waitFor(
    () => {
      expect(healthCell(canvasElement, /^If traffic grows: (?!Trying).*\d×$/)).toBeVisible();
    },
    { timeout: HEADROOM_TIMEOUT_MS },
  );

/** The panel of the status, which its word opens. */
const openStatusPanel = async (canvasElement: HTMLElement, name: RegExp) => {
  await userEvent.click(healthCell(canvasElement, name));
  const dialog = await screen.findByRole("dialog", { name: "Status" });
  return { panel: within(dialog), dialog };
};

/**
 * The panel of a row of Resilience, which a click opens and keeps. A story that opens one does it
 * so that axe reads the open panel; the unit tests assert what it says.
 */
const openCellPanel = async (cell: HTMLElement) => {
  await userEvent.click(cell);
  return waitFor(() => {
    const panel = document.querySelector<HTMLElement>("[data-slot=health-panel]");
    if (!panel) throw new Error("no panel of a row is open");
    return within(panel);
  });
};

/**
 * The same node at twelve times the traffic, where the readings turn. The headroom is a fact of the
 * ladder, not of the slider, so the row stays: it is where it helps most.
 */
/** The whole form of the header: the compact one is drawn too, out of reach until it folds. */
const inTheWholeHeader = (canvasElement: HTMLElement) => {
  const form = canvasElement.querySelector<HTMLElement>("[data-header-form=whole]");
  if (!form) throw new Error("the header should have its whole form");
  return within(form);
};

export const Saturated: Story = {
  args: argsFor(NODE.orders, 12),
  play: async ({ canvasElement }) => {
    await expect(inTheWholeHeader(canvasElement).getByText("Thread pool full")).toBeVisible();
    await waitForSettledHeadroom(canvasElement);
  },
};

/** At eight times the traffic the pool is full, so the card names the node that it waits on. */
export const FullPoolNamesTheNode: Story = {
  args: argsFor(NODE.orders, 8),
  decorators: [canvasHarness({ trafficFactor: 8, className: PANEL_CLASS })],
  play: async ({ canvasElement }) => {
    const cause = await waitFor(() => {
      const line = canvasElement.querySelector<HTMLElement>("[data-slot=status-way-out]");
      if (!line?.textContent?.startsWith("waits on")) throw new Error("the status names no cause");
      return line;
    }, AFTER_THE_SOLVE);
    const link = within(cause).getByRole("button", { name: "Order ledger" });
    await expect(link).toBeVisible();

    // The status row ends above the cause, so the ring of its focus does not cross the words.
    const status = healthCell(canvasElement, /^Thread pool full/).getBoundingClientRect();
    await expect(status.bottom).toBeLessThanOrEqual(cause.getBoundingClientRect().top);

    // The room to press is higher than the line, and the ring of a focus stays on the line.
    const box = link.getBoundingClientRect();
    await expect(box.height).toBe(20);
    const [above, below] = [box.top - 3, box.bottom + 3].map((y) =>
      document.elementFromPoint(box.left + box.width / 2, y),
    );
    await expect(link.contains(above ?? null) && link.contains(below ?? null)).toBe(true);
  },
};

/**
 * Tab goes from an ⓘ into the panel that it opened, and from there to the next ⓘ. The panel is at
 * the end of the page, so without the hand-over the focus starts again at the top.
 */
export const TabGoesThroughThePanels: Story = {
  args: argsFor(NODE.orders, 8),
  decorators: [canvasHarness({ trafficFactor: 8 })],
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const mark = await panel.findByRole("button", { name: /^Why p99 is/ }, AFTER_THE_SOLVE);
    mark.focus();
    const sources = within(await screen.findByRole("dialog", { name: "p99" }));
    await userEvent.tab();
    await expect(sources.getByRole("button", { name: "Order ledger" })).toHaveFocus();
    await userEvent.tab();
    await expect(panel.getByRole("button", { name: /^Why Errors is/ })).toHaveFocus();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "p99" })).toBeNull());

    // The strip at the foot of a panel goes to its edges and not past them.
    const errors = await screen.findByRole("dialog", { name: "Errors" });
    const footer = within(errors).getByText(/^One request can fail/).parentElement ?? errors;
    await waitFor(() => {
      const [panelBox, footerBox] = [errors, footer].map((each) => each.getBoundingClientRect());
      expect(footerBox?.left).toBe(panelBox?.left);
      expect(footerBox?.right).toBe(panelBox?.right);
      expect(footerBox?.bottom).toBe(panelBox?.bottom);
    });
  },
};

/**
 * The store sheds first. The panel of its status, its title bar level with the word and holding the
 * utilisation, has the bar whose tick shows where.
 */
export const StatusPanelHasTheBar: Story = {
  args: argsFor(NODE.ledger, 1),
  play: async ({ canvasElement }) => {
    await waitForSettledHeadroom(canvasElement);
    const { panel, dialog } = await openStatusPanel(canvasElement, /^Healthy/);
    const statusBox = healthCell(canvasElement, /^Healthy/).getBoundingClientRect();
    const statusMiddle = statusBox.top + statusBox.height / 2;
    const titleBar = dialog.querySelector("[data-slot=panel-card-header]") ?? dialog;
    await waitFor(() => {
      const titleBox = titleBar.getBoundingClientRect();
      expect(Math.abs(titleBox.top + titleBox.height / 2 - statusMiddle)).toBeLessThan(1);
    });
    await expect(titleBar).toHaveTextContent(/^Healthy\d+(\.\d+)?%$/);
    await expect(dialog.querySelector("[data-slot=load-bar]")).toBeVisible();
    await expect(dialog.querySelector("[data-slot=load-bar-tick]")).toBeVisible();
    await expect(panel.getByText("Inside every limit it declares.")).toBeVisible();
    await expect(panel.queryByText("Utilisation")).toBeNull();
    await expect(panel.queryByText("Sheds above")).toBeNull();
    await expect(panel.queryByText("Saturates at")).toBeNull();
  },
};

const solveWithNodeDown = (nodeId: string) => {
  const scene = designScene();
  if (scene.name !== "design" || !scene.design.workload) throw new Error("a design scene");
  return solveWithRetryStorm(
    {
      design: buildDesignWithNodeDown(scene.design.design, nodeId),
      workload: scene.design.workload,
      trafficFactor: 1,
      registryVersion,
    },
    { components },
  );
};

/** With no traffic there is nothing to measure: the status is two lines, and its caller is why. */
export const StatusOfANodeWithNoTraffic: Story = {
  args: argsFor(NODE.orders, 0),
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
    await expect(section?.querySelector("[data-slot=status-corner-name]")).toHaveTextContent(
      "Capacity",
    );
  },
};

/** The seeded design with one node changed, solved at 1×, with the scene that holds it. */
const buildChangedNodeStory = (nodeId: string, patch: Partial<NodeInstance>) => {
  const seeded = seededDesign();
  const nodes = seeded.nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node));
  const design: Design = { ...seeded, nodes };
  const scene = designScene({ nodes });
  const workload = scene.name === "design" ? scene.design.workload : undefined;
  if (!workload) throw new Error("the fixture scenario should carry a workload");
  const node = nodeOrThrow(design, nodeId);
  const state = solveWithRetryStorm(
    { design, workload, trafficFactor: 1, registryVersion },
    { components },
  ).nodes[nodeId];
  return {
    args: { node, component: componentOrThrow(node.componentId), state },
    decorators: [canvasHarness({ scene })],
  };
};

/** A realtime server's limit is its connections: its bar counts them, and its rate goes under it. */
export const StatusOfARealtimeServer: Story = {
  ...buildChangedNodeStory(NODE.mailer, { componentId: "realtime-server", replicas: 10 }),
  play: async ({ canvasElement }) => {
    const measures = canvasElement.querySelector("[data-slot=status-measures]");
    await expect(measures).toHaveTextContent(/ connections/);
    const labels = [...(measures?.querySelectorAll("dt") ?? [])].map((term) => term.textContent);
    await expect(labels).toEqual(["Offered", "Errors"]);
  },
};

/**
 * A limit per request class has no one figure to name, so the line says only that it refuses, and
 * the panel gives each class that arrives above its limit.
 */
export const StatusOfANodeLimitedPerRequestClass: Story = {
  ...buildChangedNodeStory(NODE.orders, {
    rateLimitRps: { byRequestClass: { orders: 200 }, default: 400 },
  }),
  play: async ({ canvasElement }) => {
    const wayOut = canvasElement.querySelector("[data-slot=status-way-out]");
    await expect(wayOut).toHaveTextContent(/^refuses above its limits$/);
    const { panel } = await openStatusPanel(canvasElement, /^Rate limited/);
    await expect(panel.getByText("Orders").nextSibling).toHaveTextContent(/^[\d.]+k? \/ 200 rps$/);
    await expect(panel.getByText("Order history").nextSibling).toHaveTextContent(
      /^[\d.]+k? \/ 400 rps$/,
    );
  },
};

/** A node with no replicas answers nothing, so its panel has one line and no meter. */
export const StatusPanelOfANodeThatIsDown: Story = {
  args: { ...argsFor(NODE.ledger, 1), state: solveWithNodeDown(NODE.ledger).nodes[NODE.ledger] },
  play: async ({ canvasElement }) => {
    const { dialog } = await openStatusPanel(canvasElement, /^Down/);
    await expect(dialog.querySelector("[data-slot=load-bar]")).toBeNull();
  },
};

/** It answers nothing, so the figures of answered requests are a muted dash with their reason. */
export const ReadingsOfANodeThatAnswersNothing: Story = {
  args: StatusPanelOfANodeThatIsDown.args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nowCell = healthCell(canvasElement, /^Down/);
    await expect(nowCell).toHaveAccessibleName("Down, no utilisation to show");
    for (const figure of ["p50", "p99"]) {
      const reason = `No request gets a response, so there is no ${figure} to show.`;
      const words = inTheWholeHeader(canvasElement).getByText(reason, { selector: ".sr-only" });
      await expect(words.parentElement).toHaveTextContent("—");
    }
    await expect(canvas.getByText("no replicas running")).toBeVisible();
  },
};

/** The thread pool fills first, so the footer says it, with the utilisation there. */
export const HeadroomPanelSaysWhatHappens: Story = {
  args: argsFor(NODE.orders, 1),
  play: async ({ canvasElement }) => {
    await waitForSettledHeadroom(canvasElement);
    await openCellPanel(healthCell(canvasElement, /^If traffic grows: /));
  },
};

/** Nothing gives way on the ladder, so the panel gives the traffic at the top and how far it went. */
export const HeadroomPanelPastTheTop: Story = {
  args: argsFor(NODE.records, 1),
  play: async ({ canvasElement }) => {
    const cell = await waitFor(
      () => healthCell(canvasElement, /^If traffic grows: no limit up to 16×/),
      {
        timeout: HEADROOM_TIMEOUT_MS,
      },
    );
    await openCellPanel(cell);
  },
};

/** Resilience has a row for more traffic and a row for a stop, each with its answer in words. */
export const ResilienceSaysWhatHappensLater: Story = {
  args: argsFor(NODE.orders, 1),
  play: async ({ canvasElement }) => {
    await waitForSettledHeadroom(canvasElement);
    const section = canvasElement.querySelector<HTMLElement>("[data-slot=resilience]");
    if (!section) throw new Error("the node should have a Resilience section");
    const rows = within(section);
    await expect(rows.getByText("If traffic grows")).toBeVisible();
    await expect(rows.getByText("If it goes down")).toBeVisible();
    await expect(rows.getByText(/ at \d+(\.\d+)?×$/)).toBeVisible();
    await waitFor(() => expect(rows.getByText(/^(node goes|nodes go) down$/)).toBeVisible(), {
      timeout: HEADROOM_TIMEOUT_MS,
    });
  },
};

/** Seven go down: the worst five are named with where they end, then the rest are counted. */
export const IfThisDiesPanel: Story = {
  args: argsFor(NODE.orders, 1),
  play: async ({ canvasElement }) => {
    const cell = await waitFor(() => healthCell(canvasElement, /^If it goes down: \d+ nodes/), {
      timeout: HEADROOM_TIMEOUT_MS,
    });
    const panel = await openCellPanel(cell);
    const counted = panel.getByText("nodes", { exact: false, selector: "span" });
    await expect(getComputedStyle(counted).color).toBe(
      getComputedStyle(panel.getAllByText("100%")[0] ?? counted).color,
    );
    await expect(panel.getByText("and 2 more")).toBeVisible();
    await expect(panel.getByText("Whole design")).toBeVisible();
    await expect(panel.getByText("Errors")).toBeVisible();
  },
};

/** Nothing else stops with it, so the heading says so and only the whole design is left. */
export const IfThisDiesPanelNothingElse: Story = {
  args: argsFor(NODE.mailer, 1),
  play: async ({ canvasElement }) => {
    const cell = await waitFor(
      () => healthCell(canvasElement, /^If it goes down: nothing else goes down$/),
      { timeout: HEADROOM_TIMEOUT_MS },
    );
    const panel = await openCellPanel(cell);
    await expect(panel.getByText("Nothing else goes down.")).toBeVisible();
  },
};

/** A datastore, whose caveats and params differ from a service's. */
export const Datastore: Story = { args: argsFor(NODE.records, 4) };

/**
 * No solve yet.
 *
 * Every design is always simulable, so this is not an error state — it is what
 * the panel shows before a run has produced anything, and the params stay
 * editable throughout.
 */
export const Unsolved: Story = {
  args: { ...argsFor(NODE.orders, 1), state: undefined },
};

const imported = argsFor(NODE.orders, 1);

/**
 * A node that an import made.
 *
 * The import guessed the component, and the header tags it "Guessed" beside
 * the component's name. The replica count came from the input, and its field
 * says so.
 */
export const FromAnImport: Story = {
  args: {
    ...imported,
    node: {
      ...imported.node,
      provenance: { componentId: { source: "assumed" }, replicas: { source: "derived" } },
    },
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    const tag = panel.getByRole("button", { name: "Guessed" });
    await userEvent.click(tag);
    await expect(
      await screen.findByText("The import guessed this component from the manifest."),
    ).toBeVisible();
    await expect(screen.getByRole("button", { name: "Accept" })).toBeVisible();
    const replicas = panel.getByRole("textbox", { name: "Replicas" });
    await expect(replicas).toHaveAccessibleDescription(/Source: Derived\./);
    const replicasMark = canvasElement.querySelector(`label[for="${replicas.id}"] svg`);
    await expect(replicasMark).toBeVisible();
  },
};

/**
 * A node that names its own owners, so it does not take those of a group around it. The line under
 * the name gives the first and a count, and a press opens the chips.
 */
export const WithOwners: Story = {
  args: { ...imported, node: { ...imported.node, owners: ["Payments", "Risk"] } },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const owners = panel.getByRole("button", { name: "Owners: Payments, Risk" });
    await expect(owners).toHaveTextContent("Payments +1");

    await userEvent.click(owners);
    await expect(
      await screen.findByRole("button", { name: "Remove Payments as owner" }),
    ).toBeVisible();
    await expect(screen.getByRole("button", { name: "Remove Risk as owner" })).toBeVisible();
  },
};

/**
 * A crowded line: a guessed component and a long owner. The owner is cut first, and the
 * component's name and the Guessed tag stay whole.
 */
export const CrowdedComponentLine: Story = {
  args: {
    ...imported,
    node: {
      ...imported.node,
      owners: ["platform-reliability-engineering-emea"],
      provenance: { componentId: { source: "assumed" } },
    },
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const isCut = (element: HTMLElement) => element.scrollWidth > element.clientWidth;
    const component = panel.getByRole("button", { name: "App server", expanded: false });
    const owners = panel.getByRole("button", {
      name: "Owners: platform-reliability-engineering-emea",
    });
    const ownersText = owners.querySelector<HTMLElement>(".truncate");
    if (!ownersText) throw new Error("the owners should have their text");

    await expect(isCut(component)).toBe(false);
    await expect(panel.getByRole("button", { name: "Guessed" })).toBeVisible();
    await expect(isCut(ownersText)).toBe(true);
  },
};

/**
 * A node with no owners of its own, inside a group that names some. The line under the name wears
 * the group's icon and a dashed underline. Its panel shows the group's owners as dashed chips with
 * no remove, the group's name as a link, and Replace (ADR-048).
 */
export const InheritsOwners: Story = {
  args: argsFor(NODE.orders, 1),
  decorators: [
    canvasHarness({
      scene: designScene({
        groups: [
          {
            id: "checkout-zone",
            label: "Checkout zone",
            tags: [],
            childIds: [NODE.orders],
            owners: ["payments"],
          },
        ],
      }),
      className: "w-(--inspector-width) border border-border bg-card",
    }),
  ],
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    await userEvent.click(
      panel.getByRole("button", { name: "Owners: payments, from Checkout zone" }),
    );

    await expect(
      await screen.findByRole("button", { name: "payments, inherited from Checkout zone" }),
    ).toBeVisible();
    await expect(screen.getByRole("button", { name: "Checkout zone" })).toBeVisible();
    await expect(
      screen.getByRole("button", { name: "Replace the inherited owners" }),
    ).toBeVisible();
    await expect(screen.queryByRole("button", { name: "Remove payments as owner" })).toBeNull();
  },
};

/** A node with notes: free text for the people who read the design, which no figure reads. */
export const WithNotes: Story = {
  args: {
    ...imported,
    node: {
      ...imported.node,
      notes: "Capacity from the load test in March.\nThe p99 is from the dashboard, over a week.",
    },
  },
  play: async ({ canvasElement }) => {
    const notes = within(canvasElement).getByRole("textbox", { name: "Notes" });
    await expect(notes).toHaveValue(
      "Capacity from the load test in March.\nThe p99 is from the dashboard, over a week.",
    );
  },
};

const observedRate = imported.state?.offeredRps ?? 0;

/**
 * What production shows, beside what the board computes.
 *
 * An import writes the three figures from the spans, and a user can type them
 * from a dashboard. The board carries the observed rate here, so each latency
 * has a difference in percent.
 */
export const ObservedBesideTheBoard: Story = {
  args: {
    ...imported,
    node: {
      ...imported.node,
      observed: { rps: observedRate, latencyP50Ms: 12.5, latencyP99Ms: 95.9 },
    },
  },
  play: async ({ canvasElement }) => {
    const table = within(within(canvasElement).getByRole("table", { name: "In production" }));

    await expect(table.getByRole("spinbutton", { name: "Dashboard p99" })).toHaveValue("95.9");
    await expect(table.getByRole("row", { name: /^Rate/ })).toHaveTextContent("0%");
  },
};

/**
 * An observed p50 from 4 requests.
 *
 * Below 5 requests the median has no 90% interval, so no difference holds. The
 * row says so, and the line under the table gives the count.
 */
export const ObservedFromFewRequests: Story = {
  args: {
    ...imported,
    node: {
      ...imported.node,
      observed: { rps: observedRate, latencyP50Ms: 12.5, requestCount: 4 },
    },
  },
};

const boardP50Ms = imported.state?.latencyP50Ms ?? 0;
const toThreeDigits = (value: number): number => Number(value.toPrecision(3));
const medianFrom18Requests = {
  latencyP50Ms: toThreeDigits(boardP50Ms * 1.3),
  latencyP50LowMs: toThreeDigits(boardP50Ms / 2),
  latencyP50HighMs: toThreeDigits(boardP50Ms * 2),
  requestCount: 18,
};

/**
 * An observed p50 from 18 requests, with the board's p50 inside its interval.
 *
 * The trace cannot tell the two medians apart, so the row gives no percentage.
 */
export const ObservedInsideItsInterval: Story = {
  args: {
    ...imported,
    node: { ...imported.node, observed: { rps: observedRate, ...medianFrom18Requests } },
  },
};

/**
 * The board at four times the observed rate.
 *
 * A latency moves with the load, so the two latencies are not comparable. Each
 * row gives the multiple of the rate, and no percentage.
 */
export const ObservedAtAnotherRate: Story = {
  args: {
    ...imported,
    node: {
      ...imported.node,
      observed: { rps: observedRate / 4, latencyP50Ms: 12.5, latencyP99Ms: 95.9 },
    },
  },
};

const PAYMENTS: Design = {
  title: "Card payments",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 8 },
    { id: "provider", componentId: "external-api", replicas: 1, rateLimitRps: 100 },
  ],
  edges: [
    {
      id: "client-api",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: 1,
    },
    {
      id: "api-provider",
      from: { nodeId: "api" },
      to: { nodeId: "provider" },
      mode: "sync",
      fanout: 1,
    },
  ],
  groups: [],
};

const PAYMENTS_SOLVED = solveWithRetryStorm(
  {
    design: PAYMENTS,
    workload: {
      rps: 176,
      requestClasses: [{ id: "pay", label: "Pay", entryNodeId: "client", traffic: { share: 1 } }],
    },
    trafficFactor: 1,
    registryVersion,
  },
  { components },
);

/**
 * A third-party API at the rate limit its provider documents. It takes a limit, and has no Fleet,
 * because somebody else runs its fleet: its count of replicas moves no figure. Its status says what the limit refused, and its
 * shed is only what a fleet dropped, so the refusals are not counted twice.
 */
export const RateLimited: Story = {
  args: {
    node: nodeOrThrow(PAYMENTS, "provider"),
    component: componentOrThrow("external-api"),
    state: PAYMENTS_SOLVED.nodes["provider"],
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("spinbutton", { name: "Rate limit" })).toHaveValue("100");
    await expect(healthCell(canvasElement, /^Rate limited, about 45% refused$/)).toBeVisible();
    // It has no capacity of its own to fill, so the corner says what it is offered.
    await expect(panel.getByText("refuses above 100 rps")).toBeVisible();
    await expect(panel.getByText("Offered")).toBeVisible();
    await expect(panel.queryByText("Utilisation")).toBeNull();
    const { panel: nowPanel } = await openStatusPanel(canvasElement, /^Rate limited/);
    await expect(nowPanel.getByText("Refuses above its rate limit of 100 rps.")).toBeVisible();
    await expect(panel.queryByRole("textbox", { name: "Replicas" })).toBeNull();
    await expect(panel.queryByRole("heading", { name: "Fleet" })).toBeNull();
    await expect(panel.getByRole("heading", { name: "Performance" })).toBeVisible();
    await expect(panel.queryByText(/Saturates at 100%/)).toBeNull();
  },
};

/** The inspector's own scroller, which the header watches. A short one, so the form is longer than it. */
const inScroller = (args: ComponentProps<typeof NodePanel>) => (
  <div data-slot="sidebar-content" className="h-[30rem] overflow-auto">
    <NodePanel {...args} />
  </div>
);

const scrollTheInspector = async (canvasElement: HTMLElement, to: number): Promise<void> => {
  const scroller = canvasElement.querySelector<HTMLElement>("[data-slot=sidebar-content]");
  if (!scroller) throw new Error("the story should mount the scroller");
  scroller.scrollTop = to;
};

/** Far enough that the header has folded all the way. */
const FOLDED_PX = 300;

/** A scroll only starts the change: the header has changed once it stands at the form's height. */
const waitForTheHeader = async (header: HTMLElement, form: "whole" | "compact"): Promise<void> => {
  const formElement = header.querySelector(`[data-header-form=${form}]`);
  await waitFor(() => {
    expect(header).not.toHaveAttribute("data-changing");
    expect(header.getBoundingClientRect().height).toBeCloseTo(
      formElement?.getBoundingClientRect().height ?? NaN,
      0,
    );
  });
};

/** The form of the header that has the pointer and the keys: both are drawn while it folds. */
const inTheLiveForm = (header: HTMLElement) => {
  const form = header.querySelector<HTMLElement>("[data-header-form]:not([inert])");
  if (!form) throw new Error("the header should have one live form");
  return within(form);
};

/**
 * Nothing scrolled, so the header is whole: the name and the kind, then the status with its
 * utilisation in the corner, and the figures that its bar does not state.
 */
export const HeaderAtRest: Story = {
  args: argsFor(NODE.orders, 1),
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const header = () => inTheLiveForm(panel.getByRole("region", { name: "Checkout API, now" }));

    await expect(
      header().getByRole("button", { name: "App server", expanded: false }),
    ).toBeVisible();
    await expect(header().getByRole("button", { name: "Healthy, 10% utilisation" })).toBeVisible();

    // The name of the utilisation stands on the line under the status, beside its way out.
    const centreOf = (element: Element) => {
      const box = element.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    const formula = header().getByRole("button", { name: "Formula for utilisation" });
    const wayOut = header().getByText("no issues");
    await expect(formula).toHaveTextContent("Utilisation");
    await expect(Math.abs(centreOf(formula) - centreOf(wayOut))).toBeLessThanOrEqual(1);
    for (const label of ["p50", "p99", "Errors"]) {
      await expect(header().getByText(label)).toBeVisible();
    }
    await expect(header().queryByText("Offered")).toBeNull();

    // p50, p99 and Errors stand on the columns of the fields under them.
    const leftOf = (element: Element | undefined) => element?.getBoundingClientRect().left ?? NaN;
    const figureLefts = [
      ...canvasElement.querySelectorAll("[data-header-form=whole] [data-slot=status-figure]"),
    ].map(leftOf);
    const replicas = panel.getByRole("textbox", { name: "Replicas" });
    const maxReplicas = panel.getByRole("textbox", { name: "Max replicas" });
    await expect(figureLefts[0]).toBeCloseTo(leftOf(replicas), 0);
    await expect(figureLefts[1]).toBeCloseTo(leftOf(maxReplicas), 0);
    const columnStep = leftOf(maxReplicas) - leftOf(replicas);
    await expect((figureLefts[2] ?? NaN) - (figureLefts[1] ?? NaN)).toBeCloseTo(columnStep, 0);
  },
};

/**
 * Notes with none written are one line: the heading, and an offer to add one. The offer opens the
 * field with the focus in it, and a field left empty folds back.
 */
export const NotesOfferedWhenThereAreNone: Story = {
  args: argsFor(NODE.orders, 1),
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const notes = within(panel.getByRole("region", { name: "Notes" }));
    await expect(notes.queryByRole("textbox")).toBeNull();

    await userEvent.click(notes.getByRole("button", { name: "Add a note" }));
    const field = notes.getByRole("textbox", { name: "Notes" });
    await expect(field).toHaveFocus();
    await expect(notes.queryByRole("button", { name: "Add a note" })).toBeNull();

    await userEvent.tab();
    await expect(notes.queryByRole("textbox")).toBeNull();
    await expect(notes.getByRole("button", { name: "Add a note" })).toBeVisible();
  },
};

/** An autoscaled fleet says how many replicas run now and what they cost, after its fields. */
export const AnAutoscaledFleetSaysWhatItRunsAndCosts: Story = {
  args: argsFor(NODE.orders, 1),
  play: async ({ canvasElement }) => {
    const figures = [...canvasElement.querySelectorAll("[data-slot=fleet-figure]")].map(
      (figure) => figure.textContent,
    );

    await expect(figures).toEqual([expect.stringMatching(/^Running\d+replicas?$/), "Cost4units"]);
  },
};

/** A fixed fleet has no Running: its replicas are the field above. Its cost stays in the Fleet. */
export const AFixedFleetSaysWhatItCosts: Story = {
  args: argsFor(NODE.records, 1),
  play: async ({ canvasElement }) => {
    const figures = [...canvasElement.querySelectorAll("[data-slot=fleet-figure]")].map(
      (figure) => figure.textContent,
    );

    await expect(figures).toEqual([expect.stringMatching(/^Cost(rule of thumb)?[\d.]+units?$/)]);
  },
};

/**
 * The line under the name names the component. A pointer that rests on it opens the component's
 * panel beside the inspector, and the panel stays while the pointer moves into it.
 */
export const ComponentOnHover: Story = {
  args: argsFor(NODE.orders, 1),
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const name = panel.getByRole("button", { name: "App server", expanded: false });

    await userEvent.hover(name);
    const opened = await screen.findByRole("dialog", { name: "App server" });
    await expect(opened).toHaveTextContent("Defaults");

    await userEvent.hover(opened);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await expect(screen.getByRole("dialog", { name: "App server" })).toBeVisible();
  },
};

/**
 * Scrolled past the fold: the name and the status share a line, and p99 and Errors stay. The kind
 * and p50 fold away. Back at the top it is whole again.
 */
export const HeaderCompact: Story = {
  args: argsFor(NODE.orders, 1),
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const header = () => inTheLiveForm(panel.getByRole("region", { name: "Checkout API, now" }));

    await scrollTheInspector(canvasElement, FOLDED_PX);
    await waitForTheHeader(panel.getByRole("region", { name: "Checkout API, now" }), "compact");
    await expect(header().queryByText("p50")).toBeNull();
    await expect(panel.getByRole("heading", { name: "Checkout API" })).toBeVisible();
    const status = header().getByRole("button", { name: "Healthy, 10% utilisation" });
    await expect(status).toHaveTextContent(/^Healthy$/);
    for (const label of ["p99", "Errors"]) {
      await expect(header().getByText(label, { selector: "dt" })).toBeVisible();
    }
    await expect(header().queryByText("Offered")).toBeNull();
    await expect(header().queryByText("App server · Compute")).toBeNull();
    await expect(header().queryByRole("button", { name: /^If it goes down/ })).toBeNull();
    // The bar is the lower edge of the header: thin, and with no words.
    const bar = panel
      .getByRole("region", { name: "Checkout API, now" })
      .querySelector<HTMLElement>("[data-size=edge] [data-slot=load-bar]");
    await expect(bar?.getBoundingClientRect().height).toBe(4);

    await scrollTheInspector(canvasElement, 0);
    await waitForTheHeader(panel.getByRole("region", { name: "Checkout API, now" }), "whole");
    await expect(header().getByText("p50")).toBeVisible();
  },
};

/** A failing node says so in the compact header too: the tile of the status, and the errors. */
export const HeaderCompactFailing: Story = {
  args: argsFor(NODE.history, 8),
  decorators: [canvasHarness({ trafficFactor: 8 })],
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const header = () => inTheLiveForm(panel.getByRole("region", { name: "History cache, now" }));

    await scrollTheInspector(canvasElement, FOLDED_PX);
    await waitForTheHeader(panel.getByRole("region", { name: "History cache, now" }), "compact");
    const status = await header().findByRole(
      "button",
      { name: "Failing, about 2% errors, from Order ledger" },
      AFTER_THE_SOLVE,
    );
    await expect(status).toHaveTextContent(/^Failing$/);
    const line = status.closest("[data-slot=status-line]");
    await expect(line?.querySelector("svg")).toHaveClass("lucide-x");
    await expect(header().getByText("Errors", { selector: "dt" })).toBeVisible();
    const errors = header().getByText("≈2%", { selector: "dd span" });
    await expect(errors.parentElement).toHaveClass("text-status-saturated");
    await expect(header().getByText("about 2%", { selector: "dd span" })).toHaveClass("sr-only");
  },
};

/** The longest status word, at eight times the traffic, fits whole beside p99 and Errors. */
export const HeaderCompactPoolExhausted: Story = {
  args: argsFor(NODE.orders, 8),
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const header = () => inTheLiveForm(panel.getByRole("region", { name: "Checkout API, now" }));

    await scrollTheInspector(canvasElement, FOLDED_PX);
    await waitForTheHeader(panel.getByRole("region", { name: "Checkout API, now" }), "compact");
    const status = header().getByRole("button", { name: /^Thread pool full, / });
    const line = status.closest("[data-slot=status-line]");
    await expect(line?.querySelector("svg")).toHaveClass("lucide-layers");
    await expect(status).toHaveTextContent(/^Thread pool full$/);
    await expect(status.scrollWidth).toBeLessThanOrEqual(status.clientWidth);
    await expect(panel.getByRole("heading", { name: "Checkout API" })).toBeVisible();
  },
};

/** Under reduced motion a scroll changes the header's form at once, with no fade and no move. */
export const HeaderCompactUnderReducedMotion: Story = {
  args: argsFor(NODE.orders, 1),
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const header = () => inTheLiveForm(panel.getByRole("region", { name: "Checkout API, now" }));
    const originalMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      const list = originalMatchMedia(query);
      return query.includes("prefers-reduced-motion")
        ? Object.create(list, { matches: { value: true } })
        : list;
    };
    const region = panel.getByRole("region", { name: "Checkout API, now" });
    const compactHeight =
      region.querySelector("[data-header-form=compact]")?.getBoundingClientRect().height ?? 0;
    // A part of the whole form that fades as it folds.
    const wayOut = region.querySelector<HTMLElement>(
      "[data-header-form=whole] [data-slot=status-way-out]",
    );

    try {
      await scrollTheInspector(canvasElement, 40);
      await waitFor(() => expect(header().queryByText("p50")).toBeNull());
      await expect(region.getBoundingClientRect().height).toBeCloseTo(compactHeight, 0);
      await expect(wayOut?.style.opacity).toBe("0");

      await scrollTheInspector(canvasElement, 0);
      await waitForTheHeader(region, "whole");
      await expect(header().getByText("p50")).toBeVisible();
      await expect(wayOut?.style.opacity).toBe("1");
      await expect(wayOut?.style.transform).toBe("");
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  },
};

/** What an edge button in a formula selected, read from the store the board reads. */
function SelectionProbe() {
  const edges = useInteraction((state) => state.selection.edges);

  return <output aria-label="Selected edges">{[...edges].join(",")}</output>;
}

const withSelectionProbe = (Story: () => ReactNode) => (
  <>
    <Story />
    <SelectionProbe />
  </>
);

const openFormula = async (canvasElement: HTMLElement, subject: string) => {
  const [firstButton] = within(canvasElement).getAllByRole("button", { name: subject });
  if (!firstButton) throw new Error(`the panel should carry a button named ${subject}`);
  await userEvent.click(firstButton);
  return within(await within(document.body).findByRole("dialog", { name: "Formula" }));
};

/**
 * The name of utilisation opens its formula: the figure, the formula in words and with the figures,
 * the rates, the calls that fed it, and a footer for a term that rests on a rule of thumb.
 */
export const FormulaOnUtilisation: Story = {
  args: argsFor(NODE.orders, 1),
  decorators: [withSelectionProbe],
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    await expect(panel.queryByRole("heading", { name: "Why" })).toBeNull();

    const formula = await openFormula(canvasElement, "Formula for utilisation");
    const [words, numbers] = document.querySelectorAll("[data-slot=formula-block] p");

    await expect(words).toHaveTextContent("offered / (replicas × capacity per replica)");
    await expect(numbers).toHaveTextContent(/^1\.2k \/ \(4 × [\d.]+k\) = 10%$/);
    await expect(document.querySelector("[data-slot=panel-card-figure]")).toHaveTextContent("10%");
    await expect(formula.getAllByText("Offered")[0]?.nextSibling).toHaveTextContent("1.2k rps");
    await expect(formula.getByText(/^Capacity per replica is a rule of thumb: /)).toBeVisible();
    await expect(formula.getByRole("heading", { name: "Where it came from" })).toBeVisible();
    // One edge, split by request class on a second line.
    await expect(formula.getAllByRole("button")).toHaveLength(1);
    await expect(formula.getByText("Order history 780 rps · Orders 420 rps")).toBeVisible();
  },
};

/** Pressing the edge in the formula selects it, and the formula closes. */
export const FormulaEdgeButtonSelectsTheEdge: Story = {
  args: argsFor(NODE.orders, 1),
  decorators: [withSelectionProbe],
  render: inScroller,
  play: async ({ canvasElement }) => {
    const formula = await openFormula(canvasElement, "Formula for utilisation");

    await userEvent.click(formula.getByRole("button"));

    await expect(within(canvasElement).getByLabelText("Selected edges")).toHaveTextContent(
      "edge-orders",
    );
    await waitFor(() => expect(within(document.body).queryByRole("dialog")).toBeNull());
  },
};

/**
 * Where the pool binds, the panel of the status has the formula of the rate that its threads can
 * serve. Utilisation keeps its own formula.
 */
export const FormulaOnThePoolRate: Story = {
  args: argsFor(NODE.orders, 8),
  decorators: [withSelectionProbe, canvasHarness({ trafficFactor: 8 })],
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    await expect(panel.getAllByRole("button", { name: "Formula for utilisation" })).toHaveLength(1);

    await userEvent.click(panel.getByRole("button", { name: /^Thread pool full, / }));
    const formula = within(await screen.findByRole("dialog", { name: "Status" }));

    await expect(formula.getByText("What its threads can serve")).toBeVisible();
    const [words, numbers] = document.querySelectorAll("[data-slot=formula-block] p");
    await expect(words).toHaveTextContent(
      "threads / (mean own work + mean call wait + mean pool wait)",
    );
    await expect(numbers).toHaveTextContent(/^640 \/ \(.+\) = 4\.9k rps$/);
    // The pool has no contributors: the node it waits on is named in the panel already.
    await expect(formula.queryByRole("heading", { name: "Where it came from" })).toBeNull();
  },
};

/** A node with nothing to explain: the one mark of a figure is Cost's, and one formula. */
export const NoPoolRateWhileThePoolHolds: Story = {
  args: argsFor(NODE.orders, 1),
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const marks = panel
      .getAllByRole("button", { name: /^Why / })
      .map((mark) => mark.getAttribute("aria-label"));

    await expect(marks).toEqual([expect.stringMatching(/^Why Cost is /)]);
    await expect(panel.getAllByRole("button", { name: "Formula for utilisation" })).toHaveLength(1);
  },
};

/**
 * A small scroll starts the change, and the change runs by itself to the compact form: the header is
 * never left between the two. The content under it moves with its height rather than jumping.
 */
export const HeaderChangesOnAScroll: Story = {
  args: argsFor(NODE.orders, 1),
  render: inScroller,
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const region = panel.getByRole("region", { name: "Checkout API, now" });
    const content = panel.getByRole("heading", { name: "Resilience" });
    const wholeHeight = region.getBoundingClientRect().height;
    const gapAtRest = content.getBoundingClientRect().top - region.getBoundingClientRect().bottom;

    await scrollTheInspector(canvasElement, 20);
    await waitForTheHeader(region, "compact");
    await expect(region).toHaveAttribute("data-compact");
    const fadedParts = [...region.querySelectorAll<HTMLElement>("[data-header-form] *")].filter(
      (part) => {
        const opacity = Number.parseFloat(part.style.opacity);
        return opacity > 0 && opacity < 1;
      },
    );
    await expect(fadedParts).toEqual([]);
    const gapCompact = content.getBoundingClientRect().top - region.getBoundingClientRect().bottom;
    await expect(Math.abs(gapCompact + 20 - gapAtRest)).toBeLessThanOrEqual(1);

    await scrollTheInspector(canvasElement, 0);
    await waitForTheHeader(region, "whole");
    await expect(region.getBoundingClientRect().height).toBeCloseTo(wholeHeight, 0);
    await expect(region).not.toHaveAttribute("data-compact");
  },
};
