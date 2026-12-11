import { loadComponentRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { isEmpty, matchSubjects } from "kzkt/simulation/rules/matcher";
import { solve } from "kzkt/simulation/solver";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { Matcher } from "kzkt/registry/rule";

/**
 * Set algebra. The leaves have their own suite; nothing here is about whether a
 * predicate matches, only about what the combinators do with the answers.
 */

const REGISTRY = loadComponentRegistry();

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

/**
 * Node and edge ids are deliberately NOT in alphabetical order, so a result
 * that came out sorted rather than in document order fails loudly.
 */
const DESIGN: Design = {
  schema: "sdc/design@1",
  title: "Matcher",
  nodes: [
    { id: "zeta-client", component: "traffic.client", replicas: 1 },
    { id: "mid-api", component: "compute.app_server", replicas: 6 },
    { id: "alpha-cache", component: "cache.redis", replicas: 1 },
    { id: "beta-db", component: "storage.nosql", replicas: 4 },
  ],
  edges: [
    edge("z-in", "zeta-client", "mid-api"),
    edge("m-cache", "mid-api", "alpha-cache", { retry: { attempts: 3 } }),
    edge("a-store", "alpha-cache", "beta-db", { mode: "async" }),
  ],
};

const WORKLOAD = createDefaultWorkload("zeta-client");

const CONTEXT = buildRuleContext(
  DESIGN,
  solve(
    { design: DESIGN, workload: WORKLOAD, registryVersion: "test", trafficFactor: 1 },
    { components: REGISTRY },
  ),
  REGISTRY,
  WORKLOAD,
);

const nodesOf = (matcher: Matcher) => [...matchSubjects(matcher, CONTEXT).nodes];
const edgesOf = (matcher: Matcher) => [...matchSubjects(matcher, CONTEXT).edges];

const singleReplica: Matcher = { kind: "node", where: { node: { replicas: { eq: 1 } } } };
const stateful: Matcher = {
  kind: "node",
  where: { node: { archetype: ["datastore", "cache", "queue", "stream"] } },
};
const syncEdge: Matcher = { kind: "edge", where: { edge: { mode: "sync" } } };
const retrying: Matcher = { kind: "edge", where: { edge: { hasRetry: true } } };

describe("a leaf matcher", () => {
  it("names only its own kind", () => {
    const nodes = matchSubjects(singleReplica, CONTEXT);
    expect([...nodes.nodes]).toEqual(["zeta-client", "alpha-cache"]);
    expect(nodes.edges.size).toBe(0);

    const edges = matchSubjects(syncEdge, CONTEXT);
    expect(edges.nodes.size).toBe(0);
    expect([...edges.edges]).toEqual(["z-in", "m-cache"]);
  });

  it("returns subjects in document order, not sorted", () => {
    // Findings inherit this ordering, and findings ride the same determinism
    // contract solve() does. Ids here are anti-alphabetical on purpose.
    expect(nodesOf({ kind: "node", where: { node: { replicas: { gte: 1 } } } })).toEqual([
      "zeta-client",
      "mid-api",
      "alpha-cache",
      "beta-db",
    ]);
  });
});

describe("all", () => {
  it("intersects", () => {
    expect(nodesOf({ kind: "all", of: [singleReplica, stateful] })).toEqual(["alpha-cache"]);
  });

  it("preserves document order regardless of which arm ran first", () => {
    const forwards = nodesOf({ kind: "all", of: [singleReplica, stateful] });
    const backwards = nodesOf({ kind: "all", of: [stateful, singleReplica] });
    expect(forwards).toEqual(backwards);
  });

  it("is empty across kinds — the trap worth knowing about", () => {
    // A node matcher and an edge matcher under one `all` intersect to nothing
    // on both kinds, so the rule parses, validates and never fires. Neither the
    // type system nor a schema check can see it; the corpus test is the guard.
    expect(isEmpty(matchSubjects({ kind: "all", of: [stateful, syncEdge] }, CONTEXT))).toBe(true);
  });
});

describe("any", () => {
  it("unions within a kind", () => {
    expect(
      edgesOf({
        kind: "any",
        of: [retrying, { kind: "edge", where: { edge: { mode: "async" } } }],
      }),
    ).toEqual(["m-cache", "a-store"]);
  });

  it("carries both kinds when the arms disagree about kind", () => {
    // Unlike `all`, this is meaningful: "nodes like this, or edges like that".
    const both = matchSubjects({ kind: "any", of: [stateful, retrying] }, CONTEXT);
    expect([...both.nodes]).toEqual(["alpha-cache", "beta-db"]);
    expect([...both.edges]).toEqual(["m-cache"]);
  });
});

describe("none", () => {
  it("complements within the kind its inner matcher is about", () => {
    expect(nodesOf({ kind: "none", of: stateful })).toEqual(["zeta-client", "mid-api"]);
  });

  it("says nothing about the kind its inner matcher does not address", () => {
    // The bug this exists to prevent: a node matcher's edge set is empty, and
    // the complement of empty is everything — so complementing both kinds
    // unconditionally would make "no stateful node" also mean "every edge".
    expect(matchSubjects({ kind: "none", of: stateful }, CONTEXT).edges.size).toBe(0);
    expect(matchSubjects({ kind: "none", of: retrying }, CONTEXT).nodes.size).toBe(0);
  });

  it("complements edges when that is what it was given", () => {
    expect(edgesOf({ kind: "none", of: retrying })).toEqual(["z-in", "a-store"]);
  });

  it("round-trips through a double negative", () => {
    expect(nodesOf({ kind: "none", of: { kind: "none", of: stateful } })).toEqual(
      nodesOf(stateful),
    );
  });
});

describe("nesting", () => {
  it("composes to depth", () => {
    // "A stateful node that is not a cache" — the shape most real rules take.
    const statefulButNotCache: Matcher = {
      kind: "all",
      of: [
        stateful,
        { kind: "none", of: { kind: "node", where: { node: { archetype: "cache" } } } },
      ],
    };

    expect(nodesOf(statefulButNotCache)).toEqual(["beta-db"]);
  });
});
