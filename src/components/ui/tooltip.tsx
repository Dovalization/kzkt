"use client";

import { createContext, useContext } from "react";

import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";

import { cn } from "@/shared/utils/cn";

/** How long the pointer rests before the first tooltip opens. The next one opens at once. */
const OPEN_DELAY_MS = 300;

const IsInProvider = createContext(false);

/**
 * One group, so that the pointer goes from one trigger to the next with no new wait. A provider
 * inside another one adds no group of its own, unless it asks for its own delays.
 */
function TooltipProvider({ delay, children, ...props }: TooltipPrimitive.Provider.Props) {
  const isNested = useContext(IsInProvider);
  const isPlain = delay === undefined && props.closeDelay === undefined;
  if (isNested && isPlain) return children;

  return (
    <IsInProvider value>
      <TooltipPrimitive.Provider
        data-slot="tooltip-provider"
        delay={delay ?? OPEN_DELAY_MS}
        {...props}
      >
        {children}
      </TooltipPrimitive.Provider>
    </IsInProvider>
  );
}

function Tooltip({ ...props }: TooltipPrimitive.Root.Props) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
}

function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

const TAG_CLASS =
  "inline-flex items-center gap-2 px-3 py-1.5 text-xs whitespace-nowrap has-data-[slot=kbd]:pr-1.5 **:data-[slot=kbd]:rounded-sm **:data-[slot=kbd]:bg-accent";

/** 288 px at most, as the other floating things beside a mark. */
const NOTE_CLASS = "flex max-w-72 flex-col gap-1 p-3 text-sm leading-5 text-muted-foreground";

function TooltipContent({
  className,
  side = "top",
  sideOffset = 4,
  align = "center",
  alignOffset = 0,
  anchor,
  variant = "tag",
  collisionAvoidance,
  disableAnchorTracking,
  isPassive = false,
  children,
  ...props
}: TooltipPrimitive.Popup.Props &
  Pick<
    TooltipPrimitive.Positioner.Props,
    | "align"
    | "alignOffset"
    | "anchor"
    | "collisionAvoidance"
    | "disableAnchorTracking"
    | "side"
    | "sideOffset"
  > & {
    /** A tag is the name of a control, on one line. A note is an explanation, and wraps. */
    variant?: "tag" | "note";
    /** Content with nothing to press, which the pointer passes through to what lies under it. */
    isPassive?: boolean | undefined;
  }) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        anchor={anchor}
        collisionAvoidance={collisionAvoidance}
        disableAnchorTracking={disableAnchorTracking}
        side={side}
        sideOffset={sideOffset}
        className={cn("isolate z-50", isPassive && "pointer-events-none")}
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "z-50 w-fit origin-(--transform-origin) rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-border data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            variant === "tag" ? TAG_CLASS : NOTE_CLASS,
            className,
          )}
          {...props}
        >
          {children}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
