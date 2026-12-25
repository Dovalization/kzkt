import { buildComponentRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { matchesEdge, matchesNode, matchesPredicate } from "kzkt/simulation/rules/predicates";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { withTextParamOn } from "../fixtures/text-param";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { EdgePredicate, NodePredicate } from "kzkt/registry/rule";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The leaves, in isolation. Set algebra belongs to the matcher's own suite.
 *
 * Built on the real registry rather than a hand-rolled `ComponentDefinition`, because
 * two of the decisions under test are about what the registry says: that an
 * untouched param resolves to its declared default, and that a text param
 * resolves to nothing. A stub component would let both pass while proving
 * neither.
 */

const REGISTRY = withTextParamOn(buildComponentRegistry(), "nosql-store");

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const design = (nodes: Design["nodes"], edges: Edge[]): Design => ({
  title: "Predicates",
  nodes,
  edges,
});

/** Solved for real, so `utilisation` is the number the board would show. */
const contextFor = (subject: Design, trafficFactor = 1, workload?: WorkloadInput) => {
  const fixed = workload ?? buildDefaultWorkload(subject.nodes[0]?.id ?? "");

  return buildRuleContext(
    subject,
    solve(
      { design: subject, workload: fixed, registryVersion: "test", trafficFactor },
      { components: REGISTRY },
    ),
    REGISTRY,
    fixed,
  );
};

const CHAIN = design(
  [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 6 },
    { id: "db", componentId: "nosql-store", replicas: 1 },
  ],
  [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
);

/** Throws rather than falling back, so a typo in a test id fails as a typo. */
const nodeIn = (subject: Design, id: string): NodeInstance => {
  const found = subject.nodes.find((each) => each.id === id);
  if (!found) throw new Error(`no node "${id}" in this fixture`);
  return found;
};

const edgeIn = (subject: Design, id: string): Edge => {
  const found = subject.edges.find((each) => each.id === id);
  if (!found) throw new Error(`no edge "${id}" in this fixture`);
  return found;
};

describe("matchesPredicate", () => {
  it("reads a bare number as equality", () => {
    expect(matchesPredicate(1, 1)).toBe(true);
    expect(matchesPredicate(2, 1)).toBe(false);
  });

  it("conjoins every bound present", () => {
    expect(matchesPredicate(0.9, { gte: 0.8, lt: 1 })).toBe(true);
    expect(matchesPredicate(1.2, { gte: 0.8, lt: 1 })).toBe(false);
    expect(matchesPredicate(0.5, { gte: 0.8, lt: 1 })).toBe(false);
  });

  it("distinguishes gt from gte at the boundary", () => {
    expect(matchesPredicate(1, { gte: 1 })).toBe(true);
    expect(matchesPredicate(1, { gt: 1 })).toBe(false);
  });

  it("never matches an absent value", () => {
    // "No number" has to read as "this rule has nothing to say", not as zero.
    // A rule firing on nodes the solver never reached is the worst kind of
    // true finding.
    expect(matchesPredicate(undefined, { lt: 100 })).toBe(false);
    expect(matchesPredicate(undefined, { gte: 0 })).toBe(false);
  });
});

describe("matchesNode", () => {
  const context = contextFor(CHAIN);
  const match = (id: string, where: NodePredicate) =>
    matchesNode(nodeIn(CHAIN, id), where, context);

  it("reads the archetype through the registry, not off the node", () => {
    // A node stores a component id; only the registry knows what it is. This is
    // why rules cannot run inside solve(), which never sees a ComponentDefinition.
    expect(match("db", { node: { archetype: "datastore" } })).toBe(true);
    expect(match("db", { node: { archetype: "cache" } })).toBe(false);
  });

  it("takes a list of archetypes", () => {
    expect(match("db", { node: { archetype: ["cache", "datastore", "queue"] } })).toBe(true);
    expect(match("api", { node: { archetype: ["cache", "datastore", "queue"] } })).toBe(false);
  });

  it("conjoins clauses within one predicate", () => {
    expect(match("db", { node: { archetype: "datastore", replicas: { eq: 1 } } })).toBe(true);
    expect(match("db", { node: { archetype: "datastore", replicas: { eq: 4 } } })).toBe(false);
  });

  it("reads utilisation from the solution", () => {
    const loaded = contextFor(CHAIN, 8);
    const where: NodePredicate = { node: { utilisation: { gte: 1 } } };

    expect(matchesNode(nodeIn(CHAIN, "db"), where, loaded)).toBe(true);
    expect(matchesNode(nodeIn(CHAIN, "db"), where, context)).toBe(false);
  });

  it("resolves an untouched param to its registry default", () => {
    // Invariant 3: params are sparse, so absence means the default is in force
    // rather than that there is no value. Reading node.params raw would make a
    // rule disagree with the solver and with the inspector, both of which
    // resolve. `keySkew` defaults to 0 on nosql-store and is untouched here.
    expect(match("db", { node: { params: { keySkew: { lt: 0.3 } } } })).toBe(true);
    expect(match("db", { node: { params: { keySkew: { gte: 0.3 } } } })).toBe(false);
  });

  it("prefers a stated param over the default", () => {
    const skewed = design(
      [{ id: "db", componentId: "nosql-store", replicas: 1, params: { keySkew: 0.6 } }],
      [],
    );

    expect(
      matchesNode(
        nodeIn(skewed, "db"),
        { node: { params: { keySkew: { gte: 0.3 } } } },
        contextFor(skewed),
      ),
    ).toBe(true);
  });

  it("matches an enum param by value", () => {
    // Enum params are strings and are legitimate rule material — "partitioning
    // strategy is `range`" is exactly the kind of claim a rule should make.
    expect(match("db", { node: { params: { strategy: "hash" } } })).toBe(true);
    expect(match("db", { node: { params: { strategy: "range" } } })).toBe(false);
  });

  it("never matches a text param, even one that is set", () => {
    // Invariant 10, applied one layer out from the solver: free text is for the
    // language layer, and a finding is deterministic output too.
    const noted = design(
      [
        {
          id: "db",
          componentId: "nosql-store",
          replicas: 1,
          params: { notes: "sharded by tenant" },
        },
      ],
      [],
    );

    expect(
      matchesNode(
        nodeIn(noted, "db"),
        { node: { params: { notes: "sharded by tenant" } } },
        contextFor(noted),
      ),
    ).toBe(false);
  });

  it("does not match a param the component does not declare", () => {
    expect(match("db", { node: { params: { nonesuch: { gte: 0 } } } })).toBe(false);
  });

  it("matches on status, which no numeric threshold can express", () => {
    // The case the predicate was widened for, and it is Milestone 1's own
    // backpressure fixture: twenty replicas at 27% utilisation, comfortable by
    // every measure except that every worker is blocked on a slow store.
    // The number is LOW, so no `utilisation` threshold reaches it — `status` is
    // the only thing that distinguishes blocked from idle.
    // Concurrency tight enough that the workers genuinely run out while
    // utilisation stays low. Occupancy runs on the mean wait now, so a
    // thread-pool-full-utilisation-low node has to actually be blocked — the registry default
    // of 128 slots per replica rides out this store's latency. The store
    // refuses nothing: a call that a full store refuses returns at once and
    // holds no thread.
    const roomy = design(
      [
        { id: "client", componentId: "client", replicas: 1 },
        {
          id: "api",
          componentId: "app-server",
          replicas: 20,
          params: { concurrency: 32 },
        },
        {
          id: "db",
          componentId: "nosql-store",
          replicas: 6,
          params: { serviceTimeP50Ms: 40, serviceTimeP99Ms: 80 },
        },
      ],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    );

    const blocked: NodePredicate = {
      node: { archetype: "service", status: "queueing", utilisation: { lt: 0.5 } },
    };

    expect(matchesNode(nodeIn(roomy, "api"), blocked, contextFor(roomy, 8))).toBe(true);
    expect(matchesNode(nodeIn(roomy, "api"), blocked, contextFor(roomy, 1))).toBe(false);
  });

  it("takes a list of statuses", () => {
    const loaded = contextFor(CHAIN, 8);
    const struggling: NodePredicate = { node: { status: ["saturated", "shedding", "down"] } };

    expect(matchesNode(nodeIn(CHAIN, "db"), struggling, loaded)).toBe(true);
    expect(matchesNode(nodeIn(CHAIN, "api"), struggling, loaded)).toBe(false);
  });

  it("keeps the skew penalty matchable however overloaded the baseline is", () => {
    // The ratio is load-independent — it is a property of the key and the
    // fleet, not of the traffic — so "over its ceiling AND skew costs half
    // again" fires at 8× and still at 16×, where the two-bound form above went
    // quiet. It is no longer independent of REPLICAS, which it was until the
    // ceiling became one machine rather than a share of the fleet.
    const skewed = design(
      [{ id: "db", componentId: "nosql-store", replicas: 2, params: { keySkew: 0.8 } }],
      [],
    );
    const skewCostsPlenty: NodePredicate = {
      node: { utilisation: { gte: 1 }, skewPenalty: { gte: 1.5 } },
    };

    expect(matchesNode(nodeIn(skewed, "db"), skewCostsPlenty, contextFor(skewed, 8))).toBe(true);
    expect(matchesNode(nodeIn(skewed, "db"), skewCostsPlenty, contextFor(skewed, 16))).toBe(true);
    expect(matchesNode(nodeIn(skewed, "db"), skewCostsPlenty, contextFor(skewed, 0))).toBe(false);
  });

  it("cannot fire on an evenly distributed store, however busy", () => {
    // With no skew the penalty is 1 by construction, so "over its ceiling AND
    // skew costs half again" is unsatisfiable. That is what stops the rule
    // being a second way of saying "saturated".
    const even = design(
      [{ id: "db", componentId: "nosql-store", replicas: 1, params: { keySkew: 0 } }],
      [],
    );
    const loaded = contextFor(even, 8);
    const state = loaded.solution.nodes.db;

    expect(state?.utilisation).toBeGreaterThan(1);
    expect(state?.skewPenalty).toBeCloseTo(1, 12);
    expect(
      matchesNode(
        nodeIn(even, "db"),
        { node: { utilisation: { gte: 1 }, skewPenalty: { gte: 1.5 } } },
        loaded,
      ),
    ).toBe(false);
  });

  it("never matches skewPenalty on an unsharded component", () => {
    // Absent rather than zero, and `matchesPredicate` refuses `undefined` — so a
    // rule about shard skew stays silent on things that have no shards.
    expect(match("api", { node: { skewPenalty: { gte: 0 } } })).toBe(false);
  });

  describe("hasDownstream", () => {
    /*
     * `CHAIN` is client -> api -> db, so it carries all three answers: the
     * client and the api have something behind them and `db` is where it ends.
     */
    const chainContext = contextFor(CHAIN);

    it("matches a node with an outgoing edge", () => {
      expect(
        matchesNode(nodeIn(CHAIN, "api"), { node: { hasDownstream: true } }, chainContext),
      ).toBe(true);
    });

    it("matches the end of the chain when asked for false", () => {
      expect(
        matchesNode(nodeIn(CHAIN, "db"), { node: { hasDownstream: false } }, chainContext),
      ).toBe(true);
    });

    it("does not match the end of the chain when asked for true", () => {
      expect(
        matchesNode(nodeIn(CHAIN, "db"), { node: { hasDownstream: true } }, chainContext),
      ).toBe(false);
    });

    it("reads the design rather than the solve, so an unreached node still answers", () => {
      // The whole reason it is topology: `hasDownstream` is about the edges a
      // node was drawn with, and a node the walk never visited still has them.
      // Every other node-state clause reads `context.solution` and goes silent
      // on a node the solver did not reach.
      const unreached = design(
        [
          { id: "client", componentId: "client", replicas: 1 },
          { id: "orphan", componentId: "app-server", replicas: 1 },
          { id: "behind", componentId: "nosql-store", replicas: 1 },
        ],
        [edge("orphan-behind", "orphan", "behind")],
      );

      expect(
        matchesNode(
          nodeIn(unreached, "orphan"),
          { node: { hasDownstream: true } },
          contextFor(unreached),
        ),
      ).toBe(true);
    });

    it("says nothing when the clause is absent", () => {
      expect(matchesNode(nodeIn(CHAIN, "db"), { node: {} }, chainContext)).toBe(true);
    });
  });

  describe("inGroup", () => {
    // None of these fixtures nest one group inside another. `crossesGroup`
    // below covers nesting, through the same walk.
    const grouped: Design = {
      ...CHAIN,
      groups: [{ id: "az-1", label: "AZ 1", tags: ["deployment"], childIds: ["db"] }],
    };
    const groupedContext = contextFor(grouped);

    it("matches a node listed in a group carrying the tag", () => {
      expect(
        matchesNode(
          nodeIn(grouped, "db"),
          { node: { inGroup: { tag: "deployment" } } },
          groupedContext,
        ),
      ).toBe(true);
    });

    it("does not match a node the group does not name", () => {
      expect(
        matchesNode(
          nodeIn(grouped, "api"),
          { node: { inGroup: { tag: "deployment" } } },
          groupedContext,
        ),
      ).toBe(false);
    });

    it("does not match a group that carries a different tag", () => {
      const ownershipGroup: Design = {
        ...CHAIN,
        groups: [{ id: "team", label: "Team", tags: ["ownership"], childIds: ["db"] }],
      };

      expect(
        matchesNode(
          nodeIn(ownershipGroup, "db"),
          { node: { inGroup: { tag: "deployment" } } },
          contextFor(ownershipGroup),
        ),
      ).toBe(false);
    });

    it("does not match when the design has no groups at all", () => {
      expect(match("db", { node: { inGroup: { tag: "deployment" } } })).toBe(false);
    });
  });
});

describe("matchesEdge", () => {
  const context = contextFor(CHAIN);
  const match = (id: string, where: EdgePredicate) =>
    matchesEdge(edgeIn(CHAIN, id), where, context);

  it("never matches refusedShare on an edge whose target states no rate limit", () => {
    expect(match("api-db", { edge: { refusedShare: { gte: 0 } } })).toBe(false);
  });

  it("matches on the edge's own fields", () => {
    expect(match("api-db", { edge: { mode: "sync" } })).toBe(true);
    expect(match("api-db", { edge: { mode: "async" } })).toBe(false);
  });

  it("reads fan-out through the byRequestClass wrapper", () => {
    const byRequestClassDesign = design(CHAIN.nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { fanout: { byRequestClass: { default: 3 } } }),
    ]);

    expect(
      matchesEdge(
        edgeIn(byRequestClassDesign, "api-db"),
        { edge: { fanout: { gt: 1 } } },
        contextFor(byRequestClassDesign),
      ),
    ).toBe(true);
  });

  it.each([0, -5])("treats a timeout of %s as no timeout, as the solver does", (timeoutMs) => {
    // It was a timeout here from 2026-08-01, as the tightest one that anybody could set. The solver
    // reads it as a caller that waits forever, so the rule about missing timeouts was silent on it.
    const endless = design(CHAIN.nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { timeoutMs, networkMs: 10 }),
    ]);
    const matches = (where: EdgePredicate["edge"]) =>
      matchesEdge(edgeIn(endless, "api-db"), { edge: where }, contextFor(endless));

    expect(matches({ hasTimeout: false })).toBe(true);
    expect(matches({ hasTimeout: true })).toBe(false);
    // It is not a timeout that the network alone uses up, either.
    expect(matches({ timeoutHeadroomMs: { lte: 0 } })).toBe(false);
  });

  it("spells absence as hasTimeout: false", () => {
    expect(match("api-db", { edge: { hasTimeout: false } })).toBe(true);
    expect(match("api-db", { edge: { hasRetry: false } })).toBe(true);
  });

  describe("a clause about types, on an edge that two types reach", () => {
    const READS_AND_WRITES: WorkloadInput = {
      rps: 1000,
      requestClasses: [
        { id: "reads", label: "Reads", entryNodeId: "client", traffic: { share: 0.8 } },
        {
          id: "writes",
          label: "Writes",
          entryNodeId: "client",
          traffic: { share: 0.2 },
          kind: "write",
        },
      ],
    };

    const matchesOnApiDb = (apiDb: Partial<Edge>, where: EdgePredicate, clientApi = {}) => {
      const subject = design(CHAIN.nodes, [
        edge("client-api", "client", "api", clientApi),
        edge("api-db", "api", "db", apiDb),
      ]);

      return matchesEdge(
        edgeIn(subject, "api-db"),
        where,
        contextFor(subject, 1, READS_AND_WRITES),
      );
    };

    it("sees a retry declared for one type among several", () => {
      const retriedReads = { retry: { byRequestClass: { reads: { attempts: 3 } } } };

      expect(matchesOnApiDb(retriedReads, { edge: { hasRetry: true } })).toBe(true);
    });

    it("does not see a retry declared only for a type that never arrives", () => {
      // A42's shape at the leaf: the writes stop at the client, so the retry
      // declared for them is on a call that no write makes.
      const retriedWrites = { retry: { byRequestClass: { writes: { attempts: 3 } } } };

      expect(
        matchesOnApiDb(retriedWrites, { edge: { hasRetry: true } }, { carries: ["reads"] }),
      ).toBe(false);
      expect(matchesOnApiDb(retriedWrites, { edge: { hasRetry: true } })).toBe(true);
    });

    it("asks one type to meet every clause, not each clause of some type", () => {
      // Reads retry with a timeout and writes neither retry nor time out. Read
      // over the whole edge, there is a retry and a missing timeout, and a rule
      // about retries with no timeout would fire on a type that does not retry.
      const mixed = {
        retry: { byRequestClass: { reads: { attempts: 3 } } },
        timeoutMs: { byRequestClass: { reads: 100 } },
      };

      expect(matchesOnApiDb(mixed, { edge: { hasRetry: true, hasTimeout: false } })).toBe(false);
      expect(matchesOnApiDb(mixed, { edge: { hasRetry: true, hasTimeout: true } })).toBe(true);
    });

    it("says the same thing at 0× as at 1×", () => {
      // A position of the slider is not a fact about the design, so no rate
      // decides which types reach an edge.
      const subject = design(CHAIN.nodes, [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", { retry: { byRequestClass: { writes: { attempts: 3 } } } }),
      ]);
      const where: EdgePredicate = { edge: { hasRetry: true } };

      expect(
        matchesEdge(edgeIn(subject, "api-db"), where, contextFor(subject, 0, READS_AND_WRITES)),
      ).toBe(true);
    });

    it("reads a share of zero as a path that no request of that type takes", () => {
      const noWritesThisWay = {
        trafficShare: { byRequestClass: { reads: 1, writes: 0 } },
        retry: { byRequestClass: { writes: { attempts: 3 } } },
      };

      expect(matchesOnApiDb(noWritesThisWay, { edge: { hasRetry: true } })).toBe(false);
    });
  });

  it("reaches the node at either end", () => {
    // What `path` was removed in favour of.
    expect(match("api-db", { edge: { from: { node: { archetype: "service" } } } })).toBe(true);
    expect(match("api-db", { edge: { to: { node: { archetype: "datastore" } } } })).toBe(true);
    expect(match("client-api", { edge: { to: { node: { archetype: "datastore" } } } })).toBe(false);
  });

  it("reads amplification off the solved edge", () => {
    // Solver output, so it needs a solve behind it — an edge nobody retries
    // sits at exactly 1, and one retrying into a full store climbs past it.
    // The api has 2,048 threads a replica here: with its default 128, a full
    // store fills the api's pool, the api sends less, and less of it fails.
    const wideApi = CHAIN.nodes.map((node) =>
      node.id === "api" ? { ...node, params: { concurrency: 2048 } } : node,
    );
    const retrying = design(wideApi, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { fanout: 3, retry: { attempts: 3 } }),
    ]);
    const stormy = contextFor(retrying, 8);

    expect(
      matchesEdge(edgeIn(retrying, "api-db"), { edge: { amplification: { gt: 1.5 } } }, stormy),
    ).toBe(true);
    expect(match("api-db", { edge: { amplification: { gt: 1.5 } } })).toBe(false);
    expect(match("api-db", { edge: { amplification: 1 } })).toBe(true);
  });

  it("reads the timeout rate off the solved edge", () => {
    /*
     * The predicate that made a circuit-breaker rule writable. `hasCircuitBreaker`
     * has matched on the field's presence since Phase 3 with nothing to pair it
     * with — the language could see an edge's retries and not its losses, which
     * left the one claim a clockless model can make about a breaker unsayable.
     *
     * A tight timeout into a starved store loses a real fraction of its calls;
     * the same edge with no timeout at all loses none, because a caller that
     * waits forever never gives up. That second case is invariant 6, not a
     * missing value.
     *
     * 105ms, and the reason is worth knowing: a saturated store's wait is its
     * queue's drain time at BOTH quantiles — everyone in a full queue waits the
     * whole queue — plus the wait for one of its places, so its p50 and p99
     * sit together at 106 and 121ms. A timeout has to cut between them to
     * leave a rate that is neither 0 nor 1. 40ms was the first value here, and
     * then 90ms, and each now expires on every attempt.
     */
    const tight = design(CHAIN.nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { fanout: 3, timeoutMs: 105 }),
    ]);
    const losing = contextFor(tight, 8);

    expect(
      matchesEdge(edgeIn(tight, "api-db"), { edge: { timeoutRate: { gte: 0.2 } } }, losing),
    ).toBe(true);
    expect(
      matchesEdge(edgeIn(tight, "api-db"), { edge: { timeoutRate: { gte: 0.9 } } }, losing),
    ).toBe(false);
    // No timeout declared anywhere on `CHAIN`, so nothing times out.
    expect(match("api-db", { edge: { timeoutRate: { lte: 0 } } })).toBe(true);
  });

  it("composes an endpoint clause with the edge's own", () => {
    const loaded = contextFor(CHAIN, 8);
    const where: EdgePredicate = {
      edge: { mode: "sync", hasTimeout: false, to: { node: { utilisation: { gte: 1 } } } },
    };

    expect(matchesEdge(edgeIn(CHAIN, "api-db"), where, loaded)).toBe(true);
    expect(matchesEdge(edgeIn(CHAIN, "client-api"), where, loaded)).toBe(false);
  });

  it("reads an unrestricted edge as carrying each type that reaches it", () => {
    // The solver's own convention: absent `carries` means it carries everything,
    // so a predicate naming a request class matches — because the edge does carry it.
    expect(match("api-db", { edge: { carries: "default" } })).toBe(true);
  });

  it("respects an edge that does restrict itself", () => {
    const readsAndWrites: WorkloadInput = {
      rps: 1000,
      requestClasses: [
        { id: "reads", label: "Reads", entryNodeId: "client", traffic: { share: 0.8 } },
        {
          id: "writes",
          label: "Writes",
          entryNodeId: "client",
          traffic: { share: 0.2 },
          kind: "write",
        },
      ],
    };
    const restricted = design(CHAIN.nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { carries: ["reads"] }),
    ]);
    const subject = edgeIn(restricted, "api-db");
    const context = contextFor(restricted, 1, readsAndWrites);

    expect(matchesEdge(subject, { edge: { carries: "reads" } }, context)).toBe(true);
    expect(matchesEdge(subject, { edge: { carries: "writes" } }, context)).toBe(false);
  });

  describe("crossesGroup", () => {
    it("matches when the two endpoints sit in different groups carrying the tag", () => {
      const crossing: Design = {
        ...CHAIN,
        groups: [
          { id: "az-1", label: "AZ 1", tags: ["deployment"], childIds: ["api"] },
          { id: "az-2", label: "AZ 2", tags: ["deployment"], childIds: ["db"] },
        ],
      };

      expect(
        matchesEdge(
          edgeIn(crossing, "api-db"),
          { edge: { crossesGroup: "deployment" } },
          contextFor(crossing),
        ),
      ).toBe(true);
    });

    it("does not match when both endpoints share one group", () => {
      const coLocated: Design = {
        ...CHAIN,
        groups: [{ id: "az-1", label: "AZ 1", tags: ["deployment"], childIds: ["api", "db"] }],
      };

      expect(
        matchesEdge(
          edgeIn(coLocated, "api-db"),
          { edge: { crossesGroup: "deployment" } },
          contextFor(coLocated),
        ),
      ).toBe(false);
    });

    it("matches when only one endpoint belongs to a tagged group", () => {
      const halfIn: Design = {
        ...CHAIN,
        groups: [{ id: "az-1", label: "AZ 1", tags: ["deployment"], childIds: ["db"] }],
      };

      expect(
        matchesEdge(
          edgeIn(halfIn, "api-db"),
          { edge: { crossesGroup: "deployment" } },
          contextFor(halfIn),
        ),
      ).toBe(true);
    });

    it("does not match when neither endpoint belongs to any group", () => {
      expect(match("api-db", { edge: { crossesGroup: "deployment" } })).toBe(false);
    });

    const crossesTrustZone = (groups: Design["groups"]): boolean => {
      const grouped: Design = { ...CHAIN, ...(groups ? { groups } : {}) };

      return matchesEdge(
        edgeIn(grouped, "api-db"),
        { edge: { crossesGroup: "trust-zone" } },
        contextFor(grouped),
      );
    };

    it("counts a node in a group that a tagged group lists as a child", () => {
      // A11: the store sits in a subnet, and the subnet sits in the trust zone
      // of the service that calls it.
      expect(
        crossesTrustZone([
          { id: "vpc", label: "VPC", tags: ["trust-zone"], childIds: ["api", "subnet"] },
          { id: "subnet", label: "Data subnet", tags: ["logical"], childIds: ["db"] },
        ]),
      ).toBe(false);
    });

    it("counts a node in a nested group that names its parent", () => {
      expect(
        crossesTrustZone([
          { id: "vpc", label: "VPC", tags: ["trust-zone"], childIds: ["api"] },
          { id: "subnet", label: "Subnet", tags: ["logical"], childIds: ["db"], parentId: "vpc" },
        ]),
      ).toBe(false);
    });

    it("takes the nearest tagged group, so a zone inside a zone is a boundary", () => {
      expect(
        crossesTrustZone([
          { id: "vpc", label: "VPC", tags: ["trust-zone"], childIds: ["api", "vault"] },
          { id: "vault", label: "Vault", tags: ["trust-zone"], childIds: ["db"], parentId: "vpc" },
        ]),
      ).toBe(true);
    });

    it("stops at a cycle of groups", () => {
      expect(
        crossesTrustZone([
          { id: "left", label: "Left", tags: ["logical"], childIds: ["db", "right"] },
          { id: "right", label: "Right", tags: ["logical"], childIds: ["left"] },
        ]),
      ).toBe(false);
    });
  });

  describe("crossesOwnership", () => {
    const crossesOwnership = (
      owners: { api?: string[]; db?: string[] },
      groups?: Design["groups"],
    ): boolean => {
      const owned: Design = {
        ...CHAIN,
        nodes: CHAIN.nodes.map((node) => {
          const nodeOwners =
            node.id === "api" ? owners.api : node.id === "db" ? owners.db : undefined;
          return nodeOwners === undefined ? node : { ...node, owners: nodeOwners };
        }),
        ...(groups ? { groups } : {}),
      };

      return matchesEdge(
        edgeIn(owned, "api-db"),
        { edge: { crossesOwnership: true } },
        contextFor(owned),
      );
    };

    it("matches when the two endpoints name different owners", () => {
      expect(crossesOwnership({ api: ["checkout"], db: ["payments"] })).toBe(true);
    });

    it("matches when the two endpoints name several owners and share none", () => {
      expect(crossesOwnership({ api: ["checkout", "search"], db: ["payments", "ledger"] })).toBe(
        true,
      );
    });

    it("does not match when the endpoints share one owner and differ in another", () => {
      expect(crossesOwnership({ api: ["payments"], db: ["payments", "ledger"] })).toBe(false);
    });

    it("does not match when they name the same owners, in any order", () => {
      expect(
        crossesOwnership({ api: ["checkout", "payments"], db: ["payments", "checkout"] }),
      ).toBe(false);
    });

    it("matches when only one endpoint has owners", () => {
      expect(crossesOwnership({ db: ["payments"] })).toBe(true);
    });

    it("does not match when neither endpoint has owners", () => {
      expect(crossesOwnership({})).toBe(false);
    });

    it("gives a node with no owners those of the group that holds it", () => {
      expect(
        crossesOwnership({ api: ["payments"] }, [
          { id: "team", label: "Payments", tags: [], childIds: ["db"], owners: ["payments"] },
        ]),
      ).toBe(false);
    });

    it("keeps a node's own owners over those of its group", () => {
      expect(
        crossesOwnership({ api: ["payments"], db: ["search"] }, [
          { id: "team", label: "Payments", tags: [], childIds: ["db"], owners: ["payments"] },
        ]),
      ).toBe(true);
    });

    it("takes the nearest group that names owners, through a group that names none", () => {
      expect(
        crossesOwnership({ api: ["platform"] }, [
          { id: "vpc", label: "VPC", tags: [], childIds: ["subnet"], owners: ["platform"] },
          { id: "subnet", label: "Subnet", tags: [], childIds: ["db"], parentId: "vpc" },
        ]),
      ).toBe(false);
    });

    it("reads an empty list as no owners", () => {
      expect(
        crossesOwnership({ api: ["platform"], db: [] }, [
          { id: "vpc", label: "VPC", tags: [], childIds: ["db"], owners: ["platform"] },
        ]),
      ).toBe(false);
    });

    it("matches an edge inside one team when it asks for false", () => {
      const sameTeam: Design = {
        ...CHAIN,
        groups: [{ id: "team", label: "Team", tags: [], childIds: ["api", "db"], owners: ["a"] }],
      };

      expect(
        matchesEdge(
          edgeIn(sameTeam, "api-db"),
          { edge: { crossesOwnership: false } },
          contextFor(sameTeam),
        ),
      ).toBe(true);
    });
  });
});

