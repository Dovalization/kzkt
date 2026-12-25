"use client";

import { useCallback, useEffect, useRef } from "react";

import { AttemptProvider } from "@/components/canvas/attempt-provider";
import { Board } from "@/components/canvas/board";
import { BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { DesignProvider, useDesignStore } from "@/components/canvas/design-provider";
import { FindingsProvider } from "@/components/canvas/findings-provider";
import { InteractionProvider, useInteractionStore } from "@/components/canvas/interaction-provider";
import { SolutionProvider } from "@/components/canvas/solution-provider";

import { LandingTrafficBar } from "./landing-traffic-bar";

import type { LandingExample } from "./landing-example";
import type { BoardLight } from "@/board/light";
import type { Camera } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

/** What the page's scroll can do to the board once it has drawn. */
export interface StageControls {
  setCamera: (camera: Camera) => void;
  setLight: (light: BoardLight | undefined) => void;
  setTraffic: (factor: number) => void;
  showDesign: (design: Design) => void;
  /** Starts the flow on the edges, unless the user asked for less motion. */
  startFlow: () => void;
  /** Stops the flow, for a board that nobody can see. */
  stopFlow: () => void;
}

interface LandingStageProps {
  example: LandingExample;
  buildCamera: (host: HTMLElement) => Camera;
  onReady: (controls: StageControls) => void;
  /** The breaking points the bar pins, from the story; none until it is back. */
  points: readonly BreakingPoint[];
  railEnd: number;
}

/** The real board, in the app's providers, drawn for the user to watch rather than to edit. */
export function LandingStage({
  example,
  buildCamera,
  onReady,
  points,
  railEnd,
}: LandingStageProps) {
  return (
    <DesignProvider scene={example.scene}>
      <InteractionProvider>
        <SolutionProvider>
          <AttemptProvider>
            <FindingsProvider>
              <BottomPanelProvider>
                <WatchedBoard
                  example={example}
                  buildCamera={buildCamera}
                  onReady={onReady}
                  points={points}
                  railEnd={railEnd}
                />
              </BottomPanelProvider>
            </FindingsProvider>
          </AttemptProvider>
        </SolutionProvider>
      </InteractionProvider>
    </DesignProvider>
  );
}

function WatchedBoard({ example, buildCamera, onReady, points, railEnd }: LandingStageProps) {
  const interaction = useInteractionStore();
  const designStore = useDesignStore();
  const shownDesign = useRef<Design>(example.design);

  useEffect(() => {
    interaction.getState().setAnimating(false);
  }, [interaction]);

  const handleFirstFrame = useCallback(() => {
    onReady({
      setCamera: (camera) => interaction.getState().setCamera(camera),
      setLight: (light) => interaction.getState().setLight(light),
      setTraffic: (factor) => {
        if (interaction.getState().trafficFactor !== factor) {
          interaction.getState().setTrafficFactor(factor);
        }
      },
      showDesign: (design) => {
        if (shownDesign.current === design) return;
        shownDesign.current = design;
        designStore.getState().load(design, example.workload);
      },
      startFlow: () => {
        const isStill =
          interaction.getState().isSoftwareRenderer ||
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!isStill) interaction.getState().setAnimating(true);
      },
      stopFlow: () => interaction.getState().setAnimating(false),
    });
  }, [designStore, example.workload, interaction, onReady]);

  return (
    <>
      <div className="absolute inset-0">
        <Board
          isInteractive={false}
          isGroundless
          showsHeadline
          buildCamera={buildCamera}
          onFirstFrame={handleFirstFrame}
        />
      </div>
      <LandingTrafficBar points={points} railEnd={railEnd} />
    </>
  );
}
