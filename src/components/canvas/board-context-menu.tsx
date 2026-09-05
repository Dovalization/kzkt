"use client";

import {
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

import { SNAP_STEPS } from "@/board/grid";
import {
  deleteSelection,
  duplicateNodes,
  groupNodes,
  ungroupSelection,
} from "@/board/interaction/keyboard-controls";
import { bringNodesToFront, sendNodesToBack } from "@/board/interaction/layer-commands";
import {
  AUTOMATIC,
  clearEdgeBends,
  pinEdgeSide,
  SIDE_OPTIONS,
} from "@/board/interaction/route-commands";
import { resolvePositions } from "@/board/layout";
import { selectGroup, selectNodes } from "@/board/store";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

import { useDesign, useDesignStore } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";

import type { SnapStep } from "@/board/grid";
import type { EdgeSide } from "@/board/picking";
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
 * Delete alone, and bare board — which the right-click cleared the selection
 * over — gets Select all. Every item shown is one that applies, with one
 * deliberate exception noted below.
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
  // Subscribed rather than read through `getState`, because the radio group
  // renders the current step and so has to re-render when it changes.
  const snapStep = useInteraction((state) => state.snapStep);
  const setSnapStep = useInteraction((state) => state.setSnapStep);

  /**
   * The one edge this menu can aim, or nothing.
   *
   * One rather than any, because every item below writes a route keyed by edge
   * id and a shared control over several would have to answer what "Leaves by"
   * means when they disagree. Nodes in the selection rule it out too: those get
   * their own items, and a menu offering both is a menu about two things.
   */
  const aimedEdge =
    selection.edges.size === 1 && selection.nodes.size === 0 && selection.groups.size === 0
      ? [...selection.edges][0]
      : undefined;

  // Subscribed, not read through `getState`, because the radios render the
  // current pin and so have to re-render when it changes — the same reason
  // `snapStep` above is.
  const route = useDesign((state) => (aimedEdge ? state.design.routes?.[aimedEdge] : undefined));

  const aim = (end: "from" | "to", value: string) => {
    if (!aimedEdge) return;

    const pin = pinEdgeSide(design.getState().design, aimedEdge, end, value as EdgeSide);
    if (!pin) return;

    design.getState().dispatch(pin.command, pin.label);
  };

  const straighten = () => {
    if (!aimedEdge) return;

    const cleared = clearEdgeBends(design.getState().design, aimedEdge);
    if (!cleared) return;

    design.getState().dispatch(cleared.command, cleared.label);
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
    interaction.getState().setPaletteOpen(true);
  };

  /** The one item for bare board, and the only one here that is not an edit. */
  const selectAll = () => {
    interaction
      .getState()
      .setSelection(selectNodes(design.getState().design.nodes.map(({ id }) => id)));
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
    interaction.getState().setSelection(selectNodes(duplication.nodeIds));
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
    interaction.getState().setSelection(selectGroup(grouping.groupId));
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
    interaction.getState().setSelection(selectNodes(dissolution.nodeIds));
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
          An edge's own section, and the reason it is HERE rather than in the
          inspector: everything in it writes `routes`, which is a sidecar about
          how the edge is drawn — not a property the solver reads. The panel
          holds what an edge IS; the board holds how it looks, which is also
          where the bends themselves are made. `Bring to Front` and `Send to
          Back` are the precedent, being the same kind of thing about a node.
        */}
        {aimedEdge && (
          <>
            {(["from", "to"] as const).map((end) => (
              <ContextMenuGroup key={end}>
                <ContextMenuLabel>{end === "from" ? "Leaves by" : "Arrives at"}</ContextMenuLabel>
                <ContextMenuRadioGroup
                  value={route?.[end]?.side ?? AUTOMATIC}
                  onValueChange={(value) => {
                    aim(end, value);
                  }}
                >
                  {SIDE_OPTIONS.map(({ value, label }) => (
                    <ContextMenuRadioItem key={value} value={value}>
                      {label}
                    </ContextMenuRadioItem>
                  ))}
                </ContextMenuRadioGroup>
              </ContextMenuGroup>
            ))}
            {/* Only when there is something to clear. A permanently dead item is
                a claim that something is missing. */}
            {(route?.via?.length ?? 0) > 0 && (
              <ContextMenuGroup>
                <ContextMenuLabel>Bends</ContextMenuLabel>
                <ContextMenuItem onClick={straighten}>
                  <Spline />
                  Automatic
                </ContextMenuItem>
              </ContextMenuGroup>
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
        <ContextMenuSeparator />
        {/*
          Always shown, because it is about the BOARD rather than about what was
          right-clicked — and a preference with no permanent control is exactly
          what a context menu is for.

          **Inline rather than a submenu, and that is an accessibility fix
          rather than a layout preference.** Base UI's `SubmenuRoot` injects a
          bare `<span aria-owns>` into the parent `role="menu"` to associate the
          portalled popup with it, and `aria-required-children` forbids a menu
          from containing anything that is not a `menuitem`, a `group` or a
          `separator`. The two focus guards beside it carry `aria-hidden`; this
          one cannot, because being in the accessibility tree is its whole job.
          Four short options did not need a second level anyway.
        */}
        <ContextMenuGroup>
          <ContextMenuLabel>Snap to grid</ContextMenuLabel>
          {/* A radio group rather than a field: `SNAP_STEPS` is a LADDER where
              each step divides the next, so two people on one design with
              different steps never drag each other's nodes around. A free
              number would not give that — 50 and 48 fight forever. */}
          <ContextMenuRadioGroup
            value={String(snapStep)}
            onValueChange={(value) => {
              setSnapStep(Number(value) as SnapStep);
            }}
          >
            {SNAP_STEPS.map((step) => (
              <ContextMenuRadioItem key={step} value={String(step)}>
                {step} units
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
}
