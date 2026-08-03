"use client";

import dynamic from "next/dynamic";

import { FindingsPanel } from "./findings-panel";
import { FindingsProvider } from "./findings-provider";
import { HistoryTimeline } from "./history-timeline";
import { Inspector } from "./inspector";
import { InteractionProvider } from "./interaction-provider";
import { SaveButton } from "./save-button";
import { SceneProvider } from "./scene-provider";
import { SolutionProvider } from "./solution-provider";
import { TrafficBar } from "./traffic-bar";

import type { Scene, WorkloadSpec } from "@/engine/schema";
import type { ReactNode } from "react";

/**
 * The client boundary.
 *
 * `"use client"` alone would not be enough for the board: Next still evaluates
 * client modules during prerender, and `board.tsx` reaches `pixi.js`, which
 * touches `window` at import. `ssr: false` is what actually keeps it off the
 * server — and it is only available inside a Client Component, which is why
 * this file exists between `page.tsx` and the board rather than the page
 * importing the board directly.
 */
const Board = dynamic(() => import("./board").then((module) => module.Board), { ssr: false });

interface WorkspaceProps {
  /**
   * Rendered on the server and handed through as a node. A Client Component
   * cannot import a Server Component, but it can be given one — which is what
   * keeps session reads off the client entirely.
   */
  account: ReactNode;
  /**
   * Spelled `| undefined` rather than left to `?` alone, so the page can pass
   * the result of a lookup straight through. Under
   * `exactOptionalPropertyTypes` an optional prop refuses an explicit
   * `undefined`, which forces callers into a conditional spread to express the
   * same thing.
   */
  design?: OpenDesign | undefined;
}

/**
 * A design opened from the cloud: the row's id, and the document to start from.
 *
 * The workload is absent for a design saved before it was stored, not for one
 * that has none — every solve needs a workload, so the provider supplies a
 * default rather than treating this as an empty traffic model.
 */
export interface OpenDesign {
  id: string;
  scene: Scene;
  workload?: WorkloadSpec | undefined;
}

export function Workspace({ account, design }: WorkspaceProps) {
  return (
    <SceneProvider design={design}>
      <InteractionProvider>
        <SolutionProvider>
          <FindingsProvider>
            <div className="workspace">
              <TrafficBar />
              <Board />
              <HistoryTimeline />
              {/*
                Two regions, and only the top one scrolls. The findings panel is
                pinned to the bottom and sized by its own content, so opening it
                takes room from the inspector rather than lengthening the column
                — which is what "expands upward" has to mean inside a grid cell
                of fixed height. `min-h-0` on both is what lets a flex child
                shrink below its content instead of pushing the aside taller.
              */}
              <aside className="inspector-pane flex min-h-0 flex-col border-l border-border bg-card">
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="border-b border-border p-4 empty:hidden">{account}</div>
                  {design && (
                    <div className="border-b border-border p-4">
                      <SaveButton designId={design.id} />
                    </div>
                  )}
                  <Inspector />
                </div>
                <FindingsPanel />
              </aside>
            </div>
          </FindingsProvider>
        </SolutionProvider>
      </InteractionProvider>
    </SceneProvider>
  );
}
