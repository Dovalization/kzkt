import {
  EXP2_STEP,
  LN2_PARTS,
  MINUS_LOG_RECIPROCAL,
  MINUS_LOG_RECIPROCAL_LESS_LN2,
  RECIPROCAL,
  STEP_LN2,
  STEPS_PER_LN2,
  THIRD,
} from "./correctly-rounded-tables";

/*
 * `exp` and `log`, correctly rounded: each returns the double nearest the exact value, so every
 * engine returns the same bits (`docs/reference/MODEL.md` §8, item 29). Only the four basic
 * operations are used, and JavaScript rounds each of them exactly, with no fused multiply-add.
 *
 * Ziv's method. A fast path computes the value as a pair of doubles, with an error far below
 * one unit in the last place, and returns the nearest double when the error cannot reach a point
 * halfway between two doubles. Otherwise an exact path computes the value in integer arithmetic,
 * with more bits each time, until the rounding is decided. `exp(x)` for `x ≠ 0` and `log(x)` for
 * `x ≠ 1` are never halfway between two doubles, so the exact path always ends.
 */

const words = new DataView(new ArrayBuffer(8));

const readHighWord = (value: number): number => {
  words.setFloat64(0, value);
  return words.getInt32(0);
};

const withHighWord = (value: number, highWord: number): number => {
  words.setFloat64(0, value);
  words.setInt32(0, highWord);
  return words.getFloat64(0);
};

/** 2^exponent, exactly, for each exponent the format holds: −1074 to 1023. */
const powerOfTwo = (exponent: number): number => {
  const subnormalBit = exponent + 1074;
  const isSubnormal = exponent < -1022;
  words.setUint32(
    0,
    isSubnormal ? (subnormalBit >= 32 ? 1 << (subnormalBit - 32) : 0) : (exponent + 1023) << 20,
  );
  words.setUint32(4, isSubnormal && subnormalBit < 32 ? (1 << subnormalBit) >>> 0 : 0);
  return words.getFloat64(0);
};

// ── Pairs of doubles ─────────────────────────────────────────────────

/**
 * Where each helper leaves the pair it makes, high half and low half. A caller reads both at once,
 * because the next helper overwrites them. One object rather than a new array for each pair: the
 * fast paths make about thirty pairs a call, and the allocation cost more than the arithmetic.
 */
const pair = { high: 0, low: 0 };

const twoSum = (left: number, right: number): void => {
  const sum = left + right;
  const rightPart = sum - left;
  pair.high = sum;
  pair.low = left - (sum - rightPart) + (right - rightPart);
};

/** `twoSum` for `|left| ≥ |right|`. */
const fastTwoSum = (left: number, right: number): void => {
  const sum = left + right;
  pair.high = sum;
  pair.low = right - (sum - left);
};

const SPLITTER = 134217729;

const twoProduct = (left: number, right: number): void => {
  const product = left * right;
  const leftScaled = SPLITTER * left;
  const leftHigh = leftScaled - (leftScaled - left);
  const leftLow = left - leftHigh;
  const rightScaled = SPLITTER * right;
  const rightHigh = rightScaled - (rightScaled - right);
  const rightLow = right - rightHigh;
  pair.high = product;
  pair.low =
    leftHigh * rightHigh - product + leftHigh * rightLow + leftLow * rightHigh + leftLow * rightLow;
};

/** The pair plus `high + low`, left in the pair. */
const addToPair = (high: number, low: number): void => {
  const leftLow = pair.low;
  twoSum(pair.high, high);
  const sum = pair.high;
  const sumError = pair.low;
  twoSum(leftLow, low);
  const lows = pair.high;
  const lowsError = pair.low;
  fastTwoSum(sum, sumError + lows);
  fastTwoSum(pair.high, pair.low + lowsError);
};

/** The pair times `high + low`, left in the pair. */
const multiplyIntoPair = (high: number, low: number): void => {
  const leftHigh = pair.high;
  const leftLow = pair.low;
  twoProduct(leftHigh, high);
  fastTwoSum(pair.high, pair.low + (leftHigh * low + leftLow * high));
};

/** Puts `high + low` in the pair. */
const setPair = (high: number, low: number): void => {
  pair.high = high;
  pair.low = low;
};

