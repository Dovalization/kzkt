"use client";

import { Toast as ToastPrimitive } from "@base-ui/react/toast";
import { CircleCheck, Info, OctagonX, TriangleExclamationPoint, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

/**
 * `toast` is Base UI's own "global manager" pattern: created once here and
 * handed to `<Toaster/>`'s `Provider`, it's importable from anywhere —
 * `design-provider.tsx`'s store subscription calls `toast.add(...)` with no
 * hook and no component of its own.
 */
const manager = ToastPrimitive.createToastManager();

type ToastType = "success" | "info" | "warning" | "error" | "loading";

type TypedToastManager = Omit<typeof manager, "add"> & {
  add(options: Parameters<typeof manager.add>[0] & { type: ToastType }): string;
};

/** Each message states its type, which gives it its icon. */
export const toast: TypedToastManager = manager;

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
        "pointer-events-none fixed top-24 left-1/2 z-60 max-md:top-52 w-96 max-w-[calc(100vw-2rem)] -translate-x-1/2 outline-hidden",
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
        "transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none",
        // Hovering the pile fans it out to the real per-toast offsets the
        // primitive measures, so every card is readable and clickable.
        "data-expanded:translate-y-[calc(var(--toast-offset-y)+var(--toast-index)*0.75rem)] data-expanded:scale-100",
        // Bridges the gap between two cards, or the pile would close as the pointer crosses it.
        "data-expanded:before:absolute data-expanded:before:inset-x-0 data-expanded:before:bottom-full data-expanded:before:h-3 data-expanded:before:content-['']",
        "data-starting-style:-translate-y-2 data-starting-style:opacity-0",
        "data-ending-style:pointer-events-none data-ending-style:opacity-0",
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
        "flex min-h-11 items-center gap-3 px-3.5 py-2.5 transition-opacity duration-200",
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
 * Half outside the corner, and drawn only while the pointer or the keyboard is in its toast. It
 * stays for a moment after the pointer leaves, so that a slip off the edge does not lose it. A
 * pointer that cannot hover always has it.
 */
function ToastClose({ className, ...props }: ToastPrimitive.Close.Props) {
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      aria-label="Close toast"
      // Base UI hides it from a screen reader while no pointer is on the pile.
      aria-hidden={false}
      className={cn(
        "absolute -top-2.5 -right-2.5 flex size-5 items-center justify-center rounded-full border border-foreground/28 bg-accent text-muted-foreground outline-none after:absolute after:-inset-1 after:content-['']",
        "hover:border-foreground/55 hover:bg-[color-mix(in_oklab,var(--foreground)_16%,var(--accent))] hover:text-foreground",
        "focus-visible:border-ring focus-visible:text-foreground focus-visible:ring-3 focus-visible:ring-ring active:scale-90",
        "opacity-0 transition-[opacity,scale] delay-300 duration-100 motion-reduce:duration-0",
        "group-hover/toast:opacity-100 group-hover/toast:delay-0",
        "group-focus-visible/toast:opacity-100 group-focus-visible/toast:delay-0",
        "group-has-focus-visible/toast:opacity-100 group-has-focus-visible/toast:delay-0",
        "pointer-coarse:opacity-100",
        className,
      )}
      {...props}
    >
      <X aria-hidden className="size-3" />
    </ToastPrimitive.Close>
  );
}

/** One flat tint for the whole card, and its edge in the same tone. */
const TOAST_TONE: Record<ToastType, string> = {
  success: "bg-muted ring-foreground/18",
  info: "bg-muted ring-foreground/18",
  loading: "bg-muted ring-foreground/18",
  warning: "bg-[color-mix(in_oklab,var(--warning)_10%,var(--popover))] ring-warning/32",
  error: "bg-[color-mix(in_oklab,var(--destructive)_12%,var(--popover))] ring-destructive/40",
};

const TOAST_ICON: Record<ToastType, ReactNode> = {
  success: <CircleCheck aria-hidden className="size-5" />,
  info: <Info aria-hidden className="size-5" />,
  warning: <TriangleExclamationPoint aria-hidden className="size-5 text-warning" />,
  error: <OctagonX aria-hidden className="size-5 text-destructive" />,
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

function ToastList() {
  const { toasts } = ToastPrimitive.useToastManager();

  return toasts.map((item) => (
    <Toast key={item.id} toast={item} className={TOAST_TONE[item.type as ToastType]}>
      <ToastContent>
        <ToastIcon type={item.type} />
        <div className="flex min-w-0 flex-1 flex-col">
          <ToastTitle />
          <ToastDescription />
        </div>
        <ToastAction />
        <ToastClose />
      </ToastContent>
    </Toast>
  ));
}

function Toaster({ toastManager = manager, ...props }: Partial<ToastPrimitive.Provider.Props>) {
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
