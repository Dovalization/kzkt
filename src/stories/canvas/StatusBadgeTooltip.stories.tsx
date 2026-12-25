import { expect, waitFor } from "storybook/test";

import { StatusBadgeTooltip } from "@/components/canvas/status-badge-tooltip";

import { AFTER_THE_SOLVE, BoardHost, canvasHarness, designScene, markAt, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What a badge on a node card means, in words.
 *
 * The badges are packed and coloured by level, so a run of them says how bad
 * without saying what — this is the what. `index` names which badge in the row
 * rather than which fault, because the row is grouped and packed and only a
 * position can identify the third disc along.
 *
 * A healthy node has no badges at all, so the tooltip has nothing to describe
 * until something is actually wrong: every story here runs the design hot
 * enough to earn one.
 */
/*
 * No `component`, deliberately. Declaring it makes `args` required, and the one
 * prop here is a ref that only `render` can create — there is no value a story
 * file could put in `args` that would be the live element.
 */
const meta = {
  title: "Canvas/StatusBadgeTooltip",
  tags: ["autodocs"],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const onBoard = () => (
  <BoardHost>{(hostRef) => <StatusBadgeTooltip hostRef={hostRef} />}</BoardHost>
);

/** The store under enough load to carry marks. */
export const UnderLoad: Story = {
  play: async () => {
    // A panel that renders nothing passes every other check in this file
    // silently, which is the one failure a story cannot show.
    // By `data-slot` rather than a role: Base UI's popup does not set
    // `role="tooltip"`, and this is the attribute `ui/tooltip.tsx` stamps.
    const panel = await waitFor(() => {
      const shown = document.querySelector('[data-slot="tooltip-content"]');
      expect(shown).not.toBeNull();
      return shown as Element;
    }, AFTER_THE_SOLVE);
    // The title bar has square corners, so the panel clips it to its own round ones.
    await expect(getComputedStyle(panel).overflow).toBe("hidden");
  },
  decorators: [
    canvasHarness({
      scene: designScene(),
      trafficFactor: 12,
      hovered: { kind: "badgeGroup", nodeId: NODE.ledger, index: 0, screen: markAt(300, 200, 14) },
    }),
  ],
  render: onBoard,
};

/** The app server, whose marks differ from a datastore's. */
export const AppServer: Story = {
  decorators: [
    canvasHarness({
      scene: designScene(),
      trafficFactor: 12,
      hovered: { kind: "badgeGroup", nodeId: NODE.orders, index: 0, screen: markAt(300, 200, 14) },
    }),
  ],
  render: onBoard,
};

/**
 * Hovering a badge that is not there.
 *
 * At rest the node is healthy and has no badge row, so the index resolves to
 * nothing and the panel renders `null` rather than an empty frame — which is
 * what stops a stale hover surviving a re-solve.
 */
export const NoBadgeThere: Story = {
  play: async () => {
    // Absence is the assertion here — see the note above the story.
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
  },
  decorators: [
    canvasHarness({
      scene: designScene(),
      hovered: { kind: "badgeGroup", nodeId: NODE.records, index: 0, screen: markAt(300, 200, 14) },
    }),
  ],
  render: onBoard,
};
