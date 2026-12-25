"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { Toast as ToastPrimitive } from "@base-ui/react/toast";
import { Broom, CircleCheck, Info, TriangleExclamationPoint, X } from "lucide-react";

import { TextWithArrows } from "@/components/ui/arrow-to";
import { Button } from "@/components/ui/button";
import { CutText } from "@/components/ui/cut-text";
import { FailureDetail } from "@/components/ui/failure-detail";
import { FAILURE_DETAIL_EDGE, FAILURE_ICON, FAILURE_TINT } from "@/components/ui/failure-look";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/shared/utils/cn";

import type { AppError } from "@/shared/errors/app-error";
import type { FocusEvent, MouseEvent, ReactNode } from "react";

/** What failed, for the line at the foot of a red card. `showFailure` gives it. */
interface ToastFailure {
  title: string;
  error: AppError;
}

/**
 * `toast` is Base UI's own "global manager" pattern: created once here and
 * handed to `<Toaster/>`'s `Provider`, it's importable from anywhere —
 * `design-provider.tsx`'s store subscription calls `toast.add(...)` with no
 * hook and no component of its own.
 */
const manager = ToastPrimitive.createToastManager<ToastFailure>();

type ToastType = "success" | "info" | "warning" | "error" | "loading";

type ToastOptions = Parameters<typeof manager.add>[0] & { type: ToastType };

type TypedToastManager = Omit<typeof manager, "add"> & {
  add(options: ToastOptions): string;
};

const READ_TIME_MS = 5000;
const ACT_TIME_MS = 10_000;
const UNTIL_CLOSED = 0;

/** After a toast closes, the next one moves under the pointer, and a second press is not for it. */
const SETTLE_TIME_MS = 300;

const findTimeout = ({ type, actionProps }: ToastOptions): number => {
  if (type === "error") return UNTIL_CLOSED;
  return type === "warning" || actionProps ? ACT_TIME_MS : READ_TIME_MS;
};

/**
 * Each message states its type, which gives it its icon, its time on screen and how soon a screen
 * reader says it. A caller can still set the last two.
 */
export const toast: TypedToastManager = {
  ...manager,
  add: (options) =>
    manager.add({
      timeout: findTimeout(options),
      priority: options.type === "error" ? "high" : "low",
      ...options,
    }),
};

const NAME_TAIL_LENGTH = 10;

/**
 * A name on a line of its own, cut in the middle where it does not fit, so that both of its ends
 * still say which it is. A title never holds one, since a name can be any length.
 */
function ToastName({ children }: { children: string }) {
  return (
    <CutText text={children} className="flex min-w-0">
      <span className="sr-only">{children}</span>
      <span aria-hidden className="truncate whitespace-pre">
        {children.slice(0, -NAME_TAIL_LENGTH)}
      </span>
      <span aria-hidden className="whitespace-pre">
        {children.slice(-NAME_TAIL_LENGTH)}
      </span>
    </CutText>
  );
}

/** A name of up to this length reads in a title. A longer one would wrap the title round it. */
const TITLE_NAME_MAX_LENGTH = 20;

interface NamedMessage {
  /** What the title says before the name: "Could not remove". */
  action: string;
  name: string;
  /** What stands for a long name in the title: "the design". */
  thing: string;
  sentence?: string;
}

interface ToastHoldProps {
  above: number;
  /** From the top of the front card to the bottom of the last one. */
  height: number;
  onMove: () => void;
}

/** The title and body of a message about a thing that has a name. */
function toNamedMessage({ action, name, thing, sentence }: NamedMessage) {
  if (name.length <= TITLE_NAME_MAX_LENGTH) {
    return { title: `${action} ${name}`, description: sentence };
  }
  return {
    title: `${action} ${thing}`,
    description: (
      <>
        <ToastName>{name}</ToastName>
        {sentence}
      </>
    ),
  };
}

