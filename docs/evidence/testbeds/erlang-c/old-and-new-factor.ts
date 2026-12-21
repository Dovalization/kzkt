/**
 * The congestion factor before 2026-09-01 and today, against a virtual-clock M/G/c.
 *
 *   pnpm exec tsx docs/evidence/testbeds/erlang-c/old-and-new-factor.ts [componentId]
 *
 * For each registry component with a rate, at the server count the solver resolves and with a
 * log-normal service through its p50 and p99, it simulates the sojourn time at five loads and
 * three seeds. It compares two factors with the simulated inflation of the p50 and the p99:
 * the old one, 1 / (1 − ρ), and the engine's own `getNodeStretchFactor`. It prints a CSV and the
 * ranges, and writes no file. The reference is the one `docs/evidence/scope-queueing-discipline.md`
 * used. It checks the factor alone: no thread pool, no queue limit and no shed (MODEL.md §2.4).
 */
import { buildComponentRegistry } from "kzkt/registry/loader";
import { resolveCapacity } from "kzkt/simulation/solver";
import { toMean } from "kzkt/simulation/solver/lognormal";
import { getContendedShareOfMean, getNodeStretchFactor } from "kzkt/simulation/solver/node";

const LOADS = [0.5, 0.7, 0.8, 0.9, 0.95];
const SEEDS = [20261206, 11, 29];
const STANDARD_NORMAL_P99 = 2.3263478740408408;
const WARM_UP_SHARE = 0.2;

interface ServiceShape {
  servers: number;
  contendedShare: number;
  meanMs: number;
  logMedian: number;
  logSpread: number;
}

interface SimulatedQuantiles {
  p50Ms: number;
  p99Ms: number;
}

const createRandom = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

const siftDown = (freeAtMs: Float64Array, servers: number): void => {
  let index = 0;
  for (;;) {
    const left = 2 * index + 1;
    const right = left + 1;
    let smallest = index;
    if (left < servers && (freeAtMs[left] ?? 0) < (freeAtMs[smallest] ?? 0)) smallest = left;
    if (right < servers && (freeAtMs[right] ?? 0) < (freeAtMs[smallest] ?? 0)) smallest = right;
    if (smallest === index) return;
    const held = freeAtMs[index] ?? 0;
    freeAtMs[index] = freeAtMs[smallest] ?? 0;
    freeAtMs[smallest] = held;
    index = smallest;
  }
};

/** First come, first served, at c servers. Only the contended share of a service holds a server. */
const simulate = (
  shape: ServiceShape,
  utilisation: number,
  seed: number,
  requestCount: number,
): SimulatedQuantiles => {
  const random = createRandom(seed);
  const drawGaussian = () =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const arrivalsPerMs = (utilisation * shape.servers) / (shape.contendedShare * shape.meanMs);
  const freeAtMs = new Float64Array(shape.servers);
  const sojournMs = new Float64Array(requestCount);
  let clockMs = 0;
  for (let request = 0; request < requestCount; request += 1) {
    clockMs += -Math.log(1 - random()) / arrivalsPerMs;
    const serviceMs = Math.exp(shape.logMedian + shape.logSpread * drawGaussian());
    const startMs = Math.max(clockMs, freeAtMs[0] ?? 0);
    freeAtMs[0] = startMs + shape.contendedShare * serviceMs;
    siftDown(freeAtMs, shape.servers);
    sojournMs[request] = startMs - clockMs + serviceMs;
  }
  const measured = sojournMs.slice(Math.floor(requestCount * WARM_UP_SHARE)).sort();
  const getQuantile = (quantile: number) =>
    measured[Math.min(measured.length - 1, Math.floor(measured.length * quantile))] ?? 0;
  return { p50Ms: getQuantile(0.5), p99Ms: getQuantile(0.99) };
};

const getErrorPct = (modelMs: number, referenceMs: number) => (modelMs / referenceMs - 1) * 100;

interface Row {
  componentId: string;
  servers: number;
  utilisation: number;
  oldP50ErrorPct: number;
  oldP99ErrorPct: number;
  newP50ErrorPct: number;
  newP99ErrorPct: number;
}

const onlyComponentId = process.argv[2];
const rows: Row[] = [];
for (const [componentId, component] of buildComponentRegistry()) {
  if (onlyComponentId !== undefined && onlyComponentId !== componentId) continue;
  const capacity = resolveCapacity(
    { id: "n", component: componentId, replicas: 1 } as never,
    component,
  );
  const { p50: p50Ms, p99: p99Ms } = capacity.serviceTimeMs;
  if (capacity.replicaCapacityRps <= 0 || p50Ms <= 0) continue;
  const logSpread = p99Ms > p50Ms ? Math.log(p99Ms / p50Ms) / STANDARD_NORMAL_P99 : 0;
  const servers = Math.max(1, Math.round(capacity.parallelServers));
  const shape: ServiceShape = {
    servers,
    contendedShare: getContendedShareOfMean(capacity, toMean(p50Ms, p99Ms)),
    meanMs: p50Ms * Math.exp((logSpread * logSpread) / 2),
    logMedian: Math.log(p50Ms),
    logSpread,
  };
  const requestCount = servers <= 4 ? 2_000_000 : Math.max(400_000, 30 * servers);
  for (const utilisation of LOADS) {
    const runs = SEEDS.map((seed) => simulate(shape, utilisation, seed, requestCount));
    const simulatedP50Ms = runs.reduce((total, run) => total + run.p50Ms, 0) / runs.length;
    const simulatedP99Ms = runs.reduce((total, run) => total + run.p99Ms, 0) / runs.length;
    const newFactor = getNodeStretchFactor(capacity, utilisation, false);
    const oldFactor = 1 / (1 - utilisation);
    rows.push({
      componentId,
      servers,
      utilisation,
      oldP50ErrorPct: getErrorPct(p50Ms * oldFactor, simulatedP50Ms),
      oldP99ErrorPct: getErrorPct(p99Ms * oldFactor, simulatedP99Ms),
      newP50ErrorPct: getErrorPct(p50Ms * newFactor, simulatedP50Ms),
      newP99ErrorPct: getErrorPct(p99Ms * newFactor, simulatedP99Ms),
    });
  }
}

console.log("component,servers,utilisation,old_p50_pct,old_p99_pct,new_p50_pct,new_p99_pct");
for (const row of rows) {
  const errors = [row.oldP50ErrorPct, row.oldP99ErrorPct, row.newP50ErrorPct, row.newP99ErrorPct];
  console.log(
    [
      row.componentId,
      row.servers,
      row.utilisation,
      ...errors.map((error) => error.toFixed(1)),
    ].join(","),
  );
}

/** The claim covers the widths the registry declares, 20 to 587 servers, and leaves out c = 1. */
const claimRows = rows.filter((row) => row.servers >= 20 && row.servers <= 587);
const formatRange = (key: keyof Omit<Row, "componentId" | "servers" | "utilisation">) => {
  const errors = claimRows.map((row) => row[key]);
  return `${Math.min(...errors).toFixed(1)}% to ${Math.max(...errors).toFixed(1)}%`;
};
console.log(
  `\nAt 20 to 587 servers, ρ 0.5 to 0.95 (${String(new Set(claimRows.map((row) => row.componentId)).size)} components):`,
);
console.log(
  `  old factor  p99 ${formatRange("oldP99ErrorPct")}, p50 ${formatRange("oldP50ErrorPct")}`,
);
console.log(
  `  new factor  p99 ${formatRange("newP99ErrorPct")}, p50 ${formatRange("newP50ErrorPct")}`,
);
