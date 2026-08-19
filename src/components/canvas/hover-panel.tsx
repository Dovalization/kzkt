"use client";

import { Tooltip, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { ringTone } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { ScreenRect } from "@/board/picking";
import type { Tone } from "@/shared/lib/colours";
import type { ComponentProps, ReactNode, RefObject } from "react";

/**
 * The shell every hover panel over the board wears.
 *
 * `CLAUDE.md` names the test one of these has to pass to be HTML over the
 * canvas at all — one element, anchored to a screen point captured on hover,
 * alive only while hovering — and says a third would have to have this shape
 * too. There were four, each with its own copy of the class string, and
 * `legend-popover` had written in a comment that a fourth writing its own
 * "would be the shape drifting apart" while being that fourth. The widths had
 * already diverged.
 *
 * The tone is the point of the edge. A panel is keyed to the mark that raised
 * it — a badge's level, a disc's severity, a track's health — so the ring is
 * `ringTone` rather than the neutral `ring-foreground/10` the frame's own
 * floating surfaces use. The disc and its explanation cannot disagree about
 * what red means.
 */
interface HoverPanelProps extends ComponentProps<typeof TooltipContent> {
  tone: Tone;
  /** `wide` for a panel that stacks rows, `narrow` for one that states a line. */
  width?: "wide" | "narrow" | undefined;
}

interface MarkTooltipProps extends Pick<HoverPanelProps, "tone" | "width" | "side" | "align"> {
  /** The board's host element, which the mark's box is measured relative to. */
  hostRef: RefObject<HTMLElement | null>;
  /** The mark's own box in host coordinates, snapshotted when the hover began. */
  screen: ScreenRect;
  children: ReactNode;
}

export function HoverPanel({ tone, width = "wide", className, ...props }: HoverPanelProps) {
  return (
    <TooltipContent
      className={cn(
        "max-w-none flex-col items-stretch gap-0 bg-popover p-0 text-popover-foreground shadow-md ring-1",
        width === "wide" ? "w-72" : "w-64",
        ringTone({ tone }),
        className,
      )}
      /*
       * NO arrow. The primitive draws one, so it is hidden rather than absent.
       *
       * Four attempts at making it work are worth recording, because each failed
       * for a different reason and the last one nearly worked. A plain
       * `bg-popover` left `fill-foreground` standing and drew a white diamond.
       * Filling it with the mark's colour was visible and wrong — a solid wedge
       * reads as an object stuck to the panel rather than as the panel reaching
       * toward the disc. Bordering all four sides gave an outlined diamond
       * floating over the panel's own top border. Bordering two adjacent sides
       * did give a real speech bubble, and still needed a pixel of nudge because
       * the primitive's offset assumes a borderless popup.
       *
       * It came out because none of that is load-bearing: a panel opens a few
       * units from the mark that raised it, and the mark is the only thing near
       * it. An arrow was disambiguating something that was never ambiguous.
       */
      arrowClassName="hidden"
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
        >
          {children}
        </HoverPanel>
      </Tooltip>
    </TooltipProvider>
  );
}
