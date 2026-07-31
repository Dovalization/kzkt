"use client";

import dynamic from "next/dynamic";

import { Inspector } from "./inspector";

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
}

export function Workspace({ account }: WorkspaceProps) {
  return (
    <div className="workspace">
      <Board />
      <aside className="flex flex-col overflow-y-auto border-l border-border bg-card">
        <div className="border-b border-border p-4 empty:hidden">{account}</div>
        <Inspector />
      </aside>
    </div>
  );
}
