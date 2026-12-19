import { expect, screen, waitFor } from "storybook/test";

import { HeadroomPanel, useHeadroom } from "@/components/canvas/headroom";
import { useInteraction } from "@/components/canvas/interaction-provider";

import { canvasHarness, designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * How much more traffic this design has in it, and what runs out first.
 *
 * It lives on the traffic control now, because a breaking point is a position
 * on the slider rather than a number to print beside it — `TRAFFIC_LADDER` tops
 * out at exactly the slider's own maximum. `TrafficControl.stories.tsx` is
 * where that pairing is shown; this is the panel underneath, on its own.
 *
 * Still behind a button, and the reason is not cost — the whole nine-rung
 * ladder is about three milliseconds. It is the pull half of "advisory must not
 * nag": the rules volunteer what they noticed, this answers when asked.
 */
function HeadroomStory() {
  const headroom = useHeadroom();

  // No popover to dismiss in a story, so playing has nothing to get out of the
  // way of.
  return <HeadroomPanel headroom={headroom} sliderStep={0.25} onPlay={() => undefined} />;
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

/** Unasked, which is how it sits until somebody wants the answer. */
export const Unasked: Story = {};

/**
 * Asked. Every figure comes from the same pure `solve()` the board uses, run at
 * each rung — and the nodes that never give way are listed too, which the
 * answer itself omits. A full quiet bar is the background the short bright ones
 * read against, so nothing is buried by saying so.
 */
export const Answered: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /what breaks first/i }));

    // The note under the rows shows its first sentence; the button holds the rest.
    await expect(
      await canvas.findByText(/^Turning up user traffic only\./, undefined, {
        timeout: LADDER_TIMEOUT_MS,
      }),
    ).toBeVisible();
    await expect(canvas.queryByText(/holds still, here and on the slider/)).toBeNull();

    await userEvent.click(
      canvas.getByRole("button", { name: "More about what the traffic figures cover" }),
    );
    await expect(await screen.findByText(/holds still, here and on the slider/)).toBeVisible();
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
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /what breaks first/i }));

    await expect(
      await canvas.findByText(/gives way at 3×\. Recovers from a storm up to 1×\./, undefined, {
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
    await userEvent.click(canvas.getByRole("button", { name: /what breaks first/i }));

    const rows = await waitFor(
      () => {
        const found = canvas.getAllByRole("button", { name: /\d×$/ });
        if (found.length === 0) throw new Error("a node should give way on the starter");
        return found;
      },
      { timeout: LADDER_TIMEOUT_MS },
    );
    const firstRow = rows[0];
    if (!firstRow) throw new Error("a node should give way on the starter");
    const factor = /([\d.]+)×$/.exec(firstRow.textContent)?.[1];

    await userEvent.click(firstRow);
    await expect(canvas.getByLabelText("traffic")).toHaveTextContent(factor ?? "");
  },
};

/**
 * A narrow panel. The label keeps its line, and a detail that does not fit beside it wraps onto a
 * second line, so nothing is cut: "exhausts its thread pool · 83% busy" used to be truncated
 * (fresh-pass finding R8).
 */
export const ALongDetailWraps: Story = {
  decorators: [
    canvasHarness({
      scene: designScene(),
      className: "w-72 border border-border bg-card p-4",
    }),
  ],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /what breaks first/i }));

    const details = await canvas.findAllByText(/\d+% utilisation/, undefined, {
      timeout: LADDER_TIMEOUT_MS,
    });
    await expect(details.length).toBeGreaterThan(1);
    details.forEach((detail) => {
      expect(detail.scrollWidth, `"${detail.textContent}" is cut`).toBeLessThanOrEqual(
        detail.clientWidth,
      );
    });

    const longDetail = await canvas.findByText(
      /starts shedding above \d+% utilisation, at \d+%/,
      undefined,
      { timeout: LADDER_TIMEOUT_MS },
    );
    const label = longDetail.previousElementSibling;
    if (!label) throw new Error("A detail sits beside its label");
    await expect(longDetail).toBeVisible();
    await expect(longDetail.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      label.getBoundingClientRect().bottom - 1,
    );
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

/** A node that saturates names where saturation starts, as a node that sheds names its limit (A79). */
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
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /what breaks first/i }));

    const detail = await canvas.findByText(/saturates from 100% utilisation, at 10\d%/, undefined, {
      timeout: LADDER_TIMEOUT_MS,
    });

    await expect(detail).toBeVisible();
    await expect(canvas.queryByText(/saturates · /)).toBeNull();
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

/**
 * A key-value store with two replicas of 4,000 requests a second each, half of them writes, so it
 * gives way first. Its row says that replicas spread only its reads, and quotes the store's own
 * help for its shards, which is what moves a write break.
 */
export const AWriteBoundStore: Story = {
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
    await userEvent.click(canvas.getByRole("button", { name: /what breaks first/i }));

    const replicasLine = await canvas.findByText(/^spread its reads, not its writes/, undefined, {
      timeout: LADDER_TIMEOUT_MS,
    });
    await expect(replicasLine.closest("li")).toHaveTextContent(
      /^More replicas spread its reads, not its writes: every replica applies every write\.$/,
    );

    // Each lever is an item of its own, and the shards item has a button for the store's help.
    const shardsLine = canvas.getByText(/^spread its writes\./);
    await expect(shardsLine.closest("li")).toHaveTextContent(/^More shards spread its writes\./);
    await expect(shardsLine.closest("li")).not.toBe(replicasLine.closest("li"));
    await userEvent.click(canvas.getByRole("button", { name: "More about Shards" }));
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
 * first, and its row names the limit and how far past it the traffic went, in place of how busy
 * it is: the limit is the provider's, and the provider's machines are not on the board.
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
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /what breaks first/i }));

    const detail = await canvas.findByText(
      /^refuses above its rate limit of 100 rps · \d+% of the limit$/,
      undefined,
      { timeout: LADDER_TIMEOUT_MS },
    );
    await expect(detail).toBeVisible();
    await expect(detail).not.toHaveTextContent(/busy/);
  },
};
