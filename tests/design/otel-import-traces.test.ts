import { assertDesignIntegrity } from "kzkt/design/integrity";
import { importTraces } from "kzkt/design/otel-import/import-traces";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { resolveCapacity } from "kzkt/simulation/solver/node";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";

/**
 * `importTraces`, Phase 10 step 3. The property that matters most
 * throughout is invariant 6, the same as `kubernetes-import-manifests.test.ts`
 * for Phase 8: whatever this produces has to run, without edits — so most
 * cases here solve the result rather than only inspecting its shape.
 */

const COMPONENTS = buildComponentRegistry();

/** A fresh, deterministic id sequence, called once per test — so one test's
 *  id count can never shift another's expectations. */
const createIdFactory = (prefix = "id"): (() => string) => {
  const counter = { value: 0 };
  return () => {
    counter.value += 1;
    return `${prefix}-${String(counter.value)}`;
  };
};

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

/** checkout (root) calls inventory three times for each request, so the measured fan-out is 3. */
const FAN_OUT_BUNDLE = traceExport(
  Array.from({ length: 10 }, (_, index) => {
    const n = String(index);
    return [
      resource("checkout", [{ spanId: `root-${n}` }]),
      resource(
        "inventory",
        [1, 2, 3].map((call) => ({
          spanId: `call-${n}-${String(call)}`,
          parentSpanId: `root-${n}`,
        })),
      ),
    ];
  }).flat(),
);

