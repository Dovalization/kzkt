import { GRID_STEP } from "@/board/grid";
import { nodeBounds } from "@/board/node-geometry";

import type { Point } from "@/board/projection";
import type { EdgeSide as Side } from "kzkt/design/design";

/**
 * Where things sit ALONG one side of a card.
 *
 * Split out of `edge-anchors.ts` on that file's line budget, and the seam is a real one:
 * everything here answers "given a side, where on it" with no notion of an edge, a claim
 * or a document. `edge-anchors` decides WHICH side each end takes and how many share it;
 * this decides where they land once that is settled.
 *
 * It is also what `edge-slots.ts` needs and nothing else from over there, so the
 * candidate dots and the committed anchors now share a module rather than a comment
 * saying they call the same function.
 */
/**
 * Slots along one side, spread symmetrically about its centre.
 *
 * One edge sits in the middle; two sit at a third and two thirds; n divide the
 * side into n+1. The order is the caller's — it sorts along the side's own axis
 * so lines do not cross between the card and the fan — and this only decides
 * how far apart they sit.
 *
 * **This reverses the previous rule and is worth knowing why.** Each slot used
 * to ASK for the coordinate its far end sat at, and the answers were then
 * separated: an edge that wanted somewhere nobody else did got it exactly,
 * which kept a lone long edge perfectly straight. The cost is that a card's
 * ports then sit wherever the traffic happened to pull them — two edges on one
 * side bunched at whichever end their targets were, which reads as a mistake in
 * the drawing rather than as a consequence of the drawing.
 *
 * Symmetric is the call _(2026-09-05)_, and it buys back a smaller version of
 * the same straightness problem: a long horizontal segment now arrives at a slot
 * chosen without reference to where it came from, so it may step a few units
 * sideways at the very end. That step is bounded by the side's own width, and a
 * card whose ports are evenly spaced is legible in a way one whose ports drift
 * is not.
 */
/**
 * Where `count` edges sit when each one asks to line up with its far end.
 *
 * **The third option, against a dilemma that recorded two** _(2026-09-09)_. Slots used to
 * ASK for the coordinate their far end sat at, which kept a lone edge straight and let two
 * edges bunch at one end of a side; `slotsAlong` below replaced that on 2026-09-05 with a
 * fixed pitch about the centre, which spaces evenly and moves every existing edge by half a
 * pitch whenever the count changes. Measured, that is one defect and not a class: **2,466 of
 * 2,467 shape changes are a straight line gaining a jog**, because the half-pitch slide
 * breaks the alignment that made it straight. `testbeds/slot-respacing.ts`.
 *
 * This keeps `slotsAlong`'s LATTICE and changes only which point each edge takes. An edge
 * whose far end lines up with a lattice point asks for that point, so the alignment survives
 * a neighbour arriving — the index depends on the far end rather than on how many edges
 * share the side.
 *
 * The preferences arrive non-decreasing, because `slotOrder` sorts the claims by this same
 * coordinate. So resolving a collision is one forward pass: take the preference, or one
 * above the last index taken, whichever is higher. That is the least strictly-increasing
 * sequence at or above the preferences, which is the smallest displacement that keeps the
 * fan from crossing itself.
 *
 * **It gives up centring, which is the cost.** A card's fan sits where its far ends pull it
 * rather than symmetric about the side. A run that overflows the side slides back down as a
 * whole; if it then overflows the other end the side is over capacity, alignment is hopeless,
 * and `slotsAlong`'s centred layout is what it falls back to.
 */
/**
 * How far apart two ports sit, and it MUST divide the grid cards are placed on.
 *
 * A port sits at its card's centre plus a multiple of this, and cards sit on `GRID_STEP`.
 * So it is spelled as that step rather than borrowed from `SLOT_PITCH` below, which is the
 * same number for a different reason. Two cards' port lattices coincide only where the
 * pitch divides the placement step — and a
 * line is straight only when both of its ends can reach one coordinate. At a pitch of 16
 * two cards a grid step apart get lattices 8 out of phase, and no edge between them can
 * ever be drawn straight.
 *
 * Measured over the corpus and two generated trees, tightening the pitch looks like a win
 * on the wrong instrument and is not: 16 takes the straight-to-jogged transitions from 11
 * down to 4, and it does that by taking the straight edges from 44 down to 41. Fewer
 * edges are straight, so fewer can lose it. On ink, on turns and on how many lines are
 * actually straight, a grid step wins. `testbeds/slot-quality.ts` counts all three.
 */
