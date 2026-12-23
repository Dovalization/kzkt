"use client";

import { planResetEdgeRoute } from "@/board/interaction/route-commands";
import { Button } from "@/components/ui/button";

import { useDesign, useDesignStore } from "../design-provider";
import { components } from "../registry";

import type { EdgeRoute } from "kzkt/design/design";

interface EdgeRouteRowProps {
  edgeId: string;
}

/** A port or a bend is the user's. A side alone is what the board chose, or what a reset left. */
const isDrawnByHand = (route: EdgeRoute): boolean =>
  (route.waypoints?.length ?? 0) > 0 ||
  route.from?.slot !== undefined ||
  route.to?.slot !== undefined;

const describeRoute = (route: EdgeRoute): string => {
  const bendCount = route.waypoints?.length ?? 0;
  if (bendCount === 0) return "drawn by you";
  const bends = bendCount === 1 ? "bend" : "bends";
  return `drawn by you, ${String(bendCount)} ${bends}`;
};

/** How the edge is drawn, only where somebody drew it, with the way back to the board's route. */
export function EdgeRouteRow({ edgeId }: EdgeRouteRowProps) {
  const store = useDesignStore();
  const route = useDesign((state) => state.design.routes?.[edgeId]);
  if (!route || !isDrawnByHand(route)) return null;

  const words = describeRoute(route);
  const resetRoute = () => {
    const reset = planResetEdgeRoute(store.getState().design, edgeId, components);
    if (reset) store.getState().dispatch(reset.command, reset.label);
  };

  return (
    <div data-slot="edge-route" className="col-span-full flex items-center gap-3 text-sm">
      <span className="text-muted-foreground">Route</span>
      <span className="ml-auto min-w-0 truncate text-foreground">{words}</span>
      <Button variant="outline" size="sm" aria-label="Reset route" onClick={resetRoute}>
        Reset
      </Button>
    </div>
  );
}
