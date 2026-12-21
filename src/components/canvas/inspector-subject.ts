"use client";

import { useInteraction } from "./interaction-provider";

/** Why a control that opens the inspector does nothing now. */
export const NO_SUBJECT_HINT = "Select something to show its inspector";

/**
 * Whether the inspector has something to show: a selection, or the palette's highlighted entry.
 *
 * A card in hand is NOT a subject. The panel is 360 px over the right of the board, so a carry
 * that opened it would cover the place the card is aimed at (A77). The placed node becomes the
 * selection, and that opens it.
 */
export const useHasInspectorSubject = (): boolean =>
  useInteraction(
    (state) =>
      state.selection.nodes.size + state.selection.edges.size + state.selection.groups.size > 0 ||
      state.previewedComponent !== undefined,
  );
