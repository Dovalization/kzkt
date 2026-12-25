"use client";

import { type FocusEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react";

import { Info } from "lucide-react";

import { PlainNamesContext } from "@/components/ui/plain-names";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  isAnotherPanelKept,
  KEPT_ATTRIBUTE,
  useOneOpenPanel,
} from "@/components/ui/use-one-open-panel";
import { splitFirstSentence } from "@/shared/lib/sentences";
import { cn } from "@/shared/utils/cn";

import type { PopoverRootChangeEventDetails } from "@base-ui/react/popover";
import type { ComponentProps } from "react";

type PopoverPlace = Pick<
  ComponentProps<typeof PopoverContent>,
  | "anchor"
  | "side"
  | "sideOffset"
  | "align"
  | "alignOffset"
  | "collisionAvoidance"
  | "collisionBoundary"
  | "collisionPadding"
>;

interface OpenWay {
  trigger: Element;
  isOnTheWay: (x: number, y: number) => boolean;
  getPopupRect: () => DOMRect | undefined;
}

interface PointerAt {
  x: number;
  y: number;
  timeMs: number;
}

interface InfoHintProps {
  /** What the full text explains. It names the button: "More about Shards". */
  subject: string;
  text: string;
  className?: string;
}

interface InfoPopoverProps {
  /** Names the button that opens the popover, for example "More about Shards". */
  buttonLabel: string;
  /** Names the popover itself. */
  popoverLabel: string;
  /**
   * The name of the figure, drawn as the trigger with a dotted line under it, in place of the ⓘ.
   * The button's name must contain it, so that a person who says what they see reaches it.
   */
  label?: ReactNode;
  /** A whole row is the trigger, with no dotted line under it: the row draws its own way in. */
  isRowTrigger?: boolean;
  /** Data attributes for the button, by which a test finds one row among several. */
  triggerAttributes?: Record<`data-${string}`, string>;
  popoverClassName?: string | undefined;
  className?: string | undefined;
  /** Where the popover stands, from the button, read as it opens. Above the button when absent. */
  place?: (trigger: Element | null) => PopoverPlace;
  /** A function gets `close`, for content that closes the popover when it is used. */
  children: ReactNode | ((close: () => void) => ReactNode);
}

const ICON_TRIGGER =
  "focus-ring inline-flex size-4 shrink-0 items-center justify-center rounded-full align-text-bottom text-muted-foreground-subtle transition-colors hover:text-foreground data-[popup-open]:text-foreground";

const ROW_TRIGGER = "focus-ring cursor-default text-left";

const NAME_TRIGGER =
  "focus-ring cursor-default text-left transition-colors hover:text-foreground data-[popup-open]:text-foreground";

/** How far outside the box around a button and its panel the pointer may stray on its way. */
const WAY_MARGIN_PX = 8;
const HOVER_OPEN_DELAY_MS = 300;
const HOVER_CLOSE_DELAY_MS = 300;
const ABOVE_THE_BUTTON = { side: "top", align: "start" } as const;
/** A pointer that has not moved for this long rests, and heads nowhere. */
const RESTING_AFTER_MS = 100;

/** What Base UI writes on the invisible stops around a popover that is open. */
const FOCUS_GUARD_ATTRIBUTE = "data-base-ui-focus-guard";

/**
 * The panel that a hover opened, so that a pointer on its way there opens no other, and the last two
 * places of the pointer while it is open.
 */
const pointerWay: { open: OpenWay | null; last: PointerAt | null; previous: PointerAt | null } = {
  open: null,
  last: null,
  previous: null,
};

const recordPointer = (event: PointerEvent): void => {
  pointerWay.previous = pointerWay.last;
  pointerWay.last = { x: event.clientX, y: event.clientY, timeMs: performance.now() };
};

const getDistance = (rect: DOMRect, point: PointerAt): number => {
  const dx = Math.max(rect.left - point.x, 0, point.x - rect.right);
  const dy = Math.max(rect.top - point.y, 0, point.y - rect.bottom);
  return Math.hypot(dx, dy);
};

/** Whether the pointer moves toward the open panel of another button, on its way there. */
const isHeadingToAnotherPanel = (trigger: Element | null): boolean => {
  const { open, last, previous } = pointerWay;
  const popup = open?.getPopupRect();
  const isAnotherPanel = open !== null && open.trigger !== trigger;
  if (!isAnotherPanel || popup === undefined) return false;
  if (last === null || previous === null) return false;
  const isResting = performance.now() - last.timeMs > RESTING_AFTER_MS;
  const isCloser = getDistance(popup, last) < getDistance(popup, previous);
  return !isResting && isCloser && open.isOnTheWay(last.x, last.y);
};

