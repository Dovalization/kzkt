"use client";

import { useContext, useId, useLayoutEffect, useRef } from "react";

import { Pencil } from "lucide-react";

import { cn } from "@/shared/utils/cn";

import { LiveHeaderFormContext } from "./inspector-header";

import type { KeyboardEvent, ReactNode } from "react";

/** Whether a text is being edited in place, what has been typed, and the steps of an edit. */
export interface InPlaceEditing {
  isEditing: boolean;
  draft: string;
  start: () => void;
  handleChange: (text: string) => void;
  /** Keeps the draft. A blur calls it too, so it must do nothing when no edit is open. */
  commit: () => void;
  cancel: () => void;
  handleFocus?: () => void;
}

interface EditInPlaceProps {
  editing: InPlaceEditing;
  /** The input's name, as "Name". */
  inputLabel: string;
  /** What the button at rest does, for a screen reader. */
  hint: string;
  placeholder: string;
  /** The text's size and weight, the same at rest and in the edit. */
  className?: string;
  /** More attributes for the input, as a mark that the board placed the focus. */
  inputAttributes?: Record<string, string>;
  /** The text at rest. */
  children: ReactNode;
}

/**
 * A text that is edited where it shows. At rest it is a button with a pencil on hover and on
 * focus. A click or Enter starts the edit at the same size. Enter or a blur keeps the text, and
 * Escape drops the edit. After Enter or Escape the focus is on the button again, so Tab goes on
 * from the text.
 */
export function EditInPlace({
  editing,
  inputLabel,
  hint,
  placeholder,
  className,
  inputAttributes = {},
  children,
}: EditInPlaceProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isReturningFocusRef = useRef(false);
  const hintId = useId();
  const isInLiveForm = useContext(LiveHeaderFormContext);
  const isFieldShown = editing.isEditing && isInLiveForm;

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (isFieldShown && input) {
      // The field is in the header, which is always in view. A scroll would change its form.
      input.focus({ preventScroll: true });
      input.select();
      return;
    }
    if (!isReturningFocusRef.current) return;
    isReturningFocusRef.current = false;
    buttonRef.current?.focus({ preventScroll: true });
  }, [isFieldShown]);

  const handleKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      isReturningFocusRef.current = true;
      editing.commit();
      return;
    }
    if (event.key !== "Escape") return;
    isReturningFocusRef.current = true;
    editing.cancel();
  };

  if (isFieldShown) {
    return (
      <input
        ref={inputRef}
        aria-label={inputLabel}
        value={editing.draft}
        placeholder={placeholder}
        onChange={(event) => {
          editing.handleChange(event.target.value);
        }}
        onKeyDown={handleKey}
        onFocus={editing.handleFocus}
        onBlur={editing.commit}
        className={cn(
          "-mx-1.5 w-[calc(100%+0.75rem)] min-w-0 rounded-md border border-ring bg-input/30 px-1.5 outline-none placeholder:text-muted-foreground",
          className,
        )}
        {...inputAttributes}
      />
    );
  }

  // Hidden, so a heading that holds the button keeps the text alone, and still its description.
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-describedby={hintId}
        onClick={editing.start}
        className={cn(
          "group/edit -mx-1.5 flex w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-md border border-transparent px-1.5 text-left outline-none",
          className,
        )}
      >
        {children}
        <Pencil
          aria-hidden
          data-hover-only
          className="ml-auto size-4 shrink-0 text-muted-foreground opacity-0 group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100"
        />
      </button>
      <span id={hintId} hidden>
        {hint}
      </span>
    </>
  );
}