describe("importTraces", () => {
  it("builds a design that passes integrity and solves without edits", () => {
    const { design } = importTraces(createIdFactory(), CLEAN_BUNDLE);

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
    expect(() => {
      solve(
        { design, workload, registryVersion: "test", trafficFactor: 1 },
        { components: COMPONENTS },
      );
    }).not.toThrow();
  });

  it("carries a measured fan-out past one to the solver, under a workload whose segment is not named default", () => {
    const { design } = importTraces(createIdFactory(), FAN_OUT_BUNDLE);
    const checkout = nodeByLabel(design, "checkout");
    const inventory = nodeByLabel(design, "inventory");
    const defaultWorkload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
    const workload = {
      ...defaultWorkload,
      segments: defaultWorkload.requestClasses.map((segment) => ({ ...segment, id: "orders" })),
    };

    const solution = solve(
      { design, workload, registryVersion: "test", trafficFactor: 1 },
      { components: COMPONENTS },
    );

    const checkoutServed = solution.nodes[checkout?.id ?? ""]?.throughputRps ?? 0;
    const inventoryOffered = solution.nodes[inventory?.id ?? ""]?.offeredRps ?? 0;
    expect(checkoutServed).toBeGreaterThan(0);
    expect(inventoryOffered).toBeCloseTo(3 * checkoutServed, 6);
  });

  it("places a client, both services and the store, connected in the right order (O1.2)", () => {
    const { design } = importTraces(createIdFactory(), CLEAN_BUNDLE);

    const checkout = nodeByLabel(design, "checkout");
    const inventory = nodeByLabel(design, "inventory");
    const db = nodeByLabel(design, "orders-db");
    expect(checkout?.componentId).toBe("app-server");
    expect(inventory?.componentId).toBe("app-server");
    expect(db?.componentId).toBe("sql-store");

    const clientId = design.nodes.find((node) => node.componentId === "client")?.id;
    expect(design.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: { nodeId: clientId }, to: { nodeId: checkout?.id } }),
        expect.objectContaining({ from: { nodeId: checkout?.id }, to: { nodeId: inventory?.id } }),
        expect.objectContaining({ from: { nodeId: inventory?.id }, to: { nodeId: db?.id } }),
      ]),
    );
    expect(design.edges).toHaveLength(3);
  });

  it("defaults every node's replicas to 1 — a trace carries no such signal", () => {
    const { design } = importTraces(createIdFactory(), CLEAN_BUNDLE);

    expect(nodeByLabel(design, "checkout")?.replicas).toBe(1);
    expect(nodeByLabel(design, "inventory")?.replicas).toBe(1);
    expect(nodeByLabel(design, "orders-db")?.replicas).toBe(1);
  });

  it("records measured provenance on fanout, and no clock with it", () => {
    const { design } = importTraces(createIdFactory(), CLEAN_BUNDLE);

    const checkout = nodeByLabel(design, "checkout");
    const inventory = nodeByLabel(design, "inventory");
    const edge = design.edges.find(
      (candidate) =>
        candidate.from.nodeId === checkout?.id && candidate.to.nodeId === inventory?.id,
    );

    expect(edge?.fanout).toBe(1);
    expect(edge?.provenance).toEqual({ fanout: { source: "measured" } });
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
    const { design, skipped } = importTraces(createIdFactory(), withUnrecognized);

    expect(skipped).toEqual([
      { label: "some-future-database", reason: expect.stringMatching(/does not know/) },
    ]);
    expect(design.nodes.map((node) => node.componentId)).not.toContain("sql-store");
    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
  });

  it("connects the client to the service with the most spans entered from outside the batch", () => {
    const { design } = importTraces(createIdFactory(), CLEAN_BUNDLE);

    const checkout = nodeByLabel(design, "checkout");
    const inventory = nodeByLabel(design, "inventory");
    const clientId = design.nodes.find((node) => node.componentId === "client")?.id;

    expect(design.edges).toContainEqual(
      expect.objectContaining({ from: { nodeId: clientId }, to: { nodeId: checkout?.id } }),
    );
    expect(design.edges).not.toContainEqual(
      expect.objectContaining({ from: { nodeId: clientId }, to: { nodeId: inventory?.id } }),
    );
  });

  it("stays valid and simulable with no cross-service calls at all — topology-only, invariant 6", () => {
    const soloService = traceExport([resource("standalone-worker", [{ spanId: "root" }])]);
    const { design } = importTraces(createIdFactory(), soloService);

    expect(design.nodes).toHaveLength(2); // client + the one service
    expect(design.edges).toHaveLength(1); // client -> the service, nothing else

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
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
    const { design } = importTraces(createIdFactory(), partialCapture);

    expect(design.nodes.map((node) => node.label)).not.toContain("upstream-not-in-batch");

    const checkout = nodeByLabel(design, "checkout");
    const inventory = nodeByLabel(design, "inventory");
    expect(checkout).toBeDefined();
    expect(inventory).toBeDefined();
    expect(design.edges).toContainEqual(
      expect.objectContaining({ from: { nodeId: checkout?.id }, to: { nodeId: inventory?.id } }),
    );

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
    expect(() => {
      solve(
        { design, workload, registryVersion: "test", trafficFactor: 1 },
        { components: COMPONENTS },
      );
    }).not.toThrow();
  });

  it("degrades to a lone client node on input with nothing this importer recognizes", () => {
    const { design, skipped } = importTraces(createIdFactory(), "not a trace export at all: {{{");

    expect(design.nodes).toHaveLength(1);
    expect(design.nodes[0]?.componentId).toBe("client");
    expect(design.edges).toEqual([]);
    expect(skipped).toEqual([]);
    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
  });

  it("is deterministic given the same id sequence and clock", () => {
    const first = importTraces(createIdFactory("x"), CLEAN_BUNDLE);
    const second = importTraces(createIdFactory("x"), CLEAN_BUNDLE);

    expect(first.design.nodes).toEqual(second.design.nodes);
    expect(first.design.edges).toEqual(second.design.edges);
  });
});

