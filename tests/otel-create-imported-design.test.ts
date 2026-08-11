import { describe, expect, it } from "vitest";

import { assertDesignIntegrity } from "@/design/integrity";
import { createOtelImportedDesign } from "@/design/otel-import/create-imported-design";
import { loadComponentRegistry } from "@/registry/loader";
import { solve } from "@/simulation/solver";
import { createDefaultWorkload } from "@/simulation/workload";

import type { Design, NodeInstance } from "@/design/design";

/**
 * `createOtelImportedDesign`, Phase 10 step 3. The property that matters most
 * throughout is invariant 6, the same as `kubernetes-create-imported-design.test.ts`
 * for Phase 8: whatever this produces has to run, without edits — so most
 * cases here solve the result rather than only inspecting its shape.
 */

const COMPONENTS = loadComponentRegistry();

/** A fresh, deterministic id sequence, called once per test — so one test's
 *  id count can never shift another's expectations. */
const createIdFactory = (prefix = "id"): (() => string) => {
  const counter = { value: 0 };
  return () => {
    counter.value += 1;
    return `${prefix}-${String(counter.value)}`;
  };
};

const now = () => "2026-08-07T00:00:00.000Z";

const nodeByLabel = (design: Design, label: string): NodeInstance | undefined =>
  design.nodes.find((node) => node.label === label);

const traceExport = (resourceSpans: unknown[]): string => JSON.stringify({ resourceSpans });

const resource = (serviceName: string, spans: unknown[]) => ({
  resource: { attributes: [{ key: "service.name", value: { stringValue: serviceName } }] },
  scopeSpans: [{ spans }],
});

/**
 * checkout (root) calls inventory once; inventory calls Postgres once.
 * Ten requests, so fanout is measurable rather than trivially 1 everywhere.
 */
const CLEAN_BUNDLE = traceExport(
  Array.from({ length: 10 }, (_, index) => {
    const n = String(index);
    return [
      resource("checkout", [{ spanId: `root-${n}` }]),
      resource("inventory", [
        { spanId: `call-${n}`, parentSpanId: `root-${n}` },
        {
          spanId: `db-${n}`,
          parentSpanId: `call-${n}`,
          attributes: [
            { key: "db.system", value: { stringValue: "postgresql" } },
            { key: "server.address", value: { stringValue: "orders-db" } },
          ],
        },
      ]),
    ];
  }).flat(),
);

