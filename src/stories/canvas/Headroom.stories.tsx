import { TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";
import { expect, screen, waitFor } from "storybook/test";

import { HeadroomPanel } from "@/components/canvas/headroom";
import { HeadroomPins } from "@/components/canvas/headroom-pins";
import { useHeadroom } from "@/components/canvas/headroom-provider";
import { useInteraction, useInteractionStore } from "@/components/canvas/interaction-provider";
import { TrafficRange } from "@/components/canvas/traffic-range";

import { canvasHarness, designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * How much more traffic this design has in it, and what runs out first.
 *
 * It lives on the traffic control now, because a breaking point is a position
 * on the slider rather than a number to print beside it — `TRAFFIC_LADDER` tops
 * out at exactly the slider's own maximum. `TrafficStrip.stories.tsx` is
 * where that pairing is shown; this is the panel underneath, on its own.
 *
 * Always on (ADR-052): the ladder runs for the design on screen, with no ask, and
 * runs again when what it solves changes.
 */
function HeadroomStory() {
  const headroom = useHeadroom();

  // No popover to dismiss in a story, so playing has nothing to get out of the
  // way of.
  return <HeadroomPanel headroom={headroom} />;
}

const LADDER_TIMEOUT_MS = 15_000;

const meta = {
  title: "Canvas/Headroom",
  component: HeadroomStory,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({
      scene: designScene(),
      className: "w-96 border border-border bg-card p-4",
    }),
  ],
} satisfies Meta<typeof HeadroomStory>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * Answered, with no ask. Every figure comes from the same pure `solve()` the board uses, run at
 * each rung — and the nodes that never give way are listed too, which the
 * answer itself omits. They stand in one line until it is opened.
 */
export const Answered: Story = {
  play: async ({ canvas, userEvent }) => {
    const others = await canvas.findByRole(
      "button",
      { name: /no limit up to/ },
      { timeout: LADDER_TIMEOUT_MS },
    );
    await expect(canvas.queryByText("16×+")).toBeNull();

    await userEvent.click(others);
    await expect(others).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getAllByText("16×+").length).toBeGreaterThan(0);
  },
};

/**
 * A retry loop that holds a storm. Three attempts of 40 ms into an SQL Store:
 * calm, the store holds to 2.75×. After a stall, each call uses its three
 * attempts, and from 1.25× the store stays above its rate when the stall ends.
 */
export const RecoversFromAStorm: Story = {
  decorators: [
    canvasHarness({
      scene: designScene({
        title: "Retries into one store",
        nodes: [
          { id: "client", componentId: "client", replicas: 1 },
          { id: "api", componentId: "app-server", replicas: 4 },
          { id: "db", componentId: "sql-store", replicas: 2 },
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
            id: "api-db",
            from: { nodeId: "api" },
            to: { nodeId: "db" },
            mode: "sync",
            fanout: 1,
            timeoutMs: 40,
            retry: { attempts: 3 },
          },
        ],
        groups: [],
      }),
      className: "w-96 border border-border bg-card p-4",
    }),
  ],
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(/Recovers from a storm up to 1×\./, undefined, {
        timeout: LADDER_TIMEOUT_MS,
      }),
    ).toBeVisible();
  },
};

function TrafficReading() {
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  return <output aria-label="traffic">{trafficFactor}</output>;
}

/** A row that gives way takes the traffic slider to its multiplier, so the board shows it (A78). */
export const ARowMovesTheSlider: Story = {
  render: () => (
    <>
      <HeadroomStory />
      <TrafficReading />
    </>
  ),
  play: async ({ canvas, userEvent }) => {
    const rows = await waitFor(
      () => {
        const found = canvas.getAllByRole("button", { name: /\d×$/ });
        if (found.length === 0) throw new Error("a node should reach a limit on the starter");
        return found;
      },
      { timeout: LADDER_TIMEOUT_MS },
    );
    const firstRow = rows[0];
    if (!firstRow) throw new Error("a node should reach a limit on the starter");
    const factor = /([\d.]+)×$/.exec(firstRow.getAttribute("aria-label") ?? "")?.[1];

    await userEvent.click(firstRow);
    await expect(canvas.getByLabelText("traffic")).toHaveTextContent(factor ?? "");
  },
};

/** A narrow panel. What gives way and how far keep their words: nothing is cut (R8). */
export const ANarrowPanelCutsNothing: Story = {
  decorators: [
    canvasHarness({
      scene: designScene(),
      className: "w-72 border border-border bg-card p-4",
    }),
  ],
  play: async ({ canvas }) => {
    const reached = await canvas.findAllByText(/^at \d+% utilisation$/, undefined, {
      timeout: LADDER_TIMEOUT_MS,
    });
    const words = [
      ...reached,
      ...canvas.getAllByText(/^(Capacity reached|Thread pool full|Rate limit reached)$/),
    ];

    await expect(reached.length).toBeGreaterThan(1);
    words.forEach((element) => {
      expect(element.scrollWidth, `"${element.textContent}" is cut`).toBeLessThanOrEqual(
        element.clientWidth,
      );
    });
  },
};