/**
 * The relative error the fast paths claim. Each path is worked to about 2^-75, and the margin
 * is what makes a rounding the test accepts certain. A tighter claim sends fewer values to the
 * exact path and risks none.
 */
const FAST_PATH_ERROR = powerOfTwo(-70);

/** The double nearest `high + low`, if every value within the claimed error rounds to it. */
const roundedIfCertain = (high: number, low: number): number | undefined => {
  const margin = Math.abs(high) * FAST_PATH_ERROR;
  return high + (low + margin) === high && high + (low - margin) === high ? high : undefined;
};

// ── exp ─────────────────────────────────────────────────────────────

/** Above this, `exp` exceeds the largest double by more than half a unit. */
const EXP_OVERFLOWS_ABOVE = 709.79;
/** Below this, `exp` is less than half the smallest double. */
const EXP_UNDERFLOWS_BELOW = -745.14;
/** The fast path stays where the result is a normal double, so a power of two scales it exactly. */
const EXP_FAST_LOW = -707;
const EXP_FAST_HIGH = 709;

const INVERSE_FACTORIALS = [1 / 6, 1 / 24, 1 / 120, 1 / 720, 1 / 5040, 1 / 40320] as const;

/**
 * `exp(x) = 2^(k/128) · exp(r)`, with `|r| ≤ ln 2 / 256`. `r` comes from `x − k · ln 2 / 128`
 * in three parts, so its error is near 2^-94. `1 + r + r²/2` is a pair, and the terms from `r³`
 * on are one double, whose error is about 2^-80 against a result near 1.
 */
const expFast = (x: number): number | undefined => {
  const steps = Math.round(x * STEPS_PER_LN2);
  const reduced = x - steps * STEP_LN2[0];
  twoProduct(steps, STEP_LN2[1]);
  const middle = pair.high;
  const middleError = pair.low;
  twoSum(reduced, -middle);
  const difference = pair.high;
  const differenceError = pair.low;
  twoSum(difference, differenceError - middleError - steps * STEP_LN2[2]);
  const r = pair.high;
  const rLow = pair.low;

  const [f3, f4, f5, f6, f7, f8] = INVERSE_FACTORIALS;
  const higherTerms = r * r * r * (f3 + r * (f4 + r * (f5 + r * (f6 + r * (f7 + r * f8)))));
  twoProduct(r, r);
  const square = pair.high;
  const squareError = pair.low;
  fastTwoSum(1, r);
  const onePlusR = pair.high;
  const onePlusRError = pair.low;
  twoSum(onePlusR, square / 2);
  const sum = pair.high;
  const lowTerms = onePlusRError + pair.low + rLow + (squareError + 2 * r * rLow) / 2 + higherTerms;
  fastTwoSum(sum, lowTerms);

  const step = EXP2_STEP[steps & 127];
  if (step === undefined) return undefined;
  multiplyIntoPair(step[0], step[1]);
  const rounded = roundedIfCertain(pair.high, pair.low);
  return rounded === undefined ? undefined : rounded * powerOfTwo(steps >> 7);
};

/** e to the power of `x`, correctly rounded. */
export const exp = (x: number): number => {
  if (Number.isNaN(x)) return Number.NaN;
  if (x > EXP_OVERFLOWS_ABOVE) return Infinity;
  if (x < EXP_UNDERFLOWS_BELOW) return 0;
  if (x < EXP_FAST_LOW || x > EXP_FAST_HIGH) return exactExp(x);
  return expFast(x) ?? exactExp(x);
};

// ── log ─────────────────────────────────────────────────────────────

const MIN_NORMAL = powerOfTwo(-1022);
const TWO_TO_54 = powerOfTwo(54);
const SQRT2 = 1.4142135623730951;

/** `log(1 + u)` for `|u| ≤ 2^-7`: `u + u · Q`, with the first three terms of `Q` as pairs. */
const log1pSmall = (uHigh: number, uLow: number): void => {
  setPair(uHigh, uLow);
  multiplyIntoPair(uHigh, uLow);
  const squareHigh = pair.high;
  const squareLow = pair.low;
  multiplyIntoPair(uHigh, uLow);
  const cubeHigh = pair.high;
  const cubeLow = pair.low;
  const v = uHigh;
  const tail =
    v *
    v *
    v *
    v *
    (1 / 5 -
      v *
        (1 / 6 -
          v *
            (1 / 7 -
              v * (1 / 8 - v * (1 / 9 - v * (1 / 10 - v * (1 / 11 - v * (1 / 12 - v / 13))))))));
  setPair(squareHigh, squareLow);
  multiplyIntoPair(THIRD[0], THIRD[1]);
  addToPair(uHigh * -0.5, uLow * -0.5);
  addToPair(cubeHigh * -0.25, cubeLow * -0.25);
  addToPair(tail, 0);
  multiplyIntoPair(uHigh, uLow);
  addToPair(uHigh, uLow);
};

