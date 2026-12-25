import {
  formatCostUnits,
  formatErrorRate,
  formatLatency,
  formatRps,
  getRoundedErrorPercent,
  getRoundedLatencyMs,
} from "kzkt/simulation/figure-format";
import { describe, expect, it } from "vitest";

import {
  capitaliseLabel,
  ERROR_FLOOR,
  formatAnsweredRate,
  formatCount,
  formatSloTarget,
  formatSloValue,
  formatUtilisation,
  isFailing,
  isVisibleChange,
  sharePercent,
  signedFixed,
  toPercent,
  toShare,
} from "@/shared/lib/format";

/**
 * The board, the inspector and the traffic sweep all print this number, so it
 * has one implementation and one suite. What is under test is mostly the
 * boundary: an unbounded utilisation reads as a crash rather than as a figure,
 * and it overflows a node face 168 world units wide.
 */
describe("formatUtilisation", () => {
  it("prints ordinary saturation in full", () => {
    // The numbers the tool exists to show. None of these get truncated.
    expect(formatUtilisation(0)).toBe("0%");
    expect(formatUtilisation(0.67)).toBe("67%");
    expect(formatUtilisation(1)).toBe("100%");
    expect(formatUtilisation(3.2)).toBe("320%");
  });

  it("says a load above zero that rounds to nothing is under one percent", () => {
    expect(formatUtilisation(0.004)).toBe("<1%");
    expect(formatUtilisation(0.005)).toBe("1%");
  });

  it("rounds an exact half the same way whatever float noise the ratio carries", () => {
    // 34,200 / 24,000. The solver reaches 1.425 at some traffic factors and 1.4249999999999996 at others.
    expect(formatUtilisation(1.4249999999999996)).toBe(formatUtilisation(1.425));
    expect(formatUtilisation(1.425)).toBe("143%");
    expect(formatUtilisation(1.4249999999999996, 0.9)).toBe("143%");
  });

  it("reads a ratio that is the shed threshold within float noise as on the threshold", () => {
    expect(formatUtilisation(0.8999999999999999, 0.9)).toBe("90%");
  });

  it("prints up to the bound exactly, and past it as a bound", () => {
    expect(formatUtilisation(9.99)).toBe("999%");
    expect(formatUtilisation(10)).toBe(">999%");
  });

  it("refuses to print a runaway in digits", () => {
    // What a cycle with no ceiling anywhere reaches by the solver's iteration
    // cap. `Math.round(4.1e18 * 100)` is twenty-one digits, which overflows the
    // node face and claims a precision an unsettled solve does not have.
    expect(formatUtilisation(4.1e18)).toBe(">999%");
  });

  it("survives a non-finite ratio", () => {
    // `NaN%` on a node face reads as a crash. Enormous is the honest reading of
    // an overflowed ratio, and it is what the bound already says.
    expect(formatUtilisation(Number.POSITIVE_INFINITY)).toBe(">999%");
    expect(formatUtilisation(Number.NaN)).toBe(">999%");
  });

  it("does not round a reading onto the shed threshold it has not reached", () => {
    // `checkout.fan-out`'s ledger at 4x: 89.86% against a `shedAbove` of 0.9,
    // refusing nothing, printed as `90%` beside a tick drawn at exactly 90%.
    expect(formatUtilisation(0.8986, 0.9)).toBe("89%");
    // And the reading that HAS reached it still prints at the line.
    expect(formatUtilisation(0.9, 0.9)).toBe("90%");
  });

  it("prints one decimal for a reading beyond the shed limit that would round to the limit", () => {
    // The card says "shedding >90%", and "90%" beside it reads as a contradiction.
    expect(formatUtilisation(0.903, 0.9)).toBe("90.3%");
    expect(formatUtilisation(0.904, 0.9)).toBe("90.4%");
    expect(formatUtilisation(0.9049, 0.9)).toBe("90.5%");
    expect(formatUtilisation(0.953, 0.95)).toBe("95.3%");
    expect(formatUtilisation(0.993, 0.99)).toBe("99.3%");
  });

  it("keeps a reading beyond the shed limit above it when the decimal would land on it", () => {
    expect(formatUtilisation(0.90004, 0.9)).toBe("90.1%");
  });

  it("keeps whole percents everywhere else around the shed limit", () => {
    expect(formatUtilisation(0.905, 0.9)).toBe("91%");
    expect(formatUtilisation(0.91, 0.9)).toBe("91%");
    expect(formatUtilisation(0.8999, 0.9)).toBe("89%");
    // Without a limit to be beyond, 90.4 is 90.
    expect(formatUtilisation(0.904)).toBe("90%");
    expect(formatUtilisation(0.904, 1)).toBe("90%");
  });

  it("does not round a reading onto capacity it has not reached", () => {
    // The end of the track is a line too, and it needs no component to know it.
    expect(formatUtilisation(0.996)).toBe("99%");
    expect(formatUtilisation(1.004)).toBe("100%");
    // Beside "saturated ≥100%", "100%" does not contradict, so capacity takes no decimal.
    expect(formatUtilisation(1.004, 0.9)).toBe("100%");
  });

  it("leaves a reading nowhere near a line exactly where it was", () => {
    // The rule is about rounding ACROSS a line, not about rounding: everything
    // between the ticks reads as it always did.
    expect(formatUtilisation(0.674, 0.9)).toBe("67%");
    expect(formatUtilisation(0.676, 0.9)).toBe("68%");
    expect(formatUtilisation(3.2, 0.9)).toBe("320%");
  });
});