describe("carriesKind", () => {
  const READ_WRITE: WorkloadInput = {
    rps: 1000,
    requestClasses: [
      { id: "r", label: "Reads", entryNodeId: "client", traffic: { share: 0.5 } },
      { id: "w", label: "Writes", entryNodeId: "client", traffic: { share: 0.5 }, kind: "write" },
    ],
  };

  const matchesKindOn = (carries: string[] | undefined, workload = READ_WRITE): boolean => {
    const subject = design(CHAIN.nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", carries ? { carries } : {}),
    ]);

    return matchesEdge(
      edgeIn(subject, "api-db"),
      { edge: { carriesKind: "write" } },
      contextFor(subject, 1, workload),
    );
  };

  it("matches an unrestricted edge when a write request class is declared", () => {
    // Same reading `carries` gets: absent means every request class, so this edge
    // does carry the write.
    expect(matchesKindOn(undefined)).toBe(true);
  });

  it("matches an edge that names the write request class by whatever it is called", () => {
    // The reason the predicate is on `kind` at all — the id here is `w`, and a
    // rule spelling `carries: "write"` would have missed it.
    expect(matchesKindOn(["w"])).toBe(true);
  });

  it("does not match an edge restricted to reads", () => {
    expect(matchesKindOn(["r"])).toBe(false);
  });

  it("does not match when the workload declares no write request class", () => {
    const readsOnly: WorkloadInput = {
      rps: 1000,
      requestClasses: [{ id: "r", label: "Reads", entryNodeId: "client", traffic: { share: 1 } }],
    };

    expect(matchesKindOn(undefined, readsOnly)).toBe(false);
  });

  it("treats a request class with no kind as a read", () => {
    // The default that keeps every workload written before the field meaning
    // what it meant.
    const untyped: WorkloadInput = {
      rps: 1000,
      requestClasses: [
        { id: "legacy", label: "Traffic", entryNodeId: "client", traffic: { share: 1 } },
      ],
    };

    expect(matchesKindOn(undefined, untyped)).toBe(false);
  });
});

