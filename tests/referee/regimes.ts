import { loadComponentRegistry } from "kzkt/registry/loader";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * The small designs that the referee runs. Each one is a service graph that the
 * simulation runs and that the solver solves, so the two answers start from the
 * same inputs. `docs/reference/MODEL.md` §9 holds the error of each one.
 */

export const DEAD_COMPONENT_ID = "referee.dead";

/** What a design checks. Each subject has a test file of its own, which keeps each file short. */
export const REGIME_SUBJECTS = ["control", "composition", "fan-out", "shares", "limits"] as const;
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
  retryBudget?: number;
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
  /** The first service is the entry, and its figures are the ones the table holds. */
  services: ServiceSpec[];
  rps: number;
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

const registryComponents = loadComponentRegistry();
const appServer = registryComponents.get("compute.app_server");
if (!appServer) throw new Error("the registry has no compute.app_server");

export const refereeComponents: ReadonlyMap<string, ComponentDefinition> = new Map([
  ...registryComponents,
  [
    DEAD_COMPONENT_ID,
    { ...appServer, id: DEAD_COMPONENT_ID, capacity: { ...appServer.capacity, baseErrorRate: 1 } },
  ],
]);

export const toNode = (service: ServiceSpec): NodeInstance => ({
  id: service.id,
  component: service.isDead === true ? DEAD_COMPONENT_ID : service.component,
  replicas: service.replicas,
  label: service.id,
  ...(service.params === undefined ? {} : { params: service.params }),
});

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
  component: "compute.app_server",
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
/** For a fan-out of 10: the target then gets 1,000 rps, a third of its rate. */
const fanOutLoad = { rps: 100, seconds: 630, warmUpSeconds: 30 };
const threeCalls = [call("b"), call("c"), call("d")];
const threeTargets = [
  service("b"),
  service("c", [], { params: timed(20, 60) }),
  service("d", [], { params: timed(30, 90) }),
];

const stall = (retryBudget?: number): Regime => ({
  name: retryBudget === undefined ? "stall" : "stall-with-budget",
  subject: "limits",
  about:
    retryBudget === undefined
      ? "api -> db, 3 attempts, 40 ms timeout. The db starts no work from second 20 to second 22."
      : `The same, with a retry budget of ${String(retryBudget)}.`,
  services: [
    service(
      "api",
      [
        call("db", {
          timeoutMs: 40,
          attempts: 3,
          ...(retryBudget === undefined ? {} : { retryBudget }),
        }),
      ],
      { replicas: 4 },
    ),
    service("db", [], { component: "storage.sql" }),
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
        component: "cache.redis",
      }),
      service("db", [], { component: "storage.sql" }),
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
    name: "back-pressure",
    subject: "limits",
    about:
      "a calls a search index, at 120% of the rate of the index. The threads of a fill, and a refuses.",
    services: [service("a", [call("b")]), service("b", [], { component: "storage.search" })],
    rps: 2400,
    seconds: 90,
    warmUpSeconds: 30,
  },
  {
    name: "over-rate",
    subject: "limits",
    about: "One app server at 120% of its rate. Its queue and its threads fill.",
    services: [service("a")],
    rps: 3600,
    seconds: 90,
    warmUpSeconds: 30,
  },
  stall(),
  stall(0.1),
];
