import { formatLatency, formatRps } from "kzkt/simulation/figure-format";

import { formatUtilisation } from "@/shared/lib/format";

import type { Derivation } from "kzkt/simulation/output";

type Term = Derivation["terms"][number];

export type ResultUnit = "percent" | "rps";

interface ShownTerm {
  text: string;
  /** What the text says, in the unit the equation is worked in: a rate per second, a time in seconds. */
  value: number;
}

/** The app's rounding first, then this many more digits at most, until the shown terms give the result. */
const MOST_EXTRA_DIGITS = 3;

const MS_PER_SECOND = 1000;
const RPS_PER_THOUSAND = 1000;

/** The side of `ceiling = threads / (…)` after its name. */
export const toEquationSide = (equation: string): string => {
  const separatorIndex = equation.indexOf(" = ");
  return separatorIndex === -1 ? equation : equation.slice(separatorIndex + 3);
};

const RATE_SUFFIXES: Readonly<Record<string, number>> = { "": 1, k: 1e3, M: 1e6 };
const DURATION_SUFFIXES: Readonly<Record<string, number>> = {
  ms: 1,
  s: 1e3,
  min: 6e4,
  h: 3.6e6,
};

const readScaled = (text: string, suffixes: Readonly<Record<string, number>>): number => {
  const match = /^(-?[\d.]+)(\D*)$/.exec(text);
  const scale = suffixes[match?.[2] ?? ""];
  return match?.[1] === undefined || scale === undefined ? Number.NaN : Number(match[1]) * scale;
};

const toSignificant = (value: number, digits: number): string =>
  String(Number(value.toPrecision(digits)));

const showRate = (rps: number, extraDigits: number): ShownTerm => {
  if (extraDigits === 0) {
    const text = formatRps(rps);
    return { text, value: readScaled(text, RATE_SUFFIXES) };
  }
  const isThousands = Math.abs(rps) >= RPS_PER_THOUSAND;
  const scaled = isThousands ? rps / RPS_PER_THOUSAND : rps;
  const text = `${toSignificant(scaled, 2 + extraDigits)}${isThousands ? "k" : ""}`;
  return { text, value: readScaled(text, RATE_SUFFIXES) };
};

const showDuration = (ms: number, extraDigits: number): ShownTerm => {
  const text = extraDigits === 0 ? formatLatency(ms) : `${toSignificant(ms, 3 + extraDigits)}ms`;
  return { text, value: readScaled(text, DURATION_SUFFIXES) / MS_PER_SECOND };
};

const showTerm = (term: Term, extraDigits: number): ShownTerm => {
  if (term.unit === "rps") return showRate(term.value, extraDigits);
  if (term.unit === "ms") return showDuration(term.value, extraDigits);
  if (term.unit === "percent") {
    const text = `${toSignificant(term.value * 100, 2 + extraDigits)}%`;
    return { text, value: Number(text.slice(0, -1)) / 100 };
  }
  const text = toSignificant(term.value, 3 + extraDigits);
  return { text, value: Number(text) };
};

export const formatResult = (result: number, unit: ResultUnit): string =>
  unit === "percent" ? formatUtilisation(result) : `${formatRps(result)} rps`;

const isSumOperator = (token: string | undefined): boolean =>
  token === "+" || token === "−" || token === "-";

/** min, max and the four operations, over numbers and the names of the terms. */
const TOKEN_PATTERN = /\s*([A-Za-z][A-Za-z]*|\d+(?:\.\d+)?|[()+−×/,-])/y;

const splitTokens = (side: string): string[] | undefined => {
  const tokens: string[] = [];
  TOKEN_PATTERN.lastIndex = 0;
  while (TOKEN_PATTERN.lastIndex < side.trimEnd().length) {
    const match = TOKEN_PATTERN.exec(side);
    if (!match?.[1]) return undefined;
    tokens.push(match[1]);
  }
  return tokens;
};

/**
 * Works out one side of an equation by recursive descent. `undefined` for anything it does not
 * read, so an equation in another form shows its words and no numbers rather than wrong ones.
 */
const evaluate = (side: string, values: ReadonlyMap<string, number>): number | undefined => {
  const tokens = splitTokens(side);
  if (!tokens) return undefined;
  const cursor = { position: 0 };
  const readNextToken = () => tokens[cursor.position];
  const take = () => {
    const token = tokens[cursor.position];
    cursor.position += 1;
    return token;
  };

  const readArguments = (): number[] => {
    const argumentValues = [readSum()];
    while (readNextToken() === ",") {
      take();
      argumentValues.push(readSum());
    }
    return argumentValues;
  };

  const readOperand = (): number => {
    const token = take();
    if (token === undefined) return Number.NaN;
    if (token === "(") {
      const inner = readSum();
      return take() === ")" ? inner : Number.NaN;
    }
    const isMinOrMaxCall = (token === "min" || token === "max") && readNextToken() === "(";
    if (isMinOrMaxCall) {
      take();
      const argumentValues = readArguments();
      if (take() !== ")") return Number.NaN;
      return token === "min" ? Math.min(...argumentValues) : Math.max(...argumentValues);
    }
    const literal = Number(token);
    if (!Number.isNaN(literal)) return literal;
    return values.get(token) ?? Number.NaN;
  };

  const readRestOfProduct = (product: number): number => {
    const operator = readNextToken();
    if (operator !== "×" && operator !== "/") return product;
    take();
    const operand = readOperand();
    return readRestOfProduct(operator === "×" ? product * operand : product / operand);
  };

  const readRestOfSum = (sum: number): number => {
    const operator = readNextToken();
    if (!isSumOperator(operator)) return sum;
    take();
    const operand = readRestOfProduct(readOperand());
    return readRestOfSum(operator === "+" ? sum + operand : sum - operand);
  };

  function readSum(): number {
    return readRestOfSum(readRestOfProduct(readOperand()));
  }

  const result = readSum();
  return cursor.position === tokens.length && Number.isFinite(result) ? result : undefined;
};

const toFigures = (side: string, shown: ReadonlyMap<string, ShownTerm>): string =>
  side.replace(/[A-Za-z]+/g, (name) => shown.get(name)?.text ?? name);

/**
 * The equation again with the figures in place of the names, and its result: "512 / (14.1ms +
 * 211ms) = 2.3k rps". The figures are rounded as the app rounds them, and where that gives another
 * result than the one printed, each gets one more digit until it does.
 */
export const buildNumbersLine = (
  derivation: Derivation,
  resultUnit: ResultUnit,
): string | undefined => {
  const side = toEquationSide(derivation.equation);
  const printedResult = formatResult(derivation.result, resultUnit);

  const digitCounts = Array.from(
    { length: MOST_EXTRA_DIGITS + 1 },
    (_, extraDigits) => extraDigits,
  );
  for (const extraDigits of digitCounts) {
    const shown = new Map(
      derivation.terms.map((term) => [term.label, showTerm(term, extraDigits)] as const),
    );
    const values = new Map([...shown].map(([label, term]) => [label, term.value] as const));
    const worked = evaluate(side, values);
    if (worked === undefined) return undefined;
    if (formatResult(worked, resultUnit) === printedResult) {
      return `${toFigures(side, shown)} = ${printedResult}`;
    }
  }
  return undefined;
};
