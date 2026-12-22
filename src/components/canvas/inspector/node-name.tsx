"use client";

import { useEffect, useRef, useState } from "react";

import { PLACEMENT_FOCUS_ATTRIBUTE } from "@/board/interaction/keyboard-controls";
import { useSidebarIfProvided } from "@/components/ui/sidebar";
import { cn } from "@/shared/utils/cn";

import { useDesignStore } from "../design-provider";
import { useInteraction, useInteractionStore } from "../interaction-provider";
import { EditInPlace } from "./edit-in-place";

import type { InPlaceEditing } from "./edit-in-place";
import type { NodeInstance } from "kzkt/design/design";

export interface NameEditing extends InPlaceEditing {
  /** The board placed this node and focused its name, so the board keeps its keys until a key is typed. */
  isPlacement: boolean;
  /** The input took focus. A placement's request becomes an edit here. */
  handleFocus: () => void;
}

interface NodeNameProps {
  editing: NameEditing;
  title: string;
  /** What an empty name falls back to: the component's title. */
  placeholder: string;
  size: "whole" | "compact";
}

const TEXT_SIZE = { whole: "text-xl", compact: "text-base" } as const;

/**
 * Whether the name is being edited, and what has been typed. The whole header and the compact
 * header each draw the name, so the state is held above both: a header that changes form keeps the
 * edit.
 */
export function useNameEditing(node: NodeInstance): NameEditing {
  const store = useDesignStore();
  const interaction = useInteractionStore();
  const [isOpen, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [isPlacementHeld, setPlacementHeld] = useState(false);
  // A browser may blur an input as it removes it after Enter or Escape. That blur must not commit.
  const isOpenRef = useRef(false);
  const isNameFocusRequested = useInteraction((state) => state.nameFocusNodeId === node.id);
  const sidebar = useSidebarIfProvided();
  // A closed inspector stays mounted off screen, and a field there would take the keys unseen.
  const isInspectorShown =
    sidebar === null || (sidebar.isMobile ? sidebar.openMobile : sidebar.open);
  // A placement shows the input at once. Its focus then adopts the edit and clears the request.
  const isPlacementRequested = isNameFocusRequested && isInspectorShown;

  useEffect(() => {
    if (isNameFocusRequested && !isInspectorShown) interaction.getState().clearNameFocus();
  }, [isNameFocusRequested, isInspectorShown, interaction]);

  const start = (): void => {
    isOpenRef.current = true;
    setDraft(node.label ?? "");
    setPlacementHeld(false);
    setOpen(true);
  };

  const handleFocus = (): void => {
    if (!isPlacementRequested) return;

    start();
    setPlacementHeld(true);
    interaction.getState().clearNameFocus();
  };

  const handleChange = (text: string): void => {
    setPlacementHeld(false);
    setDraft(text);
  };

  const cancel = (): void => {
    isOpenRef.current = false;
    setPlacementHeld(false);
    setOpen(false);
  };

  // One dispatch for one edit, so one undo takes the whole name back.
  const commit = (): void => {
    if (!isOpenRef.current) return;

    cancel();
    const named = draft.trim();
    if (named === (node.label ?? "")) return;

    const command =
      named === ""
        ? ({ op: "unsetNodeLabel", nodeId: node.id } as const)
        : ({ op: "setNodeLabel", nodeId: node.id, label: named } as const);
    store.getState().dispatch(command, named === "" ? "cleared name" : `named ${named}`);
  };

  return {
    isEditing: isOpen || isPlacementRequested,
    draft: isOpen ? draft : (node.label ?? ""),
    isPlacement: isPlacementHeld || isPlacementRequested,
    start,
    handleFocus,
    handleChange,
    commit,
    cancel,
  };
}

/**
 * The node's name, in its header, edited in place. An empty name falls back to the component's
 * title.
 */
export function NodeName({ editing, title, placeholder, size }: NodeNameProps) {
  const placementMark = editing.isPlacement ? { [PLACEMENT_FOCUS_ATTRIBUTE]: "" } : {};

  return (
    <EditInPlace
      editing={editing}
      inputLabel="Name"
      hint="Rename"
      placeholder={placeholder}
      className={cn("font-semibold", TEXT_SIZE[size])}
      inputAttributes={placementMark}
    >
      <span className="min-w-0 truncate">{title}</span>
    </EditInPlace>
  );
}
