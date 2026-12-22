"use client";

import { useEffect } from "react";

import { keepSelectionInDesign } from "@/board/store";

import { useDesignStore } from "./design-provider";
import { useInteractionStore } from "./interaction-provider";

/** Drops a selected id when the document loses it, after an undo, a redo or any other edit. */
export function SelectionKeeper() {
  const design = useDesignStore();
  const interaction = useInteractionStore();

  useEffect(
    () =>
      design.subscribe((state, previous) => {
        if (state.design === previous.design) return;
        const { selection, setSelection } = interaction.getState();
        const kept = keepSelectionInDesign(selection, state.design);
        if (kept !== selection) setSelection(kept);
      }),
    [design, interaction],
  );

  return null;
}
