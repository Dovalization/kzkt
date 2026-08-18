import { expect, waitFor } from "storybook/test";

import { DesignDiff } from "@/components/canvas/design-diff";

import { canvasHarness, designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What changed between a pinned point in the log and now — in the document AND
 * in what the document does.
 *
 * Both halves matter. A list of edits says a replica count moved; re-solving
 * both points says whether that mattered, which is the question a reader
 * actually has. It is affordable because `solve()` is pure and cached, so the
 * older point can be recomputed rather than stored.
 *
 * It returns `null` with nothing pinned, which is why every story here seeds a
 * `comparisonPosition` — an unpinned diff is not an empty panel, it is no panel.
 */
const meta = {
  title: "Canvas/DesignDiff",
  component: DesignDiff,
  tags: ["autodocs"],
  args: { currentLabel: "now" },
} satisfies Meta<typeof DesignDiff>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * Pinned to the point the document was opened at.
 *
 * Nothing has been edited since, so this is the "nothing to report" branch —
 * worth a story because it is the one a reader hits most and the one where an
 * empty list would be mistaken for a broken panel.
 */
export const NothingChanged: Story = {
  play: async () => {
    // Unpinned, this component renders NOTHING — so a story that only mounts it
    // passes whether or not the pin took. The label is the proof it did.
    await waitFor(() => {
      expect(document.body.textContent).toContain("now");
    });
  },
  decorators: [canvasHarness({ scene: designScene(), comparisonPosition: 0 })],
};

/**
 * The same pin with the traffic turned up.
 *
 * The DOCUMENT is unchanged, so the edit list stays empty while the solved
 * figures move — which is exactly the distinction the panel exists to draw, and
 * the reason the workload is an input to `solve()` rather than part of the
 * design.
 */
export const SameDesignUnderLoad: Story = {
  play: async () => {
    // Unpinned, this component renders NOTHING — so a story that only mounts it
    // passes whether or not the pin took. The label is the proof it did.
    await waitFor(() => {
      expect(document.body.textContent).toContain("now");
    });
  },
  decorators: [canvasHarness({ scene: designScene(), comparisonPosition: 0, trafficFactor: 12 })],
};
