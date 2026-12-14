import { buildComponentRegistry } from "kzkt/registry/loader";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * The small designs that the event simulation runs. Each one is a service graph that the
 * simulation runs and that the solver solves, so the two answers start from the
 * same inputs. `docs/reference/MODEL.md` §9 holds the error of each one.
 */

export const DEAD_COMPONENT_ID = "event-simulation.dead";
/** An App Server with no queue. Only the testbeds of `docs/evidence/testbeds/concurrency-ceiling` use it. */
export const NO_QUEUE_COMPONENT_ID = "event-simulation.no-queue";

/** What a design checks. Each subject has a test file of its own, which keeps each file short. */
export const REGIME_SUBJECTS = [
  "control",
  "composition",
  "fan-out",
  "shares",
  "limits",
  "shared-store",
] as const;
export type RegimeSubject = (typeof REGIME_SUBJECTS)[number];

export interface CallSpec {
  target: string;
  /** The share of the requests that make the call. */
  probability: number;
  /** How many calls such a request makes. */
  count: number;
  timeoutMs?: number;
  attempts?: number;
  /** The most retries, as a share of the first attempts. */
  retryBudgetShare?: number;
  /** A cache states the share with its hit rate, so the edge states nothing. */
  isCacheMiss?: boolean;
}

export interface ServiceSpec {
  id: string;
  component: string;
  replicas: number;
  params?: Record<string, number>;
  calls: CallSpec[];
  callOrder: "sequence" | "parallel";
  isDead?: boolean;
  /** A token bucket in front of the service, with a depth of one second of this rate. */
  rateLimitRps?: number;
}

/** A service that starts no work between two seconds of the run. */
export interface Stall {
  serviceId: string;
  fromSecond: number;
  toSecond: number;
}

export interface Regime {
  name: string;
  subject: RegimeSubject;
  about: string;
  /** Without `entryShares`, the first service is the only entry. The table holds the figures of each entry. */
  services: ServiceSpec[];
  rps: number;
  /** The services that the traffic arrives at, and the share of `rps` that each one gets. */
  entryShares?: Readonly<Record<string, number>>;
  /**
   * Exponential service times with the mean of the log-normal ones. Only the
   * check against the exact answer uses them, because that answer holds for
   * exponential service times and no others.
   */
  serviceTimes?: "log-normal" | "exponential";
  seconds: number;
  warmUpSeconds: number;
  stall?: Stall;
  /**
   * How much the work of one request agrees between the services, from 0 to 1.
   * A request that is slow at one service is then slow at the others. Each
   * service keeps its own p50 and p99.
   */
  correlation?: number;
}

const registryComponents = buildComponentRegistry();
const appServer = registryComponents.get("app-server");
if (!appServer) throw new Error("the registry has no app-server");

export const eventSimulationComponents: ReadonlyMap<string, ComponentDefinition> = new Map([
  ...registryComponents,
  [
    DEAD_COMPONENT_ID,
    { ...appServer, id: DEAD_COMPONENT_ID, baseline: { ...appServer.baseline, baseErrorRate: 1 } },
  ],
  [
    NO_QUEUE_COMPONENT_ID,
    {
      ...appServer,
      id: NO_QUEUE_COMPONENT_ID,
      baseline: { ...appServer.baseline, queueCapacity: 0, shedAbove: 1 },
    },
  ],
]);

export const toNode = (service: ServiceSpec): NodeInstance => ({
  id: service.id,
  componentId: service.isDead === true ? DEAD_COMPONENT_ID : service.component,
  replicas: service.replicas,
  label: service.id,
  ...(service.params === undefined ? {} : { params: service.params }),
  ...(service.rateLimitRps === undefined ? {} : { rateLimitRps: service.rateLimitRps }),
});

/** Each entry of a regime, and the share of its traffic that arrives there. */
export const regimeEntries = (regime: Regime): [string, number][] =>
  regime.entryShares === undefined
    ? [[regime.services[0]?.id ?? "", 1]]
    : Object.entries(regime.entryShares);

/** A call that only a share of the requests makes, which a design can state two ways. */
export const isRareCall = (call: CallSpec): boolean =>
  call.probability < 1 && call.isCacheMiss !== true;

export const hasRareCall = (regime: Regime): boolean =>
  regime.services.some((service) => service.calls.some(isRareCall));