/**
 * `log(x) = e · ln 2 + log(m)`, with `m` in [√½, √2) so the two never cancel. `log(m)` is
 * `−log(c) + log(1 + u)`, where `c` is a tabulated reciprocal and `u = m · c − 1` is exact as a
 * pair. Where `m` is within 2^-7 of 1 the reciprocal is 1, so a result near zero is `log(1 + u)`
 * alone and keeps its relative precision.
 */
const logFast = (x: number): number | undefined => {
  const isSubnormal = x < MIN_NORMAL;
  const normal = isSubnormal ? x * TWO_TO_54 : x;
  const highWord = readHighWord(normal);
  const mantissa = withHighWord(normal, (highWord & 0xfffff) | 0x3ff00000);
  const index = (highWord >> 13) & 127;
  const isHigh = mantissa >= SQRT2;
  const exponent = (highWord >> 20) - 1023 - (isSubnormal ? 54 : 0) + (isHigh ? 1 : 0);

  const isNearOne = isHigh ? index === 127 : index === 0;
  const reciprocal = RECIPROCAL[index];
  const minusLog = (isHigh ? MINUS_LOG_RECIPROCAL_LESS_LN2 : MINUS_LOG_RECIPROCAL)[index];
  if (reciprocal === undefined || minusLog === undefined) return undefined;

  twoProduct(mantissa, reciprocal);
  twoSum(pair.high - 1, pair.low);
  const uHigh = isNearOne ? (isHigh ? mantissa / 2 : mantissa) - 1 : pair.high;
  const uLow = isNearOne ? 0 : pair.low;
  log1pSmall(uHigh, uLow);
  const log1pHigh = pair.high;
  const log1pLow = pair.low;

  twoProduct(exponent, LN2_PARTS[1]);
  fastTwoSum(exponent * LN2_PARTS[0], pair.high + (pair.low + exponent * LN2_PARTS[2]));
  addToPair(isNearOne ? 0 : minusLog[0], isNearOne ? 0 : minusLog[1]);
  addToPair(log1pHigh, log1pLow);
  return roundedIfCertain(pair.high, pair.low);
};

/** The natural logarithm of `x`, correctly rounded. */
export const log = (x: number): number => {
  if (Number.isNaN(x) || x < 0) return Number.NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  if (x === 1) return 0;
  return logFast(x) ?? exactLog(x);
};

// ── The exact path ──────────────────────────────────────────────────

/** Bits after the binary point, tried in turn. The hardest binary64 cases need well under 200. */
const PRECISIONS = [192, 384, 768, 1536, 3072];

/**
 * A bound on the error of the exact path, in units of its last bit. The working in `exactExp`
 * and `exactLog` keeps it near 2^19.
 */
const ERROR_UNITS = 1n << 26n;

const bitLength = (value: bigint): number => value.toString(2).length;

/** The double nearest `value · 2^shift`, ties to even. */
const nearestDouble = (value: bigint, shift: number): number => {
  if (value < 0n) return -nearestDouble(-value, shift);
  if (value === 0n) return 0;

  const top = bitLength(value) - 1 + shift;
  if (top >= 1024) return Infinity;
  const quantum = Math.max(top - 52, -1074);
  const dropped = quantum - shift;
  if (dropped <= 0) return Number(value << BigInt(-dropped)) * powerOfTwo(quantum);

  const kept = value >> BigInt(dropped);
  const remainder = value - (kept << BigInt(dropped));
  const half = 1n << BigInt(dropped - 1);
  const isRoundedUp = remainder > half || (remainder === half && (kept & 1n) === 1n);
  return Number(isRoundedUp ? kept + 1n : kept) * powerOfTwo(quantum);
};

/** A value as an integer and a power of two, accurate to `ERROR_UNITS` of its last bit. */
interface Approximation {
  value: bigint;
  shift: number;
}

