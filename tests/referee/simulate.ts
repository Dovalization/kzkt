import { resolveCapacity } from "kzkt/simulation/solver";

import { refereeComponents, toNode } from "./regimes";

import type { CallSpec, Regime, ServiceSpec } from "./regimes";

/**
 * The referee: a seeded simulation with a clock, of the designs in
 * `regimes.ts`. It is a test instrument and never answers for the solver
 * (ADR-010). `tests/queueing-closed-form.test.ts` does the same for one node.
 *
 * Each service has parallel servers for its own work and request slots for
 * the requests that it holds. A request takes a slot, waits for a server, does
 * its own work, frees the server, makes its calls, and then frees the slot.
 * Service times are log-normal through the p50 and the p99 that the solver
 * resolves. A caller that times out stops waiting, and the target still does
 * the work. A retry starts at once, because the model has no backoff.
 */

export const REFEREE_SEED = 20261206;

const STANDARD_NORMAL_P99 = 2.3263478740408408;
const MS_PER_SECOND = 1000;
const TIMELINE_BUCKET_SECONDS = 5;

export interface Measured {
  offeredRps: number;
  answeredRps: number;
  errorRate: number;
  p50Ms: number;
  p99Ms: number;
  /** For each 5 seconds: what the service was offered, and the share that it answered. */
  timeline: { second: number; offeredRps: number; answeredShare: number }[];
}

interface ScheduledEvent {
  atMs: number;
  order: number;
  run: () => void;
}