const PORT_PITCH = GRID_STEP;

/**
 * How many ports one side offers, at most — five, so two either side of the middle.
 *
 * The side has room for more, and letting it use them measured worse on both counts: at
 * seven the fan reaches the corners, which costs the straight-to-jogged transitions
 * (4 against 18) and pulls a busy side's fan up to 60 units off centre against 36. At
 * three it is far worse again — 1,396 — because the ports run out and the compressed
 * fallback takes over, which is the very re-spacing this rule exists to avoid.
 *
 * Five is where a side stops running out and the fan stays near the middle of the face.
 */
const PORT_REACH = 2;

/** How many ports a side offers, so a reading-order slot can be turned into a lattice one. */
export const portsPerSide = (span: { low: number; high: number }): number =>
  Math.min(PORT_REACH, Math.floor((span.high - span.low) / 2 / PORT_PITCH)) * 2 + 1;

/**
 * A slot as the FILE spells it, turned into the index this module counts in.
 *
 * The file counts in reading order — top to bottom on a vertical side, left to right on a
 * horizontal one. This counts from the low world coordinate, and world y grows upward, so
 * a vertical side is the same list backwards. `design.ts` records why the file does not
 * simply use the resolver's order.
 */
export const portAt = (
  span: { low: number; high: number },
  side: "top" | "right" | "bottom" | "left",
  slot: number,
): number => {
  const reach = (portsPerSide(span) - 1) / 2;
  const inRange = Math.max(0, Math.min(reach * 2, slot));

  return side === "left" || side === "right" ? reach - inRange : inRange - reach;
};

/**
 * The inverse of `portAt`: a coordinate on a side, back to the slot a FILE would name.
 *
 * Used where a dot has to say which port it is — the preview draws points and the release
 * has to write down which one the reader dropped on.
 */
export const slotAt = (
  span: { low: number; high: number },
  side: "top" | "right" | "bottom" | "left",
  coordinate: number,
): number => {
  const reach = (portsPerSide(span) - 1) / 2;
  const middle = (span.low + span.high) / 2;
  const index = Math.round((coordinate - middle) / PORT_PITCH);

  return side === "left" || side === "right" ? reach - index : index + reach;
};

/** Where one port sits along its side, in world units, from the slot a file names it by. */
export const portCoordinate = (
  span: { low: number; high: number },
  side: "top" | "right" | "bottom" | "left",
  slot: number,
): number => (span.low + span.high) / 2 + portAt(span, side, slot) * PORT_PITCH;

