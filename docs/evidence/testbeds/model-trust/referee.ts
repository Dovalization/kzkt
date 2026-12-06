// A referee for the solver. It runs a seeded simulation of a small service graph, solves the
// same design, and prints the two answers side by side. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/referee.ts            each regime
//   pnpm exec tsx docs/evidence/testbeds/model-trust/referee.ts stall      one regime, by name
//   pnpm exec tsx docs/evidence/testbeds/model-trust/referee.ts chain 7    another seed
//
// `scope-model-trust.md` holds the results. ADR-010 rules a simulation out as the SOLVER. This
// file is an instrument, as `tests/queueing-closed-form.test.ts` is for one node.
//
// What the simulation is. Each service has parallel servers for its own work and request slots
// for the requests that it holds. A request takes a slot, waits for a server, does its own work,
// frees the server, makes its calls, and then frees the slot. Service times are log-normal
// through the p50 and the p99 that the solver resolves. A caller that times out stops waiting,
// and the target still does the work. A retry starts at once, because the model has no backoff.
import { loadComponentRegistry } from "kzkt/registry/loader";
import { resolveCapacity, solve } from "kzkt/simulation/solver";
import { createDefaultWorkload } from "kzkt/simulation/workload";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { NodeState } from "kzkt/simulation/output";

const Z99 = 2.3263478740408408;
const DEAD_COMPONENT_ID = "probe.dead";

