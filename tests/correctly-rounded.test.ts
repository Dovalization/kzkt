import { exactPathForTests, exp, log } from "kzkt/simulation/solver/correctly-rounded";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";

/**
 * Each case is an input and the double nearest its exact result, computed in decimal arithmetic by
 * `docs/evidence/testbeds/correctly-rounded/cases.py`. Both are the hex of their 64 bits.
 */
const Cases = z.object({
  exp: z.array(z.tuple([z.string(), z.string()])),
  log: z.array(z.tuple([z.string(), z.string()])),
});

const cases = Cases.parse(
  JSON.parse(readFileSync("tests/fixtures/correctly-rounded.json", "utf8")),
);

const words = new DataView(new ArrayBuffer(8));
const fromBits = (hex: string): number => {
  words.setBigUint64(0, BigInt(`0x${hex}`));
  return words.getFloat64(0);
};

const decoded = (pairs: [string, string][]) =>
  pairs.map(([input, result]) => ({ input: fromBits(input), result: fromBits(result) }));

const misses = (
  function_: (x: number) => number,
  pairs: { input: number; result: number }[],
): number[] =>
  pairs
    .filter(({ input, result }) => !Object.is(function_(input), result))
    .map((each) => each.input);

/**
 * Seeded inputs for comparing a whole function with its exact path. An error in a fast path near
 * 2^-62 misroutes about one input in a thousand, too few for the fixture to be sure of finding.
 */
const seeded = (count: number, toInput: (unit: number) => number): number[] =>
  [...Array(count).keys()].map((index) =>
    toInput(((index * 2654435761) % 4294967296) / 4294967296),
  );

const disagreements = (
  function_: (x: number) => number,
  exact: (x: number) => number,
  inputs: number[],
): number[] => inputs.filter((input) => !Object.is(function_(input), exact(input)));

describe("correctly rounded exp", () => {
  const pairs = decoded(cases.exp);

  it("returns the double nearest e^x for every case", () => {
    expect(misses(exp, pairs)).toEqual([]);
  });

  it("returns the same from the exact path alone", () => {
    expect(misses(exactPathForTests.exp, pairs)).toEqual([]);
  });

  it("agrees with the exact path on 20,000 more inputs", () => {
    const inputs = seeded(20000, (unit) => -700 + 1400 * unit);
    expect(disagreements(exp, exactPathForTests.exp, inputs)).toEqual([]);
  });

  it("gives the limits their values", () => {
    expect(exp(0)).toBe(1);
    expect(exp(-0)).toBe(1);
    expect(exp(Infinity)).toBe(Infinity);
    expect(exp(-Infinity)).toBe(0);
    expect(exp(Number.NaN)).toBeNaN();
    expect(exp(710)).toBe(Infinity);
    expect(exp(-746)).toBe(0);
  });
});

describe("correctly rounded log", () => {
  const pairs = decoded(cases.log);

  it("returns the double nearest ln x for every case", () => {
    expect(misses(log, pairs)).toEqual([]);
  });

  it("returns the same from the exact path alone", () => {
    expect(misses(exactPathForTests.log, pairs)).toEqual([]);
  });

  it("agrees with the exact path on 20,000 more inputs", () => {
    const inputs = seeded(20000, (unit) => 10 ** (-300 + 600 * unit));
    expect(disagreements(log, exactPathForTests.log, inputs)).toEqual([]);
  });

  it("gives the limits their values", () => {
    expect(Object.is(log(1), 0)).toBe(true);
    expect(log(0)).toBe(-Infinity);
    expect(log(-0)).toBe(-Infinity);
    expect(log(Infinity)).toBe(Infinity);
    expect(log(-1)).toBeNaN();
    expect(log(-Infinity)).toBeNaN();
    expect(log(Number.NaN)).toBeNaN();
  });
});
