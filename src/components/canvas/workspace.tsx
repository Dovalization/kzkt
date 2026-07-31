"use client";

import dynamic from "next/dynamic";

import { Inspector } from "./inspector";

/**
 * The client boundary.
 *
 * `"use client"` alone would not be enough for the board: Next still evaluates
 * client modules during prerender, and `board.tsx` reaches `pixi.js`, which
 * touches `window.devicePixelRatio` at import. `ssr: false` is what actually
 * keeps it off the server — and it is only available inside a Client Component,
 * which is why this file exists between `page.tsx` and the board rather than
 * the page importing the board directly.
 */
const Board = dynamic(() => import("./board").then((module) => module.Board), { ssr: false });

export function Workspace() {
  return (
    <div className="workspace">
      <Board />
      <Inspector />
    </div>
  );
}