interface CallSpec {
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

interface ServiceSpec {
  id: string;
  component: string;
  replicas: number;
  params?: Record<string, number>;
  calls: CallSpec[];
  callOrder: "sequence" | "parallel";
  isDead?: boolean;
}

interface Stall {
  serviceId: string;
  fromSecond: number;
  toSecond: number;
}

interface Regime {
  name: string;
  about: string;
  services: ServiceSpec[];
  rps: number;
  seconds: number;
  warmUpSeconds: number;
  stall?: Stall;
  /**
   * How much the work of one request agrees between the services, from 0 to 1. A request that is
   * slow at one service is then slow at the others. Each service keeps its own p50 and p99.
   */
  correlation?: number;
}

interface Measured {
  offeredRps: number;
  answeredRps: number;
  errorRate: number;
  p50Ms: number;
  p99Ms: number;
  /** For each 5 seconds: what the service was offered, and the share that it answered. */
  timeline: { second: number; offeredRps: number; answered: number }[];
}

const baseComponents = loadComponentRegistry();
const appServer = baseComponents.get("compute.app_server");
if (!appServer) throw new Error("the registry has no compute.app_server");
const components: ReadonlyMap<string, ComponentDefinition> = new Map([
  ...baseComponents,
  [
    DEAD_COMPONENT_ID,
    { ...appServer, id: DEAD_COMPONENT_ID, capacity: { ...appServer.capacity, baseErrorRate: 1 } },
  ],
]);

const toNode = (service: ServiceSpec): NodeInstance => ({
  id: service.id,
  component: service.isDead === true ? DEAD_COMPONENT_ID : service.component,
  replicas: service.replicas,
  label: service.id,
  ...(service.params === undefined ? {} : { params: service.params }),
});

// ── The simulation ──────────────────────────────────────────────────────────────────────────

interface Event {
  at: number;
  order: number;
  run: () => void;
}

/** A binary heap by time, then by the order of scheduling. */
const createClock = () => {
  const heap: Event[] = [];
  const state = { now: 0, scheduled: 0 };
  const isBefore = (left: Event, right: Event): boolean =>
    left.at < right.at || (left.at === right.at && left.order < right.order);

  const at = (time: number, run: () => void): void => {
    const event = { at: time, order: state.scheduled, run };
    state.scheduled += 1;
    heap.push(event);
    let index = heap.length - 1;
    while (index > 0) {
      const parentIndex = (index - 1) >> 1;
      const parent = heap[parentIndex];
      if (!parent || !isBefore(event, parent)) break;
      heap[index] = parent;
      index = parentIndex;
    }
    heap[index] = event;
  };

  const runUntil = (end: number): void => {
    for (;;) {
      const first = heap[0];
      if (!first || first.at > end) return;
      const last = heap.pop();
      if (last && heap.length > 0) {
        let index = 0;
        for (;;) {
          const leftIndex = 2 * index + 1;
          const left = heap[leftIndex];
          if (!left) break;
          const right = heap[leftIndex + 1];
          const childIndex = right && isBefore(right, left) ? leftIndex + 1 : leftIndex;
          const child = heap[childIndex];
          if (!child || !isBefore(child, last)) break;
          heap[index] = child;
          index = childIndex;
        }
        heap[index] = last;
      }
      state.now = first.at;
      first.run();
    }
  };

  return {
    at,
    after: (delay: number, run: () => void) => at(state.now + delay, run),
    runUntil,
    state,
  };
};

/** mulberry32, the generator that `tests/queueing-closed-form.test.ts` uses. */
const createRandom = (seed: number): (() => number) => {
  const state = { value: seed };
  return () => {
    state.value = (state.value + 0x6d2b79f5) | 0;
    const drafted = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
    const mixed = (drafted + Math.imul(drafted ^ (drafted >>> 7), 61 | drafted)) ^ drafted;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

interface Runtime {
  spec: ServiceSpec;
  servers: number;
  slots: number;
  queueLimit: number;
  mu: number;
  sigma: number;
  baseErrorRate: number;
  busyServers: number;
  waitingForServer: (() => void)[];
  inFlight: number;
  waitingForSlot: (() => void)[];
  stalledUntilMs: number;
  offered: number;
  answered: number;
  failed: number;
  latencies: number[];
  offeredBySecond: number[];
  answeredBySecond: number[];
}

const toRuntime = (service: ServiceSpec): Runtime => {
  const capacity = resolveCapacity(
    toNode({ ...service, isDead: false }),
    components.get(service.component),
  );
  const { p50, p99 } = capacity.serviceTimeMs;
  const sigma = p99 > p50 ? Math.log(p99 / p50) / Z99 : 0;
  const meanMs = p50 * Math.exp((sigma * sigma) / 2);

  return {
    spec: service,
    // The servers that serve exactly the rate that the registry states.
    servers: Math.max(1, Math.round((capacity.rpsPerReplica * meanMs) / 1000)) * service.replicas,
    slots: capacity.concurrency > 0 ? capacity.concurrency * service.replicas : Infinity,
    queueLimit: capacity.queueDepth,
    mu: Math.log(p50),
    sigma,
    baseErrorRate: capacity.baseErrorRate,
    busyServers: 0,
    waitingForServer: [],
    inFlight: 0,
    waitingForSlot: [],
    stalledUntilMs: 0,
    offered: 0,
    answered: 0,
    failed: 0,
    latencies: [],
    offeredBySecond: [],
    answeredBySecond: [],
  };
};

const quantile = (values: readonly number[], probability: number): number =>
  [...values].sort((left, right) => left - right)[
    Math.min(values.length - 1, Math.floor(values.length * probability))
  ] ?? 0;

const simulate = (regime: Regime, seed: number): ReadonlyMap<string, Measured> => {
  const clock = createClock();
  const random = createRandom(seed);
  const gauss = (): number =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const runtimes = new Map(regime.services.map((service) => [service.id, toRuntime(service)]));
  const edgeCounts = new Map<string, { first: number; retries: number }>();
  const warmUpMs = regime.warmUpSeconds * 1000;
  const endMs = regime.seconds * 1000;

  const bump = (series: number[], atMs: number): void => {
    const second = Math.floor(atMs / 1000);
    series[second] = (series[second] ?? 0) + 1;
  };

  const correlation = regime.correlation ?? 0;

  const handle = (runtime: Runtime, shared: number, done: (isAnswered: boolean) => void): void => {
    const arrivedAt = clock.state.now;
    const isMeasured = arrivedAt >= warmUpMs;
    if (isMeasured) runtime.offered += 1;
    bump(runtime.offeredBySecond, arrivedAt);

    const finish = (isAnswered: boolean): void => {
      if (isAnswered) bump(runtime.answeredBySecond, arrivedAt);
      if (isMeasured && isAnswered) {
        runtime.answered += 1;
        runtime.latencies.push(clock.state.now - arrivedAt);
      }
      if (isMeasured && !isAnswered) runtime.failed += 1;
      done(isAnswered);
    };

    const leave = (isAnswered: boolean): void => {
      runtime.inFlight -= 1;
      runtime.waitingForSlot.shift()?.();
      finish(isAnswered);
    };

    const work = (): void => {
      const startsAt = Math.max(clock.state.now, runtime.stalledUntilMs);
      const deviate = Math.sqrt(correlation) * shared + Math.sqrt(1 - correlation) * gauss();
      clock.at(startsAt + Math.exp(runtime.mu + runtime.sigma * deviate), () => {
        runtime.busyServers -= 1;
        const next = runtime.waitingForServer.shift();
        if (next) {
          runtime.busyServers += 1;
          next();
        }
        if (runtime.spec.isDead === true || random() < runtime.baseErrorRate) return leave(false);
        runCalls(runtime, shared, leave);
      });
    };

    const enter = (): void => {
      runtime.inFlight += 1;
      if (runtime.busyServers < runtime.servers) {
        runtime.busyServers += 1;
        work();
      } else {
        runtime.waitingForServer.push(work);
      }
    };

    if (runtime.inFlight < runtime.slots) enter();
    else if (runtime.waitingForSlot.length < runtime.queueLimit) runtime.waitingForSlot.push(enter);
    else clock.after(0, () => finish(false));
  };

  const attempt = (
    caller: Runtime,
    call: CallSpec,
    shared: number,
    attemptNumber: number,
    done: (isAnswered: boolean) => void,
  ): void => {
    const target = runtimes.get(call.target);
    if (!target) throw new Error(`no service ${call.target}`);
    const key = `${caller.spec.id}->${call.target}`;
    const counts = edgeCounts.get(key) ?? { first: 0, retries: 0 };
    edgeCounts.set(key, counts);
    if (attemptNumber === 1) counts.first += 1;
    else counts.retries += 1;

    const state = { isSettled: false };
    const settle = (isAnswered: boolean): void => {
      if (state.isSettled) return;
      state.isSettled = true;
      if (isAnswered) return done(true);

      const hasAttemptsLeft = attemptNumber < (call.attempts ?? 1);
      const hasBudgetLeft =
        call.retryBudget === undefined || counts.retries < call.retryBudget * counts.first;
      if (hasAttemptsLeft && hasBudgetLeft) attempt(caller, call, shared, attemptNumber + 1, done);
      else done(false);
    };

    handle(target, shared, settle);
    if (call.timeoutMs !== undefined) clock.after(call.timeoutMs, () => settle(false));
  };

  const runCalls = (caller: Runtime, shared: number, done: (isAnswered: boolean) => void): void => {
    const calls = caller.spec.calls.flatMap((call) =>
      random() < call.probability ? Array.from({ length: call.count }, () => call) : [],
    );
    if (calls.length === 0) return done(true);

    if (caller.spec.callOrder === "sequence") {
      const step = (index: number): void => {
        const call = calls[index];
        if (!call) return done(true);
        attempt(caller, call, shared, 1, (isAnswered) =>
          isAnswered ? step(index + 1) : done(false),
        );
      };
      return step(0);
    }

    const state = { pending: calls.length, hasFailed: false };
    calls.forEach((call) =>
      attempt(caller, call, shared, 1, (isAnswered) => {
        if (state.hasFailed) return;
        if (!isAnswered) {
          state.hasFailed = true;
          return done(false);
        }
        state.pending -= 1;
        if (state.pending === 0) done(true);
      }),
    );
  };

  const entry = runtimes.get(regime.services[0]?.id ?? "");
  if (!entry) throw new Error("a regime needs a service");
  const arrive = (): void => {
    handle(entry, gauss(), () => undefined);
    clock.after((-Math.log(1 - random()) * 1000) / regime.rps, arrive);
  };
  clock.after(0, arrive);

  if (regime.stall) {
    const { serviceId, fromSecond, toSecond } = regime.stall;
    const stalled = runtimes.get(serviceId);
    if (!stalled) throw new Error(`no service ${serviceId}`);
    clock.at(fromSecond * 1000, () => {
      stalled.stalledUntilMs = toSecond * 1000;
    });
  }

  clock.runUntil(endMs);

  const measuredSeconds = regime.seconds - regime.warmUpSeconds;
  return new Map(
    [...runtimes].map(([id, runtime]) => [
      id,
      {
        offeredRps: runtime.offered / measuredSeconds,
        answeredRps: runtime.answered / measuredSeconds,
        errorRate: runtime.offered === 0 ? 0 : runtime.failed / (runtime.answered + runtime.failed),
        p50Ms: quantile(runtime.latencies, 0.5),
        p99Ms: quantile(runtime.latencies, 0.99),
        timeline: Array.from({ length: Math.floor(regime.seconds / 5) }, (_, bucket) => {
          const seconds = [0, 1, 2, 3, 4].map((offset) => bucket * 5 + offset);
          const offered = seconds.reduce(
            (sum, second) => sum + (runtime.offeredBySecond[second] ?? 0),
            0,
          );
          const answered = seconds.reduce(
            (sum, second) => sum + (runtime.answeredBySecond[second] ?? 0),
            0,
          );
          return {
            second: bucket * 5,
            offeredRps: offered / 5,
            answered: offered === 0 ? 1 : answered / offered,
          };
        }),
      },
    ]),
  );
};

// ── The board ───────────────────────────────────────────────────────────────────────────────

/** How the design states a call that only a share of the requests makes. */
type RareCallAs = "fanout" | "share";

const wrapped = <Value>(value: Value): { bySegment: { default: Value } } => ({
  bySegment: { default: value },
});

const toEdge = (service: ServiceSpec, call: CallSpec, rareCallAs: RareCallAs): Edge => {
  const isRare = call.probability < 1 && call.isCacheMiss !== true;
  return {
    id: `${service.id}->${call.target}`,
    from: { node: service.id },
    to: { node: call.target },
    mode: "sync",
    fanout: wrapped(isRare && rareCallAs === "fanout" ? call.probability * call.count : call.count),
    ...(isRare && rareCallAs === "share" ? { share: wrapped(call.probability) } : {}),
    ...(call.timeoutMs === undefined ? {} : { timeoutMs: wrapped(call.timeoutMs) }),
    ...(call.attempts === undefined
      ? {}
      : {
          retry: wrapped({
            attempts: call.attempts,
            ...(call.retryBudget === undefined ? {} : { budget: call.retryBudget }),
          }),
        }),
  };
};

const toDesign = (regime: Regime, rareCallAs: RareCallAs): Design => ({
  schema: "sdc/design@1",
  title: regime.name,
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    ...regime.services.map(toNode),
  ],
  edges: [
    {
      id: "client->entry",
      from: { node: "client" },
      to: { node: regime.services[0]?.id ?? "" },
      mode: "sync",
      fanout: wrapped(1),
    },
    ...regime.services.flatMap((service) =>
      service.calls.map((call) => toEdge(service, call, rareCallAs)),
    ),
  ],
});

const board = (regime: Regime, rareCallAs: RareCallAs): Record<string, NodeState> =>
  solve(
    {
      design: toDesign(regime, rareCallAs),
      workload: { ...createDefaultWorkload("client"), rps: regime.rps },
      registryVersion: "referee",
    },
    { components },
  ).nodes;

// ── The regimes ─────────────────────────────────────────────────────────────────────────────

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
const timed = (p50: number, p99: number): Record<string, number> => ({
  serviceTimeP50Ms: p50,
  serviceTimeP99Ms: p99,
});
const quiet = { rps: 300, seconds: 330, warmUpSeconds: 30 };
// For a fan-out of 10: the target then gets 1,000 rps, a third of its rate.
const few = { rps: 100, seconds: 630, warmUpSeconds: 30 };
const threeCalls = [call("b"), call("c"), call("d")];
const threeTargets = [
  service("b"),
  service("c", [], { params: timed(20, 60) }),
  service("d", [], { params: timed(30, 90) }),
];
const storm = (retryBudget?: number): Regime => ({
  name: retryBudget === undefined ? "stall" : "stall-with-budget",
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

const REGIMES: Regime[] = [
  ...[1500, 2400, 2700].map((rps) => ({
    name: `control-${String(rps)}`,
    about: `One app server at ${String(Math.round(rps / 30))}% of its rate. The part of the model that already has a check.`,
    services: [service("a")],
    rps,
    seconds: 130,
    warmUpSeconds: 30,
  })),
  {
    name: "chain",
    about: "a -> b -> c, one call each.",
    services: [service("a", [call("b")]), service("b", [call("c")]), service("c")],
    ...quiet,
  },
  {
    name: "chain-correlated",
    about: "The same chain. A request that is slow at one service is slow at the others (0.8).",
    services: [service("a", [call("b")]), service("b", [call("c")]), service("c")],
    correlation: 0.8,
    ...quiet,
  },
  {
    name: "timeout-chain",
    about: "The same chain, and a stops its wait for b after 70 ms. No retry.",
    services: [
      service("a", [call("b", { timeoutMs: 70 })]),
      service("b", [call("c")]),
      service("c"),
    ],
    ...quiet,
  },
  {
    name: "parallel-3",
    about: "a calls b, c and d at the same time.",
    services: [service("a", threeCalls, { callOrder: "parallel" }), ...threeTargets],
    ...quiet,
  },
  {
    name: "sequence-3",
    about: "a calls b, then c, then d.",
    services: [service("a", threeCalls), ...threeTargets],
    ...quiet,
  },
  {
    name: "parallel-x10",
    about: "a calls b 10 times, at the same time.",
    services: [service("a", [call("b", { count: 10 })], { callOrder: "parallel" }), service("b")],
    ...few,
  },
  {
    name: "sequence-x10",
    about: "a calls b 10 times, one call after the other.",
    services: [service("a", [call("b", { count: 10 })]), service("b")],
    ...few,
  },
  {
    name: "rare-call",
    about: "1 request in 10 calls b, and b is slow.",
    services: [
      service("a", [call("b", { probability: 0.1 })]),
      service("b", [], { params: timed(40, 120) }),
    ],
    ...quiet,
  },
  {
    name: "rare-call-dead",
    about: "The same, and b fails each request.",
    services: [
      service("a", [call("b", { probability: 0.1 })]),
      service("b", [], { params: timed(40, 120), isDead: true }),
    ],
    ...quiet,
  },
  {
    name: "cache",
    about: "a -> cache -> db. The cache answers 85% itself.",
    services: [
      service("a", [call("cache")]),
      service("cache", [call("db", { probability: 0.15, isCacheMiss: true })], {
        component: "cache.redis",
      }),
      service("db", [], { component: "storage.sql" }),
    ],
    ...quiet,
  },
  {
    name: "held-slots",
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
  storm(),
  storm(0.1),
];

// ── The report ──────────────────────────────────────────────────────────────────────────────

const figure = (value: number): string =>
  value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);
const percent = (value: number): string => `${(value * 100).toFixed(value < 0.1 ? 2 : 1)}%`;
const difference = (boardValue: number, referee: number): string => {
  if (referee === 0) return boardValue === 0 ? "0%" : "n/a";
  const rounded = Math.round((boardValue / referee - 1) * 100);
  return `${rounded > 0 ? "+" : ""}${String(rounded)}%`;
};

const only = process.argv[2];
const seed = Number(process.argv[3] ?? 20261206);
REGIMES.filter((regime) => only === undefined || regime.name.startsWith(only)).forEach((regime) => {
  const measured = simulate(regime, seed);
  const hasRareCall = regime.services.some((spec) =>
    spec.calls.some((spec2) => spec2.probability < 1 && spec2.isCacheMiss !== true),
  );
  const boards: [string, Record<string, NodeState>][] = hasRareCall
    ? [
        ["board, the call as a fan-out", board(regime, "fanout")],
        ["board, the call as a share", board(regime, "share")],
      ]
    : [["board", board(regime, "fanout")]];

  console.log(`\n${regime.name}: ${regime.about} ${String(regime.rps)} rps.`);
  regime.services.forEach((spec, index) => {
    const referee = measured.get(spec.id);
    if (!referee) return;
    // The entry answers the question. The other services show where the load went.
    const isEntry = index === 0;
    const cells = (
      name: string,
      refereeValue: number,
      read: (state: NodeState) => number,
      show: (value: number) => string,
    ): string =>
      `  ${spec.id.padEnd(6)} ${name.padEnd(8)} referee ${show(refereeValue).padStart(8)}` +
      boards
        .map(([label, states]) => {
          const state = states[spec.id];
          return state
            ? `   ${label} ${show(read(state)).padStart(8)} (${difference(read(state), refereeValue)})`
            : "";
        })
        .join("");

    console.log(cells("offered", referee.offeredRps, (state) => state.offeredRps, figure));
    if (!isEntry) return;
    console.log(
      cells(
        "answered",
        referee.answeredRps,
        (state) => state.servedRps * (1 - state.errorRate),
        figure,
      ),
    );
    console.log(cells("errors", referee.errorRate, (state) => state.errorRate, percent));
    console.log(cells("p50 ms", referee.p50Ms, (state) => state.latencyP50Ms, figure));
    console.log(cells("p99 ms", referee.p99Ms, (state) => state.latencyMs, figure));
  });

  if (regime.stall) {
    const entry = measured.get(regime.services[0]?.id ?? "");
    const stalled = measured.get(regime.stall.serviceId);
    console.log("  second   api answered   db offered");
    entry?.timeline.forEach((bucket, index) => {
      console.log(
        `  ${String(bucket.second).padStart(4)}-${String(bucket.second + 5).padEnd(4)} ${percent(bucket.answered).padStart(9)}   ${figure(stalled?.timeline[index]?.offeredRps ?? 0).padStart(8)} rps`,
      );
    });
  }
});
