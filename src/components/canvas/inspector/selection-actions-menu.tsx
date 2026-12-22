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

import { useSelectionActions } from "../selection-actions";

/** The node's actions in its header: the same items as its right-click menu on the board. */
export function NodeActionsMenu() {
  const { nodeActions, deleteAction } = useSelectionActions();
  const trigger = (
    <Button variant="outline" size="icon-sm" aria-label="More actions" className="shrink-0" />
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger}>
        <MoreHorizontal aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {nodeActions.map(({ label, Icon, onSelect, isDisabled }) => (
          <DropdownMenuItem key={label} disabled={isDisabled} onClick={onSelect}>
            <Icon />
            {label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={deleteAction.onSelect}>
          <deleteAction.Icon />
          {deleteAction.label}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