const SATURATING_QUEUE_DESIGN: Design = {
  title: "Orders into a small queue",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 8 },
    { id: "orders", componentId: "queue", replicas: 1, params: { replicaCapacityRps: 2300 } },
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
      id: "api-orders",
      from: { nodeId: "api" },
      to: { nodeId: "orders" },
      mode: "async",
      fanout: 1,
    },
  ],
  groups: [],
};

const SATURATING_QUEUE_WORKLOAD: WorkloadInput = {
  rps: 1000,
  requestClasses: [
    { id: "all", label: "All", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
  ],
};

/** A node that saturates says that its capacity gives way, and how busy it is there. */
export const SaturationNamesItsLimit: Story = {
  decorators: [
    canvasHarness({
      scene: {
        name: "design",
        design: {
          id: "story-saturating-queue",
          design: SATURATING_QUEUE_DESIGN,
          workload: SATURATING_QUEUE_WORKLOAD,
        },
      },
      className: "w-96 border border-border bg-card p-4",
    }),
  ],
  play: async ({ canvas }) => {
    const reached = await canvas.findByText(/^at 10\d% utilisation$/, undefined, {
      timeout: LADDER_TIMEOUT_MS,
    });

    await expect(reached.previousElementSibling).toHaveTextContent("Capacity reached");
  },
};

const WRITE_BOUND_DESIGN: Design = {
  title: "Sessions in one store",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 8 },
    {
      id: "sessions",
      componentId: "keyvalue-store",
      replicas: 2,
      params: { replicaCapacityRps: 4000 },
    },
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
      id: "api-sessions",
      from: { nodeId: "api" },
      to: { nodeId: "sessions" },
      mode: "sync",
      fanout: 1,
    },
  ],
  groups: [],
};

const WRITE_BOUND_WORKLOAD: WorkloadInput = {
  rps: 2000,
  requestClasses: [
    { id: "reads", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 0.5 } },
    {
      id: "writes",
      label: "Writes",
      entryNodeId: "client",
      kind: "write",
      traffic: { share: 0.5 },
    },
  ],
};

/** The pins of the same ladder, on a track of their own. */
function PinsStory() {
  const { points } = useHeadroom();
  const interaction = useInteractionStore();
  const trafficFactor = useInteraction((state) => state.trafficFactor);

  return (
    <div className="mt-24 w-full">
      <TrafficRange
        label="Traffic multiplier"
        value={trafficFactor}
        max={16}
        step={TRAFFIC_STEP}
        onChange={(factor) => {
          interaction.getState().setTrafficFactor(factor);
        }}
      >
        <HeadroomPins
          points={points ?? []}
          isAnswered={points !== undefined}
          recoversUpTo={undefined}
          band={undefined}
          max={16}
        />
      </TrafficRange>
    </div>
  );
}

/**
 * A key-value store with two replicas of 4,000 requests a second each, half of them writes, so it
 * gives way first. The panel of its pin says that replicas spread only its reads, and quotes the
 * store's own help for its shards, which is what moves a write break.
 */
export const AWriteBoundStore: Story = {
  render: () => <PinsStory />,
  decorators: [
    canvasHarness({
      scene: {
        name: "design",
        design: {
          id: "story-write-bound",
          design: WRITE_BOUND_DESIGN,
          workload: WRITE_BOUND_WORKLOAD,
        },
      },
      className: "w-96 border border-border bg-card p-4",
    }),
  ],
  play: async ({ canvas, userEvent }) => {
    const [pin] = await canvas.findAllByRole(
      "button",
      { name: /, where / },
      { timeout: LADDER_TIMEOUT_MS },
    );
    if (!pin) throw new Error("the store should reach a limit");
    await userEvent.click(pin);
    const replicasLine = await screen.findByText(/^spread its reads, not its writes/);
    await expect(replicasLine.closest("li")).toHaveTextContent(
      /^More replicas spread its reads, not its writes: every replica applies every write\.$/,
    );

    // Each lever is an item of its own, and the shards item has a button for the store's help.
    const shardsLine = screen.getByText(/^spread its writes\./);
    await expect(shardsLine.closest("li")).toHaveTextContent(/^More shards spread its writes\./);
    await expect(shardsLine.closest("li")).not.toBe(replicasLine.closest("li"));
    await userEvent.click(screen.getByRole("button", { name: "More about Shards" }));
    await expect(await screen.findByText(/asserts a single writer/)).toBeVisible();
  },
};

const RATE_LIMITED_DESIGN: Design = {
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

/**
 * A third-party API that states a rate limit of 100 requests a second, offered 50. It gives way
 * first, and its row reads the traffic against that limit, in place of how busy it is: the limit
 * is the provider's, and the provider's machines are not on the board.
 */
export const ARateLimitedProvider: Story = {
  decorators: [
    canvasHarness({
      scene: {
        name: "design",
        design: {
          id: "story-rate-limited",
          design: RATE_LIMITED_DESIGN,
          workload: {
            rps: 50,
            requestClasses: [
              { id: "pay", label: "Pay", entryNodeId: "client", traffic: { share: 1 } },
            ],
          },
        },
      },
      className: "w-96 border border-border bg-card p-4",
    }),
  ],
  play: async ({ canvas }) => {
    const reached = await canvas.findByText(/^at \d+% of the limit$/, undefined, {
      timeout: LADDER_TIMEOUT_MS,
    });
    await expect(reached.previousElementSibling).toHaveTextContent("Rate limit reached");
  },
};
