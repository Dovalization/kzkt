"use client";

import { useState } from "react";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { TriangleAlert, XIcon } from "lucide-react";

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
  overlayClassName,
  children,
  showCloseButton = true,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean;
  /** For a dialog that should not dim or blur what it sits over. */
  overlayClassName?: string | undefined;
}) {
  return (
    <DialogPortal>
      <DialogOverlay className={overlayClassName} />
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
            render={
              <Button variant="ghost" className="absolute top-2.5 right-2.5" size="icon-sm" />
            }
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
  /**
   * The thing itself, set large and centred.
   *
   * A title reading `Delete "X"?` says what will happen; this says WHICH one,
   * and it is the half a mis-click gets wrong. `meta` is for the facts that
   * make the loss concrete — how much of it there is, when it was last
   * touched — rather than for more of the warning.
   */
  subject?: { icon?: ReactNode; name: string; meta?: ReactNode };
  /** One line, in a callout. Omit it for an action that does not warrant one. */
  warning?: string;
  /** What is lost. Spelled out, not summarised — this is the part being read. */
  consequences: ReactNode;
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
  isPending?: boolean | undefined;
  onConfirm: () => void;
}

/**
 * A confirmation for something that cannot be undone.
 *
 * The delete this was built for removed a design and its whole history on one
 * click of a `ghost` button, with nothing between the pointer and the row.
 *
 * The shape is GitHub's repository delete, with its two steps collapsed into
 * one: the subject, the warning and the consequences sit above the field
 * rather than behind an "I have read this" gate. Two steps make the reading
 * auditable, which matters when support has to ask whether somebody saw the
 * warning; nothing here is recoverable by an administrator, so the second
 * click would buy a claim nobody needs and one more thing to click through.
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
  subject,
  warning,
  consequences,
  confirmPhrase,
  confirmLabel,
  pendingLabel,
  isPending = false,
  onConfirm,
}: DestructiveDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState("");

  const isArmed = confirmPhrase === undefined || typed === confirmPhrase;
  // Marked wrong only once there is something to be wrong ABOUT. An empty
  // field the reader has not reached yet has not failed at anything, and
  // colouring it red on open spends the warning colour before it means
  // something.
  const isMistyped = typed !== "" && !isArmed;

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
  // keyboard — and it goes through `confirm`, which refuses a short phrase.
  const confirmOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    confirm();
  };

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />

      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        {subject && (
          <div className="flex flex-col items-center gap-1 border-b border-border pb-4 text-center">
            {subject.icon && <span className="mb-1 text-muted-foreground">{subject.icon}</span>}
            <span className="text-lg leading-tight font-medium break-all text-foreground">
              {subject.name}
            </span>
            {subject.meta && <span className="text-sm text-muted-foreground">{subject.meta}</span>}
          </div>
        )}

        {warning && (
          <p className="flex items-start gap-2.5 rounded-md border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-foreground">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            {warning}
          </p>
        )}

        <DialogDescription className="border-l-2 border-border pl-3 leading-relaxed">
          {consequences}
        </DialogDescription>

        {confirmPhrase !== undefined && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">
              {/* Weight, not mono. The phrase is a NAME somebody wrote, and the
                  standard gives mono to what the SYSTEM produced — a title set
                  in Martian Mono reads as an identifier the app generated
                  rather than as the words on the row above. */}
              To confirm, type <span className="font-medium text-foreground">{confirmPhrase}</span>{" "}
              in the box below
            </span>
            <Input
              autoFocus
              value={typed}
              aria-invalid={isMistyped}
              // Never the phrase itself: a placeholder you can read off the
              // field is one you can copy without reading the row.
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
              onKeyDown={confirmOnEnter}
            />
          </label>
        )}

        <DialogFooter>
          <Button
            variant="destructive"
            disabled={!isArmed}
            isPending={isPending}
            pendingLabel={pendingLabel}
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
          {/* Cancel is a real button rather than only the corner X, which is
              easy to miss and easier to mis-hit. It sits last, which in this
              footer puts it rightmost — where the hand returning from the
              field lands. */}
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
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
