import {
  buildInvocationsByService,
  findEntryServiceName,
  inferEdges,
} from "kzkt/design/otel-import/edges";
import { describe, expect, it } from "vitest";

import type { OtelSpan } from "kzkt/design/otel-import/trace";

/**
 * Edge inference, Phase 10 step 1. A span's parent, when that parent belongs
 * to a different service, is a structural fact a trace states outright — the
 * property under test throughout is that `inferEdges` reads exactly that,
 * counts what it actually saw, and never invents an edge for a parent this
 * batch didn't capture.
 */

const span = (
  spanId: string,
  serviceName: string,
  parentSpanId?: string,
  attributes: Record<string, string> = {},
  kind: OtelSpan["kind"] = "server",
): OtelSpan => ({
  spanId,
  serviceName,
  parentSpanId,
  attributes,
  durationMs: undefined,
  // Topology, not timing: these files never reach `buildMeasuredServiceTimes`.
  kind,
  name: "",
  isStream: false,
  startUnixMs: undefined,
});

describe("inferEdges", () => {
  it("finds a single cross-service call", () => {
    const spans = [span("root", "checkout"), span("child", "inventory", "root")];

    expect(inferEdges(spans)).toEqual([
      { from: "checkout", to: "inventory", fanout: 1, mode: "sync" },
    ]);
  });

  it("does not report a same-service parent as an edge", () => {
    const spans = [
      span("root", "checkout"),
      span("internal", "checkout", "root"),
      span("db-call", "checkout", "internal"),
    ];

    expect(inferEdges(spans)).toEqual([]);
  });

  it("does not invent an edge for a parent outside the batch", () => {
    // `orphan`'s parent was never captured — a real call this pipeline simply
    // didn't see both ends of, not a plausible one to guess (invariant 6).
    const spans = [span("orphan", "inventory", "missing-parent")];

    expect(inferEdges(spans)).toEqual([]);
  });

  it("computes fanout as calls-out per invocation-of-caller", () => {
    // Ten requests to checkout, each fanning out to inventory three times.
    const spans = Array.from({ length: 10 }, (_, index) => {
      const root = span(`root-${String(index)}`, "checkout");
      const calls = Array.from({ length: 3 }, (_, callIndex) =>
        span(`call-${String(index)}-${String(callIndex)}`, "inventory", root.spanId),
      );
      return [root, ...calls];
    }).flat();

    expect(inferEdges(spans)).toEqual([
      { from: "checkout", to: "inventory", fanout: 3, mode: "sync" },
    ]);
  });

  it("counts a root span as one invocation, the same as a cross-service one", () => {
    // checkout is entered once from outside (the root span) and calls
    // inventory twice within that one invocation — fanout is 2, not 1.
    const spans = [
      span("root", "checkout"),
      span("call-1", "inventory", "root"),
      span("call-2", "inventory", "root"),
    ];

    expect(inferEdges(spans)).toEqual([
      { from: "checkout", to: "inventory", fanout: 2, mode: "sync" },
    ]);
  });

  it("keeps two service pairs apart", () => {
    const spans = [
      span("root", "checkout"),
      span("a", "inventory", "root"),
      span("b", "pricing", "root"),
    ];

    const edges = inferEdges(spans);
    expect(edges).toHaveLength(2);
    expect(edges).toContainEqual({ from: "checkout", to: "inventory", fanout: 1, mode: "sync" });
    expect(edges).toContainEqual({ from: "checkout", to: "pricing", fanout: 1, mode: "sync" });
  });

  it("counts a caller's invocation even when its own entry span is buried in the batch", () => {
    // "checkout" appears here only as an internal span nested under its own
    // root, which nests under nothing this batch captured at all. The chain
    // still grounds out at a real "checkout" span with no resolvable parent,
    // so it still counts as one invocation — proving the denominator a call
    // pair depends on is never actually missing, not just guarded against.
    const spans = [
      span("root", "checkout", "uncaptured-ancestor"),
      span("internal", "checkout", "root"),
      span("call", "inventory", "internal"),
    ];

    expect(inferEdges(spans)).toEqual([
      { from: "checkout", to: "inventory", fanout: 1, mode: "sync" },
    ]);
  });

  it("never throws on an empty span list", () => {
    expect(() => inferEdges([])).not.toThrow();
    expect(inferEdges([])).toEqual([]);
  });
});