describe("awaited", () => {
  /**
   * One question where the design has two spellings for it. `sync` and `async`
   * with `awaited` both put what an edge calls onto the caller's latency
   * budget, and a rule that asked about the drawing rather than the consequence
   * caught one of them — which is how a held connection reached the headline at
   * 909 seconds with nothing firing.
   *
   * The solver's `isAwaited` is the same predicate, and its docstring
   * argues for being a single function so `awaitedEdges`, `criticalEdges`
   * and `toEdgeState` "can never drift out of agreement about which edges are
   * on a caller's budget". This is a fourth reader of it, not a fourth answer.
   */
  const matches = (patch: Partial<Edge>, want: boolean): boolean =>
    matchesEdge(
      { id: "e", from: { nodeId: "a" }, to: { nodeId: "b" }, mode: "sync", fanout: 1, ...patch },
      { edge: { awaited: want } },
      contextFor(CHAIN),
    );

  it("is true of a sync edge", () => {
    expect(matches({ mode: "sync" }, true)).toBe(true);
  });

  it("is false of a plain async edge, which is fire-and-forget", () => {
    expect(matches({ mode: "async" }, false)).toBe(true);
    expect(matches({ mode: "async" }, true)).toBe(false);
  });

  it("is true of an async edge the caller says it awaits", () => {
    // The case the old `mode: sync` predicate could not see.
    expect(matches({ mode: "async", awaited: true }, true)).toBe(true);
  });

  it("reads `awaited: false` as the fire-and-forget it says it is", () => {
    expect(matches({ mode: "async", awaited: false }, false)).toBe(true);
  });
});

