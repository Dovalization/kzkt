"use client";

import { AttemptProvider } from "./attempt-provider";
import { DesignProvider } from "./design-provider";
import { FindingsProvider } from "./findings-provider";
import { InteractionProvider } from "./interaction-provider";
import { RealtimeProvider } from "./realtime-provider";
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
 *   Design       the document, and the store that mutates it
 *   Interaction  camera, selection, traffic factor — kept in a store of its
 *                own so none of it can reach the document (see that file)
 *   Realtime     the room: presence, cursors, locks — reconciles the two above,
 *                which is why it sits under both and not between them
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
 *
 * Attempt and Findings look mergeable and are not. `AttemptState` folds in
 * `costRate`, which a keystroke-buffered field in `scenario-log.tsx` moves, so
 * one shared value would re-render every findings reader — the board included —
 * on each character typed into it. The split is buying render isolation, not
 * tidiness.
 *
 * The registry is deliberately NOT one of these. It was briefly a sixth
 * provider; it held a module constant, so it bought nothing at runtime and cost
 * seven dependency arrays that had to list values which never change.
 * `registry.ts` is the single import site instead, and `eslint.config.ts`
 * enforces that.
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
    <DesignProvider scene={scene} isSignedIn={isSignedIn} readOnly={readOnly}>
      <InteractionProvider>
        {/* Inside BOTH stores it joins up, and outside everything else because
            presence is not a solve input. It applies relayed commands to the
            document, and it claims a lock for whatever the selection names —
            which is what moved it in here from between the two: the lock IS the
            selection (`docs/MILESTONE-17.md`, step 5), so the seam has to be
            able to read one and write the other.

            A scenario passes no id and therefore joins no room — its row is
            scratch state for an attempt, not a shared document. */}
        <RealtimeProvider designId={scene.name === "design" ? scene.design.id : undefined}>
          <SolutionProvider>
            <AttemptProvider isSignedIn={isSignedIn}>
              <FindingsProvider>{children}</FindingsProvider>
            </AttemptProvider>
          </SolutionProvider>
        </RealtimeProvider>
      </InteractionProvider>
    </DesignProvider>
  );
}