describe("createOtelImportedDesign", () => {
  it("builds a design that passes integrity and solves without edits", () => {
    const { design } = createOtelImportedDesign(createIdFactory(), now, CLEAN_BUNDLE);

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = createDefaultWorkload(design.nodes[0]?.id ?? "");
    expect(() => {
      solve(
        { design, workload, registryVersion: "test", trafficFactor: 1 },
        { components: COMPONENTS },
      );
    }).not.toThrow();
  });

  it("places a client, both services and the store, connected in the right order", () => {
    const { design } = createOtelImportedDesign(createIdFactory(), now, CLEAN_BUNDLE);

    const checkout = nodeByLabel(design, "checkout");
    const inventory = nodeByLabel(design, "inventory");
    const db = nodeByLabel(design, "orders-db");
    expect(checkout?.component).toBe("compute.app_server");
    expect(inventory?.component).toBe("compute.app_server");
    expect(db?.component).toBe("storage.sql");

    const clientId = design.nodes.find((node) => node.component === "traffic.client")?.id;
    expect(design.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: { node: clientId }, to: { node: checkout?.id } }),
        expect.objectContaining({ from: { node: checkout?.id }, to: { node: inventory?.id } }),
        expect.objectContaining({ from: { node: inventory?.id }, to: { node: db?.id } }),
      ]),
    );
    expect(design.edges).toHaveLength(3);
  });

  it("defaults every node's replicas to 1 — a trace carries no such signal", () => {
    const { design } = createOtelImportedDesign(createIdFactory(), now, CLEAN_BUNDLE);

    expect(nodeByLabel(design, "checkout")?.replicas).toBe(1);
    expect(nodeByLabel(design, "inventory")?.replicas).toBe(1);
    expect(nodeByLabel(design, "orders-db")?.replicas).toBe(1);
  });

  it("records measured provenance on fanout, timestamped by `now`", () => {
    const { design } = createOtelImportedDesign(createIdFactory(), now, CLEAN_BUNDLE);

    const checkout = nodeByLabel(design, "checkout");
    const inventory = nodeByLabel(design, "inventory");
    const edge = design.edges.find(
      (candidate) => candidate.from.node === checkout?.id && candidate.to.node === inventory?.id,
    );

    expect(edge?.fanout).toEqual({ bySegment: { default: 1 } });
    expect(edge?.provenance).toEqual({
      fanout: { source: "measured", createdAt: "2026-08-07T00:00:00.000Z" },
    });
  });

  it("skips and reports an unrecognized db.system, without breaking the rest of the import", () => {
    const withUnrecognized = traceExport([
      resource("checkout", [{ spanId: "root" }]),
      resource("checkout", [
        {
          spanId: "call",
          parentSpanId: "root",
          attributes: [{ key: "db.system", value: { stringValue: "some-future-database" } }],
        },
      ]),
    ]);
    const { design, skipped } = createOtelImportedDesign(createIdFactory(), now, withUnrecognized);

    expect(skipped).toEqual(["some-future-database"]);
    expect(design.nodes.map((node) => node.component)).not.toContain("storage.sql");
    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
  });

  it("connects the client to the service with the most spans entered from outside the batch", () => {
    const { design } = createOtelImportedDesign(createIdFactory(), now, CLEAN_BUNDLE);

    const checkout = nodeByLabel(design, "checkout");
    const inventory = nodeByLabel(design, "inventory");
    const clientId = design.nodes.find((node) => node.component === "traffic.client")?.id;

    expect(design.edges).toContainEqual(
      expect.objectContaining({ from: { node: clientId }, to: { node: checkout?.id } }),
    );
    expect(design.edges).not.toContainEqual(
      expect.objectContaining({ from: { node: clientId }, to: { node: inventory?.id } }),
    );
  });

  it("stays valid and simulable with no cross-service calls at all — topology-only, invariant 6", () => {
    const soloService = traceExport([resource("standalone-worker", [{ spanId: "root" }])]);
    const { design } = createOtelImportedDesign(createIdFactory(), now, soloService);

    expect(design.nodes).toHaveLength(2); // client + the one service
    expect(design.edges).toHaveLength(1); // client -> the service, nothing else

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = createDefaultWorkload(design.nodes[0]?.id ?? "");
    expect(() => {
      solve(
        { design, workload, registryVersion: "test", trafficFactor: 1 },
        { components: COMPONENTS },
      );
    }).not.toThrow();
  });

  it("does not invent a node for a parent this export never captured — partial capture, invariant 6", () => {
    const partialCapture = traceExport([
      resource("checkout", [{ spanId: "checkout-entry", parentSpanId: "upstream-not-in-batch" }]),
      resource("inventory", [{ spanId: "inventory-call", parentSpanId: "checkout-entry" }]),
    ]);
    const { design } = createOtelImportedDesign(createIdFactory(), now, partialCapture);

    expect(design.nodes.map((node) => node.label)).not.toContain("upstream-not-in-batch");

    const checkout = nodeByLabel(design, "checkout");
    const inventory = nodeByLabel(design, "inventory");
    expect(checkout).toBeDefined();
    expect(inventory).toBeDefined();
    expect(design.edges).toContainEqual(
      expect.objectContaining({ from: { node: checkout?.id }, to: { node: inventory?.id } }),
    );

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = createDefaultWorkload(design.nodes[0]?.id ?? "");
    expect(() => {
      solve(
        { design, workload, registryVersion: "test", trafficFactor: 1 },
        { components: COMPONENTS },
      );
    }).not.toThrow();
  });

  it("degrades to a lone client node on input with nothing this importer recognizes", () => {
    const { design, skipped } = createOtelImportedDesign(
      createIdFactory(),
      now,
      "not a trace export at all: {{{",
    );

    expect(design.nodes).toHaveLength(1);
    expect(design.nodes[0]?.component).toBe("traffic.client");
    expect(design.edges).toEqual([]);
    expect(skipped).toEqual([]);
    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
  });

  it("is deterministic given the same id sequence and clock", () => {
    const first = createOtelImportedDesign(createIdFactory("x"), now, CLEAN_BUNDLE);
    const second = createOtelImportedDesign(createIdFactory("x"), now, CLEAN_BUNDLE);

    expect(first.design.nodes).toEqual(second.design.nodes);
    expect(first.design.edges).toEqual(second.design.edges);
  });
});
