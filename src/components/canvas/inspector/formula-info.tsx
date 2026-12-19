"use client";

import { useRef, useState } from "react";

import { Info } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { Formula } from "./formula";

import type { FocusEvent } from "react";

interface FormulaInfoProps {
  /** What the formula works out. It names the button: "Formula for utilisation". */
  subject: string;
  formula: Omit<Parameters<typeof Formula>[0], "onSelectEdge">;
}

/**
 * The ⓘ beside a figure that has a formula, and the popover that holds it.
 *
 * It opens as `InfoHint` does: on hover, on keyboard focus and on a press or tap, and a press keeps it
 * open. It differs in what it holds, which is buttons: moving focus from the ⓘ into the popover does
 * not close it, and pressing an edge in it selects the edge and closes it. It opens to the left, over
 * the board, clear of the inspector, which is docked on the right.
 */
export function FormulaInfo({ subject, formula }: FormulaInfoProps) {
  const [isOpen, setOpen] = useState(false);
  const isPressedByPointer = useRef(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const handlePointerDown = () => {
    isPressedByPointer.current = true;
  };
  const handleFocus = () => {
    if (!isPressedByPointer.current) setOpen(true);
  };
  const getAnchor = () =>
    triggerRef.current?.closest("[data-slot=sidebar-container]") ?? triggerRef.current;
  const handleClick = () => {
    isPressedByPointer.current = false;
  };
  const handleBlur = (event: FocusEvent) => {
    isPressedByPointer.current = false;
    const next = event.relatedTarget;
    const isInside =
      next instanceof Node &&
      (popupRef.current?.contains(next) === true || triggerRef.current?.contains(next) === true);
    if (!isInside) setOpen(false);
  };

  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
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
            aria-label={subject}
            className="focus-ring inline-flex size-4 shrink-0 items-center justify-center rounded-full align-text-bottom text-muted-foreground-subtle transition-colors hover:text-foreground data-[popup-open]:text-foreground"
          />
        }
      >
        <Info aria-hidden className="size-3.5" />
      </PopoverTrigger>

      <PopoverContent
        ref={popupRef}
        anchor={getAnchor}
        side="left"
        align="start"
        sideOffset={12}
        aria-label="Formula"
        initialFocus={false}
        finalFocus={false}
        onBlur={handleBlur}
        className="w-96 max-w-[90vw] text-sm text-popover-foreground"
      >
        <Formula
          {...formula}
          onSelectEdge={() => {
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
