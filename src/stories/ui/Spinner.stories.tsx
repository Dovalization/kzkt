import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The one spinning mark, and the two places it appears.
 *
 * `InAButton` is the pattern `isPending`/`pendingLabel` render for you — both
 * faces of the button stay in the DOM, so the box is the wider of them and a
 * label swap mid-flight cannot resize it. The pair below is the same button in
 * both states; they are exactly as wide as each other.
 */
const meta = {
  title: "UI/Spinner",
  component: Spinner,
  tags: ["autodocs"],
} satisfies Meta<typeof Spinner>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Spinner className="size-3" />
      <Spinner className="size-4" />
      <Spinner className="size-6" />
    </div>
  ),
};

/** Idle over pending, to show the box does not move between them. */
export const InAButton: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-3">
      <Button pendingLabel="Saving…">Save</Button>
      <Button pendingLabel="Saving…" isPending>
        Save
      </Button>
      <Button variant="outline" pendingLabel="Reverting…">
        Revert
      </Button>
      <Button variant="outline" pendingLabel="Reverting…" isPending>
        Revert
      </Button>
    </div>
  ),
};
