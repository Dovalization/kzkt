import { ABOUT_SIGN, formatFirstBreak } from "kzkt/cli/break-line";
import { solveSource } from "kzkt/cli/check";
import { run } from "kzkt/cli/main";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES } from "kzkt/registry/loader";
import { formatTrafficFactor } from "kzkt/simulation/figure-format";
import { findFirstBreak } from "kzkt/simulation/first-break";
import { solve } from "kzkt/simulation/solver";
import { readLadder } from "kzkt/simulation/traffic-sweep";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";

/**
 * `solve` says where the design first gives way, from the same ladder as the pins of the board, so
 * the two never give two numbers.
 */

const GOLDEN = join(import.meta.dirname, "..", "format", "golden");
const readGolden = (name: string) => readFileSync(join(GOLDEN, `${name}.design.yaml`), "utf8");

const readSolved = (name: string) => {
  const designPath = `${name}.design.yaml`;
  const solved = solveSource(
    { design: { designPath }, designText: readGolden(name) },
    { components: COMPONENT_REGISTRY, rules: RULES },
  );
  if (solved.kind !== "solved") throw new Error(`${name} does not solve`);
  return solved;
};

/** The causes of the first break of a golden design, after a change to it. */
const readCauses = (name: string, change: (design: Design) => Design = (design) => design) => {
  const { design: authored, workload } = readSolved(name);
  const design = change(authored);
  const input = { design, workload, registryVersion: REGISTRY_VERSION };
  const { points } = readLadder(input, COMPONENT_REGISTRY);
  const trafficFactor = points[0]?.atTrafficFactor ?? 1;
  const solution = solve({ ...input, trafficFactor }, { components: COMPONENT_REGISTRY });
  return { points, firstBreak: findFirstBreak(points, design, solution) };
};

const changeNode =
  (id: string, change: (node: NodeInstance) => Partial<NodeInstance>) =>
  (design: Design): Design => ({
    ...design,
    nodes: design.nodes.map((node) => (node.id === id ? { ...node, ...change(node) } : node)),
  });

describe("the causes of the first break", () => {
  it("leaves it out in either order of the request classes", () => {
    const { design, workload } = readSolved("checkout.fan-out");
    const reversed = { ...workload, requestClasses: [...workload.requestClasses].reverse() };

    [workload, reversed].forEach((each) => {
      const input = { design, workload: each, registryVersion: REGISTRY_VERSION };
      const { points } = readLadder(input, COMPONENT_REGISTRY);
      const solution = solve({ ...input, trafficFactor: 4.25 }, { components: COMPONENT_REGISTRY });

      expect(findFirstBreak(points, design, solution)?.nodeIds).toEqual(["ledger"]);
    });
  });

  it("leaves out a node that waits on the node that is full", () => {
    const { points, firstBreak } = readCauses("checkout.fan-out");

    expect(points.slice(0, 2).map((point) => point.nodeId)).toEqual(["ledger", "orders"]);
    expect(firstBreak).toEqual({ atTrafficFactor: 4.25, nodeIds: ["ledger"] });
  });

  it("moves to another node where the ledger takes twice as much", () => {
    const doubled = changeNode("ledger", (node) => ({
      params: {
        ...node.params,
        replicaCapacityRps:
          2 * (COMPONENT_REGISTRY.get(node.componentId)?.baseline.replicaCapacityRps ?? 0),
      },
    }));

    const { firstBreak } = readCauses("checkout.fan-out", doubled);

    expect(firstBreak?.nodeIds).not.toContain("orders");
    expect(firstBreak?.atTrafficFactor).toBeGreaterThan(4.25);
  });

  it("stays at the ledger where the node that waits on it is twice as large", () => {
    const doubled = changeNode("orders", (node) => ({ replicas: 2 * (node.replicas ?? 1) }));

    expect(readCauses("checkout.fan-out", doubled).firstBreak).toEqual({
      atTrafficFactor: 4.25,
      nodeIds: ["ledger"],
    });
  });

  it("names two nodes that are each full on their own", () => {
    expect(readCauses("feed.read-path").firstBreak?.nodeIds).toEqual(
      expect.arrayContaining(["authors", "posts"]),
    );
  });

  it("names both where the wait does not end at the other one", () => {
    const { design, workload } = readSolved("checkout.fan-out");
    const input = { design, workload, registryVersion: REGISTRY_VERSION };
    const { points } = readLadder(input, COMPONENT_REGISTRY);
    const solution = solve({ ...input, trafficFactor: 4.25 }, { components: COMPONENT_REGISTRY });
    // Without the call from the cache to the store, nothing proves that the wait ends there.
    const cut = { ...design, edges: design.edges.filter((edge) => edge.id !== "history-ledger") };

    expect(findFirstBreak(points, cut, solution)?.nodeIds).toEqual(["ledger", "orders"]);
  });
});

