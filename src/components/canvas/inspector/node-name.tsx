"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Pencil } from "lucide-react";

import { PLACEMENT_FOCUS_ATTRIBUTE } from "@/board/interaction/keyboard-controls";
import { useSidebarIfProvided } from "@/components/ui/sidebar";
import { cn } from "@/shared/utils/cn";

import { useDesignStore } from "../design-provider";
import { useInteraction, useInteractionStore } from "../interaction-provider";

import type { NodeInstance } from "kzkt/design/design";
import type { KeyboardEvent } from "react";

export interface NameEditing {
  isEditing: boolean;
  draft: string;
  /** The board placed this node and focused its name, so the board keeps its keys until a key is typed. */
  isPlacement: boolean;
  start: () => void;
  /** The input took focus. A placement's request becomes an edit here. */
  handleFocus: () => void;
  handleChange: (text: string) => void;
  commit: () => void;
  cancel: () => void;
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
 * The node's name, in its header. At rest it is a button with a pencil on hover and on focus. A
 * click or Enter edits it in place, at the same size. Enter or a blur keeps the name, and Escape
 * drops the edit. An empty name falls back to the component's title.
 */
export function NodeName({ editing, title, placeholder, size }: NodeNameProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const textSize = TEXT_SIZE[size];

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!editing.isEditing || !input) return;

    input.focus();
    input.select();
  }, [editing.isEditing]);

  const handleKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      editing.commit();
      return;
    }
    if (event.key === "Escape") editing.cancel();
  };

  if (editing.isEditing) {
    const placementMark = editing.isPlacement ? { [PLACEMENT_FOCUS_ATTRIBUTE]: "" } : {};

    return (
      <input
        ref={inputRef}
        aria-label="Name"
        value={editing.draft}
        placeholder={placeholder}
        onChange={(event) => {
          editing.handleChange(event.target.value);
        }}
        onKeyDown={handleKey}
        onFocus={editing.handleFocus}
        onBlur={editing.commit}
        className={cn(
          "-mx-1.5 w-[calc(100%+0.75rem)] min-w-0 rounded-md border border-ring bg-input/30 px-1.5 font-semibold outline-none placeholder:text-muted-foreground",
          textSize,
        )}
        {...placementMark}
      />
    );
  }

  // Hidden, so the heading that holds the button keeps the name alone, and still its description.
  return (
    <>
      <button
        type="button"
        aria-describedby={hintId}
        onClick={editing.start}
        className={cn(
          "group focus-ring -mx-1.5 flex w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-md border border-transparent px-1.5 text-left font-semibold hover:bg-accent/50",
          textSize,
        )}
      >
        <span className="min-w-0 truncate">{title}</span>
        <Pencil
          aria-hidden
          className="ml-auto size-4 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      </button>
      <span id={hintId} hidden>
        Rename
      </span>
    </>
  );
}
