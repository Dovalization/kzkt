"use client";

import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Workflow,
} from "lucide-react";

import { type AlignEdge, alignNodes, type DistributeAxis, distributeNodes } from "@/board/arrange";
import { arrangeCommands } from "@/board/interaction/arrange-commands";
import { nodeDragCommands } from "@/board/interaction/drag-nodes";
import { resolvePositions } from "@/board/layout";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { useDesignStore } from "../design-provider";
import { useInteraction, useInteractionStore } from "../interaction-provider";
import { components } from "../registry";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { ReactNode } from "react";

/**
 * What to do with several nodes at once.
 *
 * The inspector answers for ONE thing — a node, an edge, a group — because
 * every question it asks is about that thing's own numbers. A multi-selection
 * has no shared numbers, so it used to fall through to the first selected node
 * and quietly answer about that one instead. The question a set of nodes CAN
 * answer is where they sit.
 *
 * **Every button is a `batch` of `move`s**, so tidying a cluster is one undo,
 * one history entry and one diff — not eleven. That is invariant 8 doing its
 * job rather than a choice made here: `move` already existed, and `batch`
 * already existed, so an arrange needed no new command at all.
 */

interface ArrangeActionProps {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
}

const ALIGNMENTS: { edge: AlignEdge; label: string; icon: ReactNode }[] = [
  { edge: "left", label: "Align left edges", icon: <AlignStartVertical aria-hidden /> },
  {
    edge: "centreX",
    label: "Align centres, vertically",
    icon: <AlignCenterVertical aria-hidden />,
  },
  { edge: "right", label: "Align right edges", icon: <AlignEndVertical aria-hidden /> },
  { edge: "top", label: "Align top edges", icon: <AlignStartHorizontal aria-hidden /> },
  {
    edge: "middleY",
    label: "Align middles, horizontally",
    icon: <AlignCenterHorizontal aria-hidden />,
  },
  { edge: "bottom", label: "Align bottom edges", icon: <AlignEndHorizontal aria-hidden /> },
];

const ARRANGE_REFUSED =
  "No clear place near these cards — the layout would land on another card. Move them somewhere roomier first.";

const DISTRIBUTIONS: { axis: DistributeAxis; label: string; icon: ReactNode }[] = [
  {
    axis: "horizontal",
    label: "Even gaps, left to right",
    icon: <AlignHorizontalDistributeCenter aria-hidden />,
  },
  {
    axis: "vertical",
    label: "Even gaps, top to bottom",
    icon: <AlignVerticalDistributeCenter aria-hidden />,
  },
];

export function ArrangePanel() {
  const store = useDesignStore();
  const interaction = useInteractionStore();
  const selection = useInteraction((state) => state.selection);
  const nodeIds = [...selection.nodes];

  /*
   * The design is READ on press, never subscribed to.
   *
   * This panel renders a fixed set of buttons and a count; nothing it draws
   * depends on the document. Subscribing would re-render the whole chrome on
   * every command — the cost the dirty-set board exists to avoid — to display
   * a number that only changes with the selection.
   */
  const apply = (
    positionsToMoved: (design: Design, positions: Map<string, Point>) => Map<string, Point>,
    label: string,
  ): void => {
    const { design } = store.getState();
    const positions = resolvePositions(design);
    const moved = positionsToMoved(design, positions);
    const commands = nodeDragCommands(
      { design, positions },
      moved,
      interaction.getState().snapStep,
      components,
    );

    if (commands.length === 0) return;
    store.getState().dispatch({ op: "batch", label, commands }, label);
  };

  const arrange = (): void => {
    const { design } = store.getState();
    const label = "arranged by flow";
    const { commands, refused } = arrangeCommands(
      design,
      resolvePositions(design),
      nodeIds,
      interaction.getState().snapStep,
      components,
    );

    if (refused) {
      toast.add({ description: ARRANGE_REFUSED });
      return;
    }
    if (commands.length === 0) return;
    store.getState().dispatch({ op: "batch", label, commands }, label);
  };

  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <p className="text-sm font-medium text-foreground">{nodeIds.length} nodes selected</p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Line them up, space them evenly, or let the calls between them decide.
        </p>
      </div>

      <TooltipProvider>
        <div className="flex flex-col gap-2">
          <div className="flex gap-1">
            {ALIGNMENTS.map(({ edge, label, icon }) => (
              <ArrangeAction
                key={edge}
                label={label}
                icon={icon}
                onSelect={() => {
                  apply(
                    (_, positions) => alignNodes(positions, nodeIds, edge),
                    label.toLowerCase(),
                  );
                }}
              />
            ))}
          </div>

          <div className="flex gap-1">
            {DISTRIBUTIONS.map(({ axis, label, icon }) => (
              <ArrangeAction
                key={axis}
                label={label}
                icon={icon}
                // Two nodes already have one gap, and there is nothing between
                // them to even out — the button would always be a no-op.
                disabled={nodeIds.length < 3}
                onSelect={() => {
                  apply(
                    (_, positions) => distributeNodes(positions, nodeIds, axis),
                    label.toLowerCase(),
                  );
                }}
              />
            ))}
          </div>
        </div>
      </TooltipProvider>

      <Button variant="outline" size="sm" className="self-start" onClick={arrange}>
        <Workflow aria-hidden />
        Arrange by flow
      </Button>

      <p className="text-sm leading-relaxed text-muted-foreground-subtle">
        Arranging by flow reads the calls between the selected nodes only, and keeps the group where
        it already sits. The same button on the bar above lays out the whole design.
      </p>
    </div>
  );
}

function ArrangeAction({ label, icon, onSelect, disabled = false }: ArrangeActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label={label}
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            onClick={onSelect}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