function ToastViewport({ className, ...props }: ToastPrimitive.Viewport.Props) {
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      // `z-60` rather than the `z-50` everything else in `ui/` uses, because a
      // toast has to clear an open dialog's backdrop. Matching `z-50` is not
      // enough: `Dialog` portals to the end of `<body>` and this viewport is
      // mounted in the root layout, so at an equal z-index the backdrop is
      // simply later in the DOM and paints over the toast.
      className={cn(
        "pointer-events-none fixed top-[calc(6.75rem+var(--traffic-strip-height,0px))] left-1/2 z-60 w-96 max-w-[calc(100vw-2rem)] -translate-x-1/2 outline-hidden max-md:top-[calc(13rem+var(--traffic-strip-height,0px))]",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Base UI's own recipe, mirrored down instead of up: the docs anchor a
 * bottom-right stack, so their peek is `-20%` and ours is positive — these sit
 * at the top of the screen and the ones behind show below the front one.
 *
 * `absolute` at a shared origin is what makes them overlap at all; a flex
 * column with a gap lays them out in a row of separate cards. The transform
 * carries the stack.
 *
 * The close button hangs outside the corner, so a card must not clip.
 */
function Toast({ className, ...props }: ToastPrimitive.Root.Props) {
  return (
    <ToastPrimitive.Root
      data-slot="toast"
      className={cn(
        // A ring and not a border: this app's convention for the edge of floating dark chrome.
        "group/toast pointer-events-auto absolute inset-x-0 rounded-lg text-popover-foreground shadow-lg ring-1 outline-hidden select-none focus-visible:ring-3 focus-visible:ring-ring",
        "z-[calc(50-var(--toast-index))]",
        "h-(--toast-frontmost-height) data-expanded:h-(--toast-height)",
        "translate-y-[calc(var(--toast-index)*0.65rem)] scale-[calc(1-0.04*var(--toast-index))]",
        // Tailwind writes `translate-*` and `scale-*` to the properties of those names, not to
        // `transform`, so the transition has to name them or they jump.
        "transition-[translate,scale,height,opacity] duration-380 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none",
        // Hovering the pile fans it out to the real per-toast offsets the
        // primitive measures, so every card is readable and clickable.
        "data-expanded:translate-y-[calc(var(--toast-offset-y)+var(--toast-index)*0.75rem)] data-expanded:scale-100",
        "data-starting-style:-translate-y-5 data-starting-style:scale-96 data-starting-style:opacity-0",
        "data-ending-style:pointer-events-none data-ending-style:scale-94 data-ending-style:opacity-0 data-ending-style:duration-220",
        // Past the limit a card is inert, so it must not show.
        "data-limited:pointer-events-none data-limited:opacity-0",
        className,
      )}
      {...props}
    />
  );
}

function ToastContent({ className, ...props }: ToastPrimitive.Content.Props) {
  return (
    <ToastPrimitive.Content
      data-slot="toast-content"
      // Collapsed, only the front card's text shows — the ones behind are a
      // few visible millimetres of card edge, and their text peeking out of
      // that sliver reads as a rendering fault rather than as depth.
      className={cn(
        "transition-opacity duration-200",
        "data-behind:opacity-0 data-expanded:opacity-100",
        className,
      )}
      {...props}
    />
  );
}

function ToastTitle({ className, ...props }: ToastPrimitive.Title.Props) {
  return (
    <ToastPrimitive.Title
      data-slot="toast-title"
      className={cn("text-sm font-semibold wrap-anywhere", className)}
      {...props}
    />
  );
}

function ToastDescription({ className, ...props }: ToastPrimitive.Description.Props) {
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={cn("text-sm text-muted-foreground wrap-anywhere", className)}
      {...props}
    />
  );
}

function ToastAction({
  className,
  render = <Button variant="outline" size="sm" />,
  ...props
}: ToastPrimitive.Action.Props) {
  return (
    <ToastPrimitive.Action
      data-slot="toast-action"
      render={render}
      className={cn("shrink-0", className)}
      {...props}
    />
  );
}

/**
 * Half outside the upper left corner, and drawn only while the pointer or the keyboard is in its
 * toast. A pointer that cannot hover always has it.
 */
function ToastClose({ className, ...props }: ToastPrimitive.Close.Props) {
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      aria-label="Close toast"
      // Base UI hides it from a screen reader while no pointer is on the pile.
      aria-hidden={false}
      className={cn(
        "absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full border border-foreground/28 bg-accent text-muted-foreground outline-none after:absolute after:-inset-1 after:content-['']",
        "hover:border-foreground/55 hover:bg-[color-mix(in_oklab,var(--foreground)_16%,var(--accent))] hover:text-foreground",
        "focus-visible:border-ring focus-visible:text-foreground focus-visible:ring-3 focus-visible:ring-ring active:scale-90!",
        // It grows as it fades, both ways.
        "scale-70 opacity-0 transition-[opacity,scale] duration-200 motion-reduce:duration-0",
        "group-hover/toast:scale-100 group-hover/toast:opacity-100",
        "group-focus-visible/toast:scale-100 group-focus-visible/toast:opacity-100",
        "group-has-focus-visible/toast:scale-100 group-has-focus-visible/toast:opacity-100",
        "pointer-coarse:scale-100 pointer-coarse:opacity-100",
        className,
      )}
      {...props}
    >
      <X aria-hidden className="size-3" />
    </ToastPrimitive.Close>
  );
}

/** How long after the toast before it each one closes, when all of them are cleared. */
const CLEAR_STEP_MS = 60;

/**
 * The button that closes every toast, above the upper right corner of the pile. It is a small round
 * broom that opens into its words while the pointer or the keyboard is on it, and it is drawn only
 * while the pile is spread.
 */
function ToastClearAll({ onClear }: { onClear: () => void }) {
  return (
    <button
      type="button"
      data-slot="toast-clear-all"
      aria-label="Clear all"
      onClick={onClear}
      className={cn(
        "group/clear pointer-events-none absolute -top-9 right-0 z-60 flex h-6.5 w-6.5 origin-right items-center justify-center overflow-hidden rounded-full border border-foreground/28 bg-accent text-xs font-medium whitespace-nowrap text-muted-foreground outline-none group-data-expanded/pile:pointer-events-auto",
        "hover:w-19 hover:bg-[color-mix(in_oklab,var(--foreground)_16%,var(--accent))] hover:text-foreground",
        "focus-visible:w-19 focus-visible:border-ring focus-visible:text-foreground focus-visible:ring-3 focus-visible:ring-ring",
        "scale-70 opacity-0 transition-[opacity,scale,width] duration-[200ms,200ms,260ms] ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none",
        "group-data-expanded/pile:scale-100 group-data-expanded/pile:opacity-100",
      )}
    >
      <Broom
        aria-hidden
        className="absolute size-3.5 transition-opacity duration-150 group-hover/clear:opacity-0 group-focus-visible/clear:opacity-0 motion-reduce:transition-none"
      />
      <span
        aria-hidden
        className="absolute opacity-0 transition-opacity duration-150 group-hover/clear:opacity-100 group-focus-visible/clear:opacity-100 motion-reduce:transition-none"
      >
        Clear all
      </span>
    </button>
  );
}

/** The space between two cards of a spread pile, as the cards' own offset writes it. */
const CARD_GAP_PX = 12;
/** How far round the cards the pile still is, and how far above them where "Clear all" sits. */
const HOLD_MARGIN_PX = 14;
const HOLD_ABOVE_WITH_CLEAR_ALL_PX = 38;

/**
 * An area behind a spread pile that is part of the pile, so that the pointer is never over nothing
 * while it is in it: not between two cards, not on the way to "Clear all", and not where a card
 * that closed was. Without it the pile folds as a card leaves, and spreads again as the next one
 * arrives under the pointer.
 */
function ToastHold({ above, height, onMove }: ToastHoldProps) {
  return (
    <div
      aria-hidden
      data-slot="toast-hold"
      onPointerMove={onMove}
      className="pointer-events-none absolute -inset-x-3.5 z-0 group-data-expanded/pile:pointer-events-auto"
      style={{ top: -above, height: above + height + HOLD_MARGIN_PX }}
    />
  );
}

/** One flat tint for the whole card, and its edge in the same tone. */
const TOAST_TONE: Record<ToastType, string> = {
  success: "bg-muted ring-foreground/18",
  info: "bg-muted ring-foreground/18",
  loading: "bg-muted ring-foreground/18",
  warning: "bg-[color-mix(in_oklab,var(--warning)_10%,var(--popover))] ring-warning/32",
  error: FAILURE_TINT,
};

const TOAST_ICON: Record<ToastType, ReactNode> = {
  success: <CircleCheck aria-hidden className="size-5" />,
  info: <Info aria-hidden className="size-5" />,
  warning: <TriangleExclamationPoint aria-hidden className="size-5 text-warning" />,
  error: FAILURE_ICON,
  loading: <Spinner aria-hidden className="size-5" />,
};

function ToastIcon({ type }: { type: string | undefined }) {
  // A type from a manager other than `toast` can be any string.
  const icon = TOAST_ICON[type as ToastType];
  if (!icon) return null;

  return (
    <span data-slot="toast-icon" className="shrink-0">
      {icon}
    </span>
  );
}

/** The text of a message, with each arrow in it as the icon. */
const drawArrows = (text: ReactNode): ReactNode =>
  typeof text === "string" ? <TextWithArrows text={text} /> : text;

/**
 * Base UI says an urgent message through an alert of its own, and hides the card from a screen
 * reader so that the polite pile does not say it too. A hidden card holds buttons nobody can find,
 * so the card stays and is silent instead.
 */
const SAID_BY_ITS_ALERT = { "aria-hidden": false, "aria-live": "off" } as const;

function ToastPile() {
  const { toasts, update, close } = ToastPrimitive.useToastManager<ToastFailure>();
  const closedAtMs = useRef(Number.NEGATIVE_INFINITY);
  const openToasts = toasts.filter((item) => item.transitionStatus !== "ending");
  const shownToasts = openToasts.filter((item) => !item.limited);
  const pileHeight = shownToasts.reduce(
    (total, { height = 0 }) => total + height,
    Math.max(0, shownToasts.length - 1) * CARD_GAP_PX,
  );

  // The area keeps the height that the pile had at a press, so that it is still there when the
  // cards have moved up. It lets go at the next move of the pointer outside them.
  const [keptHeight, setKeptHeight] = useState(0);
  const heldHeight = Math.max(keptHeight, pileHeight);
  const keepHeight = () => {
    setKeptHeight(heldHeight);
  };
  const clearKeptHeight = () => {
    setKeptHeight(0);
  };

  // From the back of the pile to the front, so that the card under the pointer goes last.
  const clearAll = () => {
    [...openToasts].reverse().forEach(({ id }, position) => {
      setTimeout(() => {
        close(id);
      }, position * CLEAR_STEP_MS);
    });
  };

  const closingIds = toasts
    .filter((item) => item.transitionStatus === "ending")
    .map((item) => item.id)
    .join();

  useLayoutEffect(() => {
    if (closingIds !== "") closedAtMs.current = Date.now();
  }, [closingIds]);

  // Base UI goes on with what is left of each time, which can be next to nothing. A new time
  // restarts the timer.
  const restartTimes = () => {
    toasts.forEach(({ id, timeout }) => {
      if (timeout) update(id, { timeout });
    });
  };

  const handlePointerLeave = () => {
    clearKeptHeight();
    restartTimes();
  };

  const restartTimesOnLeave = ({ currentTarget, relatedTarget }: FocusEvent) => {
    if (!currentTarget.contains(relatedTarget)) restartTimes();
  };

  const handleEarlyPress = (event: MouseEvent) => {
    const isPointerPress = event.detail > 0;
    if (!isPointerPress || Date.now() - closedAtMs.current >= SETTLE_TIME_MS) return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <ToastViewport
      className="group/pile"
      onMouseLeave={handlePointerLeave}
      onPointerDownCapture={keepHeight}
      onBlur={restartTimesOnLeave}
      onClickCapture={handleEarlyPress}
    >
      {openToasts.length > 0 && (
        <ToastHold
          above={openToasts.length > 1 ? HOLD_ABOVE_WITH_CLEAR_ALL_PX : HOLD_MARGIN_PX}
          height={heldHeight}
          onMove={clearKeptHeight}
        />
      )}
      {toasts.map((item) => (
        <Toast
          key={item.id}
          toast={item}
          className={TOAST_TONE[item.type as ToastType]}
          {...(item.priority === "high" && SAID_BY_ITS_ALERT)}
        >
          <ToastContent>
            <div className="flex min-h-11 items-center gap-3 px-3.5 py-2.5">
              <ToastIcon type={item.type} />
              <div className="flex min-w-0 flex-1 flex-col">
                <ToastTitle>{drawArrows(item.title)}</ToastTitle>
                <ToastDescription>{drawArrows(item.description)}</ToastDescription>
              </div>
              {/* The step is taken, so the message goes. */}
              <ToastAction
                onClick={() => {
                  close(item.id);
                }}
              />
            </div>
            {item.data && <FailureDetail {...item.data} className={FAILURE_DETAIL_EDGE} />}
            <ToastClose />
          </ToastContent>
        </Toast>
      ))}
      {openToasts.length > 1 && <ToastClearAll onClear={clearAll} />}
    </ToastViewport>
  );
}

function Toaster({ toastManager = manager, ...props }: Partial<ToastPrimitive.Provider.Props>) {
  return (
    <ToastPrimitive.Provider toastManager={toastManager} {...props}>
      <ToastPrimitive.Portal>
        <ToastPile />
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  );
}

export { Toaster, ToastName, toNamedMessage };
