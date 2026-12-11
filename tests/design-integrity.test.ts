import {
  assertDesignIntegrity,
  DesignIntegrityError,
  findIntegrityProblems,
} from "kzkt/design/integrity";
import { createSeedDesign } from "kzkt/design/new-design";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";

const REGISTRY = loadComponentRegistry();

const problems = (design: Design) => findIntegrityProblems(design, REGISTRY);

const base = (): Design => ({
  schema: "sdc/design@1",
  title: "Base",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 2 },
  ],
  edges: [
    {
      id: "client-api",
      from: { node: "client" },
      to: { node: "api" },
      mode: "sync",
      fanout: { bySegment: { default: 1 } },
    },
  ],
});

describe("a design entering the system", () => {
  it("accepts the seed design", () => {
    // The regression guard for the bug that motivated this module: the seed
    // design named `client`, the registry declares `traffic.client`, and every
    // test passed because nothing resolved component ids.
    expect(problems(createSeedDesign(() => crypto.randomUUID()))).toEqual([]);
  });

  it("accepts a well-formed design", () => {
    expect(problems(base())).toEqual([]);
  });
});

describe("component resolution", () => {
  it("catches a component id that is not in the registry", () => {
    const design = base();
    const wrong: Design = {
      ...design,
      // The exact value the seed design shipped with: the filename, not the id.
      nodes: design.nodes.map((node) =>
        node.id === "client" ? { ...node, component: "client" } : node,
      ),
    };

    expect(problems(wrong)).toEqual([
      { subject: "client", detail: "names component `client`, which is not in the registry" },
    ]);
  });
});

describe("references", () => {
  it("catches an edge pointing at a node that is gone", () => {
    const design = base();
    const dangling: Design = { ...design, nodes: design.nodes.filter((node) => node.id !== "api") };

    expect(problems(dangling)).toEqual([
      { subject: "client-api", detail: "points at node `api`, which is not in this design" },
    ]);
  });

  it("catches a port key the component does not declare", () => {
    const design = base();
    const mistyped: Design = {
      ...design,
      edges: design.edges.map((edge) => ({ ...edge, from: { node: "client", port: "request" } })),
    };

    expect(problems(mistyped)).toEqual([
      {
        subject: "client-api",
        detail: "uses out port `request` on `client`, which has no such port",
      },
    ]);
  });

  it("accepts a port key the component does declare", () => {
    const design = base();
    const wired: Design = {
      ...design,
      edges: design.edges.map((edge) => ({
        ...edge,
        from: { node: "client", port: "requests" },
        to: { node: "api", port: "requests" },
      })),
    };

    expect(problems(wired)).toEqual([]);
  });

  it("catches a group claiming something that is not in the design", () => {
    const design: Design = {
      ...base(),
      groups: [{ id: "zone", label: "Backend", tags: ["trust_zone"], children: ["ghost"] }],
    };

    expect(problems(design)).toEqual([
      { subject: "zone", detail: "claims a child `ghost` that is not in this design" },
    ]);
  });
});

describe("duplicate ids", () => {
  it("catches two nodes sharing one id", () => {
    const design = base();
    const collided: Design = {
      ...design,
      nodes: [...design.nodes, { id: "client", component: "traffic.client", replicas: 1 }],
    };

    expect(problems(collided)).toContainEqual({
      subject: "client",
      detail: "two nodes share this id, so anything referring to it is ambiguous",
    });
  });
});

describe("reporting", () => {
  it("returns every problem, not the first", () => {
    const design: Design = {
      ...base(),
      nodes: [
        { id: "a", component: "nope.one", replicas: 1 },
        { id: "b", component: "nope.two", replicas: 1 },
      ],
    };

    // A mistyped component id is rarely alone, and fixing them one reload at a
    // time turns a single edit into a queue. Both bad components here, and both
    // ends of the edge they orphaned.
    expect(problems(design).map((problem) => problem.subject)).toEqual([
      "a",
      "b",
      "client-api",
      "client-api",
    ]);
  });

  it("carries the problems on the error, not only in its message", () => {
    const design: Design = {
      ...base(),
      nodes: [{ id: "a", component: "nope.one", replicas: 1 }],
    };

    expect(() => assertDesignIntegrity(design, REGISTRY)).toThrow(DesignIntegrityError);

    try {
      assertDesignIntegrity(design, REGISTRY);
      expect.unreachable("assertDesignIntegrity should have thrown");
    } catch (cause) {
      expect(cause).toBeInstanceOf(DesignIntegrityError);
      expect((cause as DesignIntegrityError).problems[0]?.subject).toBe("a");
    }
  });

  it("says nothing about a design that is fine", () => {
    expect(() => assertDesignIntegrity(base(), REGISTRY)).not.toThrow();
  });
});

describe("a param that resolves to nothing", () => {
  const withParams = (params: Record<string, number | string | boolean>): Design => ({
    ...base(),
    nodes: [
      { id: "client", component: "traffic.client", replicas: 1 },
      { id: "cache", component: "cache.redis", replicas: 2, params },
    ],
    edges: [
      {
        id: "client-cache",
        from: { node: "client" },
        to: { node: "cache" },
        mode: "sync",
        fanout: { bySegment: { default: 1 } },
      },
    ],
  });

  it("accepts the params the component actually declares", () => {
    // `cache.redis` declares exactly these two, and both are the right kind.
    expect(problems(withParams({ hitRate: 0.9, notes: "warmed on deploy" }))).toEqual([]);
  });

  it("names a key the component does not declare", () => {
    /*
     * The case that motivated the check. A `keySkew` on a cache reads as a hot
     * partition and is nothing: `cache.redis` declares no `sharding`, so
     * `applyField` drops the override deliberately rather than fabricating a
     * block to hold it — and until now that deliberate silence was total.
     */
    const found = problems(withParams({ keySkew: 0.72 }));

    expect(found).toHaveLength(1);
    expect(found[0]?.subject).toBe("cache");
    expect(found[0]?.detail).toContain("keySkew");
    expect(found[0]?.detail).toContain("cache.redis");
  });

  it("names a value of the wrong kind, which is just as inert", () => {
    // `overriddenCapacity` guards on `spec.kind !== "number" || typeof value
    // !== "number"`, so a string here is dropped exactly as an unknown key is.
    const found = problems(withParams({ hitRate: "high" }));

    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toContain("declared as a number");
  });

  it("reports every one, not the first", () => {
    expect(problems(withParams({ keySkew: 0.72, shardCount: 8, hitRate: "high" }))).toHaveLength(3);
  });

  it("stays quiet on a node whose component is not in the registry", () => {
    // `findNodeProblems` already names that, and one problem per param would bury
    // the one worth reading.
    const found = problems({
      ...base(),
      nodes: [{ id: "ghost", component: "nope.missing", replicas: 1, params: { anything: 1 } }],
      edges: [],
    });

    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toContain("not in the registry");
  });
});