describe("spanInvocationCounts", () => {
  it("counts a root span and a cross-service-parented span identically", () => {
    const spans = [
      span("root", "checkout"),
      span("a", "inventory", "root"),
      span("b", "inventory", "root"),
    ];

    const counts = buildInvocationsByService(spans);
    expect(counts.get("checkout")).toBe(1);
    expect(counts.get("inventory")).toBe(2);
  });

  it("does not count an internal, same-service span", () => {
    const spans = [span("root", "checkout"), span("internal", "checkout", "root")];

    expect(buildInvocationsByService(spans).get("checkout")).toBe(1);
  });

  /** `cart` of the demo: four requests, and one call to `flagd` with no request above it. */
  const CART = [
    span("frontend-1", "frontend"),
    span("frontend-2", "frontend"),
    span("serve-1", "cart", "frontend-1"),
    span("serve-2", "cart", "frontend-1"),
    span("serve-3", "cart", "frontend-2"),
    span("serve-4", "cart", "frontend-2"),
    span("own-call", "cart", undefined, {}, "client"),
    span("flagd-serve", "flagd", "own-call"),
  ];

  it("does not count a call that a service starts with no request above it", () => {
    expect(buildInvocationsByService(CART).get("cart")).toBe(4);
  });

  it("does not count a message that a service publishes with no request above it", () => {
    const spans = [span("serve", "cart"), span("publish", "cart", undefined, {}, "producer")];

    expect(buildInvocationsByService(spans).get("cart")).toBe(1);
  });

  it("counts the calls of a service that no request enters, because they are all that it does", () => {
    const spans = [
      span("call-1", "load-generator", undefined, {}, "client"),
      span("call-2", "load-generator", undefined, {}, "client"),
      span("serve-1", "frontend", "call-1"),
      span("serve-2", "frontend", "call-2"),
    ];

    expect(buildInvocationsByService(spans).get("load-generator")).toBe(2);
    expect(inferEdges(spans)).toEqual([
      { from: "load-generator", to: "frontend", fanout: 1, mode: "sync" },
    ]);
  });

  it("still counts a client span that a different service is above", () => {
    const spans = [span("root", "frontend"), span("relay", "cart", "root", {}, "client")];

    expect(buildInvocationsByService(spans).get("cart")).toBe(1);
  });

  it("divides the calls of a service by its requests, and not by its requests and own calls", () => {
    expect(inferEdges(CART)).toContainEqual({
      from: "cart",
      to: "flagd",
      fanout: 0.25,
      mode: "sync",
    });
  });
});

describe("entryServiceName", () => {
  it("picks the service with the most spans entered from outside the batch", () => {
    const spans = [
      span("root-1", "checkout"),
      span("root-2", "checkout"),
      span("call", "inventory", "root-1"),
    ];

    expect(findEntryServiceName(spans)).toBe("checkout");
  });

  it("does not count a cross-service call as evidence of being the entry point", () => {
    // "inventory" is entered once, but from "checkout" — a real edge this
    // batch already captured, not a sign inventory is where traffic starts.
    const spans = [span("root", "checkout"), span("call", "inventory", "root")];

    expect(findEntryServiceName(spans)).toBe("checkout");
  });

  it("is undefined for an empty batch", () => {
    expect(findEntryServiceName([])).toBeUndefined();
  });
});

describe("inferEdges and a message through a broker (A57)", () => {
  const ORDERS = { "messaging.system": "kafka", "messaging.destination.name": "orders" };

  it("makes no direct edge from a producer span to its consumer span in a different service", () => {
    const spans = [
      span("root", "checkout"),
      span("publish", "checkout", "root", ORDERS, "producer"),
      span("process", "accounting", "publish", ORDERS, "consumer"),
    ];

    expect(inferEdges(spans)).toEqual([]);
  });

  it("makes no direct edge when only one of the two spans names the broker", () => {
    const spans = [
      span("root", "checkout"),
      span("publish", "checkout", "root", ORDERS, "producer"),
      span("process", "accounting", "publish", {}, "consumer"),
    ];

    expect(inferEdges(spans)).toEqual([]);
  });

  it("keeps an asynchronous edge when no span names a broker that the import knows", () => {
    const spans = [
      span("root", "checkout"),
      span("publish", "checkout", "root", {}, "producer"),
      span("process", "accounting", "publish", {}, "consumer"),
    ];

    expect(inferEdges(spans)).toEqual([
      { from: "checkout", to: "accounting", fanout: 1, mode: "async" },
    ]);
  });

  it("keeps a call between two services synchronous when its spans are a client and a server", () => {
    const spans = [
      span("root", "checkout"),
      span("call", "checkout", "root", {}, "client"),
      span("serve", "inventory", "call", {}, "server"),
    ];

    expect(inferEdges(spans)).toEqual([
      { from: "checkout", to: "inventory", fanout: 1, mode: "sync" },
    ]);
  });

  it("keeps the call synchronous when only the called span is a message span", () => {
    const spans = [
      span("root", "checkout"),
      span("call", "checkout", "root", {}, "client"),
      span("process", "accounting", "call", {}, "consumer"),
    ];

    expect(inferEdges(spans)).toEqual([
      { from: "checkout", to: "accounting", fanout: 1, mode: "sync" },
    ]);
  });

  it("still counts the consumer span as one entry into its service", () => {
    const spans = [
      span("root", "checkout"),
      span("publish", "checkout", "root", ORDERS, "producer"),
      span("process", "accounting", "publish", ORDERS, "consumer"),
    ];

    expect(buildInvocationsByService(spans).get("accounting")).toBe(1);
  });
});
