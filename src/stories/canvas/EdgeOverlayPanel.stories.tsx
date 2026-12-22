import { expect, waitFor } from "storybook/test";

import { EdgeOverlayPanel } from "@/components/canvas/edge-panel-overlay";

import { BoardHost, canvasHarness, designScene, EDGE, markAt, seededDesign } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What a track adds beyond its colour: the rate, and what is happening to it.
 *
 * This is one of the three sanctioned HTML-over-canvas panels, and it qualifies
 * on the same three counts as the others — ONE element rather than one per
 * node, anchored to a screen point captured at hover-enter rather than to a
 * world position, and alive only while hovering, which is never while the
 * camera moves. Anything anchored to a node fails that test; a transient panel
 * at the mark passes it.
 *
 * It returns `null` unless the edge is actually carrying traffic, so a story at
 * zero rps would show nothing — the tooltip is about the flow, and an edge with
 * no flow has none of it to describe.
 */
/*
 * No `component`, deliberately. Declaring it makes `args` required, and the one
 * prop here is a ref that only `render` can create — there is no value a story
 * file could put in `args` that would be the live element.
 */
const meta = {
  title: "Canvas/EdgeOverlayPanel",
  tags: ["autodocs"],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const onBoard = () => <BoardHost>{(hostRef) => <EdgeOverlayPanel hostRef={hostRef} />}</BoardHost>;

/** The fan-out edge at rest. */
export const Healthy: Story = {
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
        kind: "edge",
        edgeId: EDGE.ordersToRecords,
        screen: markAt(320, 190),
        panelSide: "top",
      },
    }),
  ],
  render: onBoard,
};

/** At twelve times the traffic the ledger refuses some writes, and the row of the writes says how many. */
export const Failing: Story = {
  play: async () => {
    await waitFor(
      () => {
        expect(document.querySelector('[data-slot="tooltip-content"]')).toHaveTextContent(
          /Writes6\.7% errors/,
        );
      },
      { timeout: 20_000 },
    );
  },
  decorators: [
    canvasHarness({
      scene: designScene(),
      trafficFactor: 12,
      hovered: {
        kind: "edge",
        edgeId: EDGE.ordersToLedger,
        screen: markAt(320, 190),
        panelSide: "top",
      },
    }),
  ],
  render: onBoard,
};

/**
 * The icon of a label that did not fit beside its edge. The panel says the whole label.
 *
 * The scene gives the short edge a label that two lines cannot hold, so the board draws an icon
 * for it. The hover is seeded, because a story has no pointer.
 */
export const LabelIcon: Story = {
  play: async () => {
    await waitFor(() => {
      expect(document.querySelector('[data-slot="tooltip-content"]')).toHaveTextContent(
        "fetch every line item for the order",
      );
    });
  },
  decorators: [
    canvasHarness({
      scene: designScene({
        edges: seededDesign().edges.map((edge) =>
          edge.id === EDGE.ordersToRecords
            ? { ...edge, label: "fetch every line item for the order" }
            : edge,
        ),
      }),
      hovered: {
        kind: "edgeBadge",
        edgeId: EDGE.ordersToRecords,
        badge: "label",
        screen: markAt(320, 190),
        panelSide: "top",
      },
    }),
  ],
  render: onBoard,
};

/** Nothing hovered, which is the state it spends most of its life in. */
export const NotHovering: Story = {
  play: async () => {
    // Absence is the assertion here — see the note above the story.
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
  },
  decorators: [canvasHarness({ scene: designScene() })],
  render: onBoard,
};
