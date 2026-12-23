import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { Derivation } from "kzkt/simulation/output";

const REGISTRY = buildComponentRegistry();

/**
 * The right-hand side of a derivation's equation, worked from its own terms and nothing else.
 *
 * A term in milliseconds is read in seconds, so a ceiling of threads over a holding time comes
 * out in requests a second, the unit its result is in.
 */
const evaluateEquation = ({ equation, terms }: Derivation): number => {
  const values = new Map(
    terms.map(({ label, value, unit }) => [label, unit === "ms" ? value / 1000 : value]),
  );
  const expression = equation.slice(equation.indexOf("=") + 1);
  const tokens = expression.match(/[A-Za-z]+|\d+(?:\.\d+)?|[()+\-×÷/*,]/g) ?? [];
  const cursor = { index: 0 };

  const peek = (): string | undefined => tokens[cursor.index];
  const take = (expected?: string): string => {
    const token = tokens[cursor.index];
    if (token === undefined || (expected !== undefined && token !== expected))
      throw new Error(`"${equation}": expected ${expected ?? "a token"} at ${cursor.index}`);
    cursor.index += 1;
    return token;
  };

  const continueSum = (total: number): number => {
    const operator = peek();
    if (operator !== "+" && operator !== "-") return total;
    take();
    const next = readProduct();
    return continueSum(operator === "+" ? total + next : total - next);
  };
  const continueProduct = (total: number): number => {
    const operator = peek();
    if (operator === undefined || !["×", "*", "÷", "/"].includes(operator)) return total;
    take();
    const next = readFactor();
    return continueProduct(operator === "×" || operator === "*" ? total * next : total / next);
  };
  const readSum = (): number => continueSum(readProduct());
  const readProduct = (): number => continueProduct(readFactor());
  const readOperands = (operands: number[]): number[] => {
    if (peek() !== ",") return operands;
    take(",");
    return readOperands([...operands, readSum()]);
  };
  const readFactor = (): number => {
    const token = take();
    if (token === "(") {
      const inner = readSum();
      take(")");
      return inner;
    }
    if (token === "min" || token === "max") {
      take("(");
      const operands = readOperands([readSum()]);
      take(")");
      return token === "min" ? Math.min(...operands) : Math.max(...operands);
    }
    if (/^\d/.test(token)) return Number(token);

    const value = values.get(token);
    if (value === undefined) throw new Error(`"${equation}" names ${token}, which no term gives`);
    return value;
  };

  const result = readSum();
  if (cursor.index !== tokens.length) throw new Error(`"${equation}": ${peek()} left over`);
  return result;
};

/** A client reading from one NoSQL store, its key skewed. */
const skewedStore = (replicas: number): Design => ({
  title: "Skewed store",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    {
      id: "db",
      componentId: "nosql-store",
      replicas,
      params: { shards: 4, keySkew: 0.8, replicaCapacityRps: 3000 },
    },
  ],
  edges: [
    { id: "client-db", from: { nodeId: "client" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
  ],
});

const solveSkewedStore = (replicas: number) => solveSkewedDesign(replicas).nodes["db"]?.derivation;

const solveSkewedDesign = (replicas: number) =>
  solve(
    {
      design: skewedStore(replicas),
      workload: {
        rps: 553,
        requestClasses: [
          {
            id: "reads",
            label: "Reads",
            entryNodeId: "client",
            kind: "read",
            traffic: { rps: 553 },
          },
        ],
      },
      registryVersion: "test",
      trafficFactor: 1,
    },
    { components: REGISTRY },
  );

describe("a derivation's terms give its result", () => {
  it.each([1, 2, 4, 8])("for a skewed store on %i replicas over 4 shards", (replicas: number) => {
    const derivation = solveSkewedStore(replicas);
    if (!derivation) throw new Error("fixture: the store has no derivation");

    expect(derivation.equation).toContain("hottestShardShare");
    expect(evaluateEquation(derivation)).toBeCloseTo(derivation.result, 10);
  });
});

describe("a node with no capacity", () => {
  it("has no derivation, since its utilisation would divide by zero", () => {
    const solution = solveSkewedDesign(1);

    expect(solution.nodes["db"]?.derivation).toBeDefined();
    expect(solution.nodes["client"]?.derivation).toBeUndefined();
  });
});

const STARTERS = [...buildScenarioRegistry().values()].filter((scenario) => scenario.starter);

/** A utilisation is worked exactly, so its terms give it to rounding. */
const UTILISATION_TOLERANCE = 1e-9;
/**
 * A ceiling's equation leaves out a pool wait below 1/1000 of the holding time, as
 * `derivePoolCeiling` does, so its terms give it to that share.
 */
const CEILING_TOLERANCE = 1e-3;

const listDrifts = (scenarioId: string, trafficFactor: number) => {
  const scenario = STARTERS.find((each) => each.id === scenarioId);
  if (!scenario) throw new Error(`no starter ${scenarioId}`);
  const solution = solve(
    {
      design: buildScenarioStarterDesign(scenario),
      workload: scenario.workload,
      registryVersion: "test",
      trafficFactor,
    },
    { components: REGISTRY },
  );
  const worked = Object.entries(solution.nodes).flatMap(([nodeId, state]) => [
    ...(state.derivation
      ? [{ nodeId, derivation: state.derivation, tolerance: UTILISATION_TOLERANCE }]
      : []),
    ...(state.ceilingDerivation
      ? [{ nodeId, derivation: state.ceilingDerivation, tolerance: CEILING_TOLERANCE }]
      : []),
  ]);
  const drifts = worked
    .map(({ nodeId, derivation, tolerance }) => ({
      nodeId,
      equation: derivation.equation,
      result: derivation.result,
      worked: evaluateEquation(derivation),
      tolerance,
    }))
    .filter(
      ({ result, worked: value, tolerance }) =>
        Math.abs(value - result) > tolerance * Math.max(1, Math.abs(result)),
    );
  const ceilingNodeIds = worked
    .filter(({ tolerance }) => tolerance === CEILING_TOLERANCE)
    .map(({ nodeId }) => nodeId);

  return { count: worked.length, drifts, ceilingNodeIds };
};

describe("every derivation of a starter gives its own result", () => {
  it.each(
    STARTERS.flatMap((scenario) => [1, 8].map((trafficFactor) => [scenario.id, trafficFactor])),
  )("in %s at %f×", (scenarioId, trafficFactor) => {
    const { count, drifts } = listDrifts(String(scenarioId), Number(trafficFactor));

    expect(count).toBeGreaterThan(0);
    expect(drifts).toEqual([]);
  });

  // Where two callers share a full store, the ceiling is set by a wait in its queue that the
  // settled walk does not see. Its terms have to be the ones that wait was divided by.
  it.each([7.5, 8, 8.5, 16])(
    "in checkout.fan-out at %f×, where orders' ceiling sits on the ledger's step",
    (trafficFactor) => {
      const { drifts, ceilingNodeIds } = listDrifts("checkout.fan-out", trafficFactor);

      expect(ceilingNodeIds).toContain("orders");
      expect(drifts).toEqual([]);
    },
  );
});

/**
 * An edge's equation names request classes by their ids, which the reader above does not take.
 * Each label is read as a name of letters first.
 */
const evaluateWithPlainLabels = (derivation: Derivation): number => {
  const longestFirst = [...derivation.terms].sort(
    (left, right) => right.label.length - left.label.length,
  );
  const plainLabel = (index: number) => `term${String.fromCharCode(65 + index)}`;
  const equation = longestFirst.reduce(
    (text, term, index) =>
      text.replace(
        new RegExp(`(?<![\\w.-])${term.label.replace(/[.-]/g, "\\$&")}(?![\\w.-])`, "g"),
        plainLabel(index),
      ),
    derivation.equation,
  );
  const worked = evaluateEquation({
    ...derivation,
    equation,
    terms: longestFirst.map((term, index) => ({ ...term, label: plainLabel(index) })),
  });
  // A term in milliseconds is read in seconds above, and a wait is a result in milliseconds.
  return derivation.terms.some((term) => term.unit === "ms") ? worked * 1000 : worked;
};

const isWorkedNumerically = (derivation: Derivation) => derivation.equation.includes("numerically");

describe("every edge derivation of a starter gives its own figure", () => {
  it.each(
    STARTERS.flatMap((scenario) => [1, 8].map((trafficFactor) => [scenario.id, trafficFactor])),
  )("in %s at %f×", (scenarioId, trafficFactor) => {
    const scenario = STARTERS.find((each) => each.id === scenarioId);
    if (!scenario) throw new Error(`no starter ${String(scenarioId)}`);
    const solution = solve(
      {
        design: buildScenarioStarterDesign(scenario),
        workload: scenario.workload,
        registryVersion: "test",
        trafficFactor: Number(trafficFactor),
      },
      { components: REGISTRY },
    );

    const figures = Object.entries(solution.edges).flatMap(([edgeId, edge]) => [
      { edgeId, figure: edge.baseRps, derivation: edge.derivations.baseRps },
      { edgeId, figure: edge.amplification, derivation: edge.derivations.amplification },
      { edgeId, figure: edge.errorRate, derivation: edge.derivations.errorRate },
      ...(edge.derivations.callerWaitP99
        ? [{ edgeId, figure: edge.callerWaitMs?.p99, derivation: edge.derivations.callerWaitP99 }]
        : []),
    ]);
    const unequal = figures.filter(({ figure, derivation }) => derivation.result !== figure);
    const drifts = figures
      .filter(({ derivation }) => !isWorkedNumerically(derivation))
      .map(({ edgeId, derivation }) => ({
        edgeId,
        equation: derivation.equation,
        result: derivation.result,
        worked: evaluateWithPlainLabels(derivation),
      }))
      .filter(
        ({ result, worked }) =>
          Math.abs(worked - result) > UTILISATION_TOLERANCE * Math.max(1, Math.abs(result)),
      );

    expect(figures.length).toBeGreaterThan(0);
    expect(unequal).toEqual([]);
    expect(drifts).toEqual([]);
  });
});
