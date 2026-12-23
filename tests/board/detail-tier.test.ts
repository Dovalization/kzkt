import { describe, expect, it } from "vitest";

import { ZOOM_RANGE } from "@/board/camera";
import {
  DETAIL_TIER_ZOOM,
  SHAPE_TIER_ZOOM_RANGE,
  showsFigures,
  toDetailTier,
} from "@/board/detail-tier";

/** Every zoom the camera can actually be at, sampled finely enough to catch a gap. */
const EVERY_ZOOM = Array.from(
  { length: Math.floor((ZOOM_RANGE.max - ZOOM_RANGE.min) / 0.01) + 1 },
  (_, step) => ZOOM_RANGE.min + step * 0.01,
);

const TIER_RANK = { shape: 0, reading: 1, detail: 2 } as const;

describe("toDetailTier", () => {
  it("gives every zoom the camera permits a tier", () => {
    EVERY_ZOOM.forEach((zoom) => {
      expect(["shape", "reading", "detail"]).toContain(toDetailTier(zoom));
    });
  });

  it("puts both camera extremes in the outer tiers", () => {
    expect(toDetailTier(ZOOM_RANGE.min)).toBe("shape");
    expect(toDetailTier(ZOOM_RANGE.max)).toBe("detail");
  });

  /*
   * Each threshold is inclusive at its own edge, so a zoom landing exactly on
   * one is the richer tier rather than a value that belongs to neither.
   */
  it("is inclusive at each boundary", () => {
    expect(toDetailTier(DETAIL_TIER_ZOOM.reading)).toBe("reading");
    expect(toDetailTier(DETAIL_TIER_ZOOM.reading - 0.001)).toBe("shape");
    expect(toDetailTier(DETAIL_TIER_ZOOM.detail)).toBe("detail");
    expect(toDetailTier(DETAIL_TIER_ZOOM.detail - 0.001)).toBe("reading");
  });

  /*
   * Monotonic AND without a jump: zooming in may only ever add detail, and may
   * only add one tier's worth at a time. A threshold ordered the wrong way round
   * would still be monotonic, so the step size is the half that catches it.
   */
  it("never skips or reverses a tier as zoom rises", () => {
    EVERY_ZOOM.map((zoom) => TIER_RANK[toDetailTier(zoom)]).reduce((previous, rank) => {
      expect(rank).toBeGreaterThanOrEqual(previous);
      expect(rank - previous).toBeLessThanOrEqual(1);
      return rank;
    }, 0);
  });

  it("reads figures in every tier but shape", () => {
    expect(showsFigures("shape")).toBe(false);
    expect(showsFigures("reading")).toBe(true);
    expect(showsFigures("detail")).toBe(true);
  });

  /*
   * The floor is `fitCamera`'s clamp, so a band that started below it would
   * describe zooms the camera cannot reach.
   */
  it("starts the shape band where the camera actually stops", () => {
    expect(SHAPE_TIER_ZOOM_RANGE.from).toBe(ZOOM_RANGE.min);
    expect(SHAPE_TIER_ZOOM_RANGE.to).toBe(DETAIL_TIER_ZOOM.reading);
    expect(SHAPE_TIER_ZOOM_RANGE.from).toBeLessThan(SHAPE_TIER_ZOOM_RANGE.to);
  });
});
