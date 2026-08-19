import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Six variants and eight sizes, which is more size than most apps need and
 * exactly what a dense frame does need — the inspector packs `icon-sm` buttons
 * into rows 20 pixels tall, and the header sets `sm` beside a wordmark.
 */
const meta = {
  title: "UI/Button",
  component: Button,
  tags: ["autodocs"],
  args: {
    children: "Button",
  },
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Variants: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} variant="default" />
      <Button {...args} variant="secondary" />
      <Button {...args} variant="outline" />
      <Button {...args} variant="ghost" />
      <Button {...args} variant="destructive" />
      <Button {...args} variant="link" />
    </div>
  ),
};

export const Sizes: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} variant="outline" size="xs" />
      <Button {...args} variant="outline" size="sm" />
      <Button {...args} variant="outline" size="default" />
      <Button {...args} variant="outline" size="lg" />
    </div>
  ),
};

/** The icon sizes are square — they take a glyph, never a word. */
export const IconSizes: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" size="icon-xs" aria-label="Add">
        <Plus aria-hidden className="size-3" />
      </Button>
      <Button variant="outline" size="icon-sm" aria-label="Add">
        <Plus aria-hidden className="size-4" />
      </Button>
      <Button variant="outline" size="icon" aria-label="Add">
        <Plus aria-hidden className="size-4" />
      </Button>
      <Button variant="outline" size="icon-lg" aria-label="Add">
        <Plus aria-hidden className="size-5" />
      </Button>
    </div>
  ),
};

export const States: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <Button>Enabled</Button>
      <Button disabled>Disabled</Button>
      <Button variant="destructive">
        <Trash2 aria-hidden data-icon="inline-start" />
        With an icon
      </Button>
    </div>
  ),
};

/**
 * `isPending` disables the button and swaps its face for a spinner and
 * `pendingLabel` — the same two props `DestructiveDialog` takes, so an action
 * reads the same whether it is confirmed in a dialog or fired from a button.
 *
 * Each pair is one button in both states, and the two are exactly as wide as
 * each other: both faces stay in the DOM stacked in one grid cell, so a label
 * swap mid-flight cannot resize the box. The hidden one is `aria-hidden`, so
 * the accessible name is only ever the live face.
 */
export const Pending: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-3">
      <Button pendingLabel="Saving…">Save</Button>
      <Button pendingLabel="Saving…" isPending>
        Save
      </Button>
      <Button variant="outline" size="sm" pendingLabel="Loading older…">
        Load older
      </Button>
      <Button variant="outline" size="sm" pendingLabel="Loading older…" isPending>
        Load older
      </Button>
    </div>
  ),
};