export const alignedSlots = (
  span: { low: number; high: number },
  wanted: readonly number[],
  /**
   * The port each claim was PINNED to, in this module's own index, or undefined where the
   * router chooses. A pin is a place the reader named. It takes its port first, and the
   * free claims fill the gaps between the pins.
   */
  pinned: readonly (number | undefined)[] = [],
): number[] => {
  if (wanted.length === 0) return [];

  const room = span.high - span.low;
  const middle = (span.low + span.high) / 2;
  /*
   * The pitch does NOT depend on the count, which is the whole of the repair.
   *
   * A side has a fixed set of ports and they are in the same place whether the side
   * carries one edge or five. An edge arriving takes a free port; it cannot move the
   * ports that are taken.
   */
  const pitch = PORT_PITCH;
  /** The furthest port index that still lands inside the side. */
  const reach = Math.min(PORT_REACH, Math.floor(room / 2 / pitch));

  // More edges than the side has ports: alignment is hopeless and something has to give,
  // so `slotsAlong`'s compressed layout is what answers.
  if (wanted.length > reach * 2 + 1) return slotsAlong(span, wanted.length);

  const clamp = (index: number): number => Math.max(-reach, Math.min(reach, index));

  /*
   * Pins first, as fixed points.
   *
   * They went through the same passes as the free claims until 2026-09-10, as
   * preferences, and a free neighbour whose midpoint rounded to the pin's port took it
   * and shoved the pin — the passes assume the asks arrive non-decreasing, and a pin
   * breaks that. Two pins on one port: the earlier claim in reading order keeps it, the
   * later steps outward, away from the centre, to the next free port.
   */
  const taken = new Set<number>();
  const settled: (number | undefined)[] = wanted.map((_, index) => {
    const pin = pinned[index];
    if (pin === undefined) return undefined;

    const want = clamp(pin);
    const outward = want >= 0 ? 1 : -1;
    const free = [
      ...Array.from({ length: reach * 2 + 1 }, (_, offset) => want + outward * offset),
      ...Array.from({ length: reach * 2 + 1 }, (_, offset) => want - outward * offset),
    ]
      .map(clamp)
      .find((candidate) => !taken.has(candidate));
    if (free === undefined) return undefined;

    taken.add(free);
    return free;
  });

  /*
   * The free claims fill the gaps between the pins, in the order they arrived.
   *
   * A gap is a run of free ports between two pins, or between a pin and the end of the
   * side. Each gap runs the two passes the whole side used to run: up from the gap's
   * floor taking each preference or the next index above the last taken, then down from
   * the gap's ceiling pulling anything that overran back inside. A gap that cannot hold
   * its run compresses within the gap, never the whole side — the pins hold still.
   *
   * A claim asking for a pinned port goes to the gap nearest its exact ask, so an edge
   * heading a little below the pin goes below it.
   */
  const gaps = Array.from({ length: reach * 2 + 1 }, (_, offset) => offset - reach)
    .filter((index) => !taken.has(index))
    .reduce<{ floor: number; ceiling: number }[]>((runs, index) => {
      const last = runs.at(-1);
      return last && last.ceiling === index - 1
        ? [...runs.slice(0, -1), { floor: last.floor, ceiling: index }]
        : [...runs, { floor: index, ceiling: index }];
    }, []);
  if (gaps.length === 0) return slotsAlong(span, wanted.length);

  const nearestGap = (want: number, exact: number): { floor: number; ceiling: number } =>
    gaps.find((gap) => want >= gap.floor && want <= gap.ceiling) ??
    gaps.reduce((nearest, gap) => {
      const away = (each: { floor: number; ceiling: number }): number =>
        Math.min(Math.abs(each.floor - exact), Math.abs(each.ceiling - exact));
      return away(gap) < away(nearest) ? gap : nearest;
    });

  const freeClaims = wanted.flatMap((at, index) =>
    settled[index] === undefined
      ? [{ index, want: clamp(Math.round((at - middle) / pitch)), exact: (at - middle) / pitch }]
      : [],
  );
  const byGap = freeClaims.reduce<Map<number, { index: number; want: number }[]>>(
    (grouped, claim) => {
      const { floor } = nearestGap(claim.want, claim.exact);
      return grouped.set(floor, [...(grouped.get(floor) ?? []), claim]);
    },
    new Map(),
  );

  byGap.forEach((claims, floor) => {
    const ceiling = gaps.find((gap) => gap.floor === floor)?.ceiling ?? floor;
    const wants = claims.map((claim) => Math.max(floor, Math.min(ceiling, claim.want)));

    const rising = wants.reduce<number[]>((run, want) => {
      const last = run.at(-1);
      return [...run, last === undefined ? want : Math.max(want, last + 1)];
    }, []);
    const lowered = rising.reduceRight<number[]>((run, index) => {
      const above = run[0];
      return [above === undefined ? Math.min(index, ceiling) : Math.min(index, above - 1), ...run];
    }, []);

    // The gap is out of ports: compress the run to fit between its floor and ceiling.
    const isWithinGap = (lowered[0] ?? floor) >= floor;
    const placed = isWithinGap
      ? lowered
      : claims.map(
          (_, order) => floor + ((ceiling - floor) * order) / Math.max(1, claims.length - 1),
        );

    claims.forEach((claim, order) => {
      settled[claim.index] = placed[order];
    });
  });

  return settled.map((index) => middle + (index ?? 0) * pitch);
};