describe("formatCount", () => {
  it("keeps the fraction of a mean count, and scales a large one", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(0.36)).toBe("0.36");
    expect(formatCount(1.72)).toBe("1.7");
    expect(formatCount(36_000)).toBe("36k");
    expect(formatCount(2400)).toBe("2.4k");
  });
});

describe("formatRps", () => {
  it("keeps the traffic bar's rule, which is now everyone's", () => {
    // These four were the bar's behaviour before it was shared, and they are
    // the contract: one decimal below ten of a unit, none above.
    expect(formatRps(500)).toBe("500");
    expect(formatRps(2000)).toBe("2.0k");
    expect(formatRps(9999)).toBe("10k");
    expect(formatRps(24000)).toBe("24k");
  });

  it("climbs to the next unit when the rate rounds up to it", () => {
    // 999.6 printed as `1000`, which sat beside `1.0k` for the same capacity on the next tick.
    expect(formatRps(999.4)).toBe("999");
    expect(formatRps(999.6)).toBe("1.0k");
    expect(formatRps(9960)).toBe("10k");
    expect(formatRps(99_600)).toBe("100k");
    expect(formatRps(999_400)).toBe("999k");
    expect(formatRps(999_600)).toBe("1.0M");
    expect(formatRps(-999.6)).toBe("-1.0k");
  });

  it("bounds a rate that would print as 1000M", () => {
    expect(formatRps(999_400_000)).toBe("999M");
    expect(formatRps(999_600_000)).toBe(">999M");
  });

  it("carries on into millions", () => {
    expect(formatRps(2_400_000)).toBe("2.4M");
    expect(formatRps(24_000_000)).toBe("24M");
  });

  it("bounds a rate no system has", () => {
    // A billion requests per second is not a design, it is a cycle that has
    // not settled — and the inspector was printing `2.4595658764946067e+22`.
    expect(formatRps(1e9)).toBe(">999M");
    expect(formatRps(2.4e22)).toBe(">999M");
    expect(formatRps(Number.POSITIVE_INFINITY)).toBe(">999M");
    expect(formatRps(Number.NaN)).toBe(">999M");
  });

  it("keeps a rate below one a second at two significant figures", () => {
    // A17, A25: Cold Storage's 0.36 and a nightly batch's 0.05 both printed `0`.
    expect(formatRps(0.36)).toBe("0.36");
    expect(formatRps(0.05)).toBe("0.05");
    expect(formatRps(0.1234)).toBe("0.12");
    expect(formatRps(0)).toBe("0");
  });

  it("keeps a rate below ten a second at two significant figures (A59)", () => {
    // A trace import measured 1.72 rps, and the header said 2.
    expect(formatRps(1.72)).toBe("1.7");
    expect(formatRps(5.4)).toBe("5.4");
    expect(formatRps(5)).toBe("5");
    expect(formatRps(9.96)).toBe("10");
    expect(formatRps(12.4)).toBe("12");
  });
});

describe("sharePercent", () => {
  it("writes a share to one decimal, so small shares keep their value", () => {
    // A23: 0.5% and 3.5% read 1 and 4, and the shares on screen added up to 101%.
    expect(sharePercent(0.005)).toBe(0.5);
    expect(sharePercent(0.035)).toBe(3.5);
    expect(sharePercent(0.5)).toBe(50);
  });

  it("survives a negative, for the deltas that pass a magnitude through it", () => {
    expect(formatRps(-2000)).toBe("-2.0k");
  });
});

