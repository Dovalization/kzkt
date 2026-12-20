"use client";

import { useState } from "react";
import dynamic from "next/dynamic";

import { Sidebar, SidebarContent, SidebarProvider } from "@/components/ui/sidebar";
import { useIsNarrowScreen } from "@/hooks/use-narrow-screen";

import { setOpensInspectorOnSelect, useOpensInspectorOnSelect } from "./board-preferences";
import { BottomPanel, BottomPanelProvider, useBottomPanel } from "./bottom-panel";
import { CanvasHeader } from "./canvas-header";
import { CanvasProviders } from "./canvas-providers";
import { Inspector } from "./inspector";
import { InspectorSheetButton } from "./inspector-sheet-button";
import { InspectorToggle } from "./inspector-toggle";
import { useInteraction } from "./interaction-provider";
import { NarrowScreenNotice } from "./narrow-screen-notice";
import { StatusBar } from "./status-bar";
import { TrafficBar } from "./traffic-bar";
import { TrafficStrip } from "./traffic-strip";

import type { CanvasScene } from "@/app/scenes";
import type { CSSProperties, ReactNode } from "react";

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

/**
 * The slot the inspector occupies, which is wider than the inspector.
 *
 * `--inspector-width` is the app's own token and stays the source of truth for
 * the panel; the extra `1rem` is the `p-2` the floating variant puts around it,
 * counted once for each side. Sizing the slot rather than the panel is what
 * keeps the margin from eating into the fields — 360px is the width the
 * inspector was laid out at, with or without a gap around it.
 */
const SIDEBAR_STYLE = {
  "--sidebar-width": "calc(var(--inspector-width) + 1rem)",
} as CSSProperties;

interface InspectorSidebarProps {
  children: ReactNode;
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
 * The inspector follows the selection — open when there is something to
 * inspect, closed when there is not.
 *
 * **This is what lets the board's opening camera ignore the panel.** A design
 * nobody has clicked has the whole width, so `fitToDesign` frames against what
 * is actually visible rather than budgeting for a quarter of the board that is
 * usually empty.
 *
 * Adjusted during render rather than in an effect, which is React's own
 * "adjust state when something changes" pattern and the one `useTextBuffer`
 * already uses here: an effect would paint the panel once at the old width and
 * then correct it, and mirroring derived state in `useEffect` is what
 * `check-code-style`'s ST002 exists to refuse.
 *
 * Keyed on WHETHER anything is selected rather than on what, so moving between
 * two nodes does not reopen a panel somebody closed on purpose — and
 * `onOpenChange` keeps the toggle in `InspectorToggle` working between changes.
 */
function InspectorSidebar({ children }: InspectorSidebarProps) {
  /*
   * Two things give the panel something to say, and the palette is the second.
   * A highlighted catalogue entry is not a selection — nothing is placed — but
   * it is the one thing the user is looking at while the palette is open, and
   * a panel that stayed shut through it would put a component's caveats behind
   * a control nobody opens mid-flow.
   *
   * A card in hand is NOT a subject. The panel is 360 px over the right of the
   * board, so a carry that opened it would cover the place the card is aimed
   * at (A77). The placed node becomes the selection, and that opens it.
   */
  const hasSubject = useInteraction(
    (state) =>
      state.selection.nodes.size + state.selection.edges.size + state.selection.groups.size > 0 ||
      state.previewedComponent !== undefined,
  );
  // Closed on arrival: nothing is selected, so there is nothing to show, and an
  // empty panel over a quarter of the board is worse than no panel.
  const [isOpen, setIsOpen] = useState(false);
  const [lastSubject, setLastSubject] = useState(hasSubject);
  // Whether a selection should bring it BACK, which the session already honoured
  // between selections and lost on every reload. See `board-preferences.ts`.
  const opensOnSelect = useOpensInspectorOnSelect();

  if (lastSubject !== hasSubject) {
    setLastSubject(hasSubject);
    setIsOpen(hasSubject && opensOnSelect);
  }

  const onOpenChange = (open: boolean) => {
    setIsOpen(open);
    // Only while there is something to show. Closing on a bare board is the
    // panel getting out of the way, not an instruction about future selections.
    if (hasSubject) setOpensInspectorOnSelect(open);
  };

  return (
    <SidebarProvider
      open={isOpen}
      onOpenChange={onOpenChange}
      style={SIDEBAR_STYLE}
      className="h-full min-h-0 flex-col"
    >
      {children}
    </SidebarProvider>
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
