"use client";

import { useRef } from "react";

import {
  ArrowLeftRight,
  Spline,
  SquareDashedMousePointer,
  SquarePlus,
  Ungroup,
} from "lucide-react";

import { planUngroup } from "@/board/interaction/keyboard-controls";
import { planResetEdgeRoute } from "@/board/interaction/route-commands";
import { buildNodeSelection } from "@/board/store";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

import { useDesign, useDesignStore } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { useSelectionActions } from "./selection-actions";
import { components } from "./registry";

import type { ReactNode, RefObject } from "react";

/**
 * Right-click on the board: the things you can do to what you right-clicked that are not worth a
 * permanent control.
 *
 * It acts on the SELECTION and holds no hit test of its own: a right-click makes the selection first,
 * in `viewport-controls`, so the board keeps exactly one hit test. The selection is the only way to
 * address anything.
 *
 * No submenus. Base UI's `SubmenuRoot` puts a bare `<span aria-owns>` inside the parent `role="menu"`,
 * and axe's `aria-required-children` refuses it.
 *
 * `render` on the trigger rather than a wrapper element: the board's own div is the trigger, so this
 * adds no box to the layout. It is HTML over the canvas and it passes the test that `CLAUDE.md` sets.
 */

interface BoardContextMenuProps {
  hostRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

export function BoardContextMenu({ hostRef, children }: BoardContextMenuProps) {
  const design = useDesignStore();
  const interaction = useInteractionStore();
  const selection = useInteraction((state) => state.selection);
  const { nodeActions, deleteAction } = useSelectionActions();

  /**
   * The one selected edge that has a route to clear, or nothing.
   *
   * One rather than any, because the item names a single edge's route. Nodes in
   * the selection rule it out too: those get their own items, and a menu
   * offering both is a menu about two things.
   */
  const aimedEdge =
    selection.edges.size === 1 && selection.nodes.size === 0 && selection.groups.size === 0
      ? [...selection.edges][0]
      : undefined;

  // Subscribed, not read through `getState`, because the item appears and
  // disappears with the route.
  const routedEdge = useDesign((state) =>
    aimedEdge && state.design.routes?.[aimedEdge] ? aimedEdge : undefined,
  );

  const resetRoute = () => {
    if (!routedEdge) return;

    const reset = planResetEdgeRoute(design.getState().design, routedEdge, components);
    if (!reset) return;

    design.getState().dispatch(reset.command, reset.label);
  };

  const reverse = () => {
    if (!aimedEdge) return;

    design.getState().dispatch({ op: "reverseEdge", edgeId: aimedEdge }, "reversed the edge");
  };

  const selectedNodeCount = selection.nodes.size;
  const selectedGroupCount = selection.groups.size;
  const hasSelection = selectedNodeCount + selectedGroupCount + selection.edges.size > 0;

  /**
   * Whether Ungroup has anything to dissolve — the one item whose applicability
   * depends on the DOCUMENT rather than on the selection alone, since a selected
   * node reaches the group that contains it.
   *
   * So it subscribes to the groups, rather than reading them through `getState`
   * like every action below does. A component that only re-renders on selection
   * change would keep offering Ungroup after a collaborator dissolved the group,
   * and the subscription is what makes that impossible rather than unlikely.
   */
  const canUngroup = useDesign((state) =>
    (state.design.groups ?? []).some(
      (group) =>
        selection.groups.has(group.id) || group.childIds.some((id) => selection.nodes.has(id)),
    ),
  );

  /** Show the catalogue, with the cursor already in its search field. */
  const addNode = () => {
    const { contextMenuAt, setPaletteOpen } = interaction.getState();
    setPaletteOpen(true, contextMenuAt);
  };

  /** The one item for bare board, and the only one here that is not an edit. */
  const selectAll = () => {
    interaction
      .getState()
      .setSelection(buildNodeSelection(design.getState().design.nodes.map(({ id }) => id)));
  };

  const ungroup = () => {
    const dissolution = planUngroup(design.getState().design, interaction.getState().selection);
    if (!dissolution) return;

    design
      .getState()
      .dispatch(
        { op: "batch", label: dissolution.label, commands: dissolution.commands },
        dissolution.label,
      );
    // The members, so what you dissolved stays in your hands.
    interaction.getState().setSelection(buildNodeSelection(dissolution.nodeIds));
  };

  /*
   * Where the focus was when the menu was asked for, which is where it goes back. The board takes no
   * focus of its own, so without this a keyboard that opened the menu would start again at the top
   * of the page.
   */
  const openerRef = useRef<Element | null>(null);
  const handleOpenChange = (open: boolean) => {
    if (open) openerRef.current = document.activeElement;
  };
  const findFocusAfterClose = () => {
    // "Add node" and "Change component…" open the palette, which takes the focus for its search field.
    if (interaction.getState().isPaletteOpen) return false;
    return openerRef.current instanceof HTMLElement ? openerRef.current : true;
  };

  return (
    <ContextMenu onOpenChange={handleOpenChange}>
      <ContextMenuTrigger render={<div className="board" ref={hostRef} />}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent finalFocus={findFocusAfterClose}>
        {nodeActions.length > 0 && (
          <>
            {nodeActions.map(({ label, Icon, onSelect, isDisabled }) => (
              <ContextMenuItem key={label} disabled={isDisabled} onClick={onSelect}>
                <Icon />
                {label}
              </ContextMenuItem>
            ))}
            <ContextMenuSeparator />
          </>
        )}
        {/*
          The one route control that is not a drag, and the reason it is the only
          one: every other decision is made by putting something somewhere —
          dropping an end on a dot chooses that port, sliding a run writes the
          bend. Neither can say "no opinion" about the whole line, which is an
          absence rather than a place. So it resets the whole entry — the board
          chooses both ends again and writes them down, and the fixed ports and the bend go — rather than offering a row per
          part; ten radio rows for four sides twice over is what a menu looks
          like when it is doing a gesture's job. Since a bend outlives a move
          (ADR-039), this is also the one way to straighten a line whose cards
          have not moved.
        */}
        {aimedEdge && (
          <>
            <ContextMenuItem onClick={reverse}>
              <ArrowLeftRight />
              Reverse direction
            </ContextMenuItem>
            {routedEdge && (
              <ContextMenuItem onClick={resetRoute}>
                <Spline />
                Reset route
              </ContextMenuItem>
            )}
            <ContextMenuSeparator />
          </>
        )}
        {canUngroup && (
          <>
            <ContextMenuItem onClick={ungroup}>
              <Ungroup />
              Ungroup
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        {hasSelection ? (
          <ContextMenuItem onClick={deleteAction.onSelect} variant="destructive">
            <deleteAction.Icon />
            {deleteAction.label}
          </ContextMenuItem>
        ) : (
          <ContextMenuItem onClick={selectAll}>
            <SquareDashedMousePointer />
            Select all
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        {/*
          Opens the palette rather than adding anything, and the wording is
          deliberate about that. A right-click has a point on the board, so "Add
          node" could reasonably drop one there — but which one, and a menu of
          nineteen components inside a context menu is the browse this palette
          exists to be. What the item does is take you to the catalogue, and a
          drag from there is what puts a node where you want it.
        */}
        <ContextMenuItem onClick={addNode}>
          <SquarePlus />
          Add node
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