const service = (
  id: string,
  calls: CallSpec[] = [],
  rest: Partial<Omit<ServiceSpec, "id" | "calls">> = {},
): ServiceSpec => ({
  id,
  component: "app-server",
  replicas: 1,
  calls,
  callOrder: "sequence",
  ...rest,
});

const call = (target: string, rest: Partial<Omit<CallSpec, "target">> = {}): CallSpec => ({
  target,
  probability: 1,
  count: 1,
  ...rest,
});

const timed = (p50Ms: number, p99Ms: number): Record<string, number> => ({
  serviceTimeP50Ms: p50Ms,
  serviceTimeP99Ms: p99Ms,
});

const quietLoad = { rps: 300, seconds: 330, warmUpSeconds: 30 };
/**
 * 4 servers at a mean service time of 30 ms. The designs with them run for 900 s, because the
 * p99 near the rate changes by 20% from seed to seed in a short run.
 */
const fourServers = { ...timed(25.7, 93.5), replicaCapacityRps: 400 / 3 };
const poolRun = { seconds: 900, warmUpSeconds: 100 };
/** For a fan-out of 10: the target then gets 1,000 rps, a third of its rate. */
const fanOutLoad = { rps: 100, seconds: 630, warmUpSeconds: 30 };
const threeCalls = [call("b"), call("c"), call("d")];
const threeTargets = [
  service("b"),
  service("c", [], { params: timed(20, 60) }),
  service("d", [], { params: timed(30, 90) }),
];

/**
 * a and b each call one SQL store, at a rate that a and b offer apart. The
 * store serves 2,060 rps so that its servers come out whole: 16, at its mean
 * of 7.77 ms. At 2,000 the event simulation rounds 15.5 servers up and serves 3% more
 * than the board.
 */
export const sharedStoreRegime = (
  name: string,
  about: string,
  [aRps, bRps]: [number, number],
  [aThreads, bThreads]: [number, number],
): Regime => ({
  name,
  subject: "shared-store",
  about,
  services: [
    service("a", [call("db")], { params: { concurrency: aThreads } }),
    service("b", [call("db")], { params: { concurrency: bThreads } }),
    service("db", [], { component: "sql-store", params: { replicaCapacityRps: 2060 } }),
  ],
  rps: aRps + bRps,
  entryShares: { a: aRps / (aRps + bRps), b: bRps / (aRps + bRps) },
  seconds: 330,
  warmUpSeconds: 30,
});

const stall = (retryBudgetShare?: number): Regime => ({
  name: retryBudgetShare === undefined ? "stall" : "stall-with-budget",
  subject: "limits",
  about:
    retryBudgetShare === undefined
      ? "api -> db, 3 attempts, 40 ms timeout. The db starts no work from second 20 to second 22."
      : `The same, with a retry budget of ${String(retryBudgetShare)}.`,
  services: [
    service(
      "api",
      [
        call("db", {
          timeoutMs: 40,
          attempts: 3,
          ...(retryBudgetShare === undefined ? {} : { retryBudgetShare }),
        }),
      ],
      { replicas: 4 },
    ),
    service("db", [], { component: "sql-store" }),
  ],
  rps: 2000,
  seconds: 60,
  warmUpSeconds: 30,
  stall: { serviceId: "db", fromSecond: 20, toSecond: 22 },
});

