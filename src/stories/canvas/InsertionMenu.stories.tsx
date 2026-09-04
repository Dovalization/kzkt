import { expect, fn } from "storybook/test";

import { InsertionMenu } from "@/components/canvas/insertion-menu";
import { components } from "@/components/canvas/registry";

import { boardHost } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What to add, after an edge is dragged onto empty board.
 *
 * Two things make this worth a story. `accepts` RANKS and never forbids — the
 * listed archetypes sort to the top and everything else is one click away,
 * because hard-blocking a connection is a gate and gates contradict the
 * always-simulable principle. And the menu MEASURES itself: it flips above the
 * pointer near the bottom edge and clamps against the right, which is
 * behaviour you can only see by dropping it in the corners.
 *
 * `usedHere` is the third thing, and it outranks both. It is a count of what
 * this browser has actually inserted from a source of this archetype, so a
 * reader who reaches for a queue after every service gets one at the top —
 * ahead of whatever the registry would have suggested. Like `accepts` it only
 * ranks: nothing is hidden and "show all" still reaches every component.
 *
 * The decorator is load-bearing. `.board` is `position: relative` with
 * `overflow: hidden`, so it is both what `absolute` resolves against and what
 * clips this — outside it, `offsetParent` walks to the body and the menu
 * measures the whole page.
 */
const meta = {
  title: "Canvas/InsertionMenu",
  component: InsertionMenu,
  tags: ["autodocs"],
  decorators: [boardHost()],
  args: {
    usedHere: undefined,
    components: [...components.values()],
    onChoose: fn(),
    onDismiss: fn(),
  },
} satisfies Meta<typeof InsertionMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

/** An out-port that ranks datastores and caches — the rest is under "Show all". */
export const Ranked: Story = {
  args: {
    accepts: ["datastore", "cache"],
    at: { x: 60, y: 60 },
  },
};

/** No `accepts` at all, so there is nothing to rank and no footer to offer. */
export const Unranked: Story = {
  args: {
    accepts: undefined,
    at: { x: 60, y: 60 },
  },
};

/**
 * Dropped near the bottom edge, where the menu flips above the pointer.
 *
 * Before this was measured, a drop here put half the list where nothing could
 * reach it — and the list scrolled just far enough to look like it worked.
 */
export const FlipsUpNearTheBottom: Story = {
  args: {
    accepts: ["service"],
    at: { x: 60, y: 520 },
  },
};

/** Dropped near the right edge, where it clamps rather than overflowing. */
export const ClampsAtTheRight: Story = {
  args: {
    accepts: ["queue", "stream"],
    at: { x: 800, y: 200 },
  },
};

/**
 * The same port, from somebody who has done this before.
 *
 * Two components have been chosen from a service in the past and both sort
 * above the ranked archetypes — most-used first, so a habit outranks a
 * preference. `accepts` is still doing its job below them.
 */
export const RankedByWhatYouUse: Story = {
  args: {
    accepts: ["datastore", "cache"],
    usedHere: new Map([
      ["queue.broker", 7],
      ["compute.app_server", 3],
    ]),
    at: { x: 60, y: 60 },
  },
  play: async ({ canvas }) => {
    // The list is buttons, in the order it lists them — the two used ones
    // most-first, then whatever `accepts` ranked, then "Show all".
    const names = canvas.getAllByRole("button").map((item) => item.textContent);

    await expect(names[0]).toContain("Message Queue");
    await expect(names[1]).toContain("App Server");
  },
};
