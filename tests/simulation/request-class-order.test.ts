import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solveWithRetryStorm } from "kzkt/simulation/solver";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { SolveInput } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

const components = { components: buildComponentRegistry() };
const ROOT = join(import.meta.dirname, "..", "..");

const FOLDERS = [
  "kzkt",
  "designs-template",
  "docs/case-study",
  "docs/evidence/testbeds/product-audit",
  "docs/evidence/testbeds/product-audit/stress",
  "tests/fixtures/complex",
  "tests/format/golden",
];

interface Subject {
  name: string;
  design: Design;
  workload: WorkloadInput;
}

const readFolder = (folder: string): Subject[] =>
  readdirSync(join(ROOT, folder))
    .filter((file) => file.endsWith(".design.yaml"))
    .flatMap((file) => {
      const { document } = parseDesignText(readFileSync(join(ROOT, folder, file), "utf8"));
      const workload = toWorkload(document);
      return workload ? [{ name: file, design: fromDesignDocument(document), workload }] : [];
    });

const subjects: Subject[] = [
  ...[...buildScenarioRegistry().values()].map((scenario) => ({
    name: scenario.id,
    design: buildScenarioStarterDesign(scenario),
    workload: scenario.workload,
  })),
  ...FOLDERS.flatMap(readFolder),
].filter(({ workload }) => workload.requestClasses.length > 1);

const listEachOrder = <T>(items: readonly T[]): T[][] =>
  items.length <= 1
    ? [[...items]]
    : items.flatMap((item, index) =>
        listEachOrder(items.filter((_, other) => other !== index)).map((rest) => [item, ...rest]),
      );

/** Every order of a few items. Of more, the reverse and one order that starts with each of them. */
const listOrders = <T>(items: readonly T[]): T[][] =>
  items.length <= 4
    ? listEachOrder(items)
    : [
        ...items.map((_, start) => [...items.slice(start), ...items.slice(0, start)]),
        [...items].reverse(),
      ];

const inputOf = (
  { design, workload }: Subject,
  requestClasses: WorkloadInput["requestClasses"],
  trafficFactor: number,
): SolveInput => ({
  design,
  workload: { ...workload, requestClasses },
  registryVersion: "test",
  trafficFactor,
});

describe("the order of the request classes", () => {
  it.each(subjects)("changes nothing in the result of $name", (subject) => {
    const [first = [], ...others] = listOrders(subject.workload.requestClasses);

    [1, 4.25, 8].forEach((trafficFactor) => {
      const expected = solveWithRetryStorm(inputOf(subject, first, trafficFactor), components);
      others.forEach((order) => {
        const result = solveWithRetryStorm(inputOf(subject, order, trafficFactor), components);
        expect(result).toStrictEqual(expected);
      });
    });
  });
});

/** Both classes wait on the records for the same time. The orders wait longer on the ledger. */
describe("a full pool, where two classes wait on one call for the same time", () => {
  it.each([
    { name: "checkout.design.yaml", trafficFactor: 3, waitsOn: "orders-ledger" },
    { name: "checkout.fan-out", trafficFactor: 4.25, waitsOn: "orders-history" },
    { name: "checkout.fan-out.design.yaml", trafficFactor: 4.25, waitsOn: "orders-history" },
  ])("waits on the slower call, in $name", ({ name, trafficFactor, waitsOn }) => {
    const subject = subjects.find((each) => each.name === name);
    if (!subject) throw new Error(`the corpus should hold ${name}`);

    const { edges, nodes } = solveWithRetryStorm(
      inputOf(subject, subject.workload.requestClasses, trafficFactor),
      components,
    );

    const { orders, browse } = edges["orders-records"]?.byRequestClass ?? {};
    expect(orders?.waitMs).toEqual(browse?.waitMs);
    expect(orders?.setsCallerWait?.p50).not.toBe(browse?.setsCallerWait?.p50);
    expect(nodes.orders?.waitedOnEdgeId).toBe(waitsOn);
  });
});
