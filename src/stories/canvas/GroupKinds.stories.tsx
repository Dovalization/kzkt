import { expect, waitFor } from "storybook/test";

import { Board } from "@/components/canvas/board";
import { BottomPanelProvider } from "@/components/canvas/bottom-panel";

import { canvasHarness, designScene, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * Each kind of group panel, side by side, on a neutral fill.
 *
 * A plain group keeps its solid outline. A trust zone is dashed with a shield, an external
 * service is dashed with a globe, a deployment is doubled with a server, and a group with
 * several tags takes the strongest outline and one glyph for each tag. The panels are Pixi, and a
 * play function cannot read them, so the play checks that the board mounts with every group in
 * the document. The look is for the screenshot.
 */
const meta = {
  title: "Canvas/GroupKinds",
  tags: ["autodocs"],
  decorators: [(Story: () => ReactNode) => <BottomPanelProvider>{Story()}</BottomPanelProvider>],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const GROUPS = [
  { id: "plain", label: "Plain", tags: [], childIds: [NODE.client, NODE.edge] },
  { id: "zone", label: "Trust zone", tags: ["trust-zone"], childIds: [NODE.orders, NODE.records] },
  { id: "fleet", label: "Deployment", tags: ["deployment"], childIds: [NODE.history] },
  { id: "outside", label: "External", tags: ["external"], childIds: [NODE.ledger] },
  {
    id: "all",
    label: "Deployment, external and trust zone",
    tags: ["deployment", "external", "trust-zone"],
    childIds: [NODE.notify, NODE.mailer],
  },
];

export const AllKinds: Story = {
  play: async ({ canvasElement }) => {
    // Pixi starts cold in the first story of a file, which takes past one second on a busy machine.
    await waitFor(
      () => {
        expect(canvasElement.querySelector("canvas")).not.toBeNull();
      },
      { timeout: 10_000 },
    );
  },
  decorators: [canvasHarness({ scene: designScene({ groups: GROUPS }) })],
  render: () => (
    <div className="board relative h-[620px] w-[1100px] overflow-hidden rounded-lg border border-border">
      <Board />
    </div>
  ),
};
