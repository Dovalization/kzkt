/** A box on the page, in viewport pixels. */
export type PageRect = Pick<DOMRectReadOnly, "left" | "top" | "right" | "bottom">;

interface PagePoint {
  x: number;
  y: number;
}

/** Corners of the bolt's route are rounded by this many pixels. */
const CORNER_PX = 14;

/** The bolt leaving the logo: along the line of its foot, then down into the traffic knob. */
export const planLeaveRoute = (foot: PagePoint, knob: PagePoint): string =>
  `M${foot.x} ${foot.y}H${knob.x + CORNER_PX}Q${knob.x} ${foot.y} ${knob.x} ${foot.y + CORNER_PX}V${knob.y}`;

/** The struck request: down from the knob below the bar, across, and down onto the first card. */
export const planOutRoute = (struck: PagePoint, barBottom: number, card: PageRect): string => {
  const cardX = (card.left + card.right) / 2;
  const turnY = barBottom + 23;
  const side = cardX < struck.x ? -1 : 1;
  return `M${struck.x} ${barBottom}V${turnY - 12}Q${struck.x} ${turnY} ${struck.x + side * 12} ${turnY}H${cardX - side * 13}Q${cardX} ${turnY} ${cardX} ${turnY + 13}V${card.top - 10}`;
};
