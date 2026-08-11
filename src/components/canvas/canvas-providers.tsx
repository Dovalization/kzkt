"use client";

import { AttemptProvider } from "./attempt-provider";
import { DesignProvider } from "./design-provider";
import { FindingsProvider } from "./findings-provider";
import { InteractionProvider } from "./interaction-provider";
import { RegistryProvider } from "./registry-provider";
import { SolutionProvider } from "./solution-provider";

import type { CanvasScene } from "@/app/scenes";
import type { ReactNode } from "react";

/**
 * The contexts a canvas runs on, in the one order they work in.
 *
 * Extracted because the nest was being written out by hand in three places and
 * the copies could disagree. That is worse than duplication: a test that nests
 * them itself proves its own arrangement works, not the app's, so reordering
 * them in `workspace.tsx` would leave every test green. Mounting this is the
 * only way a test exercises what actually ships.
 *
 * **The order is load-bearing and the nesting is the dependency graph.** Each
 * layer reads the one outside it and none reads inward:
 *
 *   Registry     the definitions — outermost, since Design seeds from them
 *   Design       the document, and the store that mutates it
 *   Interaction  camera, selection, traffic factor — kept in a store of its
 *                own so none of it can reach the document (see that file)
 *   Solution     solve(design, workload, trafficFactor) — needs both above
 *   Attempt      what has been submitted, and whether findings are showing —
 *                submitting freezes the solve input, so it reads Solution
 *   Findings     rules over the solution, gated by Attempt
 *
 * They stay five rather than collapsing, and each split has its reason recorded
 * where it lives. Briefly: the two stores have different lifetimes, since the
 * document is persisted and undone and the camera is neither; rules are not
 * solver output, so hiding them behind a name that promises the solver's answer
 * would misdescribe both; and what has been submitted outlives any one solve.
 */
interface CanvasProvidersProps {
  children: ReactNode;
  scene: CanvasScene;
  /** Threaded to `DesignProvider` and `AttemptProvider`, the two that persist. */
  isSignedIn?: boolean;
  /** Threaded to `DesignProvider` alone — see `DesignStoreState.readOnly`. */
  readOnly?: boolean;
}

export function CanvasProviders({
  children,
  scene,
  isSignedIn = true,
  readOnly = false,
}: CanvasProvidersProps) {
  return (
    <RegistryProvider>
      <DesignProvider scene={scene} isSignedIn={isSignedIn} readOnly={readOnly}>
        <InteractionProvider>
          <SolutionProvider>
            <AttemptProvider isSignedIn={isSignedIn}>
              <FindingsProvider>{children}</FindingsProvider>
            </AttemptProvider>
          </SolutionProvider>
        </InteractionProvider>
      </DesignProvider>
    </RegistryProvider>
  );
}
