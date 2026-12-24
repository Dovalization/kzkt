"use client";

import { Popover, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { WINDOW_RING_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { ScreenRect } from "@/board/picking";
import type { Tone } from "@/shared/lib/colours";
import type { ComponentProps, ReactNode, RefObject } from "react";

/**
 * The shell every hover panel over the board wears. `CLAUDE.md` names the test that one of these has to
 * pass to be HTML over the canvas.
 *
 * The tone is the point of the edge. A panel is keyed to the mark that raised it, so the ring is
 * `WINDOW_RING_TONE` rather than the neutral `ring-foreground/10`. The disc and its explanation cannot
 * disagree about what red means.
 */
interface HoverPanelProps extends ComponentProps<typeof TooltipContent> {
  tone: Tone;
  /** `wide` for a panel that stacks rows, `narrow` for one that states a line, `chip` for a tag. */
  width?: "wide" | "narrow" | "chip" | undefined;
}

interface MarkTooltipProps extends Pick<
  HoverPanelProps,
  "tone" | "width" | "side" | "align" | "isPassive"
> {
  /** The board's host element, which the mark's box is measured relative to. */
  hostRef: RefObject<HTMLElement | null>;
  /** The mark's own box in host coordinates, snapshotted when the hover began. */
  screen: ScreenRect;
  /** A panel that a press or a key keeps open. Absent while the pointer only rests on the mark. */
  kept?: KeptPanel | undefined;
  children: ReactNode;
}

export interface KeptPanel {
  /** What a screen reader calls the panel. */
  name: string;
  /** A panel that a key opened takes the focus, so that the key can reach what is in it. */
  isFromKeyboard: boolean;
  onDismiss: () => void;
}

/** The shell of a panel, hovered or kept. It clips a title bar to its round corners. */
const PANEL_SHELL =
  "flex max-w-none flex-col items-stretch gap-0 overflow-hidden bg-popover p-0 text-sm text-popover-foreground whitespace-normal shadow-md ring-1";

const HOVER_PANEL_WIDTH = {
  wide: "w-72",
  narrow: "w-64",
  chip: "w-fit px-1.5 py-0.5 font-mono text-xs whitespace-nowrap",
} as const;

export function HoverPanel({ tone, width = "wide", className, ...props }: HoverPanelProps) {
  return (
    <TooltipContent
      className={cn(PANEL_SHELL, HOVER_PANEL_WIDTH[width], WINDOW_RING_TONE[tone], className)}
      {...props}
    />
  );
}

/**
 * A `HoverPanel` positioned on a mark the canvas drew.
 *
 * There is no DOM element to attach to, so the anchor is VIRTUAL:
 * `Positioner.anchor` takes anything with a `getBoundingClientRect`, which is
 * how a Pixi-drawn disc gets a DOM-positioned popup. The rect is built from
 * `screen`, measured in `board/interaction/hover-target.ts` when the hover
 * began — never from a projector held here, because a component holding one
 * re-renders on every pan, which is the cost that killed the HTML overlay.
 *
 * Built inline rather than memoised: this re-renders only when the hovered mark
 * changes, which is exactly when the positioner SHOULD measure again.
 */
export function MarkTooltip({
  hostRef,
  screen,
  tone,
  width,
  side,
  align,
  kept,
  isPassive = false,
  children,
}: MarkTooltipProps) {
  const anchor = {
    getBoundingClientRect: () => {
      const bounds = hostRef.current?.getBoundingClientRect();

      return new DOMRect(
        (bounds?.left ?? 0) + screen.minX,
        (bounds?.top ?? 0) + screen.minY,
        screen.maxX - screen.minX,
        screen.maxY - screen.minY,
      );
    },
  };

  if (kept) {
    const shell = cn(PANEL_SHELL, HOVER_PANEL_WIDTH[width ?? "wide"], WINDOW_RING_TONE[tone]);
    // A press on the board is the board's to read: it keeps another mark's panel or closes this one.
    const handleOpenChange = (open: boolean, details: { reason: string; event: Event }) => {
      const { target } = details.event;
      const isOnBoard = target instanceof Node && hostRef.current?.contains(target) === true;
      const isDismissal =
        details.reason === "escape-key" || (details.reason === "outside-press" && !isOnBoard);
      if (!open && isDismissal) kept.onDismiss();
    };

    return (
      <Popover open onOpenChange={handleOpenChange}>
        <PopoverContent
          anchor={anchor}
          side={side}
          sideOffset={6}
          align={align}
          className={shell}
          initialFocus={kept.isFromKeyboard}
          aria-label={kept.name}
        >
          {children}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <TooltipProvider>
      <Tooltip open>
        <HoverPanel
          anchor={anchor}
          disableAnchorTracking
          side={side}
          sideOffset={6}
          align={align}
          tone={tone}
          width={width}
          isPassive={isPassive}
        >
          {children}
        </HoverPanel>
      </Tooltip>
    </TooltipProvider>
  );
}