/** A binary heap by time, then by the order of scheduling. */
const createClock = () => {
  const heap: ScheduledEvent[] = [];
  const state = { nowMs: 0, scheduled: 0 };
  const isBefore = (left: ScheduledEvent, right: ScheduledEvent): boolean =>
    left.atMs < right.atMs || (left.atMs === right.atMs && left.order < right.order);

  const at = (atMs: number, run: () => void): void => {
    const event = { atMs, order: state.scheduled, run };
    state.scheduled += 1;
    heap.push(event);
    const cursor = { index: heap.length - 1 };
    while (cursor.index > 0) {
      const parentIndex = (cursor.index - 1) >> 1;
      const parent = heap[parentIndex];
      if (!parent || !isBefore(event, parent)) break;
      heap[cursor.index] = parent;
      cursor.index = parentIndex;
    }
    heap[cursor.index] = event;
  };

  const siftDown = (last: ScheduledEvent): void => {
    const cursor = { index: 0 };
    for (;;) {
      const leftIndex = 2 * cursor.index + 1;
      const left = heap[leftIndex];
      if (!left) break;
      const right = heap[leftIndex + 1];
      const childIndex = right && isBefore(right, left) ? leftIndex + 1 : leftIndex;
      const child = heap[childIndex];
      if (!child || !isBefore(child, last)) break;
      heap[cursor.index] = child;
      cursor.index = childIndex;
    }
    heap[cursor.index] = last;
  };

  const runUntil = (endMs: number): void => {
    for (;;) {
      const first = heap[0];
      if (!first || first.atMs > endMs) return;
      const last = heap.pop();
      if (last && heap.length > 0) siftDown(last);
      state.nowMs = first.atMs;
      first.run();
    }
  };

  return {
    at,
    after: (delayMs: number, run: () => void) => at(state.nowMs + delayMs, run),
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

/** The live state of one service in a run. One object owns all of its mutation. */
interface ServiceRun {
  spec: ServiceSpec;
  servers: number;
  slots: number;
  queueLimit: number;
  logMedianMs: number;
  logSpread: number;
  baseErrorRate: number;
  busyServers: number;
  waitingForServer: (() => void)[];
  inFlight: number;
  waitingForSlot: (() => void)[];
  stalledUntilMs: number;
  offered: number;
  answered: number;
  failed: number;
  latenciesMs: number[];
  offeredBySecond: number[];
  answeredBySecond: number[];
}

const toServiceRun = (service: ServiceSpec): ServiceRun => {
  const capacity = resolveCapacity(
    toNode({ ...service, isDead: false }),
    refereeComponents.get(service.component),
  );
  const { p50, p99 } = capacity.serviceTimeMs;
  const logSpread = p99 > p50 ? Math.log(p99 / p50) / STANDARD_NORMAL_P99 : 0;
  const meanMs = p50 * Math.exp((logSpread * logSpread) / 2);

  return {
    spec: service,
    // The servers that serve exactly the rate that the registry states.
    servers:
      Math.max(1, Math.round((capacity.rpsPerReplica * meanMs) / MS_PER_SECOND)) * service.replicas,
    slots: capacity.concurrency > 0 ? capacity.concurrency * service.replicas : Infinity,
    queueLimit: capacity.queueDepth * service.replicas,
    logMedianMs: Math.log(p50),
    logSpread,
    baseErrorRate: capacity.baseErrorRate,
    busyServers: 0,
    waitingForServer: [],
    inFlight: 0,
    waitingForSlot: [],
    stalledUntilMs: 0,
    offered: 0,
    answered: 0,
    failed: 0,
    latenciesMs: [],
    offeredBySecond: [],
    answeredBySecond: [],
  };
};

const quantile = (values: readonly number[], probability: number): number =>
  [...values].sort((left, right) => left - right)[
    Math.min(values.length - 1, Math.floor(values.length * probability))
  ] ?? 0;

const toTimeline = (run: ServiceRun, seconds: number): Measured["timeline"] =>
  Array.from({ length: Math.floor(seconds / TIMELINE_BUCKET_SECONDS) }, (_, bucket) => {
    const bucketSeconds = Array.from(
      { length: TIMELINE_BUCKET_SECONDS },
      (__, offset) => bucket * TIMELINE_BUCKET_SECONDS + offset,
    );
    const offered = bucketSeconds.reduce(
      (sum, second) => sum + (run.offeredBySecond[second] ?? 0),
      0,
    );
    const answered = bucketSeconds.reduce(
      (sum, second) => sum + (run.answeredBySecond[second] ?? 0),
      0,
    );
    return {
      second: bucket * TIMELINE_BUCKET_SECONDS,
      offeredRps: offered / TIMELINE_BUCKET_SECONDS,
      answeredShare: offered === 0 ? 1 : answered / offered,
    };
  });

export const simulate = (regime: Regime, seed: number): ReadonlyMap<string, Measured> => {
  const clock = createClock();
  const random = createRandom(seed);
  const standardNormal = (): number =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const runs = new Map(regime.services.map((service) => [service.id, toServiceRun(service)]));
  const edgeCounts = new Map<string, { first: number; retries: number }>();
  const warmUpMs = regime.warmUpSeconds * MS_PER_SECOND;
  const endMs = regime.seconds * MS_PER_SECOND;
  const correlation = regime.correlation ?? 0;

  const countAt = (series: number[], atMs: number): void => {
    const second = Math.floor(atMs / MS_PER_SECOND);
    series[second] = (series[second] ?? 0) + 1;
  };

  const handle = (run: ServiceRun, shared: number, done: (isAnswered: boolean) => void): void => {
    const arrivedAtMs = clock.state.nowMs;
    const isMeasured = arrivedAtMs >= warmUpMs;
    if (isMeasured) run.offered += 1;
    countAt(run.offeredBySecond, arrivedAtMs);

    const finish = (isAnswered: boolean): void => {
      if (isAnswered) countAt(run.answeredBySecond, arrivedAtMs);
      // By the time of the result and not of the arrival: a count by arrival omits each
      // request that is still in the service when the run ends, and those are all answers.
      const isResultMeasured = clock.state.nowMs >= warmUpMs;
      if (isResultMeasured && isAnswered) {
        run.answered += 1;
        run.latenciesMs.push(clock.state.nowMs - arrivedAtMs);
      }
      if (isResultMeasured && !isAnswered) run.failed += 1;
      done(isAnswered);
    };

    const leave = (isAnswered: boolean): void => {
      run.inFlight -= 1;
      run.waitingForSlot.shift()?.();
      finish(isAnswered);
    };

    const work = (): void => {
      const startsAtMs = Math.max(clock.state.nowMs, run.stalledUntilMs);
      const deviate =
        Math.sqrt(correlation) * shared + Math.sqrt(1 - correlation) * standardNormal();
      clock.at(startsAtMs + Math.exp(run.logMedianMs + run.logSpread * deviate), () => {
        run.busyServers -= 1;
        const next = run.waitingForServer.shift();
        if (next) {
          run.busyServers += 1;
          next();
        }
        if (run.spec.isDead === true || random() < run.baseErrorRate) return leave(false);
        runCalls(run, shared, leave);
      });
    };

    const enter = (): void => {
      run.inFlight += 1;
      if (run.busyServers < run.servers) {
        run.busyServers += 1;
        work();
      } else {
        run.waitingForServer.push(work);
      }
    };

    if (run.inFlight < run.slots) enter();
    else if (run.waitingForSlot.length < run.queueLimit) run.waitingForSlot.push(enter);
    else clock.after(0, () => finish(false));
  };

  const attempt = (
    caller: ServiceRun,
    call: CallSpec,
    shared: number,
    attemptNumber: number,
    done: (isAnswered: boolean) => void,
  ): void => {
    const target = runs.get(call.target);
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

  const runCalls = (caller: ServiceRun, shared: number, done: (isAnswered: boolean) => void) => {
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

  const entry = runs.get(regime.services[0]?.id ?? "");
  if (!entry) throw new Error("a regime needs a service");
  const arrive = (): void => {
    handle(entry, standardNormal(), () => undefined);
    clock.after((-Math.log(1 - random()) * MS_PER_SECOND) / regime.rps, arrive);
  };
  clock.after(0, arrive);

  if (regime.stall) {
    const { serviceId, fromSecond, toSecond } = regime.stall;
    const stalled = runs.get(serviceId);
    if (!stalled) throw new Error(`no service ${serviceId}`);
    clock.at(fromSecond * MS_PER_SECOND, () => {
      stalled.stalledUntilMs = toSecond * MS_PER_SECOND;
    });
  }

  clock.runUntil(endMs);

  const measuredSeconds = regime.seconds - regime.warmUpSeconds;
  return new Map(
    [...runs].map(([id, run]) => [
      id,
      {
        offeredRps: run.offered / measuredSeconds,
        answeredRps: run.answered / measuredSeconds,
        errorRate: run.offered === 0 ? 0 : run.failed / (run.answered + run.failed),
        p50Ms: quantile(run.latenciesMs, 0.5),
        p99Ms: quantile(run.latenciesMs, 0.99),
        timeline: toTimeline(run, regime.seconds),
      },
    ]),
  );
};