describe("receivesTraffic", () => {
  const withQueues = design(
    [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 6 },
      { id: "q", componentId: "queue", replicas: 2 },
      { id: "stray", componentId: "queue", replicas: 2 },
    ],
    [edge("client-api", "client", "api"), edge("api-q", "api", "q", { mode: "async" })],
  );
  const receives = (id: string, trafficFactor = 1): boolean =>
    matchesNode(
      nodeIn(withQueues, id),
      { node: { receivesTraffic: true } },
      contextFor(withQueues, trafficFactor),
    );

  it("is true of a node that an edge carrying traffic lands on", () => {
    expect(receives("q")).toBe(true);
  });

  it("is true of the node a type enters at", () => {
    expect(receives("client")).toBe(true);
  });

  it("is false of a node that nothing reaches", () => {
    expect(receives("stray")).toBe(false);
  });

  it("does not move with the slider", () => {
    // A queue with no consumer is `idle` at 0×, and it still has no consumer.
    expect(receives("q", 0)).toBe(true);
  });
});

describe("atMaxReplicas", () => {
  const withPolicy = (maxReplicas: number): Design =>
    design(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 1, autoscale: { maxReplicas } },
      ],
      [edge("client-api", "client", "api")],
    );
  const atCeiling = (subject: Design, trafficFactor: number): boolean =>
    matchesNode(
      nodeIn(subject, "api"),
      { node: { atMaxReplicas: true } },
      contextFor(subject, trafficFactor),
    );

  it("is true of a fleet that grew to its ceiling", () => {
    expect(atCeiling(withPolicy(2), 8)).toBe(true);
  });

  it("is false of a fleet with room above it", () => {
    expect(atCeiling(withPolicy(40), 1)).toBe(false);
  });

  it("is false of a fixed fleet, however loaded", () => {
    // `CHAIN` declares no policy. A fixed fleet is `scale.fixed-fleet-saturated`'s.
    expect(atCeiling(CHAIN, 8)).toBe(false);
  });
});

