"use client";

import { useEffect, useState } from "react";

import { Toast as ToastPrimitive } from "@base-ui/react/toast";
import { CircleCheck, Info, OctagonX, TriangleAlert, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Progress, ProgressIndicator, ProgressTrack } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

/**
 * Base UI's own Toast primitive rather than a third-party toast package —
 * every other `ui/` file already builds on `@base-ui/react` (`popover.tsx`,
 * `select.tsx`, …), and it ships its own toast queue, so a separate package
 * would add a dependency for something already in the box.
 *
 * `toast` is Base UI's own "global manager" pattern: created once here and
 * handed to `<Toaster/>`'s `Provider`, it's importable from anywhere —
 * `design-provider.tsx`'s store subscription calls `toast.add(...)` with no
 * hook and no component of its own.
 *
 * Colours, icon system and content structure are ported from shadcn's own
 * `bases/base/ui/toast.tsx` registry source (fetched directly — the docs
 * page doesn't render the full component). The transform/stacking math is
 * NOT: that version anchors a bottom-right pile with a peek-behind effect
 * and per-edge swipe-exit transforms, all of it oriented around toasts
 * entering from below. This app centers a toast over the canvas and wants
 * it fading in from above instead, so the motion is simpler and
 * purpose-built rather than shadcn's multi-toast stacking arithmetic
 * adapted to point the other way.
 */
export const toast = ToastPrimitive.createToastManager();

/**
 * Base UI's own `Provider` default, not overridden — mirrored here only so
 * `ToastProgress`'s bar can't show a different duration than the actual
 * dismiss for a toast added with no explicit `timeout`.
 */
const DEFAULT_TOAST_TIMEOUT_MS = 5000;

function ToastViewport({ className, ...props }: ToastPrimitive.Viewport.Props) {
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      // Centered on the viewport. This used to be offset left by the
      // inspector's width, from when the inspector took a grid column and the
      // canvas really was narrower than the window; the panel overlays the
      // board now, so there is nothing left to centre against but the screen.
      //
      // **Below the chrome, not on top of it.** `top-4` put a toast over the
      // app header — the design's name on the canvas, the page title on
      // `/designs` — so the one thing on screen that says WHERE you are was
      // what the message covered. `z-60` guarantees it wins that overlap, which
      // makes the position the only thing that can prevent it. The canvas is
      // the tallest chrome: a 40px header over a 42px traffic bar, so this
      // clears both and lands on the board, which is the surface an overlay
      // should cover.
      //
      // `z-60` rather than the `z-50` everything else in `ui/` uses, because a
      // toast has to clear an open dialog's backdrop. Matching `z-50` is not
      // enough: `Dialog` portals to the end of `<body>` and this viewport is
      // mounted in the root layout, so at an equal z-index the backdrop is
      // simply later in the DOM and paints over the toast. A confirmation that
      // a dialog's own action succeeded cannot be the thing the dialog dims.
      className={cn(
        "pointer-events-none fixed top-24 left-1/2 z-60 w-full max-w-lg -translate-x-1/2 outline-hidden",
        className,
      )}
      {...props}
    />
  );
}

/**
 * A pile, not a list. Base UI's own recipe, mirrored down instead of up: the
 * docs anchor a bottom-right stack, so their peek is `-20%` and ours is
 * positive — these sit at the top of the screen and the ones behind show
 * below the front one.
 *
 * `absolute` at a shared origin is what makes them overlap at all; a flex
 * column with a gap lays them out in a row of separate cards, which is what
 * this was. `left-0 right-0 mx-auto` centres a `w-fit` card without spending
 * the transform on `translateX`, since the transform is carrying the stack.
 *
 * `--toast-index` is 0 for the frontmost, so the arithmetic reads directly:
 * each one behind sits a little lower, a little smaller, and above nothing —
 * `z-index` counts down so the front card wins.
 */
