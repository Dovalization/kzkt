import { expect, waitFor } from "storybook/test";

import { Canvas } from "@/components/canvas/canvas";

import { designScene, EDGE, seededDesign } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Edge } from "kzkt/design/design";

/**
 * The words on an edge, beside its line. Placement §12 of `docs/reference/UI.md` is the rule: the line
 * stays visible, a label never sits across another line or a card's text, and a label is never
 * wider than its run and the margin it may spill onto a card. A label that does not fit is an
 * icon on its line.
 *
 * The board is drawn in Pixi, so a play function can only wait for the canvas. The placement
 * itself is asserted in `tests/board/edge-label-placement.test.ts`, and these are the reference to
 * look at.
 */
const meta = {
  title: "Canvas/EdgeLabels",
  component: Canvas,
  decorators: [
    (Story) => (
      <div className="h-[560px] w-[1100px]">
        <Story />
      </div>
    ),
  ],
  args: {
    account: <span>A</span>,
    scene: designScene(),
  },
} satisfies Meta<typeof Canvas>;

export default meta;

type Story = StoryObj<typeof meta>;

const withEdge = (edgeId: string, change: Partial<Edge>) =>
  designScene({
    edges: seededDesign().edges.map((edge) => (edge.id === edgeId ? { ...edge, ...change } : edge)),
  });

/** Pixi starts cold in the first story of a file, which takes past one second on a busy machine. */
const waitForBoard = async (canvasElement: HTMLElement) => {
  await waitFor(() => expect(canvasElement.querySelector("canvas")).not.toBeNull(), {
    timeout: 10_000,
  });
};

/**
 * `fetch line items` on the short edge between the load balancer and Checkout API. It is wider
 * than the edge, so it wraps onto two lines and runs a little onto the frame of each card. The
 * line stays visible beside it.
 */
export const ShortEdge: Story = {
  args: { scene: withEdge(EDGE.edgeToOrders, { label: "fetch line items" }) },
  play: ({ canvasElement }) => waitForBoard(canvasElement),
};

/** A label and a network time on one edge: two plates above the line, one under the other. */
export const StackedPair: Story = {
  args: { scene: withEdge(EDGE.ordersToRecords, { networkMs: 70 }) },
  play: ({ canvasElement }) => waitForBoard(canvasElement),
};

/** A label on a vertical run: right of the line, its near edge a gap from it. */
export const VerticalRun: Story = {
  args: { scene: withEdge(EDGE.ordersToNotify, { label: "queue the receipt for the mailer" }) },
  play: ({ canvasElement }) => waitForBoard(canvasElement),
};

/** `record the sale` runs beside edges that cross its first choice of spot, so it takes the other side. */
export const Crossing: Story = {
  args: { scene: withEdge(EDGE.ordersToLedger, { label: "record the sale" }) },
  play: ({ canvasElement }) => waitForBoard(canvasElement),
};

/**
 * A label that two lines cannot hold on a short edge becomes an icon on the line, clear of the
 * finding disc beside it. `EdgeOverlayPanel`'s `LabelIcon` story has the hover.
 */
export const Icon: Story = {
  args: {
    scene: withEdge(EDGE.ordersToRecords, { label: "fetch every line item for the order" }),
  },
  play: ({ canvasElement }) => waitForBoard(canvasElement),
};
