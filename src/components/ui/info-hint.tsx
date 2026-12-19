"use client";

import { type ReactNode, useRef, useState } from "react";

import { Info } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { splitFirstSentence } from "@/shared/lib/sentences";
import { cn } from "@/shared/utils/cn";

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
  popoverClassName?: string | undefined;
  className?: string | undefined;
  children: ReactNode;
}

/**
 * The ⓘ button and the popover it opens, for every ⓘ in the app.
 *
 * A `Popover`, as `RuleReference` is, because a tooltip opens on neither a tap nor Enter. The
 * button opens it on hover, on keyboard focus and on a press or tap, and a press keeps it open.
 *
 * Focus stays on the button when the popover opens, so Tab walks on from where it was and moving
 * focus away closes it. Focus that arrives by a press does not open it on its own: the press does,
 * and opening it twice would close it. A press ends at its click, which Safari sends without any
 * focus, so the next focus is the keyboard's and opens it.
 */
export function InfoPopover({
  buttonLabel,
  popoverLabel,
  popoverClassName,
  className,
  children,
}: InfoPopoverProps) {
  const [isOpen, setOpen] = useState(false);
  const isPressedByPointer = useRef(false);

  const handlePointerDown = () => {
    isPressedByPointer.current = true;
  };
  const handleFocus = () => {
    if (!isPressedByPointer.current) setOpen(true);
  };
  const handleClick = () => {
    isPressedByPointer.current = false;
  };
  const handleBlur = () => {
    isPressedByPointer.current = false;
    setOpen(false);
  };

  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger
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
            className={cn(
              "focus-ring inline-flex size-4 shrink-0 items-center justify-center rounded-full align-text-bottom text-muted-foreground-subtle transition-colors hover:text-foreground data-[popup-open]:text-foreground",
              className,
            )}
          />
        }
      >
        <Info aria-hidden className="size-3.5" />
      </PopoverTrigger>

      <PopoverContent
        side="top"
        align="start"
        aria-label={popoverLabel}
        initialFocus={false}
        finalFocus={false}
        className={popoverClassName}
      >
        {children}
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
