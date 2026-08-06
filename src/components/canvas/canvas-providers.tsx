"use client";

import { DesignProvider } from "./design-provider";
import { FindingsProvider } from "./findings-provider";
import { InteractionProvider } from "./interaction-provider";
import { SolutionProvider } from "./solution-provider";

import type { CanvasScene } from "@/app/scenes";
import type { ReactNode } from "react";

/**
 * The four contexts a canvas runs on, in the one order they work in.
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
 *   Design       the document, and the store that mutates it
 *   Interaction  camera, selection, traffic factor — kept in a store of its
 *                own so none of it can reach the document (see that file)
 *   Solution     solve(design, workload, trafficFactor) — needs both above
 *   Findings     rules over the solution — needs the solve to have happened
 *
 * They stay four rather than collapsing into one or two, and both splits have
 * reasons recorded where they live. Briefly: the two stores have different
 * lifetimes, since the document is persisted and undone and the camera is
 * neither; and rules are not solver output, so hiding them behind a name that
 * promises the solver's answer would misdescribe both.
 */
interface CanvasProvidersProps {
  children: ReactNode;
  scene: CanvasScene;
}

export function CanvasProviders({ children, scene }: CanvasProvidersProps) {
  return (
    <DesignProvider scene={scene}>
      <InteractionProvider>
        <SolutionProvider>
          <FindingsProvider>{children}</FindingsProvider>
        </SolutionProvider>
      </InteractionProvider>
    </DesignProvider>
  );
}
