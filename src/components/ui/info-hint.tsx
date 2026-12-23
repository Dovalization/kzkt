"use client";

import { type FocusEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { Info } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { splitFirstSentence } from "@/shared/lib/sentences";
import { cn } from "@/shared/utils/cn";

import type { PopoverRootChangeEventDetails } from "@base-ui/react/popover";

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
  popoverClassName?: string | undefined;
  className?: string | undefined;
  /** The side of the button, or of `anchorSelector`'s element, that the popover opens on. */
  side?: "top" | "left";
  sideOffset?: number;
  /**
   * Opens beside the button's closest ancestor that matches this, level with the button, so that a
   * pointer goes straight across to it.
   */
  anchorSelector?: string;
  /** Beside `anchorSelector`'s element, a tall panel opens level with the top of the button. */
  align?: "start" | "center";
  /** A function gets `close`, for content that closes the popover when it is used. */
  children: ReactNode | ((close: () => void) => ReactNode);
}

const ICON_TRIGGER =
  "focus-ring inline-flex size-4 shrink-0 items-center justify-center rounded-full align-text-bottom text-muted-foreground-subtle transition-colors hover:text-foreground data-[popup-open]:text-foreground";

const NAME_TRIGGER =
  "focus-ring cursor-default text-left underline decoration-muted-foreground-subtle decoration-dotted underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground data-[popup-open]:text-foreground data-[popup-open]:decoration-foreground";

/** What a popover that opens tells the others, with its button, so that one a hover opened closes. */
const POPOVER_OPENED_EVENT = "info-popover-opened";

/** Marks the button of a popover that a press or a focus in it keeps open. */
const KEPT_ATTRIBUTE = "data-kept";

/** How far outside the box around a button and its panel the pointer may stray on its way. */
const WAY_MARGIN_PX = 8;

/** What Base UI writes on the invisible stops around a popover that is open. */
const FOCUS_GUARD_ATTRIBUTE = "data-base-ui-focus-guard";

/**
 * The ⓘ button, or a figure's dotted name, and the popover it opens, for every one in the app.
 *
 * A `Popover`, as `RuleReference` is, because a tooltip opens on neither a tap nor Enter. The
 * button opens it on hover, on keyboard focus and on a press or tap. A press on the button, or a
 * press or a focus in the popover, keeps it open: then the pointer that leaves does not close it,
 * and only Escape, a press elsewhere or a second press on the button does. A pointer on its way from
 * the button to the popover keeps it open at any speed, also when it stops. While one is kept, a
 * hover opens no other, and a press or a keyboard focus on another button opens that one and closes
 * the first. A button inside a popover opens its own on hover, and the first stays.
 *
 * Focus stays on the button when the popover opens, so Tab walks on from where it was. Focus that
 * moves into the popover, or into a dialog opened from it, keeps it open, and focus that leaves them
 * all closes it. Focus that arrives by a press does not open it on its own: the press does,
 * and opening it twice would close it. A press ends at its click, which Safari sends without any
 * focus, so the next focus is the keyboard's and opens it.
 */
