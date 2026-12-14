"use client";

import { Workflow } from "lucide-react";

import { planArrange } from "@/board/interaction/arrange-commands";
import { resolvePositions } from "@/board/layout";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { useDesign, useDesignStore } from "./design-provider";
import { useInteractionStore } from "./interaction-provider";
import { components } from "./registry";

/**
 * The whole design, laid out by the calls between its nodes: the `buildFlowArrangement` that the
 * inspector offers on a multi-selection, run over every node.
 *
 * It does NOT reframe. `buildFlowArrangement` translates its result back onto the centre the nodes
 * started from so that the camera survives, and a frame on top would spend that.
 *
 * It chooses every side again, in the same batch, and writes the new sides down. A side is a decision
 * about a layout, and this replaces the layout: an edge pulled from the left of a node keeps leaving
 * on the left after the target moves to the right, and then runs backwards under its own card.
 */
const LABEL = "Arrange by flow";

export function ArrangeControl() {
  const store = useDesignStore();
  const interaction = useInteractionStore();

  /*
   * The COUNT, not the design.
   *
   * Nothing drawn here depends on the document beyond whether there is enough
   * of it to arrange, and a selector over the whole design would re-render the
   * chrome on every command — the cost the dirty-set board exists to avoid.
   */
  const nodeCount = useDesign((state) => state.design.nodes.length);

  const arrangeByFlow = () => {
    const { design, dispatch } = store.getState();
    const { commands } = planArrange(
      design,
      resolvePositions(design),
      design.nodes.map((node) => node.id),
      interaction.getState().snapStep,
      components,
    );

    if (commands.length === 0) return;
    dispatch({ op: "batch", label: "arranged by flow", commands }, "arranged by flow");
  };

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={LABEL}
              variant="outline"
              size="icon-sm"
              className="shrink-0"
              // Two nodes with nothing between them are already laid out, and
              // one cannot be.
              disabled={nodeCount < 2}
              onClick={arrangeByFlow}
            />
          }
        >
          <Workflow aria-hidden />
        </TooltipTrigger>
        <TooltipContent>{LABEL}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