function Toast({ className, ...props }: ToastPrimitive.Root.Props) {
  return (
    <ToastPrimitive.Root
      data-slot="toast"
      className={cn(
        // No separate `border`: a bare one defaults its color to
        // `currentColor`, which against `text-popover-foreground` in a dark
        // theme reads as a stark white outline. `popover.tsx` already
        // settled this — a ring, not a border, is this app's convention for
        // edge definition on floating dark chrome.
        "pointer-events-auto absolute inset-x-0 mx-auto w-fit max-w-md overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-hidden select-none",
        "z-[calc(50-var(--toast-index))]",
        "translate-y-[calc(var(--toast-index)*0.65rem)] scale-[calc(1-0.04*var(--toast-index))]",
        "transition-[transform,opacity] duration-300 ease-out",
        // Hovering the pile fans it out to the real per-toast offsets the
        // primitive measures, so every card is readable and clickable.
        "data-expanded:translate-y-[var(--toast-offset-y)] data-expanded:scale-100",
        "data-starting-style:-translate-y-2 data-starting-style:opacity-0",
        "data-ending-style:opacity-0",
        className,
      )}
      {...props}
    />
  );
}

/**
 * How long until this toast auto-dismisses, shrinking from full width — the
 * real `Progress` primitive (`components/ui/progress.tsx`), not a hand-rolled
 * bar. Base UI's own docs animate `Progress.Indicator` by giving it a
 * `transition-[width]` class and just changing `value`; there's no built-in
 * "count down to zero over N ms" mode, so this drives that itself: start at
 * 100, flip to 0 one frame after mount so the transition has two distinct
 * values to interpolate between, and set the transition's OWN duration to
 * the toast's `timeout` inline, since a class can't carry a runtime value.
 */
function ToastProgress({ timeout }: { timeout: number }) {
  const [value, setValue] = useState(100);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setValue(0);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);

  if (timeout <= 0) return null;

  return (
    // `aria-hidden`, because this is a countdown to a dismissal rather than
    // progress anybody is waiting on: announced, it is a `progressbar` ticking
    // from 100 to 0 over every toast, and axe correctly asks what it is called.
    // The toast's own title is the announcement.
    <Progress aria-hidden value={value} className="absolute inset-x-0 bottom-0">
      <ProgressTrack className="h-1 rounded-none bg-transparent">
        <ProgressIndicator
          className="transition-[width] ease-linear"
          style={{ transitionDuration: `${String(timeout)}ms` }}
        />
      </ProgressTrack>
    </Progress>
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
        "flex items-center gap-3 p-4 transition-opacity duration-200",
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
      className={cn("text-sm font-medium", className)}
      {...props}
    />
  );
}

function ToastDescription({ className, ...props }: ToastPrimitive.Description.Props) {
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={cn("text-sm text-muted-foreground", className)}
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

function ToastClose({
  className,
  children,
  render = <Button variant="ghost" size="icon-sm" />,
  ...props
}: ToastPrimitive.Close.Props) {
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      aria-label="Close toast"
      render={render}
      className={cn(
        "relative shrink-0 text-muted-foreground after:absolute after:-inset-2 after:content-[''] hover:text-foreground",
        className,
      )}
      {...props}
    >
      {children ?? <X aria-hidden className="size-4" />}
    </ToastPrimitive.Close>
  );
}

const TOAST_ICON: Record<string, ReactNode> = {
  success: <CircleCheck aria-hidden className="size-4" />,
  info: <Info aria-hidden className="size-4" />,
  warning: <TriangleAlert aria-hidden className="size-4" />,
  error: <OctagonX aria-hidden className="size-4 text-destructive" />,
  loading: <Spinner aria-hidden className="size-4" />,
};

function ToastIcon({ type }: { type: string | undefined }) {
  const icon = type ? TOAST_ICON[type] : undefined;
  if (!icon) return null;

  return (
    <span data-slot="toast-icon" className="shrink-0">
      {icon}
    </span>
  );
}

function ToastList() {
  const { toasts } = ToastPrimitive.useToastManager();

  return toasts.map((item) => (
    <Toast key={item.id} toast={item}>
      <ToastContent>
        <ToastIcon type={item.type} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <ToastTitle className={item.type === "error" ? "text-destructive" : undefined} />
          <ToastDescription />
        </div>
        <ToastAction />
        <ToastClose />
      </ToastContent>
      <ToastProgress timeout={item.timeout ?? DEFAULT_TOAST_TIMEOUT_MS} />
    </Toast>
  ));
}

function Toaster({ toastManager = toast, ...props }: Partial<ToastPrimitive.Provider.Props>) {
  return (
    <ToastPrimitive.Provider toastManager={toastManager} {...props}>
      <ToastPrimitive.Portal>
        <ToastViewport>
          <ToastList />
        </ToastViewport>
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  );
}

export { Toaster };
