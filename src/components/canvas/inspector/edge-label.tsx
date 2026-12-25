"use client";

import { useRef, useState } from "react";

import { Quote } from "lucide-react";

import { CutText } from "@/components/ui/cut-text";

import { useDesignStore } from "../design-provider";
import { EditInPlace } from "./edit-in-place";

import type { InPlaceEditing } from "./edit-in-place";
import type { Edge } from "kzkt/design/design";

/** Held above the label, so that a draft stays when the header folds on scroll. */
export const useEdgeLabelEditing = (edge: Edge): InPlaceEditing => {
  const store = useDesignStore();
  const [isOpen, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  // A browser may blur an input as it removes it after Enter or Escape. That blur must not commit.
  const isOpenRef = useRef(false);

  const start = (): void => {
    isOpenRef.current = true;
    setDraft(edge.label ?? "");
    setOpen(true);
  };

  const cancel = (): void => {
    isOpenRef.current = false;
    setOpen(false);
  };

  // One dispatch for one edit, so one undo takes the whole label back. An empty label goes from
  // the design: `patchEdge` reads `undefined` as "remove the key".
  const commit = (): void => {
    if (!isOpenRef.current) return;

    cancel();
    const labelText = draft.trim();
    if (labelText === (edge.label ?? "")) return;

    const isCleared = labelText === "";
    const patch = { label: isCleared ? undefined : labelText };
    const historyLabel = isCleared ? "cleared edge label" : `labelled edge ${labelText}`;
    store.getState().dispatch({ op: "patchEdge", edgeId: edge.id, patch }, historyLabel);
  };

  return {
    isEditing: isOpen,
    draft: isOpen ? draft : (edge.label ?? ""),
    start,
    handleChange: setDraft,
    commit,
    cancel,
  };
};

interface EdgeLabelProps {
  edge: Edge;
  editing: InPlaceEditing;
}

/** The text that the board draws beside this edge, edited in place in the inspector's header. */
export function EdgeLabel({ edge, editing }: EdgeLabelProps) {
  const label = edge.label;

  // The mark stands outside the edit, so the text does not move when an edit starts.
  return (
    <>
      {label !== undefined && (
        <Quote aria-hidden className="-mr-px size-3.5 shrink-0 text-muted-foreground-subtle" />
      )}
      <EditInPlace
        editing={editing}
        inputLabel="Label"
        hint="Shows beside this edge on the board."
        placeholder="Add a label"
        className="w-auto flex-1 text-sm"
      >
        {label === undefined ? (
          <span className="text-muted-foreground-subtle">Add a label</span>
        ) : (
          <CutText text={label} className="min-w-0 truncate text-muted-foreground" />
        )}
      </EditInPlace>
    </>
  );
}
