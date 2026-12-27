"use client";

import dynamic from "next/dynamic";

import { Sidebar, SidebarContent } from "@/components/ui/sidebar";
import { useIsNarrowScreen } from "@/hooks/use-narrow-screen";

import { BottomPanel, BottomPanelProvider, useBottomPanel } from "./bottom-panel";
import { CanvasHeader } from "./canvas-header";
import { CanvasProviders } from "./canvas-providers";
import { DeletionAnnouncement } from "./deletion-announcement";
import { Inspector } from "./inspector";
import { InspectorSheetButton } from "./inspector-sheet-button";
import { InspectorSidebar } from "./inspector-sidebar";
import { InspectorToggle } from "./inspector-toggle";
import { useInteraction } from "./interaction-provider";
import { NarrowScreenNotice } from "./narrow-screen-notice";
import { StatusBar } from "./status-bar";
import { TrafficBar } from "./traffic-bar";
import { TrafficStrip } from "./traffic-strip";

import type { CanvasScene } from "@/app/scenes";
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

interface CanvasProps {
  /**
   * Rendered on the server and handed through as a node. A Client Component
   * cannot import a Server Component, but it can be given one — which is what
   * keeps session reads off the client entirely.
   */
  account: ReactNode;
  /** Controls for the header, beside the legend. Rendered inside the providers. */
  actions?: ReactNode;
  /** Which of the three canvases this is — see `CanvasScene`. */
  scene: CanvasScene;
  /**
   * What the file says about itself — the commit it was read at, and any mark
   * on how it was written. Server-rendered and handed through like `account`,
   * and shown at the right-hand end of the status bar, which is where an editor
   * puts facts about the thing you are looking at.
   */
  provenance?: ReactNode;
}

export function Canvas({ account, actions, scene, provenance }: CanvasProps) {
  const isNarrowScreen = useIsNarrowScreen();

  return (
    <CanvasProviders scene={scene}>
      {/*
        A column, not the provider's default row: the header spans the page,
        and everything else is the canvas grid under it.

        `min-h-svh` is the provider's own default and wrong here — the
        canvas is a fixed-height shell whose board shrinks to fit rather
        than a page that grows with its content, and a minimum taller than the
        viewport would scroll the whole thing.
      */}
      <InspectorSidebar>
        <CanvasHeader account={account} actions={actions} />

        <NarrowScreenNotice isShown={isNarrowScreen} />
        <DeletionAnnouncement />

        {/* The panel's tab state is shared with the status bar, whose issue
            count opens it — the same control an editor puts in the same place. */}
        <BottomPanelProvider>
          <main className="canvas">
            <TrafficBar />
            <TrafficStrip />
            <Board />

            <InspectorPanel />

            {/* Below 768 px the inspector is a sheet, and its own toggle is inside it. */}
            <div className="relative z-10 col-start-1 row-start-2 m-2 self-start justify-self-end md:hidden">
              <InspectorSheetButton />
            </div>

            <BottomPanel />
            <StatusBar provenance={provenance} />
          </main>
        </BottomPanelProvider>
      </InspectorSidebar>
    </CanvasProviders>
  );
}

/**
 * Keyed on what the inspector describes, so a new subject opens at its top and
 * not at the scroll of the last one (A32).
 */
function InspectorScroll() {
  const subjectKey = useInteraction(
    (state) =>
      state.previewedComponent ??
      [...state.selection.nodes, ...state.selection.edges, ...state.selection.groups].join(","),
  );

  return (
    <SidebarContent
      key={subjectKey}
      className="scroll-cue min-h-0 overflow-y-auto [--scroll-cue-surface:var(--sidebar)]"
    >
      <Inspector />
    </SidebarContent>
  );
}

/**
 * The inspector, over the board's cell and above the bottom panel.
 *
 * A child of the grid, and placed into the board's own cell by `globals.css`, which is what makes
 * it overlay the canvas without reaching the traffic bar above it. The bottom panel overlays the
 * foot of the same cell, so the height stops at the top of that panel.
 *
 * `floating` for the same reason: a panel that hovers over the board reads as being *about* what
 * is under it, where one flush to three edges reads as a wall the board stops at. It is also what
 * supplies the inset and the rounded corners — the variant's own `p-2` around a `rounded-lg` inner
 * card.
 *
 * `offcanvas` rather than `icon`: an inspector has no meaningful icon-only state — it is a stack of
 * fields about a selection, not a nav menu whose entries survive as glyphs.
 *
 * `absolute` replaces the `fixed` the component ships with, so it sits in that cell rather than the
 * viewport.
 */
function InspectorPanel() {
  const { panelHeight } = useBottomPanel();
  const size = {
    top: "var(--traffic-strip-height, 0px)",
    height: `calc(100% - ${String(panelHeight)}px - var(--traffic-strip-height, 0px))`,
  };

  return (
    <Sidebar
      side="right"
      variant="floating"
      collapsible="offcanvas"
      className="absolute"
      style={size}
    >
      {/* Outside the scrolling region below, so it stays put rather than scrolling away with the
          fields. */}
      <InspectorToggle />

      {/* One scrolling region: the findings left the sidebar for the traffic bar and then, in
          Phase 18, for the panel at the bottom. `min-h-0` is still what lets it shrink below its
          content instead of growing the panel. */}
      <InspectorScroll />
    </Sidebar>
  );
}
