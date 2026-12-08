import { exp, log } from "kzkt/simulation/solver/correctly-rounded";
import { fastPathForTests } from "kzkt/simulation/solver/correctly-rounded";
const { exp: expFast, log: logFast } = fastPathForTests;
const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const g = globalThis as unknown as Record<string, unknown>;
g.sweep = (count: number) => {
  const next = random(42);
  const result = {
    expDiffer: 0,
    logDiffer: 0,
    expSlow: 0,
    logSlow: 0,
    count,
    firstDiffer: [] as string[],
  };
  for (let i = 0; i < count; i++) {
    const band = next();
    const x =
      band < 0.6
        ? (next() - 0.5) * 40
        : band < 0.8
          ? (next() - 0.5) * 1500
          : band < 0.9
            ? (next() - 0.5) * 1e-6
            : 700 + next() * 50 * (next() < 0.5 ? 1 : -2.2);
    const y =
      band < 0.5
        ? Math.pow(10, (next() - 0.5) * 12)
        : band < 0.7
          ? 1 + (next() - 0.5) * 1e-3
          : band < 0.8
            ? 1 + (next() - 0.5) * 1e-12
            : band < 0.9
              ? next() * 1e-310
              : Math.pow(10, (next() - 0.5) * 600);
    if (!Object.is(exp(x), Math.exp(x))) {
      result.expDiffer++;
      if (result.firstDiffer.length < 5) result.firstDiffer.push(`exp ${x}`);
    }
    if (!Object.is(log(y), Math.log(y))) {
      result.logDiffer++;
      if (result.firstDiffer.length < 5) result.firstDiffer.push(`log ${y}`);
    }
    if (x >= -707 && x <= 709 && expFast(x) === undefined) result.expSlow++;
    if (y > 0 && y !== 1 && Number.isFinite(y) && logFast(y) === undefined) result.logSlow++;
  }
  return result;
};