describe("waitsOnCall", () => {
  const smallPool = (calls: boolean): Design =>
    design(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 1, params: { concurrency: 16 } },
        ...(calls ? [{ id: "db", componentId: "sql-store", replicas: 8 }] : []),
      ],
      [
        edge("client-api", "client", "api"),
        ...(calls ? [edge("api-db", "api", "db", { networkMs: 40 })] : []),
      ],
    );
  const matchesAtEightyPercent = (subject: Design, where: NodePredicate): boolean =>
    matchesNode(
      nodeIn(subject, "api"),
      where,
      contextFor(subject, 1, { ...buildDefaultWorkload("client"), rps: 2400 }),
    );

  it("is true of a full pool whose threads wait on a call", () => {
    expect(
      matchesAtEightyPercent(smallPool(true), { node: { status: "queueing", waitsOnCall: true } }),
    ).toBe(true);
  });

  it("is false of a full pool that its own work fills, with no call", () => {
    expect(matchesAtEightyPercent(smallPool(false), { node: { status: "queueing" } })).toBe(true);
    expect(matchesAtEightyPercent(smallPool(false), { node: { waitsOnCall: true } })).toBe(false);
  });
});

describe("declaredOutboundShare", () => {
  const branched = (orders?: number, ledger?: number, fromClient = true): Design =>
    design(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "orders", componentId: "sql-store", replicas: 2 },
        { id: "ledger", componentId: "sql-store", replicas: 2 },
      ],
      [
        ...(fromClient ? [edge("client-api", "client", "api")] : []),
        edge("api-orders", "api", "orders", orders === undefined ? {} : { trafficShare: orders }),
        edge("api-ledger", "api", "ledger", ledger === undefined ? {} : { trafficShare: ledger }),
      ],
    );
  const shareOfApi = (
    subject: Design,
    where: NonNullable<NodePredicate["node"]["declaredOutboundShare"]>,
  ): boolean =>
    matchesNode(
      nodeIn(subject, "api"),
      { node: { declaredOutboundShare: where } },
      contextFor(subject),
    );

  it("sums the shares that a node's edges declare", () => {
    expect(shareOfApi(branched(0.8, 0.8), { gt: 1.5 })).toBe(true);
    expect(shareOfApi(branched(0.8, 0.2), { lte: 1 })).toBe(true);
  });

  it("counts nothing for an edge that declares no share", () => {
    // Two children at the default are a request that calls both, not a split.
    expect(shareOfApi(branched(), { eq: 0 })).toBe(true);
    expect(shareOfApi(branched(0.8), { eq: 0.8 })).toBe(true);
  });

  it("matches nothing on a node that no type reaches", () => {
    expect(shareOfApi(branched(0.8, 0.8, false), { gte: 0 })).toBe(false);
  });
});

