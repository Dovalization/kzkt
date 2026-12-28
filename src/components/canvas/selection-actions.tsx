"use client";

import {
  ArrowLeftRight,
  BringToFront,
  Copy,
  Group,
  Replace,
  SendToBack,
  Trash,
} from "lucide-react";

import { planDuplicate, planGroup, removeSelection } from "@/board/interaction/keyboard-controls";
import { planBringToFront, planSendToBack } from "@/board/interaction/layer-commands";
import { planResetEdgeRoute } from "@/board/interaction/route-commands";
import { resolvePositions } from "@/board/layout";
import { buildGroupSelection, buildNodeSelection } from "@/board/store";
import { ResetRouteIcon } from "@/components/ui/icons";
import { useKeyNames } from "@/components/ui/use-key-names";
import { plural } from "@/shared/lib/format";

import { useDesign, useDesignStore } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components } from "./registry";

import type { ActionEntry } from "@/components/ui/action-menu";
import type { Command } from "kzkt/design/history";
import type { LucideIcon } from "lucide-react";

export interface SelectionAction {
  label: string;
  Icon: LucideIcon;
  onSelect: () => void;
  isDisabled?: boolean;
  /** A short fact about what the action changes, at the item's right end: "2 bends". */
  detail?: string;
  /** The keys the board takes for this action, as a menu draws them. */
  keys?: readonly string[];
  /** The same keys as `aria-keyshortcuts` writes them, for both platforms. */
  ariaKeys?: string;
}

/** A selection's action, as an entry of a menu. */
export const toActionEntry = ({
  label,
  Icon,
  onSelect,
  isDisabled,
  detail,
  keys,
  ariaKeys,
}: SelectionAction): ActionEntry => ({
  name: label,
  icon: Icon,
  onSelect,
  ...(isDisabled !== undefined && { disabled: isDisabled }),
  ...(detail !== undefined && { detail }),
  ...(keys !== undefined && ariaKeys !== undefined && { keys: { shown: keys, aria: ariaKeys } }),
});

export interface SelectionActions {
  /** What can be done to the selected nodes. Empty when no node is selected. */
  nodeActions: readonly SelectionAction[];
  /** What can be done to one selected edge, alone. Empty otherwise. */
  edgeActions: readonly SelectionAction[];
  /** Delete, which takes every kind of selection, so each menu places it itself. */
  deleteAction: SelectionAction;
}

/**
 * The actions on the selection, defined once. The board's right-click menu and the inspector's ⋯
 * menu each draw them with their own menu parts.
 */
export function useSelectionActions(): SelectionActions {
  const design = useDesignStore();
  const interaction = useInteractionStore();
  const selection = useInteraction((state) => state.selection);
  const keyNames = useKeyNames();
  const selectedNodeCount = selection.nodes.size;
  // One node and nothing else, since the palette's heading names the one it changes.
  const isOneNodeSelected =
    selectedNodeCount === 1 && selection.edges.size === 0 && selection.groups.size === 0;
  const changedNodeId = isOneNodeSelected ? [...selection.nodes][0] : undefined;

  const openComponentChange = () => {
    if (changedNodeId !== undefined) interaction.getState().openPaletteToChange(changedNodeId);
  };

  const duplicate = () => {
    const document = design.getState().design;
    const duplication = planDuplicate(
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
    restack(planBringToFront(design.getState().design, interaction.getState().selection));
  };

  const sendToBack = () => {
    restack(planSendToBack(design.getState().design, interaction.getState().selection));
  };

  const addGroup = () => {
    const grouping = planGroup(
      design.getState().design,
      interaction.getState().selection,
      crypto.randomUUID(),
    );
    if (!grouping) return;

    design.getState().dispatch(grouping.command, grouping.label);
    interaction.getState().setSelection(buildGroupSelection(grouping.groupId));
  };

  const remove = () => {
    removeSelection({ interaction, design });
  };

  // One edge and nothing else, since Reverse and Reset route take one edge.
  const isOneEdgeSelected =
    selection.edges.size === 1 && selectedNodeCount === 0 && selection.groups.size === 0;
  const aimedEdge = isOneEdgeSelected ? [...selection.edges][0] : undefined;
  // Subscribed, because the item appears and disappears with the route.
  const routedEdge = useDesign((state) =>
    aimedEdge && state.design.routes?.[aimedEdge] ? aimedEdge : undefined,
  );

  const routeBendCount = useDesign((state) =>
    routedEdge ? (state.design.routes?.[routedEdge]?.waypoints?.length ?? 0) : 0,
  );
  const routeDetail = routeBendCount === 0 ? undefined : plural(routeBendCount, "bend", "bends");

  const reverseEdge = () => {
    if (!aimedEdge) return;
    design.getState().dispatch({ op: "reverseEdge", edgeId: aimedEdge }, "reversed the edge");
  };

  const resetRoute = () => {
    if (!routedEdge) return;
    const reset = planResetEdgeRoute(design.getState().design, routedEdge, components);
    if (!reset) return;
    design.getState().dispatch(reset.command, reset.label);
  };

  const routeAction: SelectionAction[] = routedEdge
    ? [
        {
          label: "Reset route",
          Icon: ResetRouteIcon,
          onSelect: resetRoute,
          ...(routeDetail === undefined ? {} : { detail: routeDetail }),
        },
      ]
    : [];
  const edgeActions: SelectionAction[] = aimedEdge
    ? [{ label: "Reverse direction", Icon: ArrowLeftRight, onSelect: reverseEdge }, ...routeAction]
    : [];

  const changeAction: SelectionAction[] =
    changedNodeId === undefined
      ? []
      : [{ label: "Change component…", Icon: Replace, onSelect: openComponentChange }];
  const nodeActions: SelectionAction[] =
    selectedNodeCount === 0
      ? []
      : [
          ...changeAction,
          // The same `Copy` the `replicas` row wears on a card, where it means "there are several
          // of these". See `type-icons.ts`, `FIGURE_ICON`.
          {
            label: "Duplicate",
            Icon: Copy,
            onSelect: duplicate,
            keys: [keyNames.primary, "D"],
            ariaKeys: "Meta+D Control+D",
          },
          // Nodes only. An edge is drawn under every card already, and a group's panel under every
          // node: neither has a layer to move it between.
          {
            label: "Bring to front",
            Icon: BringToFront,
            onSelect: bringToFront,
            keys: ["]"],
            ariaKeys: "]",
          },
          {
            label: "Send to back",
            Icon: SendToBack,
            onSelect: sendToBack,
            keys: ["["],
            ariaKeys: "[",
          },
          // Disabled below two rather than hidden: two or more matches Cmd/Ctrl+G, and a row that
          // is not there cannot teach that. It is never dead, since one more node is reachable.
          {
            label: "Group",
            Icon: Group,
            onSelect: addGroup,
            isDisabled: selectedNodeCount < 2,
            keys: [keyNames.primary, "G"],
            ariaKeys: "Meta+G Control+G",
          },
        ];

  return {
    nodeActions,
    edgeActions,
    deleteAction: {
      label: "Delete",
      Icon: Trash,
      onSelect: remove,
      keys: [keyNames.remove],
      ariaKeys: "Delete Backspace",
    },
  };
}
