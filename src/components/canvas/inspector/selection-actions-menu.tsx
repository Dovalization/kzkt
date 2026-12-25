"use client";

import { MoreHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MenuKeys } from "@/components/ui/menu-keys";

import { useSelectionActions } from "../selection-actions";

/** Marks the trigger, which takes the focus when the palette closes after a change of component. */
export const SELECTION_ACTIONS_ATTRIBUTE = "data-selection-actions";

/** The selection's actions in its header: the same items as its right-click menu on the board. */
export function SelectionActionsMenu() {
  const { nodeActions, edgeActions, deleteAction } = useSelectionActions();
  const actions = [...nodeActions, ...edgeActions];
  const trigger = (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label="More actions"
      className="shrink-0"
      {...{ [SELECTION_ACTIONS_ATTRIBUTE]: "" }}
    />
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger}>
        <MoreHorizontal aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {actions.map(({ label, Icon, onSelect, isDisabled, detail, keys, ariaKeys }) => (
          <DropdownMenuItem
            key={label}
            aria-keyshortcuts={ariaKeys}
            disabled={isDisabled}
            onClick={onSelect}
          >
            <Icon />
            {label}
            {detail && <span className="ml-auto pl-5 text-xs text-muted-foreground">{detail}</span>}
            {keys && <MenuKeys keys={keys} />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          aria-keyshortcuts={deleteAction.ariaKeys}
          variant="destructive"
          onClick={deleteAction.onSelect}
        >
          <deleteAction.Icon />
          {deleteAction.label}
          {deleteAction.keys && <MenuKeys keys={deleteAction.keys} />}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
