"use client";

import { useRef, useState } from "react";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Lightbulb, Trash, TriangleExclamationPoint, XIcon } from "lucide-react";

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
  isCloseDisabled = false,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean;
  /** While an action runs that the dialog has to stay for. */
  isCloseDisabled?: boolean | undefined;
  /** For a dialog that should not dim or blur what it sits over. */
  overlayClassName?: string | undefined;
}) {
  return (
    <DialogPortal>
      <DialogOverlay className={overlayClassName} />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg bg-popover p-4 text-sm text-popover-foreground ring-1 ring-border duration-100 outline-none sm:max-w-sm has-[>[data-tone=warning]]:ring-warning/45 has-[>[data-tone=destructive]]:ring-destructive/45 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            disabled={isCloseDisabled}
            render={<Button variant="ghost" className="absolute top-1.5 right-2" size="icon-sm" />}
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

/** A dialog about something wrong says so in the colour of its bar and its outline. */
type DialogTone = "neutral" | "warning" | "destructive";

const DIALOG_BAR_TONE: Record<DialogTone, string> = {
  neutral: "bg-muted [&>svg]:text-muted-foreground",
  warning: "bg-warning/12 [&>svg]:text-warning",
  destructive: "bg-destructive/12 [&>svg]:text-destructive",
};

/** The title bar: the icon of what opened the dialog, and the title. */
function DialogHeader({
  icon,
  tone = "neutral",
  className,
  children,
  ...props
}: ComponentProps<"div"> & { icon: ReactNode; tone?: DialogTone }) {
  return (
    <div
      data-slot="dialog-header"
      data-tone={tone}
      className={cn(
        "-mx-4 -mt-4 flex min-h-10 items-center gap-2.5 rounded-t-lg py-2 pr-11 pl-4 [&>svg]:size-4 [&>svg]:shrink-0",
        DIALOG_BAR_TONE[tone],
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </div>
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
      className={cn("flex flex-wrap justify-end gap-2", className)}
      {...props}
    >
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>Close</DialogPrimitive.Close>
      )}
      {children}
    </div>
  );
}

/** The one note of a window, in a strip under its buttons. */
function DialogNote({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-note"
      className={cn(
        "-mx-4 -mb-4 flex items-start gap-2 rounded-b-lg bg-muted px-4 py-2.5 text-xs leading-4 text-muted-foreground",
        className,
      )}
      {...props}
    >
      <Lightbulb aria-hidden className="size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("min-w-0 text-base leading-6 font-semibold wrap-anywhere", className)}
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
  /** The icon of the control that opens it. */
  icon?: ReactNode;
  /**
   * The thing itself, in a row of its own.
   *
   * A title reading `Delete "X"?` says what will happen; this says WHICH one,
   * and it is the half a mis-click gets wrong. `meta` is for the facts that
   * make the loss concrete — how much of it there is, when it was last
   * touched — rather than for more of the warning.
   */
  subject?: { icon?: ReactNode; name: string; meta?: ReactNode };
  /** One line, in a callout. Omit it for an action that does not warrant one. */
  warning?: string;
  /** Why it cannot be done now, in place of the warning. The action is not there meanwhile. */
  blocker?: string | undefined;
  /** False until it is known what is lost. The action is not there before. */
  isReady?: boolean;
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
  onOpenChange?: (isOpen: boolean) => void;
}

function DestructiveDialog({
  trigger,
  title,
  icon = <Trash aria-hidden />,
  subject,
  warning,
  blocker,
  isReady = true,
  consequences,
  confirmPhrase,
  confirmLabel,
  pendingLabel,
  isPending = false,
  onConfirm,
  onOpenChange,
}: DestructiveDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);

  const isConfirmed = confirmPhrase === undefined || typed === confirmPhrase;
  const isArmed = isReady && isConfirmed && blocker === undefined;
  const callout = blocker ?? warning;
  // Marked wrong only once there is something to be wrong ABOUT. An empty
  // field the user has not reached yet has not failed at anything, and
  // colouring it red on open spends the warning colour before it means
  // something.
  const isMistyped = typed !== "" && !isConfirmed;

  // Reopening starts clean, cleared as the dialog closes rather than from an
  // effect watching `isOpen` — a dialog dismissed with the phrase already typed
  // would otherwise reopen armed, which is the state this exists to prevent.
  const setOpen = (open: boolean) => {
    setIsOpen(open);
    if (!open) setTyped("");
    onOpenChange?.(open);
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

      {/* With no name to type, the focus starts on Cancel: the Enter that opened the dialog, pressed
          once more, must not be the one that destroys. */}
      <DialogContent
        className="sm:max-w-lg"
        {...(confirmPhrase === undefined && { initialFocus: cancelRef })}
      >
        <DialogHeader icon={icon}>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        {subject && (
          <div className="flex items-center gap-2 rounded-md bg-background px-3 py-3">
            {subject.icon && (
              <span className="text-muted-foreground [&>svg]:size-4">{subject.icon}</span>
            )}
            <span className="min-w-0 flex-1 text-sm font-semibold break-all text-foreground">
              {subject.name}
            </span>
            {subject.meta && (
              <span className="shrink-0 text-sm text-muted-foreground">{subject.meta}</span>
            )}
          </div>
        )}

        {callout && (
          <p className="flex items-start gap-2.5 rounded-md border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-foreground">
            <TriangleExclamationPoint aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            {callout}
          </p>
        )}

        <DialogDescription className="leading-relaxed">{consequences}</DialogDescription>

        {confirmPhrase !== undefined && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">
              {/* Weight, not mono. The phrase is a NAME somebody wrote, and the
                  standard gives mono to what the SYSTEM produced — a title set
                  in the mono reads as an identifier the app generated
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
          <DialogClose ref={cancelRef} render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button
            variant="destructive"
            disabled={!isArmed}
            isPending={isPending}
            pendingLabel={pendingLabel}
            onClick={confirm}
          >
            {confirmLabel}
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
  DialogNote,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
