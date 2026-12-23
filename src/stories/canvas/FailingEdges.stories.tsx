import { expect, waitFor } from "storybook/test";

import { Canvas } from "@/components/canvas/canvas";

import { designScene, seededDesign } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Edge } from "kzkt/design/design";

/**
 * The colour of the dashes on an edge: red where calls fail, amber where retries save them.
 *
 * The board is drawn in Pixi, so a play function can only wait for the canvas. The rule itself is
 * asserted in `tests/board/edge-cause.test.ts`, and this is the reference to look at.
 */
const meta = {
  title: "Canvas/FailingEdges",
  component: Canvas,
  decorators: [
    (Story) => (
      <div className="h-[560px] w-[1100px]">
        <Story />
      </div>
    ),
  ],
  args: { account: <span>A</span>, scene: designScene() },
} satisfies Meta<typeof Canvas>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A store of one replica that fails a fifth of its calls. */
const FAILING_LEDGER = seededDesign().nodes.map((node) =>
  node.id === "ledger" ? { ...node, params: { ...node.params, errorRate: 0.2 } } : node,
);

const withRetries = (attempts: number): Edge[] =>
  seededDesign().edges.map((edge) =>
    edge.to.nodeId === "ledger" ? { ...edge, retry: { attempts } } : edge,
  );

const waitForBoard = async (canvasElement: HTMLElement) => {
  await waitFor(() => expect(canvasElement.querySelector("canvas")).not.toBeNull(), {
    timeout: 10_000,
  });
};

/** Each call on the way to the store fails too, and the calls beside it do not. */
export const Failing: Story = {
  args: { scene: designScene({ nodes: FAILING_LEDGER, edges: withRetries(1) }) },
  play: ({ canvasElement }) => waitForBoard(canvasElement),
};

/** Four attempts leave 0.2% of the calls failed, so the dashes are amber. */
export const RetriesSaveTheCalls: Story = {
  args: { scene: designScene({ nodes: FAILING_LEDGER, edges: withRetries(4) }) },
  play: ({ canvasElement }) => waitForBoard(canvasElement),
};
