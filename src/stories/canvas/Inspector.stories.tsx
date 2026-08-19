import { Inspector } from "@/components/canvas/inspector";

import { canvasHarness, EDGE, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The panel on the right, and the routing it does.
 *
 * `Inspector` has no props and one job: read the selection and pick a panel.
 * Precedence is edges, then groups, then nodes, then — with nothing selected —
 * the traffic sweep, which is why an empty board still has something useful in
 * the sidebar rather than a "select something" placeholder.
 *
 * These stories are the four branches, one each. The selection is written into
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

/** An app server: params, live readouts, its derivation, and what it takes down. */
export const NodeSelected: Story = {
  decorators: [canvasHarness({ nodeId: NODE.orders, className: PANEL })],
};

/** A datastore under enough load to have something to say. */
export const NodeUnderLoad: Story = {
  decorators: [canvasHarness({ nodeId: NODE.records, trafficFactor: 12, className: PANEL })],
};

/**
 * The edge that carries the corpus's one finding — three attempts, no timeout.
 * Its "not modelled" section is the honest half: a retry's backoff is declared
 * and the solver ignores it.
 */
export const EdgeSelected: Story = {
  decorators: [canvasHarness({ edgeId: EDGE.ordersToRecords, className: PANEL })],
};

/** Nothing selected, so the sweep answers the question a blank panel would not. */
export const NothingSelected: Story = {
  decorators: [canvasHarness({ className: PANEL })],
};
