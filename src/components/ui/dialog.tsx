"use client";

import { useState } from "react";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/shared/utils/cn";

import type { ComponentProps, KeyboardEvent, ReactElement, ReactNode } from "react";

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean;
}) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={<Button variant="ghost" className="absolute top-2 right-2" size="icon-sm" />}
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="dialog-header" className={cn("flex flex-col gap-2", className)} {...props} />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>Close</DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-base leading-none font-medium", className)}
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

interface DestructiveDialogProps {
  /**
   * What opens it. `DialogTrigger` RENDERS this element rather than wrapping
   * it, so it has to be a single element — the trigger's behaviour is merged
   * onto whatever control is passed.
   */
  trigger: ReactElement;
  title: string;
  /** What is about to happen, and what cannot be recovered. */
  description: ReactNode;
  /**
   * Require this to be typed out before the action is available.
   *
   * OPTIONAL, and the choice is about reversibility rather than about tone.
   * Most destructive actions want the plain confirmation: a moment to read,
   * and out. Reach for this only when there is nothing to come back to.
   *
   * Pass the thing's own NAME rather than a fixed word. "DELETE" becomes
   * muscle memory, and muscle memory is what this is trying to interrupt;
   * a name cannot be typed without looking at which row you are on, which is
   * exactly the fact a mis-click gets wrong.
   */
  confirmPhrase?: string;
  confirmLabel: string;
  pendingLabel: string;
  isPending?: boolean;
  onConfirm: () => void;
}

/**
 * A confirmation for something that cannot be undone.
 *
 * The delete this was built for removed a design and its whole history on one
 * click of a `ghost` button, with nothing between the pointer and the row.
 *
 * `confirmPhrase` is the stronger form and is deliberately not the default. A
 * confirm button under the pointer is one more click in the same place, which
 * is no defence when the failure mode is acting without reading — but demanding
 * it everywhere trains people to type past it, which is the same failure with
 * more steps. Requiring it is a judgement about what is recoverable.
 *
 * Matching is exact: not trimmed, not case-folded. "Almost typed it" is not
 * evidence that anybody read the row.
 */
function DestructiveDialog({
  trigger,
  title,
  description,
  confirmPhrase,
  confirmLabel,
  pendingLabel,
  isPending = false,
  onConfirm,
}: DestructiveDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState("");

  const isArmed = confirmPhrase === undefined || typed === confirmPhrase;

  // Reopening starts clean, cleared as the dialog closes rather than from an
  // effect watching `isOpen` — a dialog dismissed with the phrase already typed
  // would otherwise reopen armed, which is the state this exists to prevent.
  const setOpen = (open: boolean) => {
    setIsOpen(open);
    if (!open) setTyped("");
  };

  const confirm = () => {
    if (!isArmed || isPending) return;
    onConfirm();
    setOpen(false);
  };

  // Enter submits from the field, so confirming never requires leaving the
  // keyboard — the one place it must NOT fire is while the phrase is short.
  const confirmOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    confirm();
  };

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {confirmPhrase !== undefined && (
          <label className="flex flex-col gap-1.5 py-2">
            <span className="text-sm text-muted-foreground">
              Type <span className="font-mono text-foreground">{confirmPhrase}</span> to confirm
            </span>
            <Input
              autoFocus
              value={typed}
              // Never the phrase itself: a placeholder you can read off the
              // field is one you can copy without reading the row.
              placeholder="Type the name"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
              onKeyDown={confirmOnEnter}
            />
          </label>
        )}

        <DialogFooter showCloseButton>
          <Button variant="destructive" disabled={!isArmed || isPending} onClick={confirm}>
            {isPending ? pendingLabel : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export {
  DestructiveDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