export function InfoPopover({
  buttonLabel,
  popoverLabel,
  label,
  popoverClassName,
  className,
  side = "top",
  sideOffset,
  anchorSelector,
  align = anchorSelector === undefined ? "start" : "center",
  children,
}: InfoPopoverProps) {
  const [isOpen, setOpen] = useState(false);
  const isPressedByPointer = useRef(false);
  // A press on the button, or a press or a focus in the panel, holds the panel: the pointer that
  // leaves it, or a press on the button that a focus or a hover opened it for, then does not close it.
  const isHeld = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | undefined>(undefined);
  // A hover close that came while the pointer was still on its way to the panel.
  const [isCloseDeferred, setCloseDeferred] = useState(false);

  const setHeld = (isNowHeld: boolean) => {
    isHeld.current = isNowHeld;
    triggerRef.current?.toggleAttribute(KEPT_ATTRIBUTE, isNowHeld);
  };

  // Base UI keeps a panel that a hover opened while the pointer stays level with it, also when the
  // pointer rests on another mark and that one opens. While one is kept, a hover opens no other.
  // So another popover that opens came by a hover past an open one, or by a press or a focus, and
  // this one closes then.
  useEffect(() => {
    if (!isOpen) return undefined;
    const trigger = triggerRef.current;
    const handleAnotherOpened = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail === trigger) return;
      const isOpenedFromThisPanel =
        event.detail instanceof Node && popupRef.current?.contains(event.detail) === true;
      if (isOpenedFromThisPanel) return;
      setCloseDeferred(false);
      setOpen(false);
    };
    document.addEventListener(POPOVER_OPENED_EVENT, handleAnotherOpened);
    document.dispatchEvent(new CustomEvent(POPOVER_OPENED_EVENT, { detail: trigger }));
    return () => {
      document.removeEventListener(POPOVER_OPENED_EVENT, handleAnotherOpened);
      trigger?.removeAttribute(KEPT_ATTRIBUTE);
    };
  }, [isOpen]);

  const isAnotherKept = (): boolean => {
    const kept = document.querySelector(`[${KEPT_ATTRIBUTE}]`);
    const isInAPanel = triggerRef.current?.closest("[data-slot=popover-content]") != null;
    return kept !== null && kept !== triggerRef.current && !isInAPanel;
  };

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
      if (hasArrived) {
        setCloseDeferred(false);
        return;
      }
      if (isOnTheWay(event.clientX, event.clientY)) return;
      hidePanel();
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
  const handleFocus = () => {
    keepOpen();
    if (isPressedByPointer.current || isOpen) return;
    setHeld(false);
    setOpen(true);
  };
  const handleClick = () => {
    isPressedByPointer.current = false;
  };
  const markHeld = () => {
    setHeld(true);
  };
  const markHeldOnFocus = () => {
    keepOpen();
    markHeld();
  };
  const handleOpenChange = (open: boolean, { reason, event }: PopoverRootChangeEventDetails) => {
    setCloseDeferred(false);
    if (open) {
      if (reason === "trigger-hover" && isAnotherKept()) return;
      setHeld(reason === "trigger-press");
      setOpen(true);
      return;
    }
    const isPressToHold = reason === "trigger-press" && !isHeld.current;
    if (isPressToHold) {
      markHeld();
      return;
    }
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
      setOpen(false);
    }, 0);
  };
  const handleClose = () => {
    setOpen(false);
  };
  const besideTheButton = {
    getBoundingClientRect: (): DOMRect => {
      const trigger = triggerRef.current;
      const container = anchorSelector === undefined ? null : trigger?.closest(anchorSelector);
      const button = trigger?.getBoundingClientRect();
      if (!button) return new DOMRect();
      if (!container) return button;
      const { left, width } = container.getBoundingClientRect();
      return new DOMRect(left, button.top, width, button.height);
    },
    // The scrolling parents of this element move the panel with the button.
    get contextElement() {
      return triggerRef.current ?? undefined;
    },
  };
  const content = typeof children === "function" ? children(handleClose) : children;

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        ref={triggerRef}
        openOnHover
        delay={300}
        closeDelay={100}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
        onFocus={handleFocus}
        onBlur={handleBlur}
        render={
          <button
            type="button"
            aria-label={buttonLabel}
            className={cn(label === undefined ? ICON_TRIGGER : NAME_TRIGGER, className)}
          />
        }
      >
        {label ?? <Info aria-hidden className="size-3.5" />}
      </PopoverTrigger>

      <PopoverContent
        ref={popupRef}
        anchor={anchorSelector === undefined ? triggerRef : besideTheButton}
        side={side}
        align={align}
        sideOffset={sideOffset}
        aria-label={popoverLabel}
        initialFocus={false}
        finalFocus={false}
        onFocus={markHeldOnFocus}
        onBlur={handleBlur}
        onPointerDown={markHeld}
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

interface HelpTextProps {
  /** What the full text explains, for the button that opens it. */
  subject: string;
  text: string;
  className?: string;
}

/** The first sentence of a help text, with the button that opens the rest after it. */
export function HelpText({ subject, text, className }: HelpTextProps) {
  const { first } = splitFirstSentence(text);

  return (
    <p className={className}>
      {first} <InfoHint subject={subject} text={text} />
    </p>
  );
}