describe("toPercent and toShare", () => {
  it("convert a share and the percent typed for it with no float noise", () => {
    expect(toPercent(0.07)).toBe(7);
    expect(toShare(7)).toBe(0.07);
    expect(toPercent(0.0005)).toBe(0.05);
    expect(toShare(0.05)).toBe(0.0005);
  });
});

/**
 * Six surfaces print a latency and every one of them used to round it: the
 * board kept a tenth and the inspector beside it did not, so a face reading
 * `74.8ms` sat next to a panel reading `75 ms`. That is the discrepancy this
 * module exists to stop — the suite is here so the next surface reaches for the
 * function rather than for `Math.round`.
 */
describe("formatLatency", () => {
  it("keeps a tenth below a hundred, where the tenth is the signal", () => {
    // The counterfactual case: stopping a store takes its caller from ~80ms to
    // 74.8ms while it starts failing everything. Rounded, both read as 80/75
    // and the gap that explains it is a whole millisecond of nothing.
    expect(formatLatency(74.8)).toBe("74.8ms");
    expect(formatLatency(0.5)).toBe("0.5ms");
    expect(formatLatency(99.94)).toBe("99.9ms");
  });

  it("drops it at a hundred and above, where nobody can act on it", () => {
    expect(formatLatency(100)).toBe("100ms");
    expect(formatLatency(250.4)).toBe("250ms");
  });

  /**
   * The case that prompted the ladder. A held connection's p99 IS its session
   * length, so the number is right and `909220ms` is not a way of saying it —
   * a user has to divide twice before learning it means a quarter of an hour.
   */
  it("climbs out of milliseconds rather than printing six digits of them", () => {
    expect(formatLatency(909_220)).toBe("15min");
    expect(formatLatency(900_000)).toBe("15min");
    expect(formatLatency(1_200)).toBe("1.2s");
    expect(formatLatency(45_000)).toBe("45s");
    expect(formatLatency(86_400_000)).toBe("24h");
  });

  it("keeps a tenth below ten of a unit, the rule formatRps already uses", () => {
    expect(formatLatency(1_500)).toBe("1.5s");
    expect(formatLatency(9_940)).toBe("9.9s");
    expect(formatLatency(5_400_000)).toBe("1.5h");
  });

  it("drops a tenth of zero, so a whole figure has no decimal", () => {
    expect(formatLatency(15)).toBe("15ms");
    expect(formatLatency(64.04)).toBe("64ms");
    expect(formatLatency(2_000)).toBe("2s");
    expect(formatLatency(0)).toBe("0ms");
  });

  it("climbs to the next unit when the duration rounds up to it", () => {
    expect(formatLatency(999.4)).toBe("999ms");
    expect(formatLatency(999.6)).toBe("1s");
    expect(formatLatency(9_960)).toBe("10s");
    expect(formatLatency(59_400)).toBe("59s");
    expect(formatLatency(59_600)).toBe("1min");
    expect(formatLatency(3_564_000)).toBe("59min");
    expect(formatLatency(3_576_000)).toBe("1h");
    expect(formatLatency(99.96)).toBe("100ms");
    expect(getRoundedLatencyMs(999.6)).toBe(1_000);
  });

  /** Request latencies are the common case and must read exactly as before. */
  it("leaves everything under a second in milliseconds", () => {
    expect(formatLatency(999)).toBe("999ms");
    expect(formatLatency(172)).toBe("172ms");
  });

  it("survives a magnitude passed through it by a delta row", () => {
    // `design-diff` prints its own sign and hands over `Math.abs(value)`. A
    // half-millisecond move used to inflate to `+1ms`, which overstated a
    // change the diff had already decided was barely material.
    expect(formatLatency(Math.abs(-0.6))).toBe("0.6ms");
  });
});

/**
 * `formatLatency` and `formatErrorRate` printed as numbers instead of
 * strings, so a delta between two solves can subtract them at the same
 * precision they are shown at. `design-diff.test.ts` cannot cover the panel
 * itself — it is a client component — so the rounding it depends on is
 * fixed here instead.
 */
