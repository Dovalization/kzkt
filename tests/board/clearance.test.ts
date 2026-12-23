import { SCENARIOS } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import {
  findCrowdings,
  getClearanceBetween,
  isClearSpot,
  MIN_CLEARANCE,
  withSpliceRoom,
} from "@/board/clearance";
import { GRID_STEP } from "@/board/grid";
import { resolvePositions } from "@/board/layout";
import { getExtentSize } from "@/board/node-frame";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { Scenario } from "kzkt/scenario/scenario";

/**
 * What N4 refuses, and — mostly — what it does not.
 *
 * Every assertion here is about the two things the rule was under-specified on
 * and which would have bitten: what it compares against, and whether the
 * board's own output passes it.
 */

const at = (x: number, y: number): Point => ({ x, y });
const positions = (entries: Record<string, Point>) => new Map(Object.entries(entries));

describe("the margin", () => {
  it("is the base rung, not whichever step the user selected", () => {
    /*
     * Read the other way, the rule turns on the board's own output: the grow
     * gesture reaches 240 down at step 48 and 288 at step 96, leaving 41 and 89
     * of clearance against margins of 48 and 96, so growing UPWARD refuses at
     * both. N4 is about cards not looking overlapped, and the eye does not know
     * what snap step somebody picked.
     */
    expect(MIN_CLEARANCE).toBe(GRID_STEP);
  });
});

describe("the gap between two cards", () => {
  it("is measured on the DRAWN extent, not the card", () => {
    // A card is 144 tall and its extent is 175 — the name above and the marks
    // below. Two cards 160 apart do not overlap as CARDS and do as extents,
    // which is the case the rule exists for.
    const extent = getExtentSize();
    expect(getClearanceBetween(at(0, 0), at(0, 160))).toBeLessThan(0);
    expect(160).toBeLessThan(extent.height);
  });

  it("takes the axis that SEPARATES, so two cards side by side are clear", () => {
    // Overlapping rows are fine when the columns are apart. Taking the smaller
    // separation would refuse every ordinary row of a laid-out board.
    expect(getClearanceBetween(at(0, 0), at(600, 0))).toBeGreaterThan(0);
  });
});

describe("what a landing is refused for", () => {
  it("refuses a card put down inside another's extent", () => {
    const crowded = findCrowdings(
      positions({ a: at(0, 0), b: at(600, 0) }),
      new Map([["a", at(580, 0)]]),
    );

    expect(crowded).toHaveLength(1);
    expect(crowded[0]?.blocking).toBe("b");
  });

  it("accepts a gap of exactly one step, which is what the board itself produces", () => {
    /*
     * `>=` rather than `>`, and it is not a detail. The layout computes exactly
     * one step of clearance and the grow gesture lands at exactly one step, so
     * a strict test refuses the board's own arrange.
     */
    const extent = getExtentSize();
    const exactly = extent.width + GRID_STEP;

    expect(getClearanceBetween(at(0, 0), at(exactly, 0))).toBe(GRID_STEP);
    expect(
      findCrowdings(positions({ a: at(0, 0), b: at(exactly, 0) }), new Map([["a", at(0, 0)]])),
    ).toEqual([]);
  });

  it("lets a card already too close be put back down where it was", () => {
    /*
     * The grandfathering, and the reason the comparison is against the ORIGIN.
     * Two shipped starters are authored with their extents overlapping. Under an
     * absolute test, picking one of those cards up means never being able to put
     * it down — it is already too close at its own position.
     */
    const tight = positions({ a: at(0, 0), b: at(0, 160) });

    expect(findCrowdings(tight, new Map([["a", at(0, 0)]]))).toEqual([]);
  });

  it("still refuses a pair that was clear and would not be", () => {
    // The other half: grandfathering an existing crowding must not licence a new
    // one. This is what aggregate overlap would have permitted.
    const crowded = findCrowdings(
      positions({ a: at(0, 0), b: at(0, 160), c: at(600, 0) }),
      new Map([["a", at(580, 0)]]),
    );

    expect(crowded.map((each) => each.blocking)).toEqual(["c"]);
  });

  it("ignores the gaps INSIDE a moved selection", () => {
    // A selection moves rigidly, so the gaps within it are the same at the
    // landing as at the origin. Testing them would refuse a move that changed
    // nothing about them — which is every move of an internally tight group.
    const both = new Map([
      ["a", at(400, 0)],
      ["b", at(400, 160)],
    ]);

    expect(findCrowdings(positions({ a: at(0, 0), b: at(0, 160) }), both)).toEqual([]);
  });
});

