import { Badge } from "@/components/ui/badge";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The pill, at `text-xs` rather than the `text-base` base-nova ships.
 *
 * That override is the reason this has a story at all: three of five call sites
 * were patching the size back by hand and the two that were not — the
 * inspector's group tag chips — rendered visibly larger than the header's badge
 * beside them. When most call sites override a default, the default is the bug.
 */
const meta = {
  title: "UI/Badge",
  component: Badge,
  tags: ["autodocs"],
  args: { children: "Badge" },
} satisfies Meta<typeof Badge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Variants: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <Badge {...args} variant="default" />
      <Badge {...args} variant="secondary" />
      <Badge {...args} variant="outline" />
      <Badge {...args} variant="ghost" />
      <Badge {...args} variant="destructive" />
      <Badge {...args} variant="link" />
    </div>
  ),
};

/**
 * Hover styling on most variants is written `[a]:hover:*`, so it only exists
 * when the badge renders as an anchor. `render` is how that happens — the
 * component is built on `useRender`, not on `asChild`.
 */
export const AsALink: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <Badge {...args} variant="secondary" render={<a href="#story" />} />
      <Badge {...args} variant="outline" render={<a href="#story" />} />
    </div>
  ),
};

/** How the app actually uses it: a count, a tag chip, and a state nobody can act on. */
export const InContext: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <Badge variant="destructive">3 findings</Badge>
      <Badge variant="outline" className="rounded-full font-mono">
        deployment
      </Badge>
      <Badge variant="secondary">View only</Badge>
    </div>
  ),
};
