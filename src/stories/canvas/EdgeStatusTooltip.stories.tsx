import { expect, waitFor } from "storybook/test";

import { EdgeStatusTooltip } from "@/components/canvas/edge-status-tooltip";

import { BoardHost, canvasHarness, designScene, EDGE, markAt, seededDesign } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What a disc on an edge means — its worst finding, or its mode.
 *
 * `mark` names WHICH disc (`finding` or `async`) rather than indexing a row,
 * because the two sit at fixed points on the curve and each means one thing. A node's badge
 * row is packed and needs an index; an edge's two discs do not.
 *
 * See `EdgeHoverTooltip` for why a panel over the canvas is allowed at all.
 */
const meta = {
  title: "Canvas/EdgeStatusTooltip",
  tags: ["autodocs"],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const onBoard = () => <BoardHost>{(hostRef) => <EdgeStatusTooltip hostRef={hostRef} />}</BoardHost>;

/**
 * The finding disc, on the edge the corpus actually raises one for — three
 * attempts with no timeout.
 */
export const Finding: Story = {
  play: async () => {
    // A panel that renders nothing passes every other check in this file
    // silently, which is the one failure a story cannot show.
    // By `data-slot` rather than a role: Base UI's popup does not set
    // `role="tooltip"`, and this is the attribute `ui/tooltip.tsx` stamps.
    await waitFor(() => {
      expect(document.querySelector('[data-slot="tooltip-content"]')).not.toBeNull();
    });
  },
  decorators: [
    canvasHarness({
      scene: designScene(),
      hovered: {
        kind: "edgeBadge",
        id: EDGE.ordersToRecords,
        mark: "finding",
        screen: markAt(340, 200, 14),
      },
    }),
  ],
  render: onBoard,
};

/**
 * The async disc, which only exists on an ASYNC edge — and no shipped scenario
 * has one, so this is the one story here whose design is modified rather than
 * seeded. The change is a single field on a real edge, not an invented graph.
 */
export const AsyncMode: Story = {
  decorators: [
    canvasHarness({
      scene: designScene({
        edges: seededDesign().edges.map((edge) =>
          edge.id === EDGE.ordersToRecords ? { ...edge, mode: "async" as const } : edge,
        ),
      }),
      hovered: {
        kind: "edgeBadge",
        id: EDGE.ordersToRecords,
        mark: "async",
        screen: markAt(340, 200, 14),
      },
    }),
  ],
  render: onBoard,
};

/**
 * The same disc on a SYNC edge, which is not drawn — sync is the default, and a
 * mark for the default would end up on every edge in the design.
 */
export const SyncHasNoAsyncDisc: Story = {
  play: async () => {
    // Absence is the assertion here — see the note above the story.
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
  },
  decorators: [
    canvasHarness({
      scene: designScene(),
      hovered: {
        kind: "edgeBadge",
        id: EDGE.ordersToRecords,
        mark: "async",
        screen: markAt(340, 200, 14),
      },
    }),
  ],
  render: onBoard,
};