describe("the measured pair, written onto the design", () => {
  /**
   * The condition the sizing claim is conditional on. An import is somebody
   * supplying measured figures from spans their own system emitted, and until
   * the pair was settable the importer read both quantiles and threw the tail
   * away — the `serviceTimeMs` param took one number and the registry's ratio
   * invented the other.
   */
  const NANOS_PER_MS = 1_000_000;

  /** `count` traces of gateway → orders, the gateway's own work being `ownMs`. */
  const fleet = (count: number, ownMs: (index: number) => number): string =>
    traceExport(
      Array.from({ length: count }, (_, index) => {
        const n = String(index);
        const timed = (start: number, end: number) => ({
          startTimeUnixNano: String(start * NANOS_PER_MS),
          endTimeUnixNano: String(end * NANOS_PER_MS),
        });

        return [
          resource("gateway", [{ spanId: `root-${n}`, ...timed(0, ownMs(index) + 20) }]),
          resource("orders", [{ spanId: `call-${n}`, parentSpanId: `root-${n}`, ...timed(0, 20) }]),
        ];
      }).flat(),
    );

  it("writes both halves, and says they were measured (O1.2)", () => {
    // Four hundred traces: 5ms of own work, with the slowest one percent at 41.
    const { design } = importTraces(
      createIdFactory(),
      fleet(400, (index) => (index >= 396 ? 41 : 5)),
      COMPONENTS,
    );
    const gateway = nodeByLabel(design, "gateway");

    expect(gateway?.params).toMatchObject({ serviceTimeP50Ms: 5, serviceTimeP99Ms: 41 });
    expect(gateway?.provenance).toMatchObject({
      serviceTimeP50Ms: { source: "measured" },
      serviceTimeP99Ms: { source: "measured" },
    });
  });

  it("keeps the median but withholds a tail taken from too few spans", () => {
    /*
     * Below a hundred samples the "p99" is the largest thing observed — the
     * maximum of a small draw, which understates a tail because the slow one
     * percent has not happened yet. Understating is the flattering direction,
     * and flattering is the one failure this tool cannot afford.
     */
    const { design } = importTraces(
      createIdFactory(),
      fleet(20, () => 5),
      COMPONENTS,
    );
    const gateway = nodeByLabel(design, "gateway");

    expect(gateway?.params?.["serviceTimeP50Ms"]).toBe(5);
    expect(gateway?.params?.["serviceTimeP99Ms"]).toBeUndefined();
    expect(gateway?.provenance?.["serviceTimeP99Ms"]).toBeUndefined();
  });

  it("writes nothing at all when the export carried no timings", () => {
    // CLEAN_BUNDLE's spans have no timestamps. Sparse per invariant 3: a
    // measurement that is not there is not a measurement of zero.
    const { design } = importTraces(createIdFactory(), CLEAN_BUNDLE, COMPONENTS);

    design.nodes.forEach((node) => {
      expect(node.params?.["serviceTimeP50Ms"]).toBeUndefined();
      expect(node.params?.["serviceTimeP99Ms"]).toBeUndefined();
    });
  });

  it("writes nothing for a service whose own work measured zero", () => {
    /*
     * Zero here is the absence of a measurement, not a measurement of zero. It
     * arises from ordinary cross-host clock skew — a child that appears to
     * outlast its parent, clamped to zero by `selfTimesByService` — and writing
     * it would state that a service does no work at all, which is a stronger
     * claim than the registry's guess and a worse one.
     *
     * Sub-millisecond work does NOT land here: durations are taken in BigInt
     * nanoseconds, so a 400µs span reports 0.4 and is written.
     */
    const skewed = traceExport(
      Array.from({ length: 200 }, (_, index) => {
        const n = String(index);
        const timed = (start: number, end: number) => ({
          startTimeUnixNano: String(start * NANOS_PER_MS),
          endTimeUnixNano: String(end * NANOS_PER_MS),
        });

        return [
          resource("gateway", [{ spanId: `root-${n}`, ...timed(0, 10) }]),
          resource("orders", [{ spanId: `call-${n}`, parentSpanId: `root-${n}`, ...timed(0, 14) }]),
        ];
      }).flat(),
    );

    const { design } = importTraces(createIdFactory(), skewed, COMPONENTS);

    expect(nodeByLabel(design, "gateway")?.params?.["serviceTimeP50Ms"]).toBeUndefined();
    // The service that WAS measured is untouched by its caller's bad clock.
    expect(nodeByLabel(design, "orders")?.params?.["serviceTimeP50Ms"]).toBe(14);
  });

  it("still produces a design that passes integrity and solves", () => {
    // Invariant 6, through the new params: an unknown or wrongly-typed param
    // key is an integrity problem now, so writing them has to stay legal.
    const { design } = importTraces(
      createIdFactory(),
      fleet(400, (index) => (index >= 396 ? 41 : 5)),
      COMPONENTS,
    );

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
    const solved = solve(
      { design, workload, registryVersion: "t", trafficFactor: 1 },
      { components: COMPONENTS },
    );
    expect(solved.system.p99).toBeGreaterThan(0);
  });

  it("uses the measured tail rather than the registry's ratio", () => {
    /*
     * The point of the whole change, asserted end to end. `app-server`
     * ships 12/45 — a ratio of 3.75 — and the trace says 5/41, a ratio of 8.2.
     * Scaling the shipped ratio from a 5ms median would have produced 18.75.
     */
    const { design } = importTraces(
      createIdFactory(),
      fleet(400, (index) => (index >= 396 ? 41 : 5)),
      COMPONENTS,
    );
    const gateway = nodeByLabel(design, "gateway");
    const resolved = resolveCapacity(gateway as NodeInstance, COMPONENTS.get("app-server"));

    expect(resolved.serviceTimeMs).toEqual({ p50: 5, p99: 41 });
  });
});