/**
 * The ⓘ button, or a figure's name, and the popover it opens, for every one in the app.
 *
 * A `Popover`, as `RuleReference` is, because a tooltip opens on neither a tap nor Enter. A hover
 * opens it once the pointer rests on the button for 300 ms, and a keyboard focus opens it at once.
 * A press opens it when it is closed, and never closes it or keeps it. It stays while the pointer is
 * on the button, on the popover or on its way between them, at any speed and also when it stops, and
 * 300 ms after the pointer leaves them all. A pointer that moves toward an open popover opens no
 * other on its way. A control focused in the popover keeps it open: then only Escape, a press
 * elsewhere or the focus that leaves closes it. A button inside a popover opens its own, and the
 * first stays.
 *
 * Focus stays on the button when the popover opens, so Tab walks on from where it was. Focus that
 * moves into the popover, or into a dialog opened from it, keeps it open, and focus that leaves them
 * all closes it. Focus that arrives by a press does not open it on its own: the press does. A press
 * ends at its click, which Safari sends without any focus, so the next focus is the keyboard's and
 * opens it.
 */
export function InfoPopover({
  buttonLabel,
  popoverLabel,
  label,
  isRowTrigger = false,
  triggerAttributes,
  popoverClassName,
  className,
  place,
  children,
}: InfoPopoverProps) {
  const isPlain = useContext(PlainNamesContext);
  const [isOpen, setOpen] = useState(false);
  const isPressedByPointer = useRef(false);
  // A control focused in the panel holds it: the pointer that leaves it then does not close it.
  const isHeld = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | undefined>(undefined);
  // A hover close that came while the pointer was still on its way to the panel.
  const [isCloseDeferred, setCloseDeferred] = useState(false);
  const [placement, setPlacement] = useState<PopoverPlace | undefined>(undefined);

  const showPanel = () => {
    setPlacement(place?.(triggerRef.current));
    setOpen(true);
  };

  const setHeld = (isNowHeld: boolean) => {
    isHeld.current = isNowHeld;
    triggerRef.current?.toggleAttribute(KEPT_ATTRIBUTE, isNowHeld);
  };

  useOneOpenPanel({
    isOpen,
    triggerRef,
    popupRef,
    hideForAnother: () => {
      setCloseDeferred(false);
      setOpen(false);
    },
  });

  useEffect(
    () => () => {
      window.clearTimeout(closeTimerRef.current);
    },
    [],
  );

  const isOnTheWay = (x: number, y: number): boolean => {
    const trigger = triggerRef.current?.getBoundingClientRect();
    const popup = popupRef.current?.getBoundingClientRect();
    if (!trigger || !popup) return false;
    const left = Math.min(trigger.left, popup.left) - WAY_MARGIN_PX;
    const right = Math.max(trigger.right, popup.right) + WAY_MARGIN_PX;
    const top = Math.min(trigger.top, popup.top) - WAY_MARGIN_PX;
    const bottom = Math.max(trigger.bottom, popup.bottom) + WAY_MARGIN_PX;
    return x >= left && x <= right && y >= top && y <= bottom;
  };

  // While this panel is open, the pointer on its way here keeps the other buttons from opening.
  useEffect(() => {
    const trigger = triggerRef.current;
    if (!isOpen || !trigger) return undefined;
    const way: OpenWay = {
      trigger,
      isOnTheWay,
      getPopupRect: () => popupRef.current?.getBoundingClientRect(),
    };
    pointerWay.open = way;
    document.addEventListener("pointermove", recordPointer);
    return () => {
      document.removeEventListener("pointermove", recordPointer);
      if (pointerWay.open === way) pointerWay.open = null;
    };
  }, [isOpen]);

  // Base UI gives up on the way to the panel when the pointer is slow or stops for 40 ms. This
  // waits instead, and closes once the pointer leaves the box around the button and the panel.
  useEffect(() => {
    if (!isCloseDeferred) return undefined;
    const hidePanel = () => {
      setCloseDeferred(false);
      if (!isHeld.current) setOpen(false);
    };
    const handleMove = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      const hasArrived =
        popupRef.current?.contains(target) === true ||
        triggerRef.current?.contains(target) === true;
      window.clearTimeout(closeTimerRef.current);
      if (hasArrived) {
        setCloseDeferred(false);
        return;
      }
      if (isOnTheWay(event.clientX, event.clientY)) return;
      closeTimerRef.current = window.setTimeout(hidePanel, HOVER_CLOSE_DELAY_MS);
    };
    document.addEventListener("pointermove", handleMove);
    return () => {
      document.removeEventListener("pointermove", handleMove);
    };
  }, [isCloseDeferred]);

  const keepOpen = () => {
    window.clearTimeout(closeTimerRef.current);
  };
  const handlePointerDown = () => {
    isPressedByPointer.current = true;
  };
  // Base UI keeps a panel that a press reached after a hover, and a press must not keep it. This
  // closes it as a hover would: once the pointer is off the button, the panel and the way between.
  const handlePointerLeave = () => {
    if (isOpen && !isHeld.current) setCloseDeferred(true);
  };
  const handleFocus = () => {
    keepOpen();
    if (isPressedByPointer.current || isOpen) return;
    setHeld(false);
    showPanel();
  };
  const handleClick = () => {
    isPressedByPointer.current = false;
  };
  const keepOnFocus = () => {
    keepOpen();
    setHeld(true);
  };
  const handleOpenChange = (open: boolean, { reason, event }: PopoverRootChangeEventDetails) => {
    setCloseDeferred(false);
    if (open) {
      const isHoverHeld =
        reason === "trigger-hover" &&
        (isAnotherPanelKept(triggerRef.current) || isHeadingToAnotherPanel(triggerRef.current));
      if (isHoverHeld) return;
      setHeld(false);
      showPanel();
      return;
    }
    // A press on the button neither closes the panel nor keeps it.
    if (reason === "trigger-press") return;
    if (reason === "trigger-hover") {
      if (isHeld.current) return;
      const isPointerOnTheWay =
        event instanceof MouseEvent && isOnTheWay(event.clientX, event.clientY);
      if (isPointerOnTheWay) {
        setCloseDeferred(true);
        return;
      }
    }
    setHeld(false);
    setOpen(false);
  };
  const handleBlur = (event: FocusEvent) => {
    isPressedByPointer.current = false;
    const next = event.relatedTarget;
    // The popover hands the focus on through a guard of its own: into the panel, or to what follows
    // the button. To close here would take the guard away with the focus on it, and Tab would start
    // again at the top of the page.
    if (next instanceof Element && next.hasAttribute(FOCUS_GUARD_ATTRIBUTE)) return;

    const isInside =
      next instanceof Node &&
      (popupRef.current?.contains(next) === true || triggerRef.current?.contains(next) === true);
    if (isInside) return;
    // A dialog or a popover that opens from inside this one is a portal: outside its element but
    // inside its React tree, so the focus that lands in it reaches `keepOpen` and cancels the close.
    closeTimerRef.current = window.setTimeout(() => {
      setHeld(false);
      setOpen(false);
    }, 0);
  };
  const handleClose = () => {
    setOpen(false);
  };
  const content = typeof children === "function" ? children(handleClose) : children;
  const triggerClass = isRowTrigger
    ? ROW_TRIGGER
    : label === undefined
      ? ICON_TRIGGER
      : NAME_TRIGGER;

  if (isPlain) return label === undefined ? null : <span className={className}>{label}</span>;

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        ref={triggerRef}
        openOnHover
        delay={HOVER_OPEN_DELAY_MS}
        closeDelay={HOVER_CLOSE_DELAY_MS}
        onPointerDown={handlePointerDown}
        onPointerLeave={handlePointerLeave}
        onClick={handleClick}
        onFocus={handleFocus}
        onBlur={handleBlur}
        render={
          <button
            type="button"
            aria-label={buttonLabel}
            className={cn(triggerClass, className)}
            {...triggerAttributes}
          />
        }
      >
        {label ?? <Info aria-hidden className="size-3.5" />}
      </PopoverTrigger>

      <PopoverContent
        ref={popupRef}
        {...(placement ?? ABOVE_THE_BUTTON)}
        {...(placement === undefined && { anchor: triggerRef })}
        aria-label={popoverLabel}
        initialFocus={false}
        finalFocus={false}
        onFocus={keepOnFocus}
        onBlur={handleBlur}
        onPointerLeave={handlePointerLeave}
        className={popoverClassName}
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The way in to the rest of a long help text, for a text that shows its first sentence.
 *
 * It renders nothing for a text of one sentence, so a caller never tests that first.
 */
export function InfoHint({ subject, text, className }: InfoHintProps) {
  if (splitFirstSentence(text).rest === "") return null;

  return (
    <InfoPopover
      buttonLabel={`More about ${subject}`}
      popoverLabel={subject}
      popoverClassName="w-[min(32ch,90vw)] text-sm leading-snug text-popover-foreground"
      className={className}
    >
      {text}
    </InfoPopover>
  );
}
