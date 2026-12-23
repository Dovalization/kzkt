"use client";

import { AttemptProvider } from "./attempt-provider";
import { DesignProvider } from "./design-provider";
import { FindingsProvider } from "./findings-provider";
import { HeadroomProvider } from "./headroom-provider";
import { InteractionProvider } from "./interaction-provider";
import { KeptMarkKeeper } from "./kept-mark-keeper";
import { SelectionKeeper } from "./selection-keeper";
import { SolutionProvider } from "./solution-provider";

import type { CanvasScene } from "@/app/scenes";
import type { ReactNode } from "react";

/**
 * The contexts a canvas runs on, in the one order they work in.
 *
 * **The order is load-bearing and the nesting is the dependency graph.** Each
 * layer reads the one outside it and none reads inward:
 *
 *   Design       the document, and the store that mutates it
 *   Interaction  camera, selection, traffic factor — kept in a store of its
 *                own so none of it can reach the document (see that file)
 *   Solution     solve(design, workload, trafficFactor) — needs both above
 *   Attempt      what has been submitted, and whether findings are showing —
 *                submitting freezes the solve input, so it reads Solution
 *   Findings     rules over the solution, gated by Attempt
 *
 * Attempt and Findings look mergeable and are not. `AttemptState` folds in
 * `usdPerCostUnit`, which a keystroke-buffered field in `scenario-panel.tsx` moves, so
 * one shared value would re-render every findings reader — the board included —
 * on each character typed into it. The split is buying render isolation, not
 * tidiness.
 *
 * The registry is deliberately NOT one of these: `registry.ts` is the single import site instead, and
 * `eslint.config.ts` enforces that.
 */
interface CanvasProvidersProps {
  children: ReactNode;
  scene: CanvasScene;
}

export function CanvasProviders({ children, scene }: CanvasProvidersProps) {
  return (
    <DesignProvider scene={scene}>
      <InteractionProvider>
        <SelectionKeeper />
        <SolutionProvider>
          <AttemptProvider>
            <FindingsProvider>
              <KeptMarkKeeper />
              <HeadroomProvider>{children}</HeadroomProvider>
            </FindingsProvider>
          </AttemptProvider>
        </SolutionProvider>
      </InteractionProvider>
    </DesignProvider>
  );
}