describe("importTraces lists each span that it did not place (A51)", () => {
  it("counts the spans of a resource that has no service name, with the reason", () => {
    const withAnonymous = traceExport([
      resource("checkout", [{ spanId: "root" }]),
      { resource: { attributes: [] }, scopeSpans: [{ spans: [{ spanId: "a" }, { spanId: "b" }] }] },
    ]);

    expect(importTraces(createIdFactory(), withAnonymous).skipped).toEqual([
      { label: "2 spans", reason: expect.stringMatching(/no service name/) },
    ]);
  });

  it("says one span, not one spans", () => {
    const withAnonymous = traceExport([
      resource("checkout", [{ spanId: "root" }]),
      { resource: { attributes: [] }, scopeSpans: [{ spans: [{ spanId: "a" }] }] },
    ]);

    expect(importTraces(createIdFactory(), withAnonymous).skipped[0]?.label).toBe("1 span");
  });
});

describe("importTraces gives a message through a broker its direction (A57)", () => {
  const ORDERS = [
    { key: "messaging.system", value: { stringValue: "kafka" } },
    { key: "messaging.destination.name", value: { stringValue: "orders" } },
  ];

  const edgeBetween = (design: Design, from: string, to: string): Edge | undefined =>
    design.edges.find(
      (edge) =>
        edge.from.nodeId === nodeByLabel(design, from)?.id &&
        edge.to.nodeId === nodeByLabel(design, to)?.id,
    );

  /** Checkout publishes one order for each request, and accounting handles each one. */
  const PUBLISHED = traceExport(
    Array.from({ length: 4 }, (_, index) => {
      const n = String(index);
      return [
        resource("checkout", [
          { spanId: `root-${n}`, kind: "SPAN_KIND_SERVER" },
          {
            spanId: `publish-${n}`,
            parentSpanId: `root-${n}`,
            kind: "SPAN_KIND_PRODUCER",
            attributes: ORDERS,
          },
        ]),
        resource("accounting", [
          {
            spanId: `process-${n}`,
            parentSpanId: `publish-${n}`,
            kind: "SPAN_KIND_CONSUMER",
            attributes: ORDERS,
          },
        ]),
      ];
    }).flat(),
  );

  it("gives a measured time to the service, where its topic has the same name", () => {
    const START_NS = 1_700_000_000_000_000_000n;
    const at = (startMs: number, durationMs: number) => ({
      startTimeUnixNano: String(START_NS + BigInt(startMs) * 1_000_000n),
      endTimeUnixNano: String(START_NS + BigInt(startMs + durationMs) * 1_000_000n),
    });
    const text = traceExport(
      Array.from({ length: 4 }, (_, index) => {
        const id = `root-${String(index)}`;
        const publish = {
          spanId: `publish-${String(index)}`,
          parentSpanId: id,
          attributes: ORDERS,
        };
        return resource("orders", [
          { spanId: id, kind: "SPAN_KIND_SERVER", ...at(index * 100, 30) },
          { ...publish, kind: "SPAN_KIND_PRODUCER", ...at(index * 100 + 5, 2) },
        ]);
      }),
    );

    const { design, serviceTimes } = importTraces(createIdFactory(), text, COMPONENTS);
    const [service, topic] = design.nodes.filter(({ label }) => label === "orders");
    expect(service?.componentId).toBe("app-server");
    expect(service?.params?.["serviceTimeP50Ms"]).toBeGreaterThan(0);
    expect(topic?.componentId).toBe("event-stream");
    expect(topic).not.toHaveProperty("params");
    expect(serviceTimes.map(({ nodeId }) => nodeId)).toEqual([service?.id]);
  });

  it("routes the message through the topic, with an asynchronous edge on each side", () => {
    const { design } = importTraces(createIdFactory(), PUBLISHED);

    expect(nodeByLabel(design, "orders")?.componentId).toBe("event-stream");
    expect(edgeBetween(design, "checkout", "orders")).toMatchObject({
      mode: "async",
      fanout: 1,
      provenance: { fanout: { source: "measured" } },
    });
    expect(edgeBetween(design, "orders", "accounting")).toMatchObject({ mode: "async" });
    expect(edgeBetween(design, "orders", "accounting")).not.toHaveProperty("provenance");
    expect(edgeBetween(design, "checkout", "accounting")).toBeUndefined();
    expect(edgeBetween(design, "accounting", "orders")).toBeUndefined();
  });

  it("sends the traffic of the publisher to the consumer, and the design solves", () => {
    const { design } = importTraces(createIdFactory(), PUBLISHED);
    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
    const solution = solve(
      { design, workload, registryVersion: "test", trafficFactor: 1 },
      { components: COMPONENTS },
    );
    const accountingId = nodeByLabel(design, "accounting")?.id ?? "";

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
    expect(solution.nodes[accountingId]?.status).not.toBe("idle");
  });

  it("marks each end of the edge as assumed when no span says which way the message goes", () => {
    const unsaid = traceExport([
      resource("billing", [
        { spanId: "root", kind: "SPAN_KIND_SERVER" },
        { spanId: "message", parentSpanId: "root", kind: "SPAN_KIND_CLIENT", attributes: ORDERS },
      ]),
    ]);
    const { design } = importTraces(createIdFactory(), unsaid);

    expect(edgeBetween(design, "billing", "orders")).toMatchObject({
      mode: "async",
      provenance: {
        from: { source: "assumed" },
        to: { source: "assumed" },
        fanout: { source: "measured" },
      },
    });
  });

  it("keeps a call to a database synchronous", () => {
    const { design } = importTraces(createIdFactory(), CLEAN_BUNDLE);

    expect(edgeBetween(design, "inventory", "orders-db")?.mode).toBe("sync");
  });

  it("on the traces of the OpenTelemetry demo, delivers from orders to accounting (O1.2)", () => {
    const { design } = importTraces(
      createIdFactory(),
      gunzipSync(readFileSync("tests/journeys/fixtures/otel-demo-traces.jsonl.gz")).toString(),
    );

    expect(edgeBetween(design, "orders", "accounting")?.mode).toBe("async");
    expect(edgeBetween(design, "accounting", "orders")).toBeUndefined();
    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
  });
});