describe("the walk of the failing calls", () => {
  /** A design where each node of `calls` calls its targets, and each call fails. */
  const readNamed = (calls: Record<string, string[]>, queueing: string[], full: string) => {
    const edges = Object.entries(calls).flatMap(([from, targets]) =>
      targets.map((to) => ({
        id: `${from}-${to}`,
        from: { nodeId: from },
        to: { nodeId: to },
        mode: "sync" as const,
        fanout: 1,
      })),
    );
    const points = [full, ...queueing].map((nodeId) => ({
      nodeId,
      atTrafficFactor: 2,
      status: queueing.includes(nodeId) ? ("queueing" as const) : ("shedding" as const),
      utilisation: 1,
      offeredRps: 1,
    }));
    const solution = {
      nodes: Object.fromEntries(points.map(({ nodeId, status }) => [nodeId, { status }])),
      edges: Object.fromEntries(edges.map((edge) => [edge.id, { errorRate: 0.5 }])),
    } as unknown as SolveResult;
    return findFirstBreak(points, { title: "Walk", nodes: [], edges }, solution)?.nodeIds;
  };

  it("walks 30 layers of two nodes that each call both of the next, in a short time", () => {
    const layers = Array.from({ length: 30 }, (_, layer) => [`a${layer}`, `b${layer}`]);
    const calls = Object.fromEntries(
      layers.flatMap((layer, index) => layer.map((id) => [id, layers[index + 1] ?? ["store"]])),
    );

    expect(readNamed(calls, ["a0"], "store")).toEqual(["store"]);
  });

  it("proves nothing from a loop, so it names both", () => {
    const calls = { api: ["worker"], worker: ["api", "store"] };

    expect(readNamed(calls, ["api"], "store")).toEqual(["store", "api"]);
  });
});

describe("a design that is past its limits at the declared traffic", () => {
  const storm = readFileSync(
    join(import.meta.dirname, "..", "..", "kzkt", "checkout.design.yaml"),
    "utf8",
  )
    .replace("  rps: 1200\n", "  rps: 3000\n")
    .replace("    timeoutMs: 36\n", "    timeoutMs: 24\n");
  const sandbox = { repo: "", cwd: "" };

  beforeEach(() => {
    sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-storm-"));
    sandbox.cwd = process.cwd();
    process.chdir(sandbox.repo);
    writeFileSync("storm.design.yaml", storm, "utf8");
  });

  afterEach(() => {
    process.chdir(sandbox.cwd);
    rmSync(sandbox.repo, { recursive: true, force: true });
  });

  it("names each node that has already given way, not only the one that gave way lowest", () => {
    const output: string[] = [];

    run(["solve"], (chunk) => {
      output.push(chunk);
    });

    expect(output.join("")).toContain("in a retry storm");
    expect(output.join("")).toContain(
      "Receipt mailer and Order ledger already break at this traffic",
    );
  });
});

describe("the words of the first break", () => {
  const at = (atTrafficFactor: number) => ({ atTrafficFactor, nodeIds: [] });

  it.each([
    [4.25, ["Order ledger"], `Order ledger breaks at ${ABOUT_SIGN}4.25× the traffic`],
    [
      7.25,
      ["Posts", "Author profiles"],
      `Posts and Author profiles break at ${ABOUT_SIGN}7.25× the traffic`,
    ],
    [2, ["A", "B", "C", "D"], `A, B and 2 more break at ${ABOUT_SIGN}2× the traffic`],
    [1, ["Order ledger"], "Order ledger already breaks at this traffic"],
    [0.5, ["A", "B"], "A and B already break at this traffic"],
  ])("at %s× of %j", (factor, names, words) => {
    expect(formatFirstBreak(at(factor), names)).toBe(words);
  });

  it("says that there is no limit up to the top of the ladder", () => {
    expect(formatFirstBreak(undefined, [])).toBe("No limit up to 16× the traffic");
  });
});

describe("`kzkt solve`", () => {
  const sandbox = { repo: "", cwd: "" };

  const solveText = (text: string) => {
    writeFileSync("a.design.yaml", text, "utf8");
    const output: string[] = [];
    run(["solve"], (chunk) => {
      output.push(chunk);
    });
    return output.join("");
  };

  beforeEach(() => {
    sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-break-"));
    sandbox.cwd = process.cwd();
    process.chdir(sandbox.repo);
  });

  afterEach(() => {
    process.chdir(sandbox.cwd);
    rmSync(sandbox.repo, { recursive: true, force: true });
  });

  it.each(["checkout.fan-out", "feed.read-path", "ingest.write-path", "region.split"])(
    "gives the number of the board's first pin for %s",
    (name) => {
      const { design, workload } = readSolved(name);
      const [first] = readLadder(
        { design, workload, registryVersion: REGISTRY_VERSION },
        COMPONENT_REGISTRY,
      ).points;
      const factor = formatTrafficFactor(first?.atTrafficFactor ?? 0);

      expect(solveText(readGolden(name))).toContain(`at ${ABOUT_SIGN}${factor} the traffic\n`);
    },
  );

  it("says nothing of more traffic where no traffic reaches a node", () => {
    expect(solveText(readGolden("collab.live-room"))).not.toContain("the traffic\n");
  });
});
