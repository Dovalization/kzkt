"use client";

import { Workflow } from "lucide-react";

import { arrangeByFlow } from "@/board/arrange";
import { movesTo } from "@/board/interaction/move-command";
import { resolvePositions } from "@/board/layout";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { useDesign, useDesignStore } from "./design-provider";
import { useInteractionStore } from "./interaction-provider";

import type { Command } from "kzkt/design/history";

/**
 * The whole design, laid out by the calls between its nodes.
 *
 * The same `arrangeByFlow` the inspector offers on a multi-selection, run over
 * every node — which the panel's own closing line already told people to do by
 * hand ("select everything to lay out the whole design"). A board grows one
 * node at a time and each one lands where a click put it, so the arrangement
 * nobody chose is the common case rather than the exception; making it a
 * selection-gated panel action put the fix behind knowing it was there.
 *
 * It does NOT reframe. `arrangeByFlow` translates its result back onto the
 * centre the nodes started from precisely so the camera survives, and a frame
 * on top would spend that. The frame button is the next one along.
 *
 * **It drops every aimed side, in the same batch.** A pinned side is a decision
 * about a layout, and this replaces the layout: an edge pulled from a node's
 * left because its target was on the left keeps leaving on the left after the
 * target moves to the right, and then runs backwards under its own card. Asking
 * the calls to decide the positions and not the routes is half an answer.
 */
const LABEL = "Lay the design out by flow";

export function AutoLayoutControl() {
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

  const layOut = () => {
    const { design, dispatch } = store.getState();
    const positions = resolvePositions(design);
    const laid = arrangeByFlow(
      design,
      positions,
      design.nodes.map((node) => node.id),
    );
    const moves = movesTo(design, positions, laid, interaction.getState().snapStep);
    const unpinned: Command[] = Object.keys(design.routes ?? {}).map((edgeId) => ({
      op: "unsetEdgeRoute",
      edgeId,
    }));
    const commands = [...moves, ...unpinned];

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
              onClick={layOut}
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