describe("importTraces on the traces of the OpenTelemetry demo (A56, A58)", () => {
  const imported = () =>
    importTraces(
      createIdFactory(),
      gunzipSync(readFileSync("tests/journeys/fixtures/otel-demo-traces.jsonl.gz")).toString(),
      COMPONENTS,
    );

  it("gives accounting and frontend-web no measured service time", () => {
    const { design } = imported();

    ["accounting", "frontend-web"].forEach((label) => {
      expect(nodeByLabel(design, label)?.params).toBeUndefined();
      expect(nodeByLabel(design, label)?.provenance).toBeUndefined();
    });
    expect(nodeByLabel(design, "cart")?.provenance).toEqual({
      serviceTimeP50Ms: { source: "measured" },
    });
  });

  it("says why, for each service that has no time", () => {
    const { untimed } = imported();

    expect(untimed).toContainEqual({
      label: "accounting",
      reason: expect.stringMatching(/wait for a message/),
    });
    expect(untimed).toContainEqual({
      label: "frontend-web",
      reason: expect.stringMatching(/no span that handles a request/),
    });
  });

  it("writes each measured figure with three significant digits", () => {
    const { design } = imported();
    const figures = [
      ...design.nodes.flatMap((node) => Object.values(node.params ?? {})),
      ...design.edges.flatMap((edge) =>
        typeof edge.fanout === "object" && "byRequestClass" in edge.fanout
          ? Object.values(edge.fanout.byRequestClass)
          : [edge.fanout],
      ),
    ].filter((figure): figure is number => typeof figure === "number");

    expect(figures.length).toBeGreaterThan(10);
    figures.forEach((figure) => {
      expect(figure).toBe(Number(figure.toPrecision(3)));
    });
    expect(nodeByLabel(design, "flagd")?.params?.["serviceTimeP50Ms"]).toBe(0.0933);
  });

  it("takes one sample for each request, from the entry span less its calls (T2)", () => {
    const { serviceTimes } = imported();
    const byLabel = new Map(serviceTimes.map((timing) => [timing.label, timing]));

    expect(byLabel.get("recommendation")).toMatchObject({
      requestCount: 4,
      measured: { serviceTimeP50Ms: 2 },
    });
    expect(byLabel.get("frontend")).toMatchObject({
      requestCount: 48,
      measured: { serviceTimeP50Ms: 4.27 },
    });
    expect(byLabel.get("flagd")).toMatchObject({
      requestCount: 27,
      measured: { serviceTimeP50Ms: 0.0933 },
    });
  });

  it("writes the count behind each observed median, and the interval from 5 requests (T3)", () => {
    const { design } = imported();

    expect(nodeByLabel(design, "cart")?.observed).toMatchObject({ requestCount: 4 });
    expect(nodeByLabel(design, "cart")?.observed).not.toHaveProperty("latencyP50LowMs");
    expect(nodeByLabel(design, "product-catalog")?.observed).toMatchObject({ requestCount: 18 });
    expect(nodeByLabel(design, "product-catalog")?.observed).toHaveProperty("latencyP50LowMs");
    expect(nodeByLabel(design, "product-catalog")?.observed).toHaveProperty("latencyP50HighMs");
  });

  it("names the operation that sets the p99 of each service", () => {
    const { serviceTimes } = imported();

    expect(serviceTimes.length).toBeGreaterThan(0);
    serviceTimes.forEach((timing) => {
      expect(timing.p99Operation).not.toBe("");
    });
  });
});

