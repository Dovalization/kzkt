"use client";

import { deleteSelection, duplicateNodes, groupNodes } from "@/board/interaction/keyboard-controls";
import { resolvePositions } from "@/board/layout";
import { selectGroup, selectNodes } from "@/board/store";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

import { useDesignStore } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";

import type { ReactNode, RefObject } from "react";

/**
 * Right-click on the board: the four things you can do to a selection that are
 * not worth a permanent control.
 *
 * **It acts on the SELECTION, not on what is under the pointer**, which is the
 * whole reason it needs no hit test of its own. Selecting is already how you
 * address a node — and since step 5 it is also how you claim one — so a menu
 * that addressed something else would be a second, quieter way to reach a node
 * somebody is holding.
 *
 * Lock and Release were in this menu when it was scoped and are gone. The lock
 * IS the selection now (`docs/MILESTONE-17.md`, step 5), so an explicit Lock
 * item would have to mean "select this without selecting it".
 *
 * `render` on the trigger rather than a wrapper element: the board's own div is
 * the trigger, so this adds no box to the layout and nothing between the canvas
 * and its host. It is HTML over the canvas and it passes the test `CLAUDE.md`
 * sets — one element, anchored to the screen point of the click, gone as soon as
 * it is dismissed, and never alive while the camera moves.
 */

interface BoardContextMenuProps {
  hostRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

export function BoardContextMenu({ hostRef, children }: BoardContextMenuProps) {
  const design = useDesignStore();
  const interaction = useInteractionStore();
  const selection = useInteraction((state) => state.selection);

  const selectedNodeCount = selection.nodes.size;
  const selectedGroupCount = selection.groups.size;
  const hasSelection = selectedNodeCount + selectedGroupCount + selection.edges.size > 0;

  const duplicate = () => {
    const document = design.getState().design;
    const duplication = duplicateNodes(
      document,
      interaction.getState().selection,
      resolvePositions(document),
      () => crypto.randomUUID(),
    );
    if (!duplication) return;

    design
      .getState()
      .dispatch(
        { op: "batch", label: duplication.label, commands: duplication.commands },
        duplication.label,
      );
    // Selecting the copies is what makes a second duplicate stack rather than
    // making the same one twice — and it hands you the thing you just asked for.
    interaction.getState().setSelection(selectNodes(duplication.nodeIds));
  };

  const group = () => {
    const grouping = groupNodes(
      design.getState().design,
      interaction.getState().selection,
      crypto.randomUUID(),
    );
    if (!grouping) return;

    design.getState().dispatch(grouping.command, grouping.label);
    interaction.getState().setSelection(selectGroup(grouping.groupId));
  };

  const ungroup = () => {
    const groupIds = [...interaction.getState().selection.groups];
    if (groupIds.length === 0) return;

    const label = `dissolved ${groupIds.length} group${groupIds.length === 1 ? "" : "s"}`;
    design.getState().dispatch(
      {
        op: "batch",
        label,
        commands: groupIds.map((groupId) => ({ op: "removeGroup" as const, groupId })),
      },
      label,
    );
    interaction.getState().setSelection(selectNodes([]));
  };

  const remove = () => {
    const deletion = deleteSelection(design.getState().design, interaction.getState().selection);
    if (!deletion) return;

    design
      .getState()
      .dispatch(
        { op: "batch", label: deletion.label, commands: deletion.commands },
        deletion.label,
      );
    interaction.getState().setSelection(selectNodes([]));
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div className="board" ref={hostRef} />}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem disabled={selectedNodeCount === 0} onClick={duplicate}>
          Duplicate
        </ContextMenuItem>
        {/* Two or more, matching Cmd/Ctrl+G: a box around one node says nothing
            that selecting the node alone does not already. */}
        <ContextMenuItem disabled={selectedNodeCount < 2} onClick={group}>
          Group
        </ContextMenuItem>
        <ContextMenuItem disabled={selectedGroupCount === 0} onClick={ungroup}>
          Ungroup
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem disabled={!hasSelection} onClick={remove}>
          Delete
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
