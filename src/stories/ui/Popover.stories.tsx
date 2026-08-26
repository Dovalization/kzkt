import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The non-modal panel, which is this app's convention for anything the frame
 * hangs off a button — traffic, findings, share, the legend.
 *
 * Fixed at `w-72`. A panel that needs more than that passes a `className`, as
 * the traffic control does, rather than the primitive growing a size axis.
 */
const meta = {
  title: "UI/Popover",
  component: PopoverContent,
  tags: ["autodocs"],
} satisfies Meta<typeof PopoverContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Popover defaultOpen>
      <PopoverTrigger render={<Button variant="outline" />}>Traffic</PopoverTrigger>
      <PopoverContent>
        <PopoverHeader>
          <PopoverTitle>WorkloadInput</PopoverTitle>
          <PopoverDescription>
            Pinned by the scenario — the mix is fixed, the multiplier is not.
          </PopoverDescription>
        </PopoverHeader>
      </PopoverContent>
    </Popover>
  ),
};

export const Sides: Story = {
  render: () => (
    <div className="grid grid-cols-2 gap-40 p-32">
      {(["top", "bottom", "left", "right"] as const).map((side) => (
        <Popover key={side} defaultOpen>
          <PopoverTrigger render={<Button variant="outline" />}>{side}</PopoverTrigger>
          <PopoverContent side={side}>
            <PopoverHeader>
              <PopoverTitle>Anchored {side}</PopoverTitle>
            </PopoverHeader>
          </PopoverContent>
        </Popover>
      ))}
    </div>
  ),
};