describe("a card that has never been anywhere", () => {
  it("is judged absolutely, because it has nothing to have got tighter than", () => {
    /*
     * The palette drop and the grow click (item 6). A new card has no origin, so
     * the grandfathering does not apply to it — and passing it an origin equal to
     * its own landing is how this rule would silently accept every new card,
     * since `gap < gap` is false.
     */
    const board = positions({ b: at(600, 0) });

    expect(findCrowdings(board, new Map([["fresh", at(580, 0)]]))).toHaveLength(1);
    expect(findCrowdings(board, new Map([["fresh", at(0, 0)]]))).toEqual([]);
  });
  it("has room where a placement click would land it, which is what a pointed opening asks", () => {
    const board = positions({ b: at(600, 0) });

    expect(isClearSpot(board, at(580, 0))).toBe(false);
    expect(isClearSpot(board, at(0, 0))).toBe(true);
  });
});

describe("the room a splice makes", () => {
  const NEIGHBOURS = ["a", "b"];

  it("is needed at all, because an arranged board never has a gap", () => {
    /*
     * The number N4d rests on. Two cards at the layout's own row pitch have 41
     * units between their drawn extents; a third card needs its own 199 plus a
     * margin on each side. There is never a gap to find, which is why this is
     * the one gesture allowed to move something the user did not.
     */
    const arranged = getClearanceBetween(at(0, 0), at(0, 240));
    const needed = getExtentSize().height + MIN_CLEARANCE * 2;

    expect(arranged).toBeLessThan(needed);
    expect(needed).toBeGreaterThan(200);
  });

  /** Two cards at the layout's own row pitch, with the drop between them. */
  const ARRANGED = positions({ a: at(0, 0), b: at(0, 240) });
  const BETWEEN = at(0, 120);

  it("pushes each neighbour away along the axis that already separates them", () => {
    // A card above moves further UP, not sideways — the direction a user can
    // predict from the gesture they made.
    const room = withSpliceRoom(ARRANGED, BETWEEN, NEIGHBOURS, GRID_STEP);

    expect(room.size).toBe(2);
    expect(room.get("a")?.x).toBe(0);
    expect(room.get("b")?.x).toBe(0);
    expect(room.get("a")?.y).toBeLessThan(0);
    expect(room.get("b")?.y).toBeGreaterThan(240);
  });

  it("moves them exactly far enough, and onto the ladder", () => {
    const room = withSpliceRoom(ARRANGED, BETWEEN, NEIGHBOURS, GRID_STEP);

    expect(room.size).toBe(2);
    for (const moved of room.values()) {
      const clearance = getClearanceBetween(BETWEEN, moved);
      expect(clearance).toBeGreaterThanOrEqual(MIN_CLEARANCE);
      expect(clearance).toBeLessThan(MIN_CLEARANCE + GRID_STEP);
      expect(Math.abs(moved.y % GRID_STEP)).toBe(0);
    }
  });

  it("leaves a neighbour alone when it is already clear", () => {
    // A splice on a long edge should not shove a board about for nothing.
    expect(withSpliceRoom(positions({ a: at(0, 900) }), at(0, 0), ["a"], GRID_STEP).size).toBe(0);
  });
});

/**
 * Every board the product ships obeys the rule the product enforces.
 *
 * **The check that was missing, and its absence cost a phase.** N4 was gated on "a rule
 * the board's own arrange and grow gesture violate cannot be turned on", and that was
 * satisfied by measuring once, by hand, at Phase 48 — two starters re-laid to 240 and
 * nothing pinned it. Growing the card for the crest at Phase 50 took the same boards from
 * 41 units of clearance to 9, under the margin, and 2,336 tests passed: the geometry
 * constants are one place and the authored coordinates are another, and nothing compared
 * them.
 *
 * The AUTO-LAYOUT is not the subject and needs no test — `auto-layout.ts` reserves
 * `getExtentSize()`, so its pitch moves with the extent by construction. The authored
 * layouts are hand-written numbers, which is precisely what goes stale.
 */
describe("the starters the corpus ships", () => {
  const authored = (scenario: Scenario): Design | undefined =>
    scenario.starter && {
      title: scenario.id,
      nodes: scenario.starter.nodes,
      edges: scenario.starter.edges,
      ...(scenario.starter.layout ? { layout: scenario.starter.layout } : {}),
    };

  it.each([...SCENARIOS.values()].filter((scenario) => scenario.starter))(
    "lays $id clear of the margin it enforces",
    (scenario: Scenario) => {
      const design = authored(scenario);
      if (!design) throw new Error("filtered to scenarios with a starter");

      const placed = [...resolvePositions(design)];
      const pairs = placed.flatMap(([oneId, one]) =>
        placed.flatMap(([otherId, other]) =>
          oneId < otherId
            ? [{ pair: `${oneId}/${otherId}`, gap: getClearanceBetween(one, other) }]
            : [],
        ),
      );

      // Named rather than reduced to a minimum, so a failure says WHICH two cards
      // are too close instead of only how close the worst pair got.
      const tight = pairs
        .filter(({ gap }) => gap < MIN_CLEARANCE)
        .map(({ pair, gap }) => `${pair} ${gap.toFixed(0)}`);

      expect(tight).toEqual([]);
    },
  );
});
