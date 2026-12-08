import {
  exactPathForTests,
  exactPowerForTests,
  exp,
  log,
  pow,
} from "kzkt/simulation/solver/correctly-rounded";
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
  pow: z.array(z.tuple([z.string(), z.string(), z.string()])),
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

describe("correctly rounded pow", () => {
  const triples = cases.pow.map(([base, exponent, result]) => ({
    base: fromBits(base),
    exponent: fromBits(exponent),
    result: fromBits(result),
  }));

  it("returns the double nearest x^y for every case, midpoints and signed zeros included", () => {
    const missed = triples.filter(
      ({ base, exponent, result }) => !Object.is(pow(base, exponent), result),
    );
    expect(missed).toEqual([]);
  });

  it("returns the same from the exact path alone, wherever it is the path that decides", () => {
    const decidedByTheExactPath = triples.filter(
      ({ base, exponent, result }) =>
        base > 0 &&
        Number.isFinite(result) &&
        result !== 0 &&
        exactPowerForTests(base, exponent) === undefined,
    );
    const missed = decidedByTheExactPath.filter(
      ({ base, exponent, result }) => !Object.is(exactPathForTests.pow(base, exponent), result),
    );
    expect(decidedByTheExactPath.length).toBeGreaterThan(1400);
    expect(missed).toEqual([]);
  });

  it("agrees with the exact path on 20,000 more inputs", () => {
    const bases = seeded(20000, (unit) => 10 ** (-3 + 6 * unit));
    const exponents = seeded(20000, (unit) => -40 + 80 * ((unit * 7919) % 1));
    const missed = bases.filter(
      (base, index) =>
        !Object.is(
          pow(base, exponents[index] ?? 1),
          exactPathForTests.pow(base, exponents[index] ?? 1),
        ),
    );
    expect(missed).toEqual([]);
  });

  it("agrees with the exact path on whole exponents, exact powers and midpoints included", () => {
    const expected = (base: number, exponent: number): number =>
      exactPowerForTests(base, exponent) ?? exactPathForTests.pow(base, exponent);
    const seededBases = seeded(5000, (unit) => 10 ** (-3 + 6 * unit));
    const seededPairs = seededBases.map((base, index): [number, number] => [
      base,
      3 + (index % 58),
    ]);
    const nearOne = seeded(2000, (unit) => 1 + (unit - 0.5) / 64).map(
      (base, index): [number, number] => [base, 3 + ((index * 37) % 1022)],
    );
    const exactBases = [2, 3, 5, 7, 10, 0.5, 1.5, 2.5, 0.75, 0.1, 3 / 1024];
    const exactPairs = exactBases.flatMap((base) =>
      [...Array(46).keys()].map((index): [number, number] => [base, 1 + index]),
    );
    const missed = [...seededPairs, ...nearOne, ...exactPairs].filter(
      ([base, exponent]) => !Object.is(pow(base, exponent), expected(base, exponent)),
    );
    expect(exactPowerForTests(3, 34)).toBeDefined();
    expect(missed).toEqual([]);
  });

  it("gives the special values of the ** operator", () => {
    const specials: [number, number][] = [
      [Number.NaN, 0],
      [1, Number.NaN],
      [1, Infinity],
      [-1, -Infinity],
      [Number.NaN, 1],
      [Infinity, 2],
      [Infinity, -2],
      [-Infinity, 3],
      [-Infinity, 2],
      [-Infinity, -3],
      [-Infinity, -2],
      [0, 3],
      [0, -3],
      [-0, 3],
      [-0, 2],
      [-0, -3],
      [-0, -2],
      [2, Infinity],
      [0.5, Infinity],
      [2, -Infinity],
      [0.5, -Infinity],
      [-8, 1 / 3],
      [-2, 2 ** 53],
      [-2, 3],
      [-1, 7],
      [1, 1e308],
      [1e300, 2],
      [1e-300, 2],
      [-1e-300, 3],
    ];
    const missed = specials.filter(
      ([base, exponent]) => !Object.is(pow(base, exponent), base ** exponent),
    );
    expect(missed).toEqual([]);
  });
});
