import { buildComponentRegistry } from "kzkt/registry/loader";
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