describe("getRoundedLatencyMs", () => {
  it("agrees with formatLatency's own rounding on both sides of the boundary", () => {
    expect(getRoundedLatencyMs(74.8)).toBe(74.8);
    expect(getRoundedLatencyMs(99.94)).toBe(99.9);
    expect(getRoundedLatencyMs(100)).toBe(100);
    expect(getRoundedLatencyMs(250.4)).toBe(250);
  });

  /**
   * The coupling that matters once the string can leave milliseconds: two
   * latencies printing as one number must compare as one number. Without this,
   * `design-diff` reports "15min → 15min" as a change of 80 milliseconds.
   */
  it("collapses to the printed value at every unit, not just milliseconds", () => {
    expect(formatLatency(909_220)).toBe(formatLatency(909_300));
    expect(getRoundedLatencyMs(909_220)).toBe(getRoundedLatencyMs(909_300));
    expect(getRoundedLatencyMs(909_220)).toBe(900_000);
    expect(getRoundedLatencyMs(1_249)).toBe(1_200);
  });
});

describe("getRoundedErrorPercent", () => {
  it("agrees with formatErrorRate's own rounding on both sides of the boundary", () => {
    expect(getRoundedErrorPercent(0.001)).toBe(0.1);
    expect(getRoundedErrorPercent(0.0996)).toBe(10);
    expect(getRoundedErrorPercent(0.2)).toBe(20);
  });

  it("is exactly what a user would print, at the printed precision", () => {
    // The bug this exists to stop: 0.06% and 0.04% print as "0.1%" and "0.0%"
    // — visibly different — while their raw difference, 0.0002, is well under
    // a threshold tuned independently of this rounding. Subtracting the
    // rounded values instead means "no change" can never contradict what two
    // `formatErrorRate` calls just printed.
    const before = 0.0006;
    const after = 0.0004;

    expect(formatErrorRate(before)).toBe("0.1%");
    expect(formatErrorRate(after)).toBe("0.0%");
    expect(getRoundedErrorPercent(after) - getRoundedErrorPercent(before)).not.toBe(0);
  });
});

describe("formatSloTarget", () => {
  it("shows the sign and says the words, for each comparison", () => {
    expect(
      formatSloTarget({ metric: "latencyP99Ms", comparison: "<=", threshold: 300, unit: "ms" }),
    ).toEqual({ figure: "≤ 300ms", spokenFigure: "at most 300ms" });
    expect(
      formatSloTarget({ metric: "availability", comparison: ">=", threshold: 0.95, unit: "share" }),
    ).toEqual({ figure: "≥ 95%", spokenFigure: "at least 95%" });
  });
});

describe("formatErrorRate", () => {
  it("keeps a tenth below ten percent and none above", () => {
    expect(formatErrorRate(0.012)).toBe("1.2%");
    expect(formatErrorRate(0.1)).toBe("10%");
    expect(formatErrorRate(0.32)).toBe("32%");
  });

  it("prints a rate that rounds up to ten percent as every rate from there up", () => {
    expect(formatErrorRate(0.0994)).toBe("9.9%");
    expect(formatErrorRate(0.0996)).toBe("10%");
    expect(formatErrorRate(0.0999)).toBe("10%");
  });
});

describe("formatAnsweredRate", () => {
  it("keeps the decimal that the errors keep, below ten percent", () => {
    expect(formatAnsweredRate(0.012)).toBe("98.8%");
    expect(formatAnsweredRate(0.001)).toBe("99.9%");
  });

  it("is whole where the errors round up to ten percent", () => {
    expect(formatAnsweredRate(0.0994)).toBe("90.1%");
    expect(formatAnsweredRate(0.0999)).toBe("90%");
  });

  it("is whole where the errors are whole", () => {
    expect(formatAnsweredRate(0.86)).toBe("14%");
    expect(formatAnsweredRate(0.717)).toBe("28%");
  });

  it("adds to 100% with the errors printed for the same rate", () => {
    for (const errorRate of [0.001, 0.012, 0.0996, 0.1, 0.26, 0.717, 0.86, 0.995, 1]) {
      const answered = Number.parseFloat(formatAnsweredRate(errorRate));
      const errors = Number.parseFloat(formatErrorRate(errorRate));
      expect(answered + errors).toBeCloseTo(100, 9);
    }
  });
});

describe("isFailing", () => {
  it("is the floor, inclusive — the badge and the caption ask the same question", () => {
    expect(isFailing({ errorRate: ERROR_FLOOR })).toBe(true);
    expect(isFailing({ errorRate: ERROR_FLOOR - 1e-9 })).toBe(false);
  });

  it("ignores the baseline every healthy component carries", () => {
    // `baseErrorRate` is nonzero by design, so a surface reacting to anything
    // above zero glows forever.
    expect(isFailing({ errorRate: 0.001 })).toBe(false);
  });
});

