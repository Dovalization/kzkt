"use client";

import { useId } from "react";

import { Textarea } from "@/components/ui/textarea";

interface NotesFieldBodyProps {
  text: string;
  onChange: (raw: string) => void;
}

/** Notes with no heading: the label above the field at 12 px, as every other field. */
export function NotesFieldBody({ text, onChange }: NotesFieldBodyProps) {
  const fieldId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={fieldId} className="flex h-5 items-center text-xs text-muted-foreground">
        Notes
      </label>
      <Textarea
        id={fieldId}
        value={text}
        rows={3}
        placeholder="Where a figure came from, what to check"
        aria-describedby={`${fieldId}-note`}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <span id={`${fieldId}-note`} className="text-xs text-muted-foreground-subtle">
        Saved with the design. The model does not read them.
      </span>
    </div>
  );
}