export const REGIMES: readonly Regime[] = [
  ...[1500, 2400, 2700].map((rps) => ({
    name: `control-${String(rps)}`,
    subject: "control" as const,
    about: `One app server at ${String(Math.round(rps / 30))}% of its rate. The part of the model that already has a check.`,
    services: [service("a")],
    rps,
    seconds: 130,
    warmUpSeconds: 30,
  })),
  {
    name: "chain",
    subject: "composition",
    about: "a -> b -> c, one call each.",
    services: [service("a", [call("b")]), service("b", [call("c")]), service("c")],
    ...quietLoad,
  },
  {
    name: "chain-correlated",
    subject: "composition",
    about: "The same chain. A request that is slow at one service is slow at the others (0.8).",
    services: [service("a", [call("b")]), service("b", [call("c")]), service("c")],
    correlation: 0.8,
    ...quietLoad,
  },
  {
    name: "timeout-chain",
    subject: "composition",
    about: "The same chain, and a stops its wait for b after 70 ms. No retry.",
    services: [
      service("a", [call("b", { timeoutMs: 70 })]),
      service("b", [call("c")]),
      service("c"),
    ],
    ...quietLoad,
  },
  {
    name: "parallel-3",
    subject: "composition",
    about: "a calls b, c and d at the same time.",
    services: [service("a", threeCalls, { callOrder: "parallel" }), ...threeTargets],
    ...quietLoad,
  },
  {
    name: "sequence-3",
    subject: "composition",
    about: "a calls b, then c, then d.",
    services: [service("a", threeCalls), ...threeTargets],
    ...quietLoad,
  },
  {
    name: "parallel-x10",
    subject: "fan-out",
    about: "a calls b 10 times, at the same time.",
    services: [service("a", [call("b", { count: 10 })], { callOrder: "parallel" }), service("b")],
    ...fanOutLoad,
  },
  {
    name: "sequence-x10",
    subject: "fan-out",
    about: "a calls b 10 times, one call after the other.",
    services: [service("a", [call("b", { count: 10 })]), service("b")],
    ...fanOutLoad,
  },
  {
    name: "rare-call",
    subject: "shares",
    about: "1 request in 10 calls b, and b is slow.",
    services: [
      service("a", [call("b", { probability: 0.1 })]),
      service("b", [], { params: timed(40, 120) }),
    ],
    ...quietLoad,
  },
  {
    name: "rare-call-dead",
    subject: "shares",
    about: "The same, and b fails each request.",
    services: [
      service("a", [call("b", { probability: 0.1 })]),
      service("b", [], { params: timed(40, 120), isDead: true }),
    ],
    ...quietLoad,
  },
  {
    name: "cache",
    subject: "shares",
    about: "a -> cache -> db. The cache answers 85% itself.",
    services: [
      service("a", [call("cache")]),
      service("cache", [call("db", { probability: 0.15, isCacheMiss: true })], {
        component: "cache",
      }),
      service("db", [], { component: "sql-store" }),
    ],
    ...quietLoad,
  },
  {
    name: "held-slots",
    subject: "limits",
    about:
      "a has 128 request slots, and each request waits 1 s for b. Observation A3 of the product audit.",
    services: [
      service("a", [call("b")]),
      service("b", [], { replicas: 8, params: timed(1000, 2000) }),
    ],
    rps: 500,
    seconds: 120,
    warmUpSeconds: 30,
  },
  {
    name: "held-slots-parallel",
    subject: "limits",
    about: "a has 128 request slots, and each request waits 1 s for b, c and d at the same time.",
    services: [
      service("a", [call("b"), call("c"), call("d")], { callOrder: "parallel" }),
      ...["b", "c", "d"].map((id) => service(id, [], { replicas: 8, params: timed(1000, 2000) })),
    ],
    rps: 500,
    seconds: 120,
    warmUpSeconds: 30,
  },
  {
    name: "back-pressure",
    subject: "limits",
    about:
      "a calls a search index, at 120% of the rate of the index. The threads of a fill, and a refuses.",
    services: [service("a", [call("b")]), service("b", [], { component: "search-index" })],
    rps: 2400,
    seconds: 90,
    warmUpSeconds: 30,
  },
  ...[10, 11, 12].map((replicas) => ({
    name: `pool-on-a-full-store-${String(replicas)}`,
    subject: "limits" as const,
    about: `a has ${String(replicas)} replicas and calls a NoSQL store at 175% of its rate (§8 item 40).`,
    services: [
      service("a", [call("b")], { replicas }),
      service("b", [], { component: "nosql-store" }),
    ],
    rps: 21000,
    seconds: 90,
    warmUpSeconds: 30,
  })),
  ...[1, 2].map((attempts) => ({
    name: attempts === 1 ? "rate-limit" : "rate-limit-retried",
    subject: "limits" as const,
    about:
      attempts === 1
        ? "a calls b, and b states a rate limit of 100/s. a offers 123% of it."
        : "The same, and a tries each call twice.",
    services: [service("a", [call("b", { attempts })]), service("b", [], { rateLimitRps: 100 })],
    rps: 123,
    seconds: 330,
    warmUpSeconds: 30,
  })),
  {
    name: "over-rate",
    subject: "limits",
    about: "One app server at 120% of its rate. Its queue and its threads fill.",
    services: [service("a")],
    rps: 3600,
    seconds: 90,
    warmUpSeconds: 30,
  },
  {
    name: "narrow-pool",
    subject: "limits",
    about: "One service with 4 servers and 4 threads, at 75% of its rate. Item 24 of MODEL.md §8.",
    services: [service("a", [], { params: { ...fourServers, concurrency: 4 } })],
    rps: 100,
    ...poolRun,
  },
  {
    name: "narrow-pool-12",
    subject: "limits",
    about: "The same with 12 threads, at 90% of its rate.",
    services: [service("a", [], { params: { ...fourServers, concurrency: 12 } })],
    rps: 120,
    ...poolRun,
  },
  {
    name: "short-queue",
    subject: "limits",
    about: "4 servers, 8 threads and no queue, at 90% of its rate. Item 25 of MODEL.md §8.",
    services: [
      service("a", [], {
        component: NO_QUEUE_COMPONENT_ID,
        params: { ...fourServers, concurrency: 8 },
      }),
    ],
    rps: 120,
    ...poolRun,
  },
  {
    name: "narrow-pool-fleet",
    subject: "limits",
    about:
      "narrow-pool with 4 replicas, at 75% of their rate. The event simulation shares one queue between the replicas.",
    services: [service("a", [], { replicas: 4, params: { ...fourServers, concurrency: 4 } })],
    rps: 400,
    ...poolRun,
  },
  {
    name: "one-server",
    subject: "limits",
    about:
      "One service with 1 server and threads to spare, at 75% of its rate. It runs for 8 hours, because the p99 of one server changes by 18% from seed to seed in 1 hour.",
    services: [service("a", [], { params: { ...timed(25.7, 93.5), replicaCapacityRps: 100 / 3 } })],
    rps: 25,
    seconds: 28_800,
    warmUpSeconds: 100,
  },
  {
    name: "short-queue-over",
    subject: "limits",
    about:
      "a calls a store with 4 servers, 36 threads and no queue, at 150% of the rate of the store. The store refuses, and a has threads to spare.",
    services: [
      service("a", [call("b")]),
      service("b", [], {
        component: NO_QUEUE_COMPONENT_ID,
        params: { ...fourServers, concurrency: 36 },
      }),
    ],
    rps: 200,
    ...poolRun,
  },
  {
    name: "held-threads",
    subject: "limits",
    about:
      "a has 4 servers and 10 threads, and each request then waits 52 ms for b. At 80% of the rate of a.",
    services: [
      service("a", [call("b")], { params: { ...fourServers, concurrency: 10 } }),
      service("b", [], { replicas: 4, params: timed(50, 100) }),
    ],
    rps: 320 / 3,
    ...poolRun,
  },
  {
    name: "held-threads-over",
    subject: "limits",
    about: "The same, at 90% of the rate of a. The threads of a are then too few.",
    services: [
      service("a", [call("b")], { params: { ...fourServers, concurrency: 10 } }),
      service("b", [], { replicas: 4, params: timed(50, 100) }),
    ],
    rps: 120,
    ...poolRun,
  },
  {
    name: "pool-wait",
    subject: "limits",
    about:
      "a has 15 threads and more servers than threads, and calls b. At 90% of its threads. Item 28 of MODEL.md §8.",
    services: [
      service("a", [call("b")], { params: { concurrency: 15 } }),
      service("b", [], { params: timed(25.7, 93.5) }),
    ],
    rps: 306,
    ...poolRun,
  },
  stall(),
  stall(0.1),
  {
    ...sharedStoreRegime(
      "shared-store-wide",
      "a offers 1,500 rps on 512 threads, b 900 on 128, and the store serves 2,060. The wide pool of a takes most of the store. It runs for 960 s, because b is near the edge of its pool and its errors vary from seed to seed.",
      [1500, 900],
      [512, 128],
    ),
    seconds: 960,
  },
  sharedStoreRegime(
    "shared-store-narrow",
    "The same with 32 threads at a. The narrow pool of a refuses, and b gets what it asks.",
    [1500, 900],
    [32, 128],
  ),
  sharedStoreRegime(
    "shared-store-even",
    "The same with 128 threads at each.",
    [1500, 900],
    [128, 128],
  ),
  sharedStoreRegime(
    "shared-store-saturated",
    "a and b each offer 3,000 rps on 128 threads. Both pools stay full.",
    [3000, 3000],
    [128, 128],
  ),
  sharedStoreRegime(
    "shared-store-quiet",
    "a offers 600 rps and b 500, below the rate of the store. No caller waits.",
    [600, 500],
    [128, 128],
  ),
  sharedStoreRegime(
    "shared-store-unequal",
    "a and b each offer 2,000 rps, on 2,048 threads at a and 512 at b. The store refuses half of the calls. Item 26 of MODEL.md §8.",
    [2000, 2000],
    [2048, 512],
  ),
];