describe("label capitalisation", () => {
  it("is sentence case, not title case", () => {
    // These are labels beside a figure, not headings, so only the first letter moves.
    expect(capitaliseLabel("hit rate")).toBe("Hit rate");
    expect(capitaliseLabel("no traffic")).toBe("No traffic");
    expect(capitaliseLabel("replicas")).toBe("Replicas");
    expect(capitaliseLabel("p99")).toBe("p99");
  });

  it("leaves an already-capitalised or empty label alone", () => {
    // Empty is real: a body row with nothing in it is blanked rather than removed, so this
    // runs on "" every frame for every unused row on the board.
    expect(capitaliseLabel("Errors")).toBe("Errors");
    expect(capitaliseLabel("")).toBe("");
  });
});

describe("isVisibleChange", () => {
  /**
   * The overclaim this exists to stop: a counterfactual's p99 delta prints
   * through `toFixed(0)`, so +0.4ms rendered as "+0 ms" IN RED -- the figure
   * saying nothing changed while the colour said something had.
   */
  it("is false for a delta too small to move the printed figure", () => {
    expect(isVisibleChange(0.4)).toBe(false);
    expect(isVisibleChange(0.04, 1)).toBe(false);
    expect(isVisibleChange(0)).toBe(false);
  });

  it("is true as soon as the printed figure moves", () => {
    expect(isVisibleChange(0.6)).toBe(true);
    expect(isVisibleChange(0.06, 1)).toBe(true);
    expect(isVisibleChange(120)).toBe(true);
  });

  /** Sign is the caller's question, not this one's. */
  it("answers the same either side of zero", () => {
    expect(isVisibleChange(-0.6)).toBe(true);
    expect(isVisibleChange(-0.4)).toBe(false);
  });

  /**
   * An error-rate delta is printed as a percentage to one decimal, so the
   * caller scales before asking. A tenth of a percentage point shows; a
   * hundredth does not.
   */
  it("takes the digits the caller prints at", () => {
    expect(isVisibleChange(0.0001 * 100, 1)).toBe(false);
    expect(isVisibleChange(0.001 * 100, 1)).toBe(true);
  });
});

describe("formatCostUnits", () => {
  it("prints a weight at the precision it was authored with", () => {
    // The registry states `3` and `1.85`. Padding the first to `3.00` would
    // imply it was measured to the same place, and it was not.
    expect(formatCostUnits(3)).toBe("3 units");
    expect(formatCostUnits(1.85)).toBe("1.85 units");
    expect(formatCostUnits(0.25)).toBe("0.25 units");
  });

  it("rounds a summed fleet rather than printing its float", () => {
    // A total is `costUnits x replicas` summed over nodes, so it arrives with
    // whatever binary floating point left on it.
    expect(formatCostUnits(1.6500000000000001)).toBe("1.65 units");
    expect(formatCostUnits(24.400000000000002)).toBe("24.4 units");
  });

  it("says nothing rather than NaN", () => {
    expect(formatCostUnits(Number.NaN)).toBe("—");
  });

  it("is one unit at one, also when the figure only rounds to it", () => {
    expect(formatCostUnits(1)).toBe("1 unit");
    expect(formatCostUnits(1.0000000000000002)).toBe("1 unit");
    expect(formatCostUnits(0)).toBe("0 units");
    expect(formatCostUnits(1.2)).toBe("1.2 units");
  });
});

describe("signedFixed", () => {
  it("reads the sign from the rounded value, so a change too small to print has no minus", () => {
    expect(signedFixed(-0.0004, "%", 1)).toBe("+0.0%");
    expect(signedFixed(-0.06, "%", 1)).toBe("−0.1%");
    expect(signedFixed(12.4, " ms")).toBe("+12 ms");
  });
});

describe("formatSloValue", () => {
  it("writes an objective's threshold the way the bar writes its reading", () => {
    expect(formatSloValue("latencyP99Ms", 300)).toBe(formatLatency(300));
    expect(formatSloValue("errorRate", 0.001)).toBe(formatErrorRate(0.001));
    expect(formatSloValue("availability", 0.01)).toBe(formatErrorRate(0.01));
    expect(formatSloValue("costUsdPerMonth", 2000.4)).toBe("$2000");
  });
});
