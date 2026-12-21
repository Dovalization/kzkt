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
const getPowerOfTwo = (exponent: number): number => {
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
 * The relative error the fast paths of `exp` and `log` claim. Each is worked to about 2^-75, and
 * the margin is what makes a rounding the test accepts certain. A tighter claim sends fewer values
 * to the exact path and risks none.
 */
const FAST_PATH_ERROR = getPowerOfTwo(-70);

/**
 * The relative error the fast path of `pow` claims. `log x` errs by about 2^-80, and `y · log x`
 * multiplies that by up to 745, so the result errs by about 2^-70.3 before `exp` adds its own.
 */
const POW_FAST_PATH_ERROR = getPowerOfTwo(-66);

/** The double nearest `high + low`, if every value within `error` of it, relative, rounds to it. */
const getHighPartIfCertain = (high: number, low: number, error: number): number | undefined => {
  const margin = Math.abs(high) * error;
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

/** 2^n for each exponent the fast paths scale by, read with an index of `n + 1022`. */
const EXP_SCALES = Float64Array.from({ length: 2046 }, (_, index) => getPowerOfTwo(index - 1022));

/** `EXP2_STEP` as one array: the high half of step `k` at `2k`, the low half at `2k + 1`. */
const EXP2_STEP_HALVES = Float64Array.from(EXP2_STEP.flat());

/**
 * `exp(x) = 2^(k/128) · exp(r)`, with `|r| ≤ ln 2 / 256`. `r` comes from `x − k · ln 2 / 128`
 * in three parts, so its error is near 2^-94. `1 + r + r²/2` is a pair, and the terms from `r³`
 * on are one double, whose error is about 2^-80 against a result near 1.
 */
const expPairFast = (high: number, low: number, error: number): number | undefined => {
  const steps = Math.round(high * STEPS_PER_LN2);
  const reduced = high - steps * STEP_LN2[0];
  twoProduct(steps, STEP_LN2[1]);
  const middle = pair.high;
  const middleError = pair.low;
  twoSum(reduced, -middle);
  const difference = pair.high;
  const differenceError = pair.low;
  twoSum(difference, differenceError - middleError - steps * STEP_LN2[2] + low);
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

  const stepIndex = 2 * (steps & 127);
  multiplyIntoPair(EXP2_STEP_HALVES[stepIndex] ?? Number.NaN, EXP2_STEP_HALVES[stepIndex + 1] ?? 0);
  const rounded = getHighPartIfCertain(pair.high, pair.low, error);
  return rounded === undefined
    ? undefined
    : rounded * (EXP_SCALES[(steps >> 7) + 1022] ?? Number.NaN);
};

const expFast = (x: number): number | undefined => expPairFast(x, 0, FAST_PATH_ERROR);

/**
 * The relative error the first stage of `exp` claims. `x − k · ln 2 / 128` and `T + T · s` are
 * exact pairs, and the one product that rounds, `T · s`, errs by at most 2^-61.5 of the result.
 * Where the claim cannot decide, about one input in forty-five, the 2^-70 fast path runs.
 */
const EXP_FIRST_STAGE_ERROR = getPowerOfTwo(-59);

/**
 * `exp(x) = T · (1 + s)`, with `T = 2^(k/128)` from the table and `s = exp(r) − 1`. `steps` times
 * the first part of `ln 2 / 128` is exact, because that part has 32 bits and `|steps| < 2^17`.
 */
const expFirstStage = (x: number): number | undefined => {
  const steps = Math.round(x * STEPS_PER_LN2);
  twoSum(x - steps * STEP_LN2[0], -(steps * STEP_LN2[1]));
  const r = pair.high;
  const rLow = pair.low - steps * STEP_LN2[2];

  const [f3, f4, f5, f6] = INVERSE_FACTORIALS;
  fastTwoSum(r, r * r * (0.5 + r * (f3 + r * (f4 + r * (f5 + r * f6)))));
  const sHigh = pair.high;
  const sLow = pair.low + rLow + r * rLow;

  const stepIndex = 2 * (steps & 127);
  const tableHigh = EXP2_STEP_HALVES[stepIndex] ?? Number.NaN;
  const tableLow = EXP2_STEP_HALVES[stepIndex + 1] ?? 0;
  fastTwoSum(tableHigh, tableHigh * sHigh);
  fastTwoSum(pair.high, pair.low + (tableLow + (tableHigh * sLow + tableLow * sHigh)));
  const rounded = getHighPartIfCertain(pair.high, pair.low, EXP_FIRST_STAGE_ERROR);
  return rounded === undefined
    ? undefined
    : rounded * (EXP_SCALES[(steps >> 7) + 1022] ?? Number.NaN);
};

/** e to the power of `x`, correctly rounded. */
export const exp = (x: number): number => {
  if (Number.isNaN(x)) return Number.NaN;
  if (x > EXP_OVERFLOWS_ABOVE) return Infinity;
  if (x < EXP_UNDERFLOWS_BELOW) return 0;
  if (x < EXP_FAST_LOW || x > EXP_FAST_HIGH) return getExactExp(x);
  return expFirstStage(x) ?? expFast(x) ?? getExactExp(x);
};

// ── log ─────────────────────────────────────────────────────────────

const MIN_NORMAL = getPowerOfTwo(-1022);
const TWO_TO_54 = getPowerOfTwo(54);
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
/**
 * Where `reduceForLog` leaves `x` as `e · ln 2 − log(c) + log(1 + u)`: the exponent, `u` as a
 * pair, and `−log(c)` as a pair, which is zero where the reciprocal is 1.
 */
const reduced = { exponent: 0, uHigh: 0, uLow: 0, minusLogHigh: 0, minusLogLow: 0 };

/** Fills `reduced` for `x`, or returns false where a table has no entry. */
const reduceForLog = (x: number): boolean => {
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
  if (reciprocal === undefined || minusLog === undefined) return false;

  twoProduct(mantissa, reciprocal);
  twoSum(pair.high - 1, pair.low);
  reduced.exponent = exponent;
  reduced.uHigh = isNearOne ? (isHigh ? mantissa / 2 : mantissa) - 1 : pair.high;
  reduced.uLow = isNearOne ? 0 : pair.low;
  reduced.minusLogHigh = isNearOne ? 0 : minusLog[0];
  reduced.minusLogLow = isNearOne ? 0 : minusLog[1];
  return true;
};

/** Leaves `log x` in the pair, or returns false where a table has no entry. */
const logPair = (x: number): boolean => {
  if (!reduceForLog(x)) return false;
  const { exponent, minusLogHigh, minusLogLow } = reduced;
  log1pSmall(reduced.uHigh, reduced.uLow);
  const log1pHigh = pair.high;
  const log1pLow = pair.low;

  twoProduct(exponent, LN2_PARTS[1]);
  fastTwoSum(exponent * LN2_PARTS[0], pair.high + (pair.low + exponent * LN2_PARTS[2]));
  addToPair(minusLogHigh, minusLogLow);
  addToPair(log1pHigh, log1pLow);
  return true;
};

/**
 * The relative error the first stage of `log` claims. `u` and `u²` are exact pairs and the rest of
 * the series is plain doubles, at least 2^-14 below `u`, so the result errs by about 2^-67. Where
 * the claim cannot decide, about one input in thirty, the 2^-70 fast path runs.
 */
const LOG_FIRST_STAGE_ERROR = getPowerOfTwo(-60);

const logFirstStage = (x: number): number | undefined => {
  if (!reduceForLog(x)) return undefined;
  const { exponent, uHigh, uLow, minusLogHigh, minusLogLow } = reduced;
  twoProduct(uHigh, uHigh);
  const minusHalfSquareHigh = pair.high * -0.5;
  const minusHalfSquareLow = pair.low * -0.5 - uHigh * uLow;
  const tail =
    uHigh *
    uHigh *
    uHigh *
    (1 / 3 -
      uHigh *
        (1 / 4 -
          uHigh *
            (1 / 5 -
              uHigh *
                (1 / 6 -
                  uHigh *
                    (1 / 7 - uHigh * (1 / 8 - uHigh * (1 / 9 - uHigh * (1 / 10 - uHigh / 11))))))));
  twoSum(uHigh, minusHalfSquareHigh);
  const seriesHigh = pair.high;
  const seriesLow = pair.low + uLow + minusHalfSquareLow + tail;
  twoSum(exponent * LN2_PARTS[0], minusLogHigh);
  const constantHigh = pair.high;
  const constantLow = pair.low + exponent * LN2_PARTS[1] + minusLogLow;
  twoSum(constantHigh, seriesHigh);
  fastTwoSum(pair.high, pair.low + constantLow + seriesLow);
  return getHighPartIfCertain(pair.high, pair.low, LOG_FIRST_STAGE_ERROR);
};

const logFast = (x: number): number | undefined =>
  logPair(x) ? getHighPartIfCertain(pair.high, pair.low, FAST_PATH_ERROR) : undefined;

/** The natural logarithm of `x`, correctly rounded. */
export const log = (x: number): number => {
  if (Number.isNaN(x) || x < 0) return Number.NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  if (x === 1) return 0;
  return logFirstStage(x) ?? logFast(x) ?? getExactLog(x);
};

// ── pow ─────────────────────────────────────────────────────────────

const TWO_TO_53 = getPowerOfTwo(53);

const isOddInteger = (y: number): boolean =>
  Number.isInteger(y) && Math.abs(y) < TWO_TO_53 && y % 2 !== 0;

/**
 * The relative error the whole-number route of `pow` claims. Each double-double product errs by
 * under 2^-103, and repeated squaring doubles what each square carries, so `x^n` errs by under
 * `n · 2^-103`: 2^-93 at the limit.
 */
const INTEGER_POWER_ERROR = getPowerOfTwo(-80);
const INTEGER_POWER_LIMIT = 1024;
/** Inside these, every product and its low part stay normal, and the split cannot overflow. */
const INTEGER_POWER_LOWEST = getPowerOfTwo(-900);
const INTEGER_POWER_HIGHEST = getPowerOfTwo(990);

const multiplyInto = (
  target: { high: number; low: number },
  factor: { high: number; low: number },
): void => {
  setPair(target.high, target.low);
  multiplyIntoPair(factor.high, factor.low);
  target.high = pair.high;
  target.low = pair.low;
};

/**
 * `base^exponent` by repeated squaring, for a whole exponent from 3 to the limit. Every partial
 * product lies between `base` and the result, so a result inside the range proves that each one
 * was. Undefined when the rounding is not certain, an exact midpoint included.
 */
const getIntegerPowerFast = (base: number, exponent: number): number | undefined => {
  const result = { high: 1, low: 0 };
  const square = { high: base, low: 0 };
  const remaining = { bits: exponent };
  while (remaining.bits > 0) {
    if (remaining.bits % 2 === 1) multiplyInto(result, square);
    remaining.bits = Math.floor(remaining.bits / 2);
    if (remaining.bits > 0) multiplyInto(square, square);
  }
  const isInRange = result.high > INTEGER_POWER_LOWEST && result.high < INTEGER_POWER_HIGHEST;
  return isInRange ? getHighPartIfCertain(result.high, result.low, INTEGER_POWER_ERROR) : undefined;
};

/** `|x|^y` for a finite `x` that is not 0 or 1, and a finite `y` that is not 0. */
const powOfMagnitude = (base: number, y: number): number => {
  if (y === 1) return base;
  // One multiplication is correctly rounded already, subnormal and overflowing results included.
  if (y === 2) return base * base;
  const isSmallWhole = Number.isInteger(y) && y > 2 && y <= INTEGER_POWER_LIMIT;
  const whole = isSmallWhole ? getIntegerPowerFast(base, y) : undefined;
  if (whole !== undefined) return whole;

  if (!logPair(base)) return getExactPow(base, y);
  const logLow = pair.low;
  twoProduct(y, pair.high);
  fastTwoSum(pair.high, pair.low + y * logLow);
  const exponentHigh = pair.high;
  if (exponentHigh > EXP_OVERFLOWS_ABOVE) return Infinity;
  if (exponentHigh < EXP_UNDERFLOWS_BELOW) return 0;

  const isFast = exponentHigh >= EXP_FAST_LOW && exponentHigh <= EXP_FAST_HIGH;
  const fast = isFast ? expPairFast(exponentHigh, pair.low, POW_FAST_PATH_ERROR) : undefined;
  return fast ?? getExactOrMidpointPower(base, y) ?? getExactPow(base, y);
};

/** The special values of the `**` operator, and a negative `x`. */
const powOfOther = (x: number, y: number): number => {
  if (Number.isNaN(y)) return Number.NaN;
  if (y === 0) return 1;
  if (Number.isNaN(x)) return Number.NaN;

  const isNegative = x < 0 || Object.is(x, -0);
  const isOdd = isOddInteger(y);
  const withSign = (magnitude: number): number => (isNegative && isOdd ? -magnitude : magnitude);

  if (x === 0 || x === Infinity || x === -Infinity) {
    const isLarge = x !== 0;
    return withSign(isLarge === y > 0 ? Infinity : 0);
  }
  if (y === Infinity || y === -Infinity) {
    const magnitude = Math.abs(x);
    if (magnitude === 1) return Number.NaN;
    return magnitude > 1 === y > 0 ? Infinity : 0;
  }
  if (isNegative && !Number.isInteger(y)) return Number.NaN;
  if (x === 1 || x === -1) return withSign(1);

  return withSign(powOfMagnitude(Math.abs(x), y));
};

/**
 * `x` to the power of `y`, correctly rounded, with the special values of the `**` operator.
 * `docs/evidence/scope-correctly-rounded.md` §5 has the design. The common case goes straight to
 * `powOfMagnitude`: the tests the special values need cost as much as the power itself.
 */
export const pow = (x: number, y: number): number =>
  x > 0 && x < Infinity && x !== 1 && y !== 0 && Number.isFinite(y)
    ? powOfMagnitude(x, y)
    : powOfOther(x, y);

// ── The exact path ──────────────────────────────────────────────────

/** Bits after the binary point at the first attempt. Each attempt after it doubles them. */
const FIRST_PRECISION = 192;

/**
 * Attempts before the exact path gives up: 3,072 bits for `exp` and `log`, whose hardest cases in
 * binary64 are known and need well under 200. Nobody knows the hardest case of `pow`, so it goes
 * to 24,576 bits, which takes under half a second. A failure there most likely means a midpoint that
 * `getExactOrMidpointPower` missed.
 */
const ATTEMPTS = 5;
const POW_ATTEMPTS = 8;

/**
 * A bound on the error of the exact path, in units of its last bit. The working in `getExactExp`
 * and `getExactLog` keeps it near 2^19.
 */
const ERROR_UNITS = 1n << 26n;

const getBitLength = (value: bigint): number => value.toString(2).length;

/** The double nearest `value · 2^shift`, ties to even. */
const getNearestDouble = (value: bigint, shift: number): number => {
  if (value < 0n) return -getNearestDouble(-value, shift);
  if (value === 0n) return 0;

  const top = getBitLength(value) - 1 + shift;
  if (top >= 1024) return Infinity;
  const quantum = Math.max(top - 52, -1074);
  const dropped = quantum - shift;
  if (dropped <= 0) return Number(value << BigInt(-dropped)) * getPowerOfTwo(quantum);

  const kept = value >> BigInt(dropped);
  const remainder = value - (kept << BigInt(dropped));
  const half = 1n << BigInt(dropped - 1);
  const isRoundedUp = remainder > half || (remainder === half && (kept & 1n) === 1n);
  return Number(isRoundedUp ? kept + 1n : kept) * getPowerOfTwo(quantum);
};

/** A value as an integer and a power of two, accurate to `ERROR_UNITS` of its last bit. */
interface Approximation {
  value: bigint;
  shift: number;
}

/** The first precision at which every value within the error rounds to one double. */
const findCertainResult = (
  approximate: (bits: number) => Approximation,
  attempts: number,
  attempt = 0,
): number => {
  if (attempt >= attempts) throw new Error("the exact path did not decide a rounding");

  const { value, shift } = approximate(FIRST_PRECISION << attempt);
  const low = getNearestDouble(value - ERROR_UNITS, shift);
  const high = getNearestDouble(value + ERROR_UNITS, shift);
  return Object.is(low, high) ? low : findCertainResult(approximate, attempts, attempt + 1);
};

interface FloatParts {
  mantissa: bigint;
  exponent: number;
}

/** `x` as an integer times a power of two, both exact. */
const splitDouble = (x: number): FloatParts => {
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
  const { mantissa, exponent } = splitDouble(x);
  const shift = exponent + bits;
  return shift >= 0 ? mantissa << BigInt(shift) : mantissa / (1n << BigInt(-shift));
};

/** One state of a series: the current power, and the integer that divides it or counts the terms. */
interface SeriesState {
  power: bigint;
  odd: bigint;
}

/**
 * The sum of a series up to the first power that is zero. A loop rather than recursion: at the
 * highest precisions a series has thousands of terms, more than the call stack holds.
 */
const sumSeries = (
  first: SeriesState,
  step: (state: SeriesState) => { term: bigint; next: SeriesState },
): bigint => {
  const running = { state: first, sum: 0n };
  while (running.state.power !== 0n) {
    const { term, next } = step(running.state);
    running.sum += term;
    running.state = next;
  }
  return running.sum;
};

/** `Σ 1 / ((2k + 1) · n^(2k+1))`, which is `atanh(1/n)`, with `bits` bits after the point. */
const atanhOfInverse = (n: bigint, bits: number): bigint => {
  const one = 1n << BigInt(bits);
  return sumSeries({ power: one / n, odd: 1n }, ({ power, odd }) => ({
    term: power / odd,
    next: { power: power / (n * n), odd: odd + 2n },
  }));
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

/** `e^fixed`, where `fixed` has `bits` bits after the point. */
const expOfFixed = (fixed: bigint, bits: number): Approximation => {
  const one = 1n << BigInt(bits);
  const ln2 = ln2Fixed(bits);
  const steps = fixed / ln2;
  const reduced = (fixed - steps * ln2) >> BigInt(EXP_SQUARINGS);
  const small = sumSeries({ power: one, odd: 1n }, ({ power, odd }) => ({
    term: power,
    next: { power: (power * reduced) / one / odd, odd: odd + 1n },
  }));
  const squared = [...Array(EXP_SQUARINGS).keys()].reduce(
    (value) => (value * value) >> BigInt(bits),
    small,
  );
  return { value: squared, shift: Number(steps) - bits };
};

const getExactExp = (x: number): number =>
  findCertainResult((bits) => expOfFixed(toFixed(x, bits), bits), ATTEMPTS);

/**
 * `ln x` for a positive finite `x`, with `bits` bits after the point. It errs by less than 2^12
 * units of its last bit: `ln2Fixed` by about one unit, times an exponent of at most 1,075.
 */
const logFixed = (x: number, bits: number): bigint => {
  const one = 1n << BigInt(bits);
  const { mantissa, exponent } = splitDouble(x);
  const length = getBitLength(mantissa);
  const fraction = Number(mantissa) / getPowerOfTwo(length - 1);
  const isHigh = fraction >= SQRT2;
  const scale = exponent + length - 1 + (isHigh ? 1 : 0);
  const m = (mantissa << BigInt(bits)) >> BigInt(length - 1 + (isHigh ? 1 : 0));
  const z = ((m - one) << BigInt(bits)) / (m + one);
  const zSquared = (z * z) >> BigInt(bits);
  const logM =
    2n *
    sumSeries({ power: z, odd: 1n }, ({ power, odd }) => ({
      term: power / odd,
      next: { power: (power * zSquared) / one, odd: odd + 2n },
    }));
  return BigInt(scale) * ln2Fixed(bits) + logM;
};

const getExactLog = (x: number): number =>
  findCertainResult((bits) => ({ value: logFixed(x, bits), shift: -bits }), ATTEMPTS);

/** Bits beyond the error of `logFixed`, so that `y · ln x` errs by far less than one unit. */
const POW_GUARD_BITS = 40;

/** `base^y` as `e^(y · ln base)`, for a result between the overflow and the underflow. */
const getExactPow = (base: number, y: number): number => {
  const { mantissa, exponent } = splitDouble(y);
  const magnitudeBits = Math.max(0, getBitLength(mantissa < 0n ? -mantissa : mantissa) + exponent);
  return findCertainResult((bits) => {
    const working = bits + magnitudeBits + POW_GUARD_BITS;
    const product = logFixed(base, working) * mantissa;
    const shift = exponent - (working - bits);
    const fixed = shift >= 0 ? product << BigInt(shift) : product >> BigInt(-shift);
    return expOfFixed(fixed, bits);
  }, POW_ATTEMPTS);
};

interface TwosSplit {
  odd: bigint;
  twos: number;
}

// ── Exact and midpoint powers ────────────────────────────────────────

/** A positive integer as an odd integer times a power of two. */
const splitOddPart = (value: bigint, twos = 0): TwosSplit =>
  (value & 1n) === 1n ? { odd: value, twos } : splitOddPart(value >> 1n, twos + 1);

/** `⌊√value⌋` for a positive integer, by Newton's method from above. */
const getIntegerSquareRoot = (value: bigint): bigint => {
  if (value < 2n) return value;
  const refine = (estimate: bigint): bigint => {
    const next = (estimate + value / estimate) >> 1n;
    return next >= estimate ? estimate : refine(next);
  };
  return refine(1n << BigInt((getBitLength(value) >> 1) + 1));
};

/** The `2^halvings`th root of `value` where it is an integer. */
const getExactRoot = (value: bigint, halvings: number): bigint | undefined => {
  if (halvings === 0) return value;
  const root = getIntegerSquareRoot(value);
  return root * root === value ? getExactRoot(root, halvings - 1) : undefined;
};

/** A positive `y` whose power of an odd integer can be exact: `n / 2^k`, `n` odd, `k ≤ 5`, `y ≤ 34`. */
const MAX_ROOT_HALVINGS = 5;
const MAX_EXACT_EXPONENT = 34;
/** A midpoint has 54 significant bits. A value with more is neither a double nor a midpoint. */
const MIDPOINT_BITS = 54;
/** Beyond these powers of two, the result is infinite or rounds to zero. */
const POWER_OF_TWO_OVERFLOWS = 1024;
const POWER_OF_TWO_UNDERFLOWS = -1076;

/** `2^(scale · y)`, rounded once, where `scale · y` is an integer. */
const getPowerOfTwoPower = (scale: number, y: number): number | undefined => {
  const { mantissa, exponent } = splitDouble(y);
  const { odd, twos } = splitOddPart(mantissa < 0n ? -mantissa : mantissa);
  const yExponent = exponent + twos;
  const scaleTwos = scale === 0 ? 0 : splitOddPart(BigInt(Math.abs(scale))).twos;
  if (yExponent + scaleTwos < 0) return undefined;

  const signedOdd = mantissa < 0n ? -odd : odd;
  const total = BigInt(scale) * signedOdd;
  if (yExponent > 64) return total > 0n ? Infinity : 0;
  const power = yExponent >= 0 ? total << BigInt(yExponent) : total >> BigInt(-yExponent);
  if (power >= BigInt(POWER_OF_TWO_OVERFLOWS)) return Infinity;
  if (power <= BigInt(POWER_OF_TWO_UNDERFLOWS)) return 0;
  return getNearestDouble(1n, Number(power));
};

/**
 * `base^y` rounded once, where it is a double or a midpoint between two, and `undefined`
 * elsewhere. A midpoint never lets the exact path decide, so this runs before it.
 * `docs/evidence/scope-correctly-rounded.md` §5.2 has the cases.
 */
const getExactOrMidpointPower = (base: number, y: number): number | undefined => {
  const { mantissa, exponent } = splitDouble(base);
  const { odd, twos } = splitOddPart(mantissa);
  const scale = exponent + twos;
  if (odd === 1n) return getPowerOfTwoPower(scale, y);
  if (y < 0 || y > MAX_EXACT_EXPONENT) return undefined;

  const yParts = splitDouble(y);
  const yOdd = splitOddPart(yParts.mantissa);
  const yExponent = yParts.exponent + yOdd.twos;
  const halvings = Math.max(0, -yExponent);
  if (halvings > MAX_ROOT_HALVINGS || scale % (1 << halvings) !== 0) return undefined;

  const root = getExactRoot(odd, halvings);
  const count = Number(yExponent >= 0 ? yOdd.odd << BigInt(yExponent) : yOdd.odd);
  if (root === undefined || (getBitLength(root) - 1) * count > MIDPOINT_BITS) return undefined;

  const power = root ** BigInt(count);
  if (getBitLength(power) > MIDPOINT_BITS) return undefined;
  return getNearestDouble(power, (scale / (1 << halvings)) * count);
};

/** The exact path alone, for the tests that check it against an independent reference. */
export const exactPathForTests = { exp: getExactExp, log: getExactLog, pow: getExactPow };

/** The fast path alone: a number, or `undefined` where its rounding test failed. */
export const fastPathForTests = { exp: expFast, expFirstStage, log: logFast, logFirstStage };

/** The test for exact and midpoint powers alone. */
export const exactPowerForTests = getExactOrMidpointPower;