describe("a clause that must not match more than it says", () => {
  const matchDb = (subject: Design, where: NodePredicate, workload?: WorkloadInput) =>
    matchesNode(nodeIn(subject, "db"), where, contextFor(subject, 1, workload));

  it("asks for each param that it names, not for one of them", () => {
    expect(matchDb(CHAIN, { node: { params: { keySkew: { lt: 0.3 } } } })).toBe(true);
    expect(
      matchDb(CHAIN, {
        node: { params: { keySkew: { lt: 0.3 }, replicaCapacityRps: { lt: 0 } } },
      }),
    ).toBe(false);
  });

  it("tells a fleet that autoscales from a fixed one", () => {
    const growing = design(
      CHAIN.nodes.map((node) =>
        node.id === "db" ? { ...node, autoscale: { maxReplicas: 8 } } : node,
      ),
      CHAIN.edges,
    );

    expect(matchDb(growing, { node: { autoscales: false } })).toBe(false);
    expect(matchDb(growing, { node: { autoscales: true } })).toBe(true);
    expect(matchDb(CHAIN, { node: { autoscales: false } })).toBe(true);
  });

  it("counts a call as one across owners where only the caller has an owner", () => {
    const owned = (ownersOfDb: string[]) =>
      design(
        CHAIN.nodes.map((node) => {
          if (node.id === "api") return { ...node, owners: ["payments"] };
          return node.id === "db" ? { ...node, owners: ownersOfDb } : node;
        }),
        CHAIN.edges,
      );
    const crosses = (subject: Design) =>
      matchesEdge(
        edgeIn(subject, "api-db"),
        { edge: { crossesOwnership: true } },
        contextFor(subject),
      );

    expect(crosses(owned([]))).toBe(true);
    expect(crosses(owned(["payments"]))).toBe(false);
  });

  const TWO_CLASSES: WorkloadInput = {
    rps: 100,
    requestClasses: [
      { id: "reads", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
      {
        id: "writes",
        label: "Writes",
        entryNodeId: "client",
        kind: "write",
        traffic: { share: 1 },
      },
    ],
  };

  it("sums the shares of each request class apart, and takes the largest", () => {
    const shares = { trafficShare: { byRequestClass: { reads: 0.9, writes: 0.2 } } };
    const split = design(
      [...CHAIN.nodes, { id: "log", componentId: "nosql-store", replicas: 1 }],
      [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", shares),
        edge("api-log", "api", "log", shares),
      ],
    );
    const api = matchesNode(
      nodeIn(split, "api"),
      { node: { declaredOutboundShare: { gt: 1.0001 } } },
      contextFor(split, 1, TWO_CLASSES),
    );

    expect(api).toBe(true);
  });

  it("does not take a request class with no traffic as one that arrives", () => {
    const parked: WorkloadInput = {
      ...TWO_CLASSES,
      requestClasses: TWO_CLASSES.requestClasses.map((each) =>
        each.id === "writes" ? { ...each, traffic: { share: 0 } } : each,
      ),
    };
    const context = contextFor(CHAIN, 1, parked);

    expect([...(context.requestClassesReaching.get("api-db") ?? [])]).toEqual(["reads"]);
    expect([...(context.requestClassesArriving.get("db") ?? [])]).toEqual(["reads"]);
  });
});
