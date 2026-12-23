"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Plus } from "lucide-react";

import { SectionHeading } from "@/components/ui/section-heading";
import { Textarea } from "@/components/ui/textarea";

interface NotesSectionProps {
  text: string;
  onChange: (raw: string) => void;
}

/**
 * Notes, as a section of the inspector. With none it is one line, a heading and an offer to add
 * one; the offer opens the field with the focus in it. A field left empty folds back.
 */
export function NotesSection({ text, onChange }: NotesSectionProps) {
  const headingId = useId();
  const noteId = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [isAdding, setAdding] = useState(false);
  const isFieldShown = isAdding || text !== "";

  useEffect(() => {
    if (isAdding) fieldRef.current?.focus();
  }, [isAdding]);

  const handleBlur = () => {
    if (text.trim() === "") setAdding(false);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 p-4">
      <div className="flex items-center justify-between gap-3">
        <SectionHeading id={headingId}>Notes</SectionHeading>
        {!isFieldShown && (
          <button
            type="button"
            onClick={() => {
              setAdding(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-ring"
          >
            <Plus aria-hidden className="size-3.5 shrink-0" />
            Add a note
          </button>
        )}
      </div>
      {isFieldShown && (
        <>
          <Textarea
            ref={fieldRef}
            value={text}
            rows={3}
            aria-labelledby={headingId}
            aria-describedby={noteId}
            placeholder="Where a figure came from, what to check"
            onChange={(event) => {
              onChange(event.target.value);
            }}
            onBlur={handleBlur}
          />
          <span id={noteId} className="text-xs text-muted-foreground-subtle">
            Saved with the design. The model does not read them.
          </span>
        </>
      )}
    </section>
  );
}
