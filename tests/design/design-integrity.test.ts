import {
  assertDesignIntegrity,
  DesignIntegrityError,
  findIntegrityProblems,
} from "kzkt/design/integrity";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";

const REGISTRY = buildComponentRegistry();

const problems = (design: Design) => findIntegrityProblems(design, REGISTRY);

const base = (): Design => ({
  title: "Base",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 2 },
  ],
  edges: [
    {
      id: "client-api",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: { byRequestClass: { default: 1 } },
    },
  ],
});

describe("a design entering the system", () => {
  it("accepts the seed design", () => {
    // The regression guard for the bug that motivated this module: the seed
    // design named `client`, the registry declares `client`, and every
    // test passed because nothing resolved component ids.
    expect(problems(buildSeedDesign(() => crypto.randomUUID()))).toEqual([]);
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
      // An id from before the ids became file names, which no registry file declares now.
      nodes: design.nodes.map((node) =>
        node.id === "client" ? { ...node, componentId: "traffic.client" } : node,
      ),
    };

    expect(problems(wrong)).toEqual([
      {
        subject: "client",
        detail: "names component `traffic.client`, which is not in the registry",
      },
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
      edges: design.edges.map((edge) => ({ ...edge, from: { nodeId: "client", port: "request" } })),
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
        from: { nodeId: "client", port: "requests" },
        to: { nodeId: "api", port: "requests" },
      })),
    };

    expect(problems(wired)).toEqual([]);
  });

  it("catches a group claiming something that is not in the design", () => {
    const design: Design = {
      ...base(),
      groups: [{ id: "zone", label: "Backend", tags: ["trust-zone"], childIds: ["ghost"] }],
    };

    expect(problems(design)).toEqual([
      { subject: "zone", detail: "claims a child `ghost` that is not in this design" },
    ]);
  });

  it("catches a group naming a parent that is not in the design", () => {
    const design: Design = {
      ...base(),
      groups: [
        {
          id: "zone",
          label: "Backend",
          tags: ["trust-zone"],
          childIds: ["api"],
          parentId: "ghost",
        },
      ],
    };

    expect(problems(design)).toEqual([
      { subject: "zone", detail: "names a parent `ghost` that is not in this design" },
    ]);
  });
});

describe("duplicate ids", () => {
  it("catches two nodes sharing one id", () => {
    const design = base();
    const collided: Design = {
      ...design,
      nodes: [...design.nodes, { id: "client", componentId: "client", replicas: 1 }],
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
        { id: "a", componentId: "nope.one", replicas: 1 },
        { id: "b", componentId: "nope.two", replicas: 1 },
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
      nodes: [{ id: "a", componentId: "nope.one", replicas: 1 }],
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
      { id: "client", componentId: "client", replicas: 1 },
      { id: "cache", componentId: "cache", replicas: 2, params },
    ],
    edges: [
      {
        id: "client-cache",
        from: { nodeId: "client" },
        to: { nodeId: "cache" },
        mode: "sync",
        fanout: { byRequestClass: { default: 1 } },
      },
    ],
  });

  it("accepts the params the component actually declares", () => {
    expect(problems(withParams({ hitRate: 0.9 }))).toEqual([]);
  });

  it("names a key the component does not declare", () => {
    /*
     * The case that motivated the check. A `keySkew` on a cache reads as a hot
     * partition and is nothing: `cache` declares no `sharding`, so
     * `applyField` drops the override deliberately rather than fabricating a
     * block to hold it — and until now that deliberate silence was total.
     */
    const found = problems(withParams({ keySkew: 0.72 }));

    expect(found).toHaveLength(1);
    expect(found[0]?.subject).toBe("cache");
    expect(found[0]?.detail).toContain("keySkew");
    expect(found[0]?.detail).toContain("cache");
  });

  it("names a value of the wrong kind, which is just as inert", () => {
    // `buildDeclaredOverrides` guards on `spec.kind !== "number" || typeof value
    // !== "number"`, so a string here is dropped exactly as an unknown key is.
    const found = problems(withParams({ hitRate: "high" }));

    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toContain("declared as a number");
  });

  it("reports every one, not the first", () => {
    expect(problems(withParams({ keySkew: 0.72, shards: 8, hitRate: "high" }))).toHaveLength(3);
  });

  it("stays quiet on a node whose component is not in the registry", () => {
    // `findNodeProblems` already names that, and one problem per param would bury
    // the one worth reading.
    const found = problems({
      ...base(),
      nodes: [{ id: "ghost", componentId: "nope.missing", replicas: 1, params: { anything: 1 } }],
      edges: [],
    });

    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toContain("not in the registry");
  });
});
