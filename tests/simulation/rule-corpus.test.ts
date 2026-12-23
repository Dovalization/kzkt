import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { evaluateRules } from "kzkt/simulation/rules/findings-pipeline";
import { solve, SOLVE_FINDING_CATALOGUE } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The shipped rules, against designs built to trip them and the same designs
 * repaired.
 *
 * The second half is the point. `code-style.md` learned it building this repo's
 * own checker: a rule that fires on correct designs gets worked around and
 * takes the corpus's credibility with it, and the tell is that the fixed
 * version trips it as loudly as the broken one. So every rule is asserted twice,
 * and the repair is a real fix — scale the store, set a timeout, remove the
 * fan-out — rather than a differently-shaped design that happens not to match.
 *
 * **The coverage is enforced rather than assumed.** `CASES` is checked against
 * `buildRuleRegistry()`, so a seventh rule added without a case fails here
 * instead of shipping untested. A hand-maintained list of `describe` blocks was
 * the first version of this file and it had exactly the defect the rules
 * themselves are written to avoid: it looked like coverage.
 */

const COMPONENTS = buildComponentRegistry();
const RULES = buildRuleRegistry();

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const design = (nodes: Design["nodes"], edges: Edge[]): Design => ({
  title: "Corpus",
  nodes,
  edges,
});

/** Which rules fire on this design at this traffic level. */
const firedOn = (subject: Design, trafficFactor = 1, workload?: WorkloadInput): string[] => {
  const fixed = workload ?? buildDefaultWorkload(subject.nodes[0]?.id ?? "");

  return evaluateRules(
    RULES,
    buildRuleContext(
      subject,
      solve(
        { design: subject, workload: fixed, registryVersion: "test", trafficFactor },
        { components: COMPONENTS },
      ),
      COMPONENTS,
      fixed,
    ),
  ).map((finding) => finding.ruleId);
};

/** The solve that `firedOn` reads, for a test that shows its set-up reaches the condition it names. */
const solvedOn = (subject: Design, trafficFactor: number) =>
  solve(
    {
      design: subject,
      workload: buildDefaultWorkload(subject.nodes[0]?.id ?? ""),
      registryVersion: "test",
      trafficFactor,
    },
    { components: COMPONENTS },
  );

const CLIENT = { id: "client", componentId: "client", replicas: 1 };
const api = (replicas: number) => ({ id: "api", componentId: "app-server", replicas });
const store = (replicas: number, params?: Record<string, number>) => ({
  id: "db",
  componentId: "nosql-store",
  replicas,
  ...(params ? { params } : {}),
});
const sqlStore = (replicas: number) => ({ id: "db", componentId: "sql-store", replicas });

const chain = (
  apiReplicas: number,
  dbReplicas: number,
  apiToDb: Partial<Edge> = {},
  dbParams?: Record<string, number>,
) =>
  design(
    [CLIENT, api(apiReplicas), store(dbReplicas, dbParams)],
    [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3, ...apiToDb })],
  );

const ROOMY_STORE_REPLICAS = 8;

/**
 * A store that answers each call in 40ms and refuses none. A store at its rate
 * cannot block its caller, because a call it refuses returns at once and holds
 * no thread. A slow store that answers can.
 */
const SLOW_STORE = { replicas: 12, params: { serviceTimeP50Ms: 40, serviceTimeP99Ms: 80 } };

/** One app server that calls a store with room across a hop, with no timeout. */
const appAcrossHop = (appReplicas: number) =>
  design(
    [CLIENT, api(appReplicas), sqlStore(8)],
    [edge("client-api", "client", "api"), edge("api-db", "api", "db", { networkMs: 40 })],
  );

/**
 * The same chain with a policy to grow on the stateless tier, which is what
 * `scale.fixed-fleet-saturated` asks for and what all three shipped starters
 * already declare.
 */
const autoscaledChain = (apiReplicas: number, dbReplicas: number) => {
  const base = chain(apiReplicas, dbReplicas);

  return {
    ...base,
    nodes: base.nodes.map((node) =>
      node.id === "api" ? { ...node, autoscale: { maxReplicas: 40 } } : node,
    ),
  };
};

interface RuleCase {
  ruleId: string;
  /** What the repair actually is, so a reader can check it is a real fix. */
  repair: string;
  trips: { design: Design; trafficFactor: number; workload?: WorkloadInput };
  repaired: { design: Design; trafficFactor: number; workload?: WorkloadInput };
}

/**
 * Replicated by default, and that is not incidental.
 *
 * This was `replicas: 1` and shared by every cache case, including the ones
 * asserting a GOOD design draws no finding — so the corpus held up a design it
 * warned about, and nothing failed because each assertion named a different
 * rule. `cache.single-instance` is the rule that now says so out loud, which
 * means the shared fixture has to be a cache there is nothing to say about.
 */
const cache = (replicas: number, params?: Record<string, number>) => ({
  id: "cache",
  componentId: "cache",
  replicas,
  ...(params ? { params } : {}),
});

/** Cache in front of store, reads and writes both through it. */
const cachedStore = (cacheNode: ReturnType<typeof cache>) =>
  design(
    [CLIENT, cacheNode, store(3)],
    [edge("client-cache", "client", "cache"), edge("cache-db", "cache", "db")],
  );

