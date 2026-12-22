"use client";

import { planConnectEnds } from "@/board/interaction/connect-edge";
import { buildEdgeSelection } from "@/board/store";
import { Button } from "@/components/ui/button";

import { useDesignStore } from "../design-provider";
import { useInteraction, useInteractionStore } from "../interaction-provider";
import { components } from "../registry";

interface SecondEdgeOfferProps {
  edgeId: string;
}

/**
 * Shown on the edge that a pull found already there: the pull selected it rather than draw the
 * same call twice, and this draws the second edge when that is what the pull meant.
 */
export function SecondEdgeOffer({ edgeId }: SecondEdgeOfferProps) {
  const designStore = useDesignStore();
  const interactionStore = useInteractionStore();
  const offer = useInteraction((state) =>
    state.secondEdgeOffer?.edgeId === edgeId ? state.secondEdgeOffer : undefined,
  );
  if (!offer) return null;

  const addSecondEdge = () => {
    const secondEdgeId = crypto.randomUUID();
    const commands = planConnectEnds(
      offer.ends,
      secondEdgeId,
      designStore.getState().design,
      components,
    );
    designStore.getState().dispatch({ op: "batch", label: "connected", commands }, "connected");
    interactionStore.getState().setSelection(buildEdgeSelection(secondEdgeId));
  };

  return (
    <div className="flex items-center justify-between gap-3 pt-2">
      <p role="status" className="text-sm text-muted-foreground">
        Already connected.
      </p>
      <Button variant="outline" size="sm" onClick={addSecondEdge}>
        Add a second edge
      </Button>
    </div>
  );
}
