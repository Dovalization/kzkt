import { getFooterDrop } from "@/board/node-frame";

import { easeOutCubic } from "./easing";

/** How long a footer takes to open or to close. */
const FOOTER_MS = 180;

/** How long a footer stays open after its last badge goes, so a card on a threshold does not flutter. */
const HOLD_MS = 300;

export interface FooterFrame {
  /** How far a node's drawn bottom sits below its card, in world units, eased. */
  getDrop: (nodeId: string) => number;
  /** How far a node's footer is open, 0 to 1, before easing. The badges fade on it. */
  getOpening: (nodeId: string) => number;
  /** Whether any footer is still opening, closing or held, so the board needs another frame. */
  isMoving: boolean;
}

interface FooterInput {
  deltaMs: number;
  /** The nodes that carry at least one badge this frame. */
  withBadges: ReadonlySet<string>;
  /** Every node drawn this frame. A node seen for the first time starts settled. */
  present: readonly string[];
}

const getSteppedValue = (current: number, target: number, step: number): number =>
  current < target ? Math.min(target, current + step) : Math.max(target, current - step);

export const createFooterEase = () => {
  const openings = new Map<string, number>();
  const holdLeftMs = new Map<string, number>();

  return {
    step: ({ deltaMs, withBadges, present }: FooterInput): FooterFrame => {
      const presentIds = new Set(present);
      [...openings.keys()]
        .filter((id) => !presentIds.has(id))
        .forEach((id) => {
          openings.delete(id);
          holdLeftMs.delete(id);
        });

      const isMoving = present
        .map((id) => {
          const hasBadges = withBadges.has(id);
          const holdLeft = hasBadges ? HOLD_MS : Math.max(0, (holdLeftMs.get(id) ?? 0) - deltaMs);
          holdLeftMs.set(id, holdLeft);

          const target = hasBadges || holdLeft > 0 ? 1 : 0;
          const current = openings.get(id) ?? target;
          const next = getSteppedValue(current, target, deltaMs / FOOTER_MS);
          openings.set(id, next);

          const isHolding = !hasBadges && holdLeft > 0;
          return next !== target || isHolding;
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
