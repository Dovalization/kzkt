"use client";

import dynamic from "next/dynamic";

import { Sidebar, SidebarContent, SidebarProvider } from "@/components/ui/sidebar";

import { BottomPanel } from "./bottom-panel";
import { CanvasProviders } from "./canvas-providers";
import { Inspector } from "./inspector";
import { InspectorToggle } from "./inspector-toggle";
import { TrafficBar } from "./traffic-bar";
import { WorkspaceHeader } from "./workspace-header";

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

interface WorkspaceProps {
  /**
   * Rendered on the server and handed through as a node. A Client Component
   * cannot import a Server Component, but it can be given one — which is what
   * keeps session reads off the client entirely.
   */
  account: ReactNode;
  /** Which of the three canvases this is — see `CanvasScene`. */
  scene: CanvasScene;
  /**
   * Defaults `true`: every scene but `"scenario"` is already behind
   * `proxy.ts`'s gate by the time this renders. Only `ScenarioPage` passes a
   * real value — see `CanvasProviders`.
   */
  isSignedIn?: boolean;
  /**
   * The `SharePanel`, server-rendered by `[id]/page.tsx` the same way
   * `account` is — absent for a viewer (nothing there for one to do) and for
   * every scene but `"design"` (a scenario isn't a shared document).
   */
  share?: ReactNode;
  /**
   * The `HistoryPanel`, server-rendered alongside `share`. Present for a
   * viewer too, unlike `share` — reading the record is not what this phase
   * gated; authorship is, and the query withholds that.
   */
  history?: ReactNode;
  /** Threaded to `CanvasProviders` — see `DesignStoreState.readOnly`. */
  readOnly?: boolean;
  /** Threaded to the header's `PresenceRoster`. Absent for a scene with no room. */
  selfUserId?: string | undefined;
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

export function Workspace({
  account,
  scene,
  isSignedIn = true,
  share,
  history,
  readOnly = false,
  selfUserId,
}: WorkspaceProps) {
  return (
    <CanvasProviders scene={scene} isSignedIn={isSignedIn} readOnly={readOnly}>
      {/*
        A column, not the provider's default row: the header spans the page,
        and everything else is the workspace grid under it.

        `min-h-svh` is the provider's own default and wrong here — the
        workspace is a fixed-height shell whose board shrinks to fit rather
        than a page that grows with its content, and a minimum taller than the
        viewport would scroll the whole thing.
      */}
      <SidebarProvider style={SIDEBAR_STYLE} className="h-full min-h-0 flex-col">
        <WorkspaceHeader
          account={account}
          share={share}
          history={history}
          readOnly={readOnly}
          selfUserId={selfUserId}
        />

        <div className="workspace">
          <TrafficBar />
          <Board />

          {/*
            A child of the grid, and placed into the board's own cell by
            `globals.css` — which is what makes it overlay the canvas without
            reaching the traffic bar above it or the timeline below.

            `floating` for the same reason: a panel that hovers over the board
            reads as being *about* what is under it, where one flush to three
            edges reads as a wall the board stops at. It is also what supplies
            the inset and the rounded corners — the variant's own `p-2` around
            a `rounded-lg` inner card.

            `offcanvas` rather than `icon`: an inspector has no meaningful
            icon-only state — it is a stack of fields about a selection, not a
            nav menu whose entries survive as glyphs.

            `absolute h-full` replaces the `fixed … h-svh` the component ships
            with, so it fills that cell rather than the viewport. No `!`
            needed: both are single-value Tailwind groups, so the merge drops
            the defaults outright instead of leaving two rules to fight.
          */}
          <Sidebar
            side="right"
            variant="floating"
            collapsible="offcanvas"
            className="absolute h-full"
          >
            {/* Outside the scrolling region below, so it stays put rather
                than scrolling away with the fields. */}
            <InspectorToggle />

            {/*
              One scrolling region: the findings left the sidebar for the
              traffic bar and then, in Phase 18, for the panel at the bottom.
              `min-h-0` is still what lets it shrink below its content instead
              of growing the panel.
            */}
            <SidebarContent className="min-h-0 overflow-y-auto">
              <Inspector />
            </SidebarContent>
          </Sidebar>

          <BottomPanel />
        </div>
      </SidebarProvider>
    </CanvasProviders>
  );
}
