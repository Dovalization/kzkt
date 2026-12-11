"use client";

import {
  ArrowLeftRight,
  BringToFront,
  Copy,
  Group,
  PlusSquare,
  SendToBack,
  Spline,
  SquareDashedMousePointer,
  Trash2,
  Ungroup,
} from "lucide-react";

import {
  deleteSelection,
  duplicateNodes,
  groupNodes,
  ungroupSelection,
} from "@/board/interaction/keyboard-controls";
import { bringNodesToFront, sendNodesToBack } from "@/board/interaction/layer-commands";
import { planResetEdgeRoute } from "@/board/interaction/route-commands";
import { resolvePositions } from "@/board/layout";
import { buildGroupSelection, buildNodeSelection } from "@/board/store";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

import { useDesign, useDesignStore } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components } from "./registry";

import type { Command } from "kzkt/design/history";
import type { ReactNode, RefObject } from "react";

/**
 * Right-click on the board: the things you can do to what you right-clicked
 * that are not worth a permanent control.
 *
 * **It still acts on the SELECTION, and still holds no hit test of its own.**
 * What changed is that a right-click now MAKES the selection first — in
 * `viewport-controls`, where the projector and the registry already are, so the
 * board keeps exactly one hit test rather than growing a second one in React
 * that could disagree about which of two stacked nodes you meant.
 *
 * That is also what keeps the lock honest, which was the original reason for
 * refusing a hit test here: `setSelection` is the gate, so right-clicking a node
 * somebody else holds refuses and names them exactly as a left-click does. The
 * selection is still the only way to address anything.
 *
 * So the menu varies by TARGET without ever asking what the target was. Nodes
 * get the node items, anything inside a group also gets Ungroup, an edge gets
 * Reverse direction and Delete, and bare board — which the right-click cleared the selection
 * over — gets Select all. Every item shown is one that applies, with one
 * deliberate exception: Add node, which is about the board rather than about
 * what was right-clicked.
 *
 * No submenus. Base UI's `SubmenuRoot` puts a bare `<span aria-owns>` inside the
 * parent `role="menu"`, and axe's `aria-required-children` refuses it.
 *
 * Lock and Release were in this menu when it was scoped, went when locking
 * became selection, and have no subject at all now that multiplayer is gone.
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
        selection.groups.has(group.id) || group.children.some((id) => selection.nodes.has(id)),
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
    interaction.getState().setSelection(buildNodeSelection(duplication.nodeIds));
  };

  /**
   * Restacking keeps the selection, unlike every other item here — you brought
   * these nodes forward to work on them, and dropping the selection would also
   * release the lock the selection IS.
   */
  const restack = (plan: { commands: Command[]; label: string } | undefined) => {
    if (!plan) return;
    design
      .getState()
      .dispatch({ op: "batch", label: plan.label, commands: plan.commands }, plan.label);
  };

  const bringToFront = () => {
    restack(bringNodesToFront(design.getState().design, interaction.getState().selection));
  };

  const sendToBack = () => {
    restack(sendNodesToBack(design.getState().design, interaction.getState().selection));
  };

  const group = () => {
    const grouping = groupNodes(
      design.getState().design,
      interaction.getState().selection,
      crypto.randomUUID(),
    );
    if (!grouping) return;

    design.getState().dispatch(grouping.command, grouping.label);
    interaction.getState().setSelection(buildGroupSelection(grouping.groupId));
  };

  const ungroup = () => {
    const dissolution = ungroupSelection(
      design.getState().design,
      interaction.getState().selection,
    );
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

  const remove = () => {
    const deletion = deleteSelection(design.getState().design, interaction.getState().selection);
    if (!deletion) return;

    design
      .getState()
      .dispatch(
        { op: "batch", label: deletion.label, commands: deletion.commands },
        deletion.label,
      );
    interaction.getState().setSelection(buildNodeSelection([]));
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div className="board" ref={hostRef} />}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent>
        {selectedNodeCount > 0 && (
          <>
            <ContextMenuItem onClick={duplicate}>
              {/* The same `Copy` the `replicas` row wears on a card, where it means
                  "there are several of these" — see `type-icons.ts`, `FIGURE_ICON`. */}
              <Copy />
              Duplicate
            </ContextMenuItem>
            {/* Nodes only. An edge is drawn under every card already, and a group's
                panel under every node — neither has a layer to move it between. */}
            <ContextMenuItem onClick={bringToFront}>
              <BringToFront />
              Bring to Front
            </ContextMenuItem>
            <ContextMenuItem onClick={sendToBack}>
              <SendToBack />
              Send to Back
            </ContextMenuItem>
            {/* The deliberate exception: DISABLED below two rather than hidden.
                Two or more matches Cmd/Ctrl+G — a box around one node says nothing
                that selecting the node alone does not already — and that is a rule
                worth teaching, which a row that simply is not there cannot do. It
                is also never dead: one more node is always reachable. */}
            <ContextMenuItem disabled={selectedNodeCount < 2} onClick={group}>
              <Group />
              Group
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        {/*
          The one route control that is not a drag, and the reason it is the only
          one: every other decision is made by putting something somewhere —
          dropping an end on a dot chooses that port, sliding a run writes the
          bend. Neither can say "no opinion" about the whole line, which is an
          absence rather than a place. So it resets the whole entry — the board
          chooses both ends again and writes them down, and the pins and the bend go — rather than offering a row per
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
          <ContextMenuItem onClick={remove} variant="destructive">
            <Trash2 />
            Delete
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
          <PlusSquare />
          Add node
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