export const slotsAlong = (span: { low: number; high: number }, count: number): number[] => {
  /*
   * A fixed pitch, centred — not the span cut into `count + 1`.
   *
   * Dividing the span made the spacing a function of how many edges a side
   * carries, so every dot got closer as the board grew: three on a card's short
   * side landed eighteen units apart, and a dot is sixteen across. Two units of
   * air reads as one lumpy mark rather than three, and the one under the pointer
   * grows into both its neighbours.
   *
   * `SLOT_PITCH` is a grid step, which is the same argument `LANE_PITCH` and
   * `STUB_PITCH` already make: two things a step apart read as two. Spelled as
   * `GRID_STEP` rather than borrowed from `LANE_PITCH` — the step is what all three
   * are, and reaching back into `edge-anchors` for it would make the two files
   * import each other. The span
   * only sets a CEILING now — a side with more edges than fit compresses to
   * share what room there is, which is the case that has to give way somewhere.
   */
  const room = span.high - span.low;
  const pitch = Math.min(SLOT_PITCH, room / Math.max(1, count - 1));
  const middle = (span.low + span.high) / 2;
  const first = middle - (pitch * (count - 1)) / 2;

  return Array.from({ length: count }, (_, index) => first + index * pitch);
};

/**
 * A point on a card's perimeter: which side, and how far along it.
 *
 * `along` runs 0 to 1 from the side's own start — left to right on the
 * horizontal sides, bottom to top on the vertical ones — so a slot is a
 * fraction rather than an index and a side never runs out.
 */
export const pointOnSide = (position: Point, side: Side, along: number): Point => {
  /*
   * The CARD, not the wider box the hit test uses.
   *
   * `drawnNodeBounds` adds the name above and the badge band below, and anchoring
   * there was tried: it keeps a top-side edge off the node's own label, and it
   * leaves both endpoints floating in empty space — the line stops short of the
   * card at both ends and reads as disconnected, which is a worse bug than the
   * one it fixed.
   *
   * An edge touches the card and passes BEHIND whatever decorates it. That
   * costs nothing, because the node layer draws over the edge layer already —
   * the same reason a line crossing a card disappears under it rather than
   * over it.
   *
   * The replica stack is the one thing this can no longer hide behind, and it
   * moved: `renderReplicaStacks` draws the ghosts UNDER the edges, so a busy
   * node no longer swallows the lines reaching it.
   */
  const box = nodeBounds(position);

  switch (side) {
    case "top":
      return { x: box.minX + (box.maxX - box.minX) * along, y: box.maxY };
    case "bottom":
      return { x: box.minX + (box.maxX - box.minX) * along, y: box.minY };
    case "left":
      return { x: box.minX, y: box.minY + (box.maxY - box.minY) * along };
    case "right":
      return { x: box.maxX, y: box.minY + (box.maxY - box.minY) * along };
  }
};

/**
 * Where a slot lands on a card's side, from the COORDINATE rather than a fraction.
 *
 * `pointOnSide` above takes a fraction, which is right for a caller that has one — the
 * midpoint of a side, say. A slot is not one: `slotsAlong` already returns a world
 * coordinate on the node's own axis, so normalising it against that node's box and
 * multiplying it back is a no-op in exact arithmetic and lossy in floating point. At a
 * 144-tall card it round-tripped exactly and hid; at 168 the fraction is 108/168 and a
 * slot at 24 came back as 24.000000000000014.
 *
 * Shared by the committed anchors and the candidate dots, which is the point: their
 * agreement was a comment saying they call the same function, and one of them changing
 * is exactly how that stops being true.
 */
export const pointAtSlot = (position: Point, side: Side, slot: number): Point => {
  const box = nodeBounds(position);
  const isVerticalSide = side === "left" || side === "right";

  return isVerticalSide
    ? { x: side === "right" ? box.maxX : box.minX, y: slot }
    : { x: slot, y: side === "top" ? box.maxY : box.minY };
};

/** How far a slot stays clear of a side's own corners. */
export const SLOT_INSET = GRID_STEP;

/**
 * How far apart two slots on one side sit, before the side runs out of room.
 *
 * The same step as `LANE_PITCH` and `STUB_PITCH`, and the same argument: two
 * marks a grid step apart read as two. It has to clear `PORT_RADIUS * 2` with
 * air to spare, and it does — a dot is sixteen units across, and the one under
 * the pointer doubles.
 */
const SLOT_PITCH = GRID_STEP;
