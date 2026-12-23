import { Inspector } from "@/components/canvas/inspector";

import { canvasHarness, EDGE, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The panel on the right, and the routing it does.
 *
 * `Inspector` has no props and one job: read the selection and pick a panel.
 * Precedence is edges, then groups, then nodes. With nothing selected it
 * renders nothing, and the sidebar around it stays closed.
 *
 * These stories are the branches, one each. The selection is written into
 * the interaction store by the harness because it is not a prop anywhere: the
 * board sets it from a pointer event and the inspector reads it, and a story
 * has no pointer.
 *
 * Node properties live here rather than in a modal, deliberately — and nodes
 * AND edges both get one, which is the half most tools skip.
 */
const meta = {
  title: "Canvas/Inspector",
  component: Inspector,
  tags: ["autodocs"],
} satisfies Meta<typeof Inspector>;

export default meta;

type Story = StoryObj<typeof meta>;

const PANEL = "w-(--inspector-width) border border-border bg-card";

/** An app server: params, live readings, its derivation, and what it takes down. */
export const NodeSelected: Story = {
  decorators: [canvasHarness({ nodeId: NODE.orders, className: PANEL })],
};

/*
 * One for each other kind of node of the starter, because each kind has settings of its own and axe
 * reads the story that it is given.
 */

export const ClientSelected: Story = {
  decorators: [canvasHarness({ nodeId: NODE.client, className: PANEL })],
};

export const LoadBalancerSelected: Story = {
  decorators: [canvasHarness({ nodeId: NODE.edge, className: PANEL })],
};

export const CacheSelected: Story = {
  decorators: [canvasHarness({ nodeId: NODE.history, className: PANEL })],
};

export const SqlStoreSelected: Story = {
  decorators: [canvasHarness({ nodeId: NODE.ledger, className: PANEL })],
};

export const QueueSelected: Story = {
  decorators: [canvasHarness({ nodeId: NODE.notify, className: PANEL })],
};

export const WorkerSelected: Story = {
  decorators: [canvasHarness({ nodeId: NODE.mailer, className: PANEL })],
};

/** A datastore under enough load to have something to say. */
export const NodeUnderLoad: Story = {
  decorators: [canvasHarness({ nodeId: NODE.records, trafficFactor: 12, className: PANEL })],
};

/** A call that nobody waits for, which has no wait and no timeout to show. */
export const AsynchronousEdgeSelected: Story = {
  decorators: [canvasHarness({ edgeId: EDGE.ordersToNotify, className: PANEL })],
};

/**
 * The edge that carries the corpus's one finding — three attempts, no timeout.
 * The note under Attempts is the honest half: a retry's backoff is declared
 * and the solver ignores it.
 */
export const EdgeSelected: Story = {
  decorators: [canvasHarness({ edgeId: EDGE.ordersToRecords, className: PANEL })],
};
