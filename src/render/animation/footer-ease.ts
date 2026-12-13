import { getFooterDrop } from "@/board/node-frame";

import { easeOutCubic } from "./easing";

/** How long a footer's outline takes to open or to close. */
const FOOTER_MS = 180;

export interface FooterFrame {
  /** How far a node's outline reaches below its card, in world units, eased. */
  getDrop: (nodeId: string) => number;
  /** How far a node's outline is open, 0 to 1, before easing. The badges fade on it. */
  getOpening: (nodeId: string) => number;
  /** Whether any outline is still opening or closing, so the board needs another frame. */
  isMoving: boolean;
}

interface FooterInput {
  deltaMs: number;
  /** The nodes whose footer is open — `BoardViewState.openFooterNodeIds`. */
  open: ReadonlySet<string>;
  /** Every node drawn this frame. A node seen for the first time starts settled. */
  present: readonly string[];
}

const getSteppedValue = (current: number, target: number, step: number): number =>
  current < target ? Math.min(target, current + step) : Math.max(target, current - step);

export const createFooterEase = () => {
  const openings = new Map<string, number>();

  return {
    step: ({ deltaMs, open, present }: FooterInput): FooterFrame => {
      const presentIds = new Set(present);
      [...openings.keys()].filter((id) => !presentIds.has(id)).forEach((id) => openings.delete(id));

      const isMoving = present
        .map((id) => {
          const target = open.has(id) ? 1 : 0;
          const current = openings.get(id) ?? target;
          const next = getSteppedValue(current, target, deltaMs / FOOTER_MS);
          openings.set(id, next);
          return next !== target;
        })
        .some(Boolean);

      return {
        getDrop: (nodeId) => getFooterDrop(easeOutCubic(openings.get(nodeId) ?? 0)),
        getOpening: (nodeId) => openings.get(nodeId) ?? 0,
        isMoving,
      };
    },
  };
};
