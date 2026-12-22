"use client";

import { useEffect } from "react";

import { useCommandState } from "@/components/ui/command";

import { useInteraction, useInteractionStore } from "./interaction-provider";

import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Tells the inspector which component the palette is pointing at. Draws nothing.
 *
 * The palette shows names and the inspector says what one IS — summary,
 * caveats, the registry's declared figures. Four shapes tried to put that in the
 * palette itself and each was wrong in its own way; `inspector/component-panel.tsx`
 * records them. What was left is that a paragraph of prose does not belong next
 * to a two-second picker, and the panel that already describes things had the
 * room all along.
 *
 * Its own component because `useCommandState` only works inside `Command`, and
 * the palette's body renders that rather than living in it.
 */

interface PalettePreviewProps {
  /** Every component, keyed by the `value` its row gives `cmdk`. */
  byValue: ReadonlyMap<string, ComponentDefinition>;
}

export function PalettePreview({ byValue }: PalettePreviewProps) {
  const interaction = useInteractionStore();
  // `cmdk` owns which row is highlighted, and a second copy of an answer it
  // already has is a copy that can disagree with it.
  const value = useCommandState((state) => state.value);
  // The list changes while the palette closes, and its first row is then highlighted.
  const isOpen = useInteraction((state) => state.isPaletteOpen);
  const componentId = !isOpen || value === undefined ? undefined : byValue.get(value)?.id;

  useEffect(() => {
    const { setPreviewedComponent } = interaction.getState();
    setPreviewedComponent(componentId);

    // Cleared on the way out, so closing the palette hands the panel back to
    // whatever was selected behind it rather than leaving it describing a
    // component nobody chose.
    return () => {
      setPreviewedComponent(undefined);
    };
  }, [interaction, componentId]);

  return null;
}