/** Reads and writes, both entering at the client. */
const READ_WRITE: WorkloadInput = {
  rps: 2000,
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

/** More card payments than the provider's rate limit of 100 a second admits. */
const PAYMENTS: WorkloadInput = {
  rps: 150,
  requestClasses: [{ id: "pay", label: "Pay", entryNodeId: "client", traffic: { share: 1 } }],
};

const BREAKER = { errorRateThreshold: 0.5, openMs: 5000 };

/**
 * A buffer with a consumer behind it: client to app server, handed over async,
 * consumed by a worker whose replica count is the variable.
 *
 * `async` on both hops because that is what a queue is for — and because
 * `queue` declares `inboundEdgeMode: async`, so a sync edge into one
 * would be arguing with the component rather than using it.
 */
const queueChain = (workerReplicas: number): Design =>
  design(
    [
      CLIENT,
      api(8),
      { id: "q", componentId: "queue", replicas: 2 },
      { id: "worker", componentId: "worker", replicas: workerReplicas },
    ],
    [
      edge("client-api", "client", "api"),
      edge("api-q", "api", "q", { mode: "async" }),
      edge("q-worker", "q", "worker", { mode: "async" }),
    ],
  );

/**
 * An event fired at a consumer nobody waits for, where the consumer's replica
 * count is the variable.
 *
 * The consumer is a WORKER reached directly rather than a queue's, so
 * `queue.consumer-cannot-keep-up` does not also match — that rule needs a
 * queue or stream on the FROM end. The two read the same saturation from
 * opposite ends of a buffer and this case is about the producer's end alone.
 */
const firedAndForgotten = (consumerReplicas: number, rest: Partial<Edge> = {}): Design =>
  design(
    [CLIENT, api(8), { id: "audit", componentId: "worker", replicas: consumerReplicas }],
    [
      edge("client-api", "client", "api"),
      edge("api-audit", "api", "audit", { mode: "async", ...rest }),
    ],
  );

const CASES: RuleCase[] = [
  {
    /*
     * A fixed app tier, driven past its own ceiling.
     *
     * The repair is the one the rule's `howToFix` names and the only one that is
     * a correction rather than a re-reading: declare that the tier grows. The
     * OTHER repair it offers — raise `replicas` — is deliberately not used
     * here, because it clears the finding by making the reading honest rather
     * than by fixing anything, and a case built on it would pass while proving
     * the weaker thing.
     *
     * `chain` puts a store behind it, which is the point rather than scenery:
     * the store sits below its own ceiling at every rung this case runs,
     * because the fixed tier in front is refusing the traffic that would have
     * loaded it. That is the failure the rule exists to name.
     */
    ruleId: "scale.fixed-fleet-saturated",
    repair: "declare that the tier grows with load",
    trips: { design: chain(1, 8), trafficFactor: 8 },
    repaired: { design: autoscaledChain(1, 8), trafficFactor: 8 },
  },
  {
    /*
     * One worker behind a fire-and-forget edge, offered four times what it can
     * serve. The publisher is told nothing, which is the finding — every figure
     * on the caller's path stays green while the events go missing.
     *
     * The repair is capacity on the consumer, and it is the one of the three
     * `howToFix` names that the model can demonstrate: eight replicas take the
     * same load at half utilisation. The other two — declaring `awaited`, or
     * accepting the loss — are trades rather than corrections, which is why
     * this rule ships no `fix`.
     */
    ruleId: "async.silent-loss",
    repair: "give the consumer room, so it stops turning events away",
    trips: { design: firedAndForgotten(1), trafficFactor: 1 },
    repaired: { design: firedAndForgotten(8), trafficFactor: 1 },
  },
  {
    /*
     * A breaker is declared, and a 40ms timeout into a starved store loses
     * enough calls that one would not be sitting closed.
     *
     * The repair is the honest one: not "delete the breaker", which hides the
     * claim rather than answers it, but give the downstream service room so the calls stop
     * timing out and the breaker has nothing to trip on.
     *
     * The timeout is 40ms because the numbers were measured rather than
     * guessed. The store answers in 103ms starved and 36ms with room, so at 40
     * the edge loses 29.4% of its calls before the repair and 0.7% after —
     * either side of the rule's 20%. At 5ms, which this case had first, the
     * timeout fires on a healthy store too and no amount of capacity clears it.
     */
    ruleId: "circuit-breaker.would-be-tripping",
    repair: "give the downstream service room, so the calls stop timing out",
    trips: {
      design: chain(6, 1, { timeoutMs: 40, circuitBreaker: BREAKER }),
      trafficFactor: 8,
    },
    repaired: {
      design: chain(6, ROOMY_STORE_REPLICAS, { timeoutMs: 40, circuitBreaker: BREAKER }),
      trafficFactor: 8,
    },
  },
  {
    /*
     * A budget measured in one region and deployed across an ocean. 50ms was a
     * real number where it was written; the 70ms hop is what makes it
     * impossible, and neither field says so alone — which is why the predicate
     * is a headroom rather than either of them.
     *
     * The repair raises the budget past the wire rather than deleting the hop:
     * the hop is a fact about where the services are, and a rule whose fix was
     * "pretend the network is free" would be the overclaim this one exists to
     * stop.
     */
    ruleId: "network.timeout-inside-the-round-trip",
    repair: "give the budget room for the round trip",
    trips: {
      design: chain(6, 3, { networkMs: 70, timeoutMs: 50 }),
      trafficFactor: 1,
    },
    repaired: {
      design: chain(6, 3, { networkMs: 70, timeoutMs: 400 }),
      trafficFactor: 1,
    },
  },
  {
    ruleId: "spof.single-instance-store",
    repair: "replicate the store",
    trips: {
      design: design([CLIENT, store(1)], [edge("client-db", "client", "db")]),
      trafficFactor: 0,
    },
    repaired: {
      design: design([CLIENT, store(3)], [edge("client-db", "client", "db")]),
      trafficFactor: 0,
    },
  },
  {
    ruleId: "cache.single-instance",
    // The repair is replication, and it is a real one rather than a reframing:
    // three instances means losing one hands the origin a third of the reads
    // it was answering instead of all of them. Turning the hit rate down would
    // also silence the rule and would be the non-fix — that changes what the
    // design claims about itself, not what happens when the cache goes.
    repair: "replicate the cache, so a loss is partial",
    trips: { design: cachedStore(cache(1)), trafficFactor: 1 },
    repaired: { design: cachedStore(cache(3)), trafficFactor: 1 },
  },
  {
    ruleId: "retry.without-timeout",
    repair: "bound the wait with a timeout",
    trips: { design: chain(6, 4, { retry: { attempts: 3 } }), trafficFactor: 1 },
    repaired: { design: chain(6, 4, { retry: { attempts: 3 }, timeoutMs: 50 }), trafficFactor: 1 },
  },
  {
    ruleId: "sync.without-timeout-into-saturated",
    repair: "give the downstream service room",
    trips: { design: chain(6, 1), trafficFactor: 8 },
    repaired: {
      design: chain(6, ROOMY_STORE_REPLICAS),
      trafficFactor: 8,
    },
  },
  {
    ruleId: "service.thread-pool-full-near-capacity",
    // At 2,700 rps one app server is at 90% of its capacity, and the 40 ms hop holds
    // each thread long enough to fill the pool. A second replica gives both.
    repair: "add a replica",
    trips: {
      design: appAcrossHop(1),
      trafficFactor: 1,
      workload: { ...buildDefaultWorkload("client"), rps: 2700 },
    },
    repaired: {
      design: appAcrossHop(2),
      trafficFactor: 1,
      workload: { ...buildDefaultWorkload("client"), rps: 2700 },
    },
  },
  {
    ruleId: "service.thread-pool-full-utilisation-low",
    // Concurrency fixed low enough that the workers genuinely run out —
    // occupancy runs on the mean wait, so a blocked node has to actually be
    // blocked. The store has room, so the rule's own advice applies: more
    // threads help, and the registry's 128 slots per replica are enough.
    repair: "give it more threads",
    trips: {
      design: design(
        [
          CLIENT,
          { ...api(20), params: { concurrency: 32 } },
          store(SLOW_STORE.replicas, SLOW_STORE.params),
        ],
        [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
      ),
      trafficFactor: 8,
    },
    repaired: {
      design: design(
        [CLIENT, api(20), store(SLOW_STORE.replicas, SLOW_STORE.params)],
        [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
      ),
      trafficFactor: 8,
    },
  },
  {
    ruleId: "datastore.hot-shard",
    /*
     * **Two to eight, and the jump is the lesson.** `nosql-store` declares
     * four partitions, so two machines and four machines both give the hot one
     * a single copy and read identically — scaling inside that range does
     * nothing at all. Eight is the first fleet that gives it a second copy, and
     * from there capacity scales linearly.
     *
     * Two replicas rather than one to trip it, and that is load-bearing: a hot
     * partition on a single machine costs nothing, because one machine is all
     * there ever was. `skewPenalty` reads exactly 1.00 at one replica.
     */
    repair: "scale past the partition count, where the machines start counting",
    trips: {
      design: design([CLIENT, store(2, { keySkew: 0.8 })], [edge("client-db", "client", "db")]),
      trafficFactor: 8,
    },
    repaired: {
      design: design([CLIENT, store(8, { keySkew: 0.8 })], [edge("client-db", "client", "db")]),
      trafficFactor: 8,
    },
  },
  {
    ruleId: "fan-out.into-loaded-dependency",
    repair: "batch the calls away",
    trips: { design: chain(6, 1), trafficFactor: 8 },
    repaired: { design: chain(6, 1, { fanout: 1 }), trafficFactor: 8 },
  },
  {
    ruleId: "cache.is-the-store",
    // The repair the split exists for. `cache.on-write-path`'s is "route the
    // writes past the cache", and there is nothing here to route them past —
    // so the repair is a store to be authoritative, which is the other half of
    // what a cache with nothing behind it is missing.
    repair: "give the cache something to be a cache in front of",
    trips: {
      design: design([CLIENT, cache(3)], [edge("client-cache", "client", "cache")]),
      trafficFactor: 1,
      workload: READ_WRITE,
    },
    repaired: {
      design: cachedStore(cache(3)),
      trafficFactor: 1,
      workload: READ_WRITE,
    },
  },
  {
    ruleId: "cache.on-write-path",
    // A real repair and not a differently-shaped design: the cache is still
    // there, still fronting the store, still taking every read. Only the
    // writes stop going through it.
    repair: "route the writes past the cache",
    trips: {
      design: cachedStore(cache(3)),
      trafficFactor: 1,
      workload: READ_WRITE,
    },
    repaired: {
      design: design(
        [CLIENT, cache(3), store(3)],
        [
          edge("client-cache", "client", "cache", { carries: ["reads"] }),
          edge("cache-db", "cache", "db"),
          edge("client-db", "client", "db", { carries: ["writes"] }),
        ],
      ),
      trafficFactor: 1,
      workload: READ_WRITE,
    },
  },
  {
    ruleId: "retry.into-rate-limit",
    // Backoff is the first answer and this model has no clock to show it, so the
    // repair it can show is the other one the rule names.
    repair: "a limit that the traffic fits, so nothing is refused and nothing retried",
    trips: {
      design: design(
        [
          CLIENT,
          api(8),
          { id: "provider", componentId: "external-api", replicas: 1, rateLimitRps: 100 },
        ],
        [
          edge("client-api", "client", "api"),
          edge("api-provider", "api", "provider", { retry: { attempts: 2 }, timeoutMs: 3000 }),
        ],
      ),
      trafficFactor: 1,
      workload: PAYMENTS,
    },
    repaired: {
      design: design(
        [
          CLIENT,
          api(8),
          { id: "provider", componentId: "external-api", replicas: 1, rateLimitRps: 200 },
        ],
        [
          edge("client-api", "client", "api"),
          edge("api-provider", "api", "provider", { retry: { attempts: 2 }, timeoutMs: 3000 }),
        ],
      ),
      trafficFactor: 1,
      workload: PAYMENTS,
    },
  },
  {
    ruleId: "retry.storm",
    // A retry budget is the real answer and this model has no term for one, so
    // the repair the model can actually show is the other one the rule names.
    //
    // The api has 2,048 threads a replica in both. With its default 128, a
    // full store holds the api's threads and the api sends the store less, so
    // the retries never multiply.
    repair: "give the downstream service room so the retries stop landing on a full node",
    trips: {
      design: design(
        [CLIENT, { ...api(6), params: { concurrency: 2048 } }, store(1)],
        [
          edge("client-api", "client", "api"),
          edge("api-db", "api", "db", { fanout: 3, retry: { attempts: 3 } }),
        ],
      ),
      trafficFactor: 8,
    },
    repaired: {
      design: design(
        [CLIENT, { ...api(6), params: { concurrency: 2048 } }, store(ROOMY_STORE_REPLICAS)],
        [
          edge("client-api", "client", "api"),
          edge("api-db", "api", "db", { fanout: 3, retry: { attempts: 3 } }),
        ],
      ),
      trafficFactor: 8,
    },
  },
  {
    ruleId: "spof.replicas-share-deployment",
    // The model has no per-replica group membership — a `NodeInstance` is one
    // object with a count, not N objects each assignable to their own box —
    // so the only honest repair this schema can express is the design-level
    // fact that made the claim true in the first place: stop declaring every
    // replica in the same `deployment` group. That is a topology change, the
    // same way `spof.single-instance-store`'s repair is, not a workaround
    // that hides the claim without changing what the design says about itself.
    repair: "split the replicas across more than one deployment group",
    trips: {
      design: {
        ...design([CLIENT, store(3)], [edge("client-db", "client", "db")]),
        groups: [{ id: "az-1", label: "AZ 1", tags: ["deployment"], childIds: ["db"] }],
      },
      trafficFactor: 0,
    },
    repaired: {
      design: design([CLIENT, store(3)], [edge("client-db", "client", "db")]),
      trafficFactor: 0,
    },
  },
  {
    ruleId: "ownership.crosses-into-datastore",
    // The tag is the claim, so the repair is correcting it rather than
    // deleting the check: the caller genuinely belongs to the same team as
    // the store once the repair lands, the same way `spof.replicas
    // -share-deployment`'s repair changes what the design says about its
    // own deployment topology rather than hiding the group entirely.
    //
    // sql-store here rather than nosql-store, deliberately — this rule
    // is archetype-level (any datastore), and using the newer component
    // gives it a real solve() through the same corpus the older store's
    // rules already exercise.
    repair: "record the caller as belonging to the datastore's own ownership group",
    trips: {
      design: {
        ...design(
          [CLIENT, api(1), sqlStore(1)],
          [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
        ),
        groups: [
          {
            id: "team-checkout",
            label: "Checkout",
            tags: [],
            owners: ["Checkout"],
            childIds: ["api"],
          },
          {
            id: "team-payments",
            label: "Payments",
            tags: [],
            owners: ["Payments"],
            childIds: ["db"],
          },
        ],
      },
      trafficFactor: 0,
    },
    repaired: {
      design: {
        ...design(
          [CLIENT, api(1), sqlStore(1)],
          [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
        ),
        groups: [
          {
            id: "team-payments",
            label: "Payments",
            tags: [],
            owners: ["Payments"],
            childIds: ["api", "db"],
          },
        ],
      },
      trafficFactor: 0,
    },
  },
  {
    ruleId: "network.cross-zone-sync-call",
    // Pure data, no schema or engine change behind it — `trust-zone` and
    // `crossesGroup`/`mode` all already existed for
    // `ownership.crosses-into-datastore` and `spof.replicas-share-deployment`
    // to use. The repair makes the call stop paying for a boundary it does
    // not control, rather than erasing the boundary — the same shape every
    // group-tag rule's repair already takes.
    repair: "make the call async, so the crossing stops being on the caller's budget",
    trips: {
      design: {
        ...design(
          [CLIENT, api(1), { id: "downstream", componentId: "app-server", replicas: 1 }],
          [edge("client-api", "client", "api"), edge("api-downstream", "api", "downstream")],
        ),
        groups: [
          { id: "zone-a", label: "Zone A", tags: ["trust-zone"], childIds: ["client", "api"] },
          { id: "zone-b", label: "Zone B", tags: ["trust-zone"], childIds: ["downstream"] },
        ],
      },
      trafficFactor: 0,
    },
    repaired: {
      design: {
        ...design(
          [CLIENT, api(1), { id: "downstream", componentId: "app-server", replicas: 1 }],
          [
            edge("client-api", "client", "api"),
            edge("api-downstream", "api", "downstream", { mode: "async" }),
          ],
        ),
        groups: [
          { id: "zone-a", label: "Zone A", tags: ["trust-zone"], childIds: ["client", "api"] },
          { id: "zone-b", label: "Zone B", tags: ["trust-zone"], childIds: ["downstream"] },
        ],
      },
      trafficFactor: 0,
    },
  },
  {
    ruleId: "realtime.held-connection-sync",
    /*
     * The one rule here that argues with a default rather than with a mistake:
     * `realtime-server` starts its inbound edges async, so tripping this takes
     * deliberately setting the edge back. Worth a rule anyway, because `sync`
     * is what a socket intuitively reads as and an edge drawn before the
     * component existed carries it.
     *
     * Tripped through `awaited` rather than `sync`, which is the half that used
     * to escape: the rule matched `mode: sync` only, so this design put 909,234ms
     * on the headline — the number the rule argues with — and
     * fired nothing. `awaited` is one question where there were two
     * spellings.
     */
    repair:
      "hold the connection instead of waiting on it, so the session leaves the caller's budget",
    trips: {
      design: design(
        [CLIENT, { id: "rooms", componentId: "realtime-server", replicas: 1 }],
        [edge("client-rooms", "client", "rooms", { mode: "async", awaited: true })],
      ),
      trafficFactor: 0,
    },
    repaired: {
      design: design(
        [CLIENT, { id: "rooms", componentId: "realtime-server", replicas: 1 }],
        [edge("client-rooms", "client", "rooms", { mode: "async" })],
      ),
      trafficFactor: 0,
    },
  },
  {
    ruleId: "queue.consumer-cannot-keep-up",
    /*
     * Measured, not guessed. `worker` serves 500 rps a replica against
     * the default workload's 2,000, so three replicas sit at 133% — saturated
     * on the first rung, with no traffic multiplier needed to get there — and
     * eight sit at 50%.
     *
     * The buffer in front reads `healthy` at 3% in BOTH designs, which is the
     * whole reason the rule exists: the node that looks fine is the one the eye
     * goes to, and before this rule fired, a worker at 16x its ceiling serving
     * 475 of 8,000 raised nothing at all.
     */
    repair: "scale the consumer, because a deeper queue holds a backlog it still cannot drain",
    trips: {
      design: queueChain(3),
      trafficFactor: 1,
    },
    repaired: {
      design: queueChain(8),
      trafficFactor: 1,
    },
  },
  {
    /*
     * A12. A queue that work reaches and nothing reads is `healthy` on the
     * board — it is charged only for accepting a message — so nothing said a
     * word while its backlog grew. The repair is the consumer the design left
     * out.
     */
    ruleId: "queue.no-consumer",
    repair: "give the queue a consumer",
    trips: {
      design: design(
        [CLIENT, api(8), { id: "q", componentId: "queue", replicas: 2 }],
        [edge("client-api", "client", "api"), edge("api-q", "api", "q", { mode: "async" })],
      ),
      trafficFactor: 1,
    },
    repaired: { design: queueChain(8), trafficFactor: 1 },
  },
  {
    /*
     * A20. The chain `scale.fixed-fleet-saturated` repairs by declaring a policy
     * to grow, here with a ceiling too low for the load. The repair is the
     * ceiling the policy was meant to have.
     */
    ruleId: "scale.autoscaler-at-max-replicas",
    repair: "raise the ceiling to what the platform is configured for",
    trips: {
      design: {
        ...chain(1, 8),
        nodes: chain(1, 8).nodes.map((node) =>
          node.id === "api" ? { ...node, autoscale: { maxReplicas: 2 } } : node,
        ),
      },
      trafficFactor: 8,
    },
    repaired: { design: autoscaledChain(1, 8), trafficFactor: 8 },
  },
  {
    // A20. Two declared shares meant as a split, adding up to 160%.
    ruleId: "traffic.shares-over-100",
    repair: "bring the declared split down to 100%",
    trips: {
      design: design(
        [CLIENT, api(6), { ...sqlStore(2), id: "orders" }, { ...sqlStore(2), id: "ledger" }],
        [
          edge("client-api", "client", "api"),
          edge("api-orders", "api", "orders", { trafficShare: 0.8 }),
          edge("api-ledger", "api", "ledger", { trafficShare: 0.8 }),
        ],
      ),
      trafficFactor: 1,
    },
    repaired: {
      design: design(
        [CLIENT, api(6), { ...sqlStore(2), id: "orders" }, { ...sqlStore(2), id: "ledger" }],
        [
          edge("client-api", "client", "api"),
          edge("api-orders", "api", "orders", { trafficShare: 0.8 }),
          edge("api-ledger", "api", "ledger", { trafficShare: 0.2 }),
        ],
      ),
      trafficFactor: 1,
    },
  },
  {
    // UI-137. A copied edge doubled the load of the ledger, and no finding said so.
    ruleId: "traffic.same-call-twice",
    repair: "keep one edge and set its fan-out to 2",
    trips: {
      design: design(
        [CLIENT, api(6), { ...sqlStore(2), id: "ledger" }],
        [
          edge("client-api", "client", "api"),
          edge("api-ledger", "api", "ledger"),
          edge("api-ledger-copy", "api", "ledger"),
        ],
      ),
      trafficFactor: 1,
    },
    repaired: {
      design: design(
        [CLIENT, api(6), { ...sqlStore(2), id: "ledger" }],
        [edge("client-api", "client", "api"), edge("api-ledger", "api", "ledger", { fanout: 2 })],
      ),
      trafficFactor: 1,
    },
  },
];

describe("the shipped corpus", () => {
  it("ships twenty-five rules, not sixty", () => {
    expect(RULES).toHaveLength(25);
  });

  it("tests every rule it ships", () => {
    // The guard on the guard. Without this, a rule added without a case is a
    // rule nobody checks, and the file still reads as complete.
    expect([...CASES.map((each) => each.ruleId)].sort()).toEqual(
      [...RULES.map((rule) => rule.id)].sort(),
    );
  });

  it("gives every rule a title, a message, a meaning and a way to fix it", () => {
    RULES.forEach((rule) => {
      expect(rule.title.length).toBeGreaterThan(0);
      expect(rule.message.length).toBeGreaterThan(0);
      expect(rule.meaning.length).toBeGreaterThan(0);
      expect(rule.howToFix.length).toBeGreaterThan(0);
    });
  });

  it("keeps both texts of every rule and of the solver's findings short", () => {
    // The popover shows them whole, and a longer text was not read.
    const countSentences = (text: string) => text.split(/(?<=[.!?])\s+/).length;

    [...RULES, ...SOLVE_FINDING_CATALOGUE].forEach((each) => {
      const name = "id" in each ? each.id : each.ruleId;
      expect(countSentences(each.meaning), name).toBeLessThanOrEqual(2);
      expect(countSentences(each.howToFix), name).toBeLessThanOrEqual(3);
    });
  });

  it("keeps the explanation of every rule from repeating its message", () => {
    /*
     * The hover on a finding prints the message and then the explanation. A rule whose
     * explanation opened by restating the message read as the same sentence twice.
     */
    const REPEATED_RUN = 7;
    const toWords = (text: string) =>
      text
        .toLowerCase()
        .replace(/[^a-z0-9% ]+/g, " ")
        .split(/\s+/)
        .filter((word) => word !== "");

    RULES.forEach((rule) => {
      const messageWords = toWords(rule.message);
      const explainText = ` ${toWords(`${rule.meaning} ${rule.howToFix}`).join(" ")} `;
      const repeated = messageWords
        .map((_, start) => messageWords.slice(start, start + REPEATED_RUN))
        .filter((run) => run.length === REPEATED_RUN)
        .find((run) => explainText.includes(` ${run.join(" ")} `));

      expect(repeated?.join(" "), rule.id).toBeUndefined();
    });
  });

  it("keeps the first sentence of every explanation from repeating its message (clearest cases)", () => {
    // A pass is not proof: no word count separates a rewording from a shared topic, so review is the guard.
    // The highest is `cache.single-instance`, at 0.31: it repeats the nouns and adds a share.
    const MAX_SHARED_WORDS_RATIO = 0.32;
    const STOP_WORDS = new Set(
      "a an the this that these those it its is are was were be been to of in on at by for with and or but so as if then than from into onto not no".split(
        " ",
      ),
    );
    const toContentWords = (text: string) =>
      new Set(
        text
          .toLowerCase()
          .replace(/[^a-z0-9% ]+/g, " ")
          .split(/\s+/)
          .filter((word) => word !== "" && !STOP_WORDS.has(word))
          .map((word) => word.replace(/(ing|ed|es|s)$/, "")),
      );

    RULES.forEach((rule) => {
      const messageWords = toContentWords(rule.message);
      const firstSentence = rule.meaning.trim().split(/(?<=[.!?])\s+/)[0] ?? "";
      const sentenceWords = toContentWords(firstSentence);
      const sharedCount = [...messageWords].filter((word) => sentenceWords.has(word)).length;
      const unionCount = messageWords.size + sentenceWords.size - sharedCount;
      const sharedRatio = unionCount === 0 ? 0 : sharedCount / unionCount;

      expect(sharedRatio, rule.id).toBeLessThan(MAX_SHARED_WORDS_RATIO);
    });
  });

  it("silent-loss: nothing when the caller declared it awaits the publish", () => {
    /*
     * The discriminator, and the reason the rule exists. An `async` edge the
     * caller awaits propagates the failure exactly as a `sync` one does —
     * `awaitedEdges` includes it — so the loss is already in the caller's
     * error rate and already on the board. Invisibility is the finding, not the
     * loss, and this design has the same loss.
     */
    expect(firedOn(firedAndForgotten(1, { awaited: true }), 1)).not.toContain("async.silent-loss");
  });

  it("silent-loss: nothing about an unwatched edge into something with room", () => {
    // Fire-and-forget is not the defect. Without this the rule would fire on
    // every async edge in every design that has one.
    expect(firedOn(firedAndForgotten(8), 1)).not.toContain("async.silent-loss");
  });

  it("silent-loss: nothing about an edge out of a queue into a consumer that falls behind", () => {
    // A69. The buffer holds what its consumer cannot take, so the work waits
    // rather than goes. `queue.consumer-cannot-keep-up` says so, and this rule
    // firing beside it would say the opposite about the same edge.
    const found = firedOn(queueChain(3), 1);

    expect(found).toContain("queue.consumer-cannot-keep-up");
    expect(found).not.toContain("async.silent-loss");
  });

  it("leaves a freshly seeded design alone", () => {
    // The first thing anyone sees. A tool that greets an empty canvas with
    // findings is a tool whose findings get ignored.
    expect(firedOn(design([CLIENT], []))).toEqual([]);
  });
});

describe.each(CASES)("$ruleId", ({ ruleId, repair, trips, repaired }) => {
  it("fires on a design that has the problem", () => {
    expect(firedOn(trips.design, trips.trafficFactor, trips.workload)).toContain(ruleId);
  });

  it(`goes quiet once you ${repair}`, () => {
    expect(firedOn(repaired.design, repaired.trafficFactor, repaired.workload)).not.toContain(
      ruleId,
    );
  });
});

/**
 * The discriminations that are not repairs.
 *
 * Each of these is a design the rule must stay silent on for a reason other
 * than "the problem was fixed" — a neighbouring case it would be easy to catch
 * by accident. These are where a rule stops being a second way of saying
 * "something is busy".
 */
describe("what the rules deliberately do not say", () => {
  it("fixed-fleet: nothing about a saturated STORE, which cannot answer a spike by growing", () => {
    // A relational primary does not scale out, which is that component's own
    // headline caveat — so advising a policy to grow would be advice to do the
    // thing the registry says does not work. `spof.single-instance-store`
    // speaks for a store instead.
    expect(solvedOn(chain(40, 1), 8).nodes["db"]?.status).toBe("saturated");
    const found = firedOn(chain(40, 1), 8);

    expect(found).not.toContain("scale.fixed-fleet-saturated");
    expect(found).toContain("spof.single-instance-store");
  });

  it("fixed-fleet: nothing about a fixed tier that is comfortably below its ceiling", () => {
    // Being fixed is not the finding. Running out while fixed is.
    expect(firedOn(chain(1, 8), 0.5)).not.toContain("scale.fixed-fleet-saturated");
  });

  it("spof: nothing about a single-replica stateless service", () => {
    // One app server is a number you change on the node face, and often the
    // right call. One datastore is a different kind of decision.
    const stateless = design([CLIENT, api(1)], [edge("client-api", "client", "api")]);

    expect(firedOn(stateless, 0)).not.toContain("spof.single-instance-store");
  });

  it("retry: nothing about a plain edge carrying no retry", () => {
    expect(firedOn(chain(6, 4))).not.toContain("retry.without-timeout");
  });

  it("cache.on-write-path: nothing about a cache in front of reads", () => {
    // The whole point of a cache. Same topology as the tripping case, one
    // request class, and it is a good design rather than a repaired bad one.
    const readsOnly = cachedStore(cache(3));

    expect(firedOn(readsOnly, 1)).not.toContain("cache.on-write-path");
  });

  it("cache.on-write-path: nothing about a write request class that carries no traffic", () => {
    /*
     * A traffic class somebody has parked. Declaring a request class at a rate of
     * zero is a real thing to author — it is how you turn one on later — and
     * the rule promised the user that "every one of those writes still
     * reaches the datastore behind it" when there were none of them.
     *
     * Same topology and the same declared kinds as the tripping case, so what
     * is being tested is the RATE and nothing else.
     */
    const parked: WorkloadInput = {
      rps: 2000,
      requestClasses: [
        { id: "reads", label: "Reads", entryNodeId: "client", traffic: { share: 1 } },
        {
          id: "writes",
          label: "Writes",
          entryNodeId: "client",
          traffic: { share: 0 },
          kind: "write",
        },
      ],
    };

    expect(firedOn(cachedStore(cache(3)), 1, parked)).not.toContain("cache.on-write-path");
    // The same request class with traffic in it still trips, or this passes for the
    // wrong reason — a topology that could never have fired either way.
    expect(firedOn(cachedStore(cache(3)), 1, READ_WRITE)).toContain("cache.on-write-path");
  });

  it("cache.on-write-path: says nothing different when the slider is at zero", () => {
    // The declared rate, never the resolved one. Reading resolved rates would
    // silence every kind-based rule at a traffic factor of zero, which is a
    // slider position rather than a fact about the design.
    expect(firedOn(cachedStore(cache(3)), 0, READ_WRITE)).toContain("cache.on-write-path");
  });

  it("spof: nothing about a single-replica cache, which is a different finding", () => {
    // The arm that moved. A cache is reconstructible from the source of truth
    // — that is what makes it a cache — so "losing it loses the data" was the
    // one member of the old four-archetype list being told something untrue.
    // Both rules firing on one node would also be two findings for one
    // decision, which is why this is a move rather than an addition.
    expect(firedOn(cachedStore(cache(1)), 1)).not.toContain("spof.single-instance-store");
  });

  it("cache.single-instance: nothing about a cache answering few of the reads", () => {
    // The discriminator, and the reason the rule needed `hitRate` rather than
    // topology alone. Same one instance, same position: at 0.3 the origin sees
    // 1.4x its read load if the cache goes, against nearly 7x at the default.
    // Without this the rule would be "you have one of something", which does
    // not tell a user whether it matters.
    const marginal = cachedStore(cache(1, { hitRate: 0.3 }));

    expect(firedOn(marginal, 1)).not.toContain("cache.single-instance");
  });

  it("cache.single-instance: nothing about a cache with nothing behind it", () => {
    // The reason this rule matches the miss edge and not the cache. Its claim
    // is that the reads land on the origin, and a cache nobody connected a
    // store to has no origin for them to land on — the sentence would be
    // about nothing. A half-drawn design is allowed to be half-drawn
    // (invariant 6); what it must not draw is a finding that is vacuously
    // true, which is the failure mode the whole corpus is written against.
    const dangling = design([CLIENT, cache(1)], [edge("client-cache", "client", "cache")]);

    expect(firedOn(dangling, 1)).not.toContain("cache.single-instance");
  });

  it("cache.on-write-path: nothing about a cache with nothing behind it", () => {
    /*
     * The split. This rule's message promises that "every one of those writes
     * still reaches the datastore behind it", and on a terminal cache the
     * writes reach nothing — the cache is where the data lives.
     * `cache.is-the-store` is that finding, and the two must not both fire on
     * one edge or the user gets two repairs for one drawing.
     */
    const terminal = design([CLIENT, cache(3)], [edge("client-cache", "client", "cache")]);

    expect(firedOn(terminal, 1, READ_WRITE)).not.toContain("cache.on-write-path");
  });

  it("cache.is-the-store: nothing about a cache that has a store behind it", () => {
    // The other direction of the same split.
    expect(firedOn(cachedStore(cache(3)), 1, READ_WRITE)).not.toContain("cache.is-the-store");
  });

  it("cache.is-the-store: nothing about a terminal store, which is not a cache", () => {
    // What the repair points at. `keyvalue-store` is the same engine with the
    // same numbers and a `datastore` archetype, so writes landing in it are
    // writes landing where they live.
    const keyvalue = design(
      [CLIENT, { id: "kv", componentId: "keyvalue-store", replicas: 3 }],
      [edge("client-kv", "client", "kv")],
    );

    expect(firedOn(keyvalue, 1, READ_WRITE)).not.toContain("cache.is-the-store");
  });

  it("cache.on-write-path: nothing about writes going to a store", () => {
    // Writes reaching a datastore is where writes are supposed to go. The rule
    // is about what receives them, not about their existence — without this it
    // would be a rule that fires on every design that writes anything.
    const direct = design([CLIENT, store(3)], [edge("client-db", "client", "db")]);

    expect(firedOn(direct, 1, READ_WRITE)).not.toContain("cache.on-write-path");
  });

  it("cache.on-write-path: nothing when the workload declares no writes", () => {
    // `carriesKind` reads an absent `carries` as every declared request class, so an
    // unrestricted edge into a cache would match a write if one existed. None
    // does here, and "no writes to misroute" is the honest silence.
    const unrestricted = cachedStore(cache(3));
    const readsOnly: WorkloadInput = {
      rps: 2000,
      requestClasses: [
        { id: "reads", label: "Reads", entryNodeId: "client", traffic: { share: 1 } },
      ],
    };

    expect(firedOn(unrestricted, 1, readsOnly)).not.toContain("cache.on-write-path");
  });

  it("sync.no-timeout: nothing until the downstream service is actually saturated", () => {
    expect(firedOn(chain(6, 1), 1)).not.toContain("sync.without-timeout-into-saturated");
  });

  it("sync.no-timeout: fires on a saturated node behind a caller whose pool never binds", () => {
    // 2,048 threads a replica on the api, so it sends the store all of its
    // traffic and the store saturates.
    const wideCaller = design(
      [CLIENT, { ...api(6), params: { concurrency: 2048 } }, store(1)],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    );

    expect(firedOn(wideCaller, 8)).toContain("sync.without-timeout-into-saturated");
  });

  it("sync.no-timeout: nothing when the caller bounds its own wait", () => {
    // The other repair. Scaling the downstream service is one fix; a timeout is the other,
    // and the rule has to accept both or it is really a rule about capacity.
    expect(firedOn(chain(6, 1, { timeoutMs: 50 }), 8)).not.toContain(
      "sync.without-timeout-into-saturated",
    );
  });

  it("thread-pool-full-utilisation-low: nothing about a service that is simply busy", () => {
    // Six replicas at 8x is 89% — genuinely working, and blocked on the slow
    // store as well. The rule has to tell those apart or it is a second
    // saturation chip.
    const busy = solvedOn(chain(6, SLOW_STORE.replicas, {}, SLOW_STORE.params), 8).nodes["api"];
    expect(busy?.status).toBe("queueing");
    expect(busy?.utilisation).toBeGreaterThanOrEqual(0.7);
    expect(firedOn(chain(6, SLOW_STORE.replicas, {}, SLOW_STORE.params), 8)).not.toContain(
      "service.thread-pool-full-utilisation-low",
    );
  });

  it("thread-pool-full-utilisation-low: fires on a proxy holding synchronous calls open too, not just a service", () => {
    // The rule shipped in Phase 3 against `archetype: service` alone, before
    // `load-balancer` existed as a concurrency-bound proxy — same shape
    // as the CASES entry above, a load balancer standing in for the app
    // server it fixes low on concurrency.
    const proxyBlocked = design(
      [
        CLIENT,
        { id: "lb", componentId: "load-balancer", replicas: 20, params: { concurrency: 32 } },
        store(SLOW_STORE.replicas, SLOW_STORE.params),
      ],
      [edge("client-lb", "client", "lb"), edge("lb-db", "lb", "db", { fanout: 3 })],
    );

    expect(firedOn(proxyBlocked, 8)).toContain("service.thread-pool-full-utilisation-low");
  });

  it("hot-partition: nothing about an evenly distributed store at the same load", () => {
    // The discriminator. Without it this is another way of saying "busy".
    const even = design([CLIENT, store(2, { keySkew: 0 })], [edge("client-db", "client", "db")]);

    expect(solvedOn(even, 8).nodes["db"]?.status).toBe("healthy");
    expect(firedOn(even, 8)).not.toContain("datastore.hot-shard");
  });

  it("hot-partition: nothing about a skewed store nobody is using", () => {
    const idle = design([CLIENT, store(2, { keySkew: 0.8 })], [edge("client-db", "client", "db")]);

    expect(solvedOn(idle, 0).nodes["db"]?.skewPenalty).toBeGreaterThanOrEqual(1.5);
    expect(firedOn(idle, 0)).not.toContain("datastore.hot-shard");
  });

  it("hot-partition: still fires when skew compounds a store that is overloaded anyway", () => {
    // The case the previous match clause went quiet on: at 8× this store is
    // over its ceiling even on the even-key counterfactual, so a bound on the
    // even-key utilisation stopped matching at exactly the loads where the
    // skew does the most damage. The penalty RATIO does not care how
    // overloaded the baseline is.
    const compounded = design(
      [CLIENT, store(2, { keySkew: 0.8 })],
      [edge("client-db", "client", "db")],
    );

    expect(firedOn(compounded, 16)).toContain("datastore.hot-shard");
  });

  it("hot-partition: nothing about an overloaded store with an even key", () => {
    // With an even key the hottest shard's ceiling is the fleet's own, so the
    // penalty stays 1 however overloaded the store is.
    const evenlyKeyed = design(
      [CLIENT, store(2, { keySkew: 0 })],
      [edge("client-db", "client", "db")],
    );

    expect(solvedOn(evenlyKeyed, 16).nodes["db"]?.status).toBe("saturated");
    expect(firedOn(evenlyKeyed, 16)).not.toContain("datastore.hot-shard");
  });

  it("fanout: nothing about fan-out into something with room", () => {
    expect(firedOn(chain(6, ROOMY_STORE_REPLICAS), 8)).not.toContain(
      "fan-out.into-loaded-dependency",
    );
  });

  it("retry-storm: nothing when no edge is actually amplifying", () => {
    // The discriminator. Amplification is 1 with no retry declared, so without
    // this the rule would be a third way of saying "the store is full".
    expect(solvedOn(chain(6, 1), 8).nodes["db"]?.status).toBe("saturated");
    expect(firedOn(chain(6, 1), 8)).not.toContain("retry.storm");
  });

  it("retry-storm: nothing while retries land somewhere with room", () => {
    // Attempts alone are not a storm. The claim is about retried load arriving
    // at a node that cannot take it.
    expect(firedOn(chain(6, 8, { retry: { attempts: 3 } }), 1)).not.toContain("retry.storm");
  });

  it("replicas-share-deployment: nothing about a single replica, even inside a deployment group", () => {
    // `replicas: { eq: 1 }` is `spof.single-instance-store`'s own territory — a
    // lone instance has nowhere to fail over to regardless of what box it
    // sits in. This rule's claim is specifically about REPLICATION being
    // undermined, which a single replica has none of to undermine.
    const soloInGroup: Design = {
      ...design([CLIENT, store(1)], [edge("client-db", "client", "db")]),
      groups: [{ id: "az-1", label: "AZ 1", tags: ["deployment"], childIds: ["db"] }],
    };

    expect(firedOn(soloInGroup, 0)).not.toContain("spof.replicas-share-deployment");
  });

  it("replicas-share-deployment: nothing about replicas in a group carrying an unrelated tag", () => {
    // The tag is what makes the group mean "deployment unit" at all — a group
    // tagged `ownership` says who is on the hook, not what fails together.
    const ownershipGroup: Design = {
      ...design([CLIENT, store(3)], [edge("client-db", "client", "db")]),
      groups: [
        {
          id: "team-payments",
          label: "Payments",
          tags: [],
          owners: ["Payments"],
          childIds: ["db"],
        },
      ],
    };

    expect(firedOn(ownershipGroup, 0)).not.toContain("spof.replicas-share-deployment");
  });

  it("crosses-into-datastore: nothing when the caller shares the store's own ownership group", () => {
    const sameTeam: Design = {
      ...design(
        [CLIENT, api(1), sqlStore(1)],
        [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
      ),
      groups: [
        {
          id: "team-payments",
          label: "Payments",
          tags: [],
          owners: ["Payments"],
          childIds: ["api", "db"],
        },
      ],
    };

    expect(firedOn(sameTeam, 0)).not.toContain("ownership.crosses-into-datastore");
  });

  it("crosses-into-datastore: nothing when neither node carries an ownership tag at all", () => {
    expect(
      firedOn(
        design(
          [CLIENT, api(1), sqlStore(1)],
          [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
        ),
        0,
      ),
    ).not.toContain("ownership.crosses-into-datastore");
  });

  it("crosses-into-datastore: nothing when the crossing lands on a service, not a datastore", () => {
    // The claim is specifically about a datastore's own contract being
    // skipped — crossing into another team's app server is a different
    // question this rule does not ask.
    const intoService: Design = {
      ...design([CLIENT, api(1)], [edge("client-api", "client", "api")]),
      groups: [
        {
          id: "team-checkout",
          label: "Checkout",
          tags: [],
          owners: ["Checkout"],
          childIds: ["client"],
        },
        {
          id: "team-payments",
          label: "Payments",
          tags: [],
          owners: ["Payments"],
          childIds: ["api"],
        },
      ],
    };

    expect(firedOn(intoService, 0)).not.toContain("ownership.crosses-into-datastore");
  });

  it("cross-zone-sync-call: nothing once the crossing edge is async", () => {
    // The same crossing as the trips case, mode alone changed — isolating
    // that `mode` is actually load-bearing in the match, not `crossesGroup`
    // firing on its own.
    const asyncCrossing: Design = {
      ...design(
        [CLIENT, api(1), { id: "downstream", componentId: "app-server", replicas: 1 }],
        [
          edge("client-api", "client", "api"),
          edge("api-downstream", "api", "downstream", { mode: "async" }),
        ],
      ),
      groups: [
        { id: "zone-a", label: "Zone A", tags: ["trust-zone"], childIds: ["client", "api"] },
        { id: "zone-b", label: "Zone B", tags: ["trust-zone"], childIds: ["downstream"] },
      ],
    };

    expect(firedOn(asyncCrossing, 0)).not.toContain("network.cross-zone-sync-call");
  });

  it("cross-zone-sync-call: nothing when both ends share the same trust zone", () => {
    const sameZone: Design = {
      ...design(
        [CLIENT, api(1), { id: "downstream", componentId: "app-server", replicas: 1 }],
        [edge("client-api", "client", "api"), edge("api-downstream", "api", "downstream")],
      ),
      groups: [
        {
          id: "zone-a",
          label: "Zone A",
          tags: ["trust-zone"],
          childIds: ["client", "api", "downstream"],
        },
      ],
    };

    expect(firedOn(sameZone, 0)).not.toContain("network.cross-zone-sync-call");
  });

  it("cross-zone-sync-call: nothing when neither node carries a trust-zone tag at all", () => {
    const untagged = design(
      [CLIENT, api(1), { id: "downstream", componentId: "app-server", replicas: 1 }],
      [edge("client-api", "client", "api"), edge("api-downstream", "api", "downstream")],
    );

    expect(firedOn(untagged, 0)).not.toContain("network.cross-zone-sync-call");
  });

  it("cross-zone-sync-call: nothing once the hop has a price", () => {
    // A19. The first repair `howToFix` names records a fact rather than
    // changing the design, and a hop priced at zero is still a stated price.
    const pricedAt = (networkMs: number): Design => ({
      ...design(
        [CLIENT, api(1), { id: "downstream", componentId: "app-server", replicas: 1 }],
        [
          edge("client-api", "client", "api"),
          edge("api-downstream", "api", "downstream", { networkMs }),
        ],
      ),
      groups: [
        { id: "zone-a", label: "Zone A", tags: ["trust-zone"], childIds: ["client", "api"] },
        { id: "zone-b", label: "Zone B", tags: ["trust-zone"], childIds: ["downstream"] },
      ],
    });

    expect(firedOn(pricedAt(30), 0)).not.toContain("network.cross-zone-sync-call");
    expect(firedOn(pricedAt(0), 0)).not.toContain("network.cross-zone-sync-call");
  });
});

/**
 * The product audit's own designs, where two rules read the traffic an edge does not carry.
 * `docs/evidence/scope-product-audit.md`, A34 and A42.
 */
describe("the request types that reach an edge, on the audit's designs", () => {
  const auditDesign = (fileName: string) => {
    const path = join(
      import.meta.dirname,
      "..",
      "..",
      "docs",
      "evidence",
      "testbeds",
      "product-audit",
      fileName,
    );
    const document = parseDesignText(readFileSync(path, "utf8")).document;
    const workload = toWorkload(document);
    if (workload === undefined) throw new Error(`${fileName} declares no workload`);

    return { design: fromDesignDocument(document), workload };
  };

  it("A34: cache.on-write-path says nothing on option R, where no write reaches the cache", () => {
    const optionR = auditDesign("home-feed-fan-out-on-read.design.yaml");

    expect(
      optionR.workload.requestClasses.some((requestClass) => requestClass.kind === "write"),
    ).toBe(true);
    expect(firedOn(optionR.design, 1, optionR.workload)).not.toContain("cache.on-write-path");
  });

  it("A42: retry.without-timeout fires when only a type that never arrives has a timeout", () => {
    const checkout = auditDesign("checkout-sync.design.yaml");
    const withTimeoutOnStatusOnly: Design = {
      ...checkout.design,
      edges: checkout.design.edges.map((each) =>
        each.id === "payments-provider"
          ? { ...each, timeoutMs: { byRequestClass: { status: 2500 } } }
          : each,
      ),
    };

    expect(firedOn(checkout.design, 1, checkout.workload)).not.toContain("retry.without-timeout");
    expect(firedOn(withTimeoutOnStatusOnly, 1, checkout.workload)).toContain(
      "retry.without-timeout",
    );
  });
});

/**
 * The archetypes a rule names, actually reachable.
 *
 * `spof.single-instance-store` matched `[datastore, cache, queue, stream]` from
 * Phase 3, and until Phase 4.5 `queue` and `stream` named nothing a design could
 * contain — the registry shipped four archetypes of the seven the solver
 * simulates. A matcher arm no component can satisfy is the defect `CLAUDE.md`
 * keeps flagging on `inGroup`: it reads as coverage and tests as nothing.
 *
 * Filling them cost the rule its fourth arm. The two archetypes just made
 * reachable are the two its message fits best, which left `cache` as the only
 * member being told something false about itself — see the silence for it
 * above, and `cache.single-instance`, which took it.
 */
describe("a rule matching a whole archetype list", () => {
  it("spof: fires on a single-instance queue, not only on a store", () => {
    const singleBroker = design(
      [CLIENT, api(3), { id: "q", componentId: "queue", replicas: 1 }],
      [edge("client-api", "client", "api"), edge("api-q", "api", "q", { mode: "async" })],
    );

    expect(firedOn(singleBroker, 0)).toContain("spof.single-instance-store");
  });

  it("spof: fires on a single-instance stream too", () => {
    const singleLog = design(
      [CLIENT, api(3), { id: "log", componentId: "event-stream", replicas: 1 }],
      [edge("client-api", "client", "api"), edge("api-log", "api", "log", { mode: "async" })],
    );

    expect(firedOn(singleLog, 0)).toContain("spof.single-instance-store");
  });

  it("spof: says nothing once the broker is replicated", () => {
    const replicated = design(
      [CLIENT, api(3), { id: "q", componentId: "queue", replicas: 3 }],
      [edge("client-api", "client", "api"), edge("api-q", "api", "q", { mode: "async" })],
    );

    expect(firedOn(replicated, 0)).not.toContain("spof.single-instance-store");
  });
});
