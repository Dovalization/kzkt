import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The hover panel, including the one form of it this project treats as an
 * architectural exception.
 *
 * `CLAUDE.md` bans HTML anchored over the canvas — an overlay of per-node
 * controls re-renders N React subtrees on every camera change. A tooltip
 * naming a Pixi-drawn mark is allowed because it breaks none of the three
 * things that killed the overlay: one element rather than N, anchored to a
 * SCREEN point captured on hover rather than to a world position, and alive
 * only while hovering — which is never while the camera moves.
 *
 * The mechanism is `Positioner.anchor`, which takes anything with a
 * `getBoundingClientRect`. `VirtualAnchor` below is that: a plain object
 * standing in for a rectangle no DOM node occupies.
 */
const meta = {
  title: "UI/Tooltip",
  component: TooltipContent,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <TooltipProvider>
        <Story />
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof TooltipContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Tooltip>
      <TooltipTrigger render={<Button variant="outline" />}>Hover me</TooltipTrigger>
      <TooltipContent>What this control does</TooltipContent>
    </Tooltip>
  ),
};

/** Held open so every side is visible at once, rather than one hover at a time. */
export const Sides: Story = {
  render: () => (
    <div className="grid grid-cols-2 gap-24 p-24">
      {(["top", "bottom", "left", "right"] as const).map((side) => (
        <Tooltip key={side} open>
          <TooltipTrigger render={<Button variant="outline" />}>{side}</TooltipTrigger>
          <TooltipContent side={side}>Anchored {side}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  ),
};

/**
 * The arrow's fill is baked to `bg-foreground`, so restyling it is not a
 * matter of a colour prop — `arrowClassName="hidden"` is the sanctioned way to
 * drop it when a panel supplies its own shape.
 */
export const WithoutAnArrow: Story = {
  render: () => (
    <Tooltip open>
      <TooltipTrigger render={<Button variant="outline" />}>No arrow</TooltipTrigger>
      <TooltipContent arrowClassName="hidden">Flush against the trigger</TooltipContent>
    </Tooltip>
  ),
};

/** A rectangle with no element in it — what a Pixi-drawn mark hands the positioner. */
function VirtualAnchorStory() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<{ getBoundingClientRect: () => DOMRect }>();

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Measured once, from the host — never held as a projector that would have
    // to re-measure on every pan. That distinction is the whole exception.
    const bounds = host.getBoundingClientRect();
    const rect = new DOMRect(bounds.left + 120, bounds.top + 60, 16, 16);
    setAnchor({ getBoundingClientRect: () => rect });
  }, []);

  return (
    <div
      ref={hostRef}
      className="board relative h-64 w-96 overflow-hidden rounded-lg border border-border"
    >
      <div className="absolute top-[52px] left-[112px] size-8 rounded-full bg-status-saturated" />
      {anchor && (
        <Tooltip open>
          <TooltipContent anchor={anchor} side="top">
            Losing 12% of requests
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

export const VirtualAnchor: Story = {
  render: () => <VirtualAnchorStory />,
};