/** The first precision at which every value within the error rounds to one double. */
const decided = (approximate: (bits: number) => Approximation, attempt = 0): number => {
  const bits = PRECISIONS[attempt];
  if (bits === undefined) throw new Error("the exact path did not decide a rounding");

  const { value, shift } = approximate(bits);
  const low = nearestDouble(value - ERROR_UNITS, shift);
  const high = nearestDouble(value + ERROR_UNITS, shift);
  return Object.is(low, high) ? low : decided(approximate, attempt + 1);
};

/** `x` as an integer times a power of two, both exact. */
const exactParts = (x: number): { mantissa: bigint; exponent: number } => {
  words.setFloat64(0, x);
  const bits = words.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  const magnitude = biased === 0 ? fraction : fraction | (1n << 52n);
  return {
    mantissa: (bits >> 63n === 1n ? -1n : 1n) * magnitude,
    exponent: biased === 0 ? -1074 : biased - 1075,
  };
};

/** `x` with `bits` bits after the binary point, cut toward zero. */
const toFixed = (x: number, bits: number): bigint => {
  const { mantissa, exponent } = exactParts(x);
  const shift = exponent + bits;
  return shift >= 0 ? mantissa << BigInt(shift) : mantissa / (1n << BigInt(-shift));
};

/** `Σ 1 / ((2k + 1) · n^(2k+1))`, which is `atanh(1/n)`, with `bits` bits after the point. */
const atanhOfInverse = (n: bigint, bits: number): bigint => {
  const one = 1n << BigInt(bits);
  const terms = (power: bigint, odd: bigint, sum: bigint): bigint =>
    power === 0n ? sum : terms(power / (n * n), odd + 2n, sum + power / odd);
  return terms(one / n, 1n, 0n);
};

/** ln 2 = 18 atanh(1/26) − 2 atanh(1/4801) + 8 atanh(1/8749), with 16 guard bits dropped. */
const ln2Fixed = (bits: number): bigint => {
  const guarded = bits + 16;
  const sum =
    18n * atanhOfInverse(26n, guarded) -
    2n * atanhOfInverse(4801n, guarded) +
    8n * atanhOfInverse(8749n, guarded);
  return sum >> 16n;
};

/** Squarings after the Taylor series: the series runs on `r / 2^12`, then the result is squared 12 times. */
const EXP_SQUARINGS = 12;

const exactExp = (x: number): number =>
  decided((bits) => {
    const one = 1n << BigInt(bits);
    const fixed = toFixed(x, bits);
    const ln2 = ln2Fixed(bits);
    const steps = fixed / ln2;
    const reduced = (fixed - steps * ln2) >> BigInt(EXP_SQUARINGS);
    const series = (term: bigint, index: bigint, sum: bigint): bigint =>
      term === 0n ? sum : series((term * reduced) / one / index, index + 1n, sum + term);
    const small = series(one, 1n, 0n);
    const squared = [...Array(EXP_SQUARINGS).keys()].reduce(
      (value) => (value * value) >> BigInt(bits),
      small,
    );
    return { value: squared, shift: Number(steps) - bits };
  });

const exactLog = (x: number): number =>
  decided((bits) => {
    const one = 1n << BigInt(bits);
    const { mantissa, exponent } = exactParts(x);
    const length = bitLength(mantissa);
    const fraction = Number(mantissa) / powerOfTwo(length - 1);
    const isHigh = fraction >= SQRT2;
    const scale = exponent + length - 1 + (isHigh ? 1 : 0);
    const m = (mantissa << BigInt(bits)) >> BigInt(length - 1 + (isHigh ? 1 : 0));
    const z = ((m - one) << BigInt(bits)) / (m + one);
    const zSquared = (z * z) >> BigInt(bits);
    const terms = (power: bigint, odd: bigint, sum: bigint): bigint =>
      power === 0n ? sum : terms((power * zSquared) / one, odd + 2n, sum + power / odd);
    const logM = 2n * terms(z, 1n, 0n);
    return { value: BigInt(scale) * ln2Fixed(bits) + logM, shift: -bits };
  });

/** The exact path alone, for the tests that check it against an independent reference. */
export const exactPathForTests = { exp: exactExp, log: exactLog };

/** The fast path alone: a number, or `undefined` where its rounding test failed. */
export const fastPathForTests = { exp: expFast, log: logFast };
