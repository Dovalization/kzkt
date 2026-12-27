"use client";

import { MoreHorizontal } from "lucide-react";

import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";

import { toActionEntry, useSelectionActions } from "../selection-actions";

/** Marks the trigger, which takes the focus when the palette closes after a change of component. */
export const SELECTION_ACTIONS_ATTRIBUTE = "data-selection-actions";

/** The selection's actions in its header: the same items as its right-click menu on the board. */
export function SelectionActionsMenu() {
  const { nodeActions, edgeActions, deleteAction } = useSelectionActions();
  const entries = [...nodeActions, ...edgeActions].map(toActionEntry);
  const deleteEntry = toActionEntry(deleteAction);
  const trigger = (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label="More actions"
      className="shrink-0"
      {...{ [SELECTION_ACTIONS_ATTRIBUTE]: "" }}
    >
      <MoreHorizontal aria-hidden />
    </Button>
  );

  return <ActionMenu trigger={trigger} align="end" groups={[entries]} destructive={deleteEntry} />;
}
