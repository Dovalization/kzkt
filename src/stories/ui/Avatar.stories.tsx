import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * A person, at three sizes, and the group that stacks them.
 *
 * Sizing travels by `data-size` on the parent rather than by a prop on each
 * child, so a badge or a count rendered outside an `Avatar`/`AvatarGroup` has
 * no size at all. Every story here keeps them nested for that reason.
 *
 * `AvatarImage` is left out on purpose: it needs a real URL, and the fallback
 * is what the app shows for most people anyway — a room's roster never has
 * everybody's picture.
 */
const meta = {
  title: "UI/Avatar",
  component: Avatar,
  tags: ["autodocs"],
} satisfies Meta<typeof Avatar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Avatar>
      <AvatarFallback>GD</AvatarFallback>
    </Avatar>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Avatar size="sm">
        <AvatarFallback className="text-2xs">GD</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarFallback>GD</AvatarFallback>
      </Avatar>
      <Avatar size="lg">
        <AvatarFallback>GD</AvatarFallback>
      </Avatar>
    </div>
  ),
};

/**
 * The roster's shape: four faces, then a count.
 *
 * `?` is the fallback for somebody whose name a viewer is not allowed to see —
 * presence is redacted below `editor`, so the initial genuinely is unknown
 * rather than missing.
 */
export const Group: Story = {
  render: () => (
    <AvatarGroup>
      <Avatar size="sm">
        <AvatarFallback className="text-2xs">GD</AvatarFallback>
      </Avatar>
      <Avatar size="sm">
        <AvatarFallback className="text-2xs">AL</AvatarFallback>
      </Avatar>
      <Avatar size="sm">
        <AvatarFallback className="text-2xs">KN</AvatarFallback>
      </Avatar>
      <Avatar size="sm">
        <AvatarFallback className="text-2xs">?</AvatarFallback>
      </Avatar>
      <AvatarGroupCount>+2</AvatarGroupCount>
    </AvatarGroup>
  ),
};
