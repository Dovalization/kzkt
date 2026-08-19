import { Separator } from "@/components/ui/separator";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The rule between two things, in both orientations.
 *
 * `Vertical` is the one worth having on the page: it needs a parent with a
 * height to stretch against, since the primitive sizes itself with
 * `self-stretch` rather than declaring one. A vertical separator in a container
 * that does not stretch is a rule with no height, which looks like nothing at
 * all rather than like a mistake.
 */
const meta = {
  title: "UI/Separator",
  component: Separator,
  tags: ["autodocs"],
} satisfies Meta<typeof Separator>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Horizontal: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-3">
      <span className="text-sm">Above</span>
      <Separator />
      <span className="text-sm text-muted-foreground">Below</span>
    </div>
  ),
};

export const Vertical: Story = {
  render: () => (
    <div className="flex h-8 items-center gap-3">
      <span className="text-sm">Left</span>
      <Separator orientation="vertical" />
      <span className="text-sm text-muted-foreground">Right</span>
    </div>
  ),
};