describe("importTraces reads the rate and the observed figures (A59)", () => {
  const SECOND = 1_000_000_000n;
  const BASE = 1_700_000_000_000_000_000n;

  /** A span that starts `second` seconds into the window and takes `durationMs`. */
  const at = (second: number, durationMs: number) => ({
    startTimeUnixNano: String(BASE + BigInt(second) * SECOND),
    endTimeUnixNano: String(BASE + BigInt(second) * SECOND + BigInt(durationMs) * 1_000_000n),
  });

  /** 21 requests into the gateway, one each second. Each calls orders, and orders reads its store. */
  const WINDOW = traceExport(
    Array.from({ length: 21 }, (_, index) => {
      const n = String(index);
      return [
        resource("gateway", [{ spanId: `root-${n}`, kind: "SPAN_KIND_SERVER", ...at(index, 40) }]),
        resource("orders", [
          {
            spanId: `serve-${n}`,
            parentSpanId: `root-${n}`,
            kind: "SPAN_KIND_SERVER",
            ...at(index, 30),
          },
          {
            spanId: `query-${n}`,
            parentSpanId: `serve-${n}`,
            kind: "SPAN_KIND_CLIENT",
            attributes: [
              { key: "db.system", value: { stringValue: "postgresql" } },
              { key: "server.address", value: { stringValue: "orders-db" } },
            ],
            ...at(index, 20),
          },
        ]),
      ];
    }).flat(),
  );

  it("gives the workload the rate of the spans, marked as measured (O1.2)", () => {
    const { workload, measuredRate } = importTraces(createIdFactory(), WINDOW);

    // 21 requests. The last one starts at 20 s and takes 40 ms.
    expect(workload?.rps).toBe(1.05);
    expect(workload?.provenance).toEqual({ rps: { source: "measured" } });
    expect(measuredRate).toEqual({
      rps: 1.05,
      requestCount: 21,
      windowMs: 20000,
      entryLabel: "gateway",
    });
  });

  it("sends the traffic of the workload into the client of the design", () => {
    const { design, workload } = importTraces(createIdFactory(), WINDOW);
    const clientId = design.nodes.find((node) => node.componentId === "client")?.id;

    expect(workload?.requestClasses.map((segment) => segment.entryNodeId)).toEqual([clientId]);
  });

  it("gives no workload when the spans state no time", () => {
    const result = importTraces(createIdFactory(), CLEAN_BUNDLE);

    expect(result.workload).toBeUndefined();
    expect(result.measuredRate).toBeUndefined();
  });

  it("writes on each service what production shows there", () => {
    const { design } = importTraces(createIdFactory(), WINDOW);

    expect(nodeByLabel(design, "gateway")?.observed).toEqual({
      rps: 1.05,
      latencyP50Ms: 40,
      latencyP50LowMs: 40,
      latencyP50HighMs: 40,
      requestCount: 21,
    });
    expect(nodeByLabel(design, "orders")?.observed).toEqual({
      rps: 1.05,
      latencyP50Ms: 30,
      latencyP50LowMs: 30,
      latencyP50HighMs: 30,
      requestCount: 21,
    });
  });

  it("writes on a store the figures of the client spans that call it", () => {
    const { design } = importTraces(createIdFactory(), WINDOW);

    expect(nodeByLabel(design, "orders-db")?.observed).toEqual({
      rps: 1.05,
      latencyP50Ms: 20,
      latencyP50LowMs: 20,
      latencyP50HighMs: 20,
      requestCount: 21,
    });
  });

  it("writes nothing on the client, and nothing where the spans state no time", () => {
    const { design } = importTraces(createIdFactory(), WINDOW);
    const untimed = importTraces(createIdFactory(), CLEAN_BUNDLE).design;

    expect(design.nodes.find((node) => node.componentId === "client")).not.toHaveProperty(
      "observed",
    );
    untimed.nodes.forEach((node) => {
      expect(node).not.toHaveProperty("observed");
    });
  });

  it("gives the board the observed rate at each node, so each comparison is valid", () => {
    const { design, workload } = importTraces(createIdFactory(), WINDOW, COMPONENTS);
    if (!workload) throw new Error("the window should give a workload");

    const solution = solve(
      { design, workload, registryVersion: "test", trafficFactor: 1 },
      { components: COMPONENTS },
    );

    design.nodes
      .filter((node) => node.observed?.rps !== undefined)
      .forEach((node) => {
        expect(solution.nodes[node.id]?.offeredRps).toBeCloseTo(node.observed?.rps ?? 0, 6);
      });
  });

  it("on the traces of the OpenTelemetry demo, reads 1.72 requests a second", () => {
    const { design, workload, measuredRate } = importTraces(
      createIdFactory(),
      gunzipSync(readFileSync("tests/journeys/fixtures/otel-demo-traces.jsonl.gz")).toString(),
      COMPONENTS,
    );

    expect(measuredRate).toEqual({
      rps: 1.72,
      requestCount: 55,
      windowMs: 32000,
      entryLabel: "frontend-proxy",
    });
    expect(workload?.rps).toBe(1.72);
    expect(nodeByLabel(design, "frontend-proxy")?.observed?.rps).toBe(1.72);
    expect(nodeByLabel(design, "valkey-cart")?.observed?.latencyP50Ms).toBeGreaterThan(0);
    expect(nodeByLabel(design, "accounting")).not.toHaveProperty("observed");
  });

  it("on the traces of the demo, the board gives the cache the rate that the spans show", () => {
    const { design, workload } = importTraces(
      createIdFactory(),
      gunzipSync(readFileSync("tests/journeys/fixtures/otel-demo-traces.jsonl.gz")).toString(),
      COMPONENTS,
    );
    if (!workload) throw new Error("the fixture should give a workload");

    const solution = solve(
      { design, workload, registryVersion: "test", trafficFactor: 1 },
      { components: COMPONENTS },
    );
    const cache = nodeByLabel(design, "valkey-cart");

    // `cart` makes one call to `flagd` with no request above it. That call is not a request
    // into `cart`, so it must not make the four calls to the cache four of five.
    expect(cache?.observed?.rps).toBe(0.125);
    expect(solution.nodes[cache?.id ?? ""]?.offeredRps).toBeCloseTo(0.125, 3);
  });
});
