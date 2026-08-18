import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * A key chip — and half of what it does is only visible somewhere else.
 *
 * Inside a `TooltipContent` the chip inverts (`in-data-[slot=tooltip-content]:`),
 * because a tooltip is drawn on the foreground colour and a chip styled for the
 * page background would disappear into it. A story showing only a bare `Kbd`
 * would miss the case the styling was written for, so both are here.
 */
const meta = {
  title: "UI/Kbd",
  component: Kbd,
  tags: ["autodocs"],
} satisfies Meta<typeof Kbd>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "K" } };

export const Combinations: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <KbdGroup>
        <Kbd>⌘</Kbd>
        <Kbd>K</Kbd>
      </KbdGroup>
      <KbdGroup>
        <Kbd>⌘</Kbd>
        <Kbd>⇧</Kbd>
        <Kbd>Z</Kbd>
      </KbdGroup>
      <KbdGroup>
        <Kbd>Backspace</Kbd>
      </KbdGroup>
    </div>
  ),
};

/** The inverted treatment, which exists only in this position. */
export const InsideATooltip: Story = {
  render: () => (
    <TooltipProvider>
      <Tooltip open>
        <TooltipTrigger render={<span className="text-sm text-muted-foreground" />}>
          Group the selection
        </TooltipTrigger>
        <TooltipContent side="bottom">
          Group <Kbd>⌘</Kbd>
          <Kbd>G</Kbd>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ),
};
