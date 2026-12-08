// Candidates for the most that a thread pool can serve, and for the wait below that limit.
// Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/pool-limit.ts
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/pool-limit.ts wait
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/pool-limit.ts wide
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/pool-limit.ts cost
//
// `a` has some servers and more threads. Each request takes a thread, waits for a server, works
// for a mean of 30 ms, frees the server, and then waits for a wide `b`. So the servers and the
// threads of `a` are two limits. No design has a timeout, a retry or a second replica.
//
// Part 1 offers each design 1.5 times its lower limit, so the rate that `a` answers is the most
// that it can serve. Three candidates give that rate:
//
//   - the lower of the rate of the servers and threads ÷ hold
//   - the throughput of a closed network of as many requests as `a` has threads, where each
//     request takes its turn at the servers and then at the call
//   - a smooth minimum of the two limits, with an exponent of a constant times √servers
//
// Part 2 (`wait`) offers a share of the limit of the closed network, and compares the mean
// latency with three forms of the wait. Each form takes the service time as exponential, as the
// solver does for a service time that is not measured.
//
// The event simulation runs each design with log-normal service times at a CV of 0.6, and with
// exponential service times. The closed network is exact for the second kind.
//
// Part 3 (`wide`) is part 1 on pools as wide as the shipped components: 32 to 64 servers, with
// the call that makes the two limits equal, and with half and twice that call.
//
// Part 4 (`cost`) times the limit of the closed network at the widths of the shipped components.
// It uses one pass over the count of requests at the servers, with no logarithm, and compares
// the answer with the sums of part 1.
//
// Part 1 takes about 5 minutes, part 2 about 4 and part 3 about 3. Part 4 takes a second.
import { simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

const OWN_SECONDS = 0.03;
const OWN_CV = 0.6;
const CALL_CV = 0.3;
const QUEUE = 512;
const Z99 = 2.3263478740408408;
const part = ["wait", "wide", "cost"].find((name) => name === process.argv[2]) ?? "limit";

interface Design {
  servers: number;
  threads: number;
  /** The mean of the call over the mean of the own work. */
  callRatio: number;
}

const meanOf = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const logSum = (values: number[]): number => {
  const top = Math.max(...values);
  return top + Math.log(values.reduce((sum, value) => sum + Math.exp(value - top), 0));
};

const pairFor = (meanSeconds: number, cv: number): Record<string, number> => {
  const sigma = Math.sqrt(Math.log(1 + cv * cv));
  const p50Ms = meanSeconds * 1000 * Math.exp(-(sigma ** 2) / 2);
  return { serviceTimeP50Ms: p50Ms, serviceTimeP99Ms: p50Ms * Math.exp(Z99 * sigma) };
};

/**
 * A closed network of 1 to `threads` requests. Each one waits for one of `servers` servers, works,
 * and then waits for its call, which no other request slows. The sums are in logarithms, because
 * the plain products underflow from about 100 threads.
 */
const poolOf = ({ servers, threads, callRatio }: Design) => {
  const callSeconds = OWN_SECONDS * callRatio;
  const logAtServers = [0];
  const logAtCall = [0];
  for (let count = 1; count <= threads; count += 1) {
    logAtServers.push(
      (logAtServers[count - 1] ?? 0) + Math.log(OWN_SECONDS / Math.min(count, servers)),
    );
    logAtCall.push((logAtCall[count - 1] ?? 0) + Math.log(callSeconds / count));
  }
  // For each count of requests in the pool: the rate that it serves, and how many wait for a server.
  const rpsWith = [0];
  const waitingForServerWith = [0];
  for (let population = 1; population <= threads; population += 1) {
    const logs = Array.from(
      { length: population + 1 },
      (_, atServers) => (logAtServers[atServers] ?? 0) + (logAtCall[population - atServers] ?? 0),
    );
    const total = logSum(logs);
    const shares = logs.map((value) => Math.exp(value - total));
    rpsWith.push(
      shares.reduce((sum, share, atServers) => sum + share * Math.min(atServers, servers), 0) /
        OWN_SECONDS,
    );
    waitingForServerWith.push(
      shares.reduce((sum, share, atServers) => sum + share * Math.max(0, atServers - servers), 0),
    );
  }
  const limitRps = rpsWith[threads] ?? 0;

  /**
   * The node as one chain: with `n` requests in the node, it serves at the rate of the closed
   * network of `min(n, threads)` requests. Gives the mean latency in seconds.
   */
  const chainSeconds = (rps: number): number => {
    const logWeights = [0];
    for (let count = 1; count <= threads + QUEUE; count += 1) {
      logWeights.push(
        (logWeights[count - 1] ?? 0) + Math.log(rps / (rpsWith[Math.min(count, threads)] ?? 1)),
      );
    }
    const total = logSum(logWeights);
    const shares = logWeights.map((value) => Math.exp(value - total));
    const refused = shares[shares.length - 1] ?? 0;
    const waiting = shares.reduce(
      (sum, share, count) =>
        sum +
        share *
          ((waitingForServerWith[Math.min(count, threads)] ?? 0) + Math.max(0, count - threads)),
      0,
    );
    return OWN_SECONDS + callSeconds + waiting / (rps * (1 - refused));
  };

  return { limitRps, chainSeconds };
};

const erlangC = (servers: number, offered: number): number => {
  if (offered >= servers) return 1;
  let blocking = 1;
  for (let count = 1; count <= servers; count += 1) {
    blocking = (offered * blocking) / (count + offered * blocking);
  }
  return (servers * blocking) / (servers - offered * (1 - blocking));
};

/** The mean wait of an M/M/c queue, in seconds. */
const waitSeconds = (servers: number, rps: number, serviceSeconds: number): number =>
  (serviceSeconds * erlangC(servers, rps * serviceSeconds)) /
  Math.max(1e-9, servers - rps * serviceSeconds);

const regimeFor = (
  { servers, threads, callRatio }: Design,
  rps: number,
  serviceTimes: "log-normal" | "exponential",
  seconds: number,
): Regime => ({
  name: `pool-${String(servers)}-${String(threads)}-${String(callRatio)}`,
  subject: "limits",
  about: "Few servers, more threads, and a call.",
  services: [
    {
      id: "a",
      component: "compute.app_server",
      replicas: 1,
      params: {
        ...pairFor(OWN_SECONDS, OWN_CV),
        rpsPerReplica: servers / OWN_SECONDS,
        concurrency: threads,
        errorRate: 0,
      },
      calls: [{ target: "b", probability: 1, count: 1 }],
      callOrder: "sequence",
    },
    {
      id: "b",
      component: "compute.app_server",
      replicas: 16,
      params: { ...pairFor(OWN_SECONDS * callRatio, CALL_CV), errorRate: 0 },
      calls: [],
      callOrder: "sequence",
    },
  ],
  rps,
  serviceTimes,
  seconds: seconds + 100,
  warmUpSeconds: 100,
});

const measure = (regime: Regime, seeds: number[]): { answeredRps: number; meanSeconds: number } => {
  const runs = seeds.map((seed) => {
    const measured = simulate(regime, seed).get("a");
    if (!measured) throw new Error("no answer for a");
    return measured;
  });
  return {
    answeredRps: meanOf(runs.map((run) => run.answeredRps)),
    meanSeconds: meanOf(runs.map((run) => run.meanMs)) / 1000,
  };
};

const range = (errors: number[]): string =>
  [Math.min(...errors), meanOf(errors), Math.max(...errors)]
    .map((error) => `${error >= 0 ? "+" : ""}${(error * 100).toFixed(1)}%`.padStart(8))
    .join(" ");

const THREADS_BY_SERVERS: [number, number[]][] = [
  [2, [3, 4, 6]],
  [4, [5, 6, 8, 10, 12, 16]],
  [8, [10, 12, 16, 24]],
  [16, [20, 24, 32, 48]],
];
const CALL_RATIOS = [0.5, 1.75, 5];
const ARMS = ["log-normal", "exponential"] as const;

/** For each pool: the call that makes threads ÷ hold equal to the rate, and half and twice it. */
const WIDE_DESIGNS: Design[] = (
  [
    [32, 64],
    [32, 128],
    [42, 128],
    [64, 256],
  ] as const
).flatMap(([servers, threads]) =>
  [0.5, 1, 2].map((multiple) => ({
    servers,
    threads,
    callRatio: (threads / servers - 1) * multiple,
  })),
);

if (part === "limit" || part === "wide") {
  const narrowDesigns = THREADS_BY_SERVERS.flatMap(([servers, threadCounts]) =>
    threadCounts.flatMap((threads) =>
      CALL_RATIOS.map((callRatio) => ({ servers, threads, callRatio })),
    ),
  );
  const designs = part === "wide" ? WIDE_DESIGNS : narrowDesigns;
  const simpleRps = ({ servers, threads, callRatio }: Design): number =>
    Math.min(servers / OWN_SECONDS, threads / (OWN_SECONDS * (1 + callRatio)));
  const smoothRps = (design: Design, constant: number): number => {
    const exponent = constant * Math.sqrt(design.servers);
    const byServers = design.servers / OWN_SECONDS;
    const byThreads = design.threads / (OWN_SECONDS * (1 + design.callRatio));
    return (byServers ** -exponent + byThreads ** -exponent) ** (-1 / exponent);
  };
  const closed = designs.map((design) => poolOf(design).limitRps);
  // The constant that puts the smooth minimum nearest to the closed network on the designs of
  // part 1. Part 3 uses the same constant, so the wide pools are not a part of the fit.
  const constants = Array.from({ length: 101 }, (_, step) => 1 + step / 20);
  const squaredErrorOf = (constant: number): number =>
    narrowDesigns.reduce(
      (sum, design) => sum + (smoothRps(design, constant) / poolOf(design).limitRps - 1) ** 2,
      0,
    );
  const constant = constants.reduce((best, candidate) =>
    squaredErrorOf(candidate) < squaredErrorOf(best) ? candidate : best,
  );

  console.log(
    `${String(designs.length)} designs at 1.5 times the lower limit. Three seeds of 400 s each.`,
  );
  console.log(`The smooth minimum has an exponent of ${constant.toFixed(2)} x sqrt(servers).\n`);
  ARMS.forEach((arm) => {
    const measured = designs.map(
      (design) =>
        measure(regimeFor(design, 1.5 * simpleRps(design), arm, 400), [1, 2, 3]).answeredRps,
    );
    const errorsOf = (answers: number[]): number[] =>
      answers.map((answer, index) => answer / (measured[index] ?? 1) - 1);
    console.log(`Service times: ${arm}. Error of the limit: lowest, mean, highest.`);
    console.log(`  min(rate, threads / hold)  ${range(errorsOf(designs.map(simpleRps)))}`);
    console.log(`  closed network             ${range(errorsOf(closed))}`);
    console.log(
      `  smooth minimum             ${range(errorsOf(designs.map((design) => smoothRps(design, constant))))}\n`,
    );
  });
}

if (part === "wait") {
  const designs = [6, 10, 16].flatMap((threads) =>
    CALL_RATIOS.map((callRatio) => ({ servers: 4, threads, callRatio })),
  );
  console.log(
    `${String(designs.length)} designs with 4 servers, at a share of the limit of the closed network. Three seeds of 600 s each.\n`,
  );
  ARMS.forEach((arm) => {
    console.log(`Service times: ${arm}. Error of the mean latency: lowest, mean, highest.`);
    [0.5, 0.7, 0.85, 0.95].forEach((share) => {
      const errors: Record<string, number[]> = { longer: [], longerWithLimit: [], chain: [] };
      designs.forEach((design) => {
        const pool = poolOf(design);
        const rps = share * pool.limitRps;
        const holdSeconds = OWN_SECONDS * (1 + design.callRatio);
        const truth = measure(regimeFor(design, rps, arm, 600), [1, 2, 3]).meanSeconds;
        const forServer = waitSeconds(design.servers, rps, OWN_SECONDS);
        const forThread = waitSeconds(design.threads, rps, holdSeconds);
        const forThreadWithLimit = waitSeconds(design.threads, rps, design.threads / pool.limitRps);
        errors.longer?.push((holdSeconds + Math.max(forServer, forThread)) / truth - 1);
        errors.longerWithLimit?.push(
          (holdSeconds + Math.max(forServer, forThreadWithLimit)) / truth - 1,
        );
        errors.chain?.push(pool.chainSeconds(rps) / truth - 1);
      });
      console.log(`  at ${share.toFixed(2)} of the limit`);
      console.log(`    the longer of two waits, on threads / hold   ${range(errors.longer ?? [])}`);
      console.log(
        `    the longer of two waits, on the closed limit ${range(errors.longerWithLimit ?? [])}`,
      );
      console.log(`    one chain for the node                       ${range(errors.chain ?? [])}`);
    });
    console.log("");
  });
}

/**
 * The limit of the closed network in one pass. The weight of `n` requests at the servers comes
 * from the weight of `n - 1`, and the pass divides the sums when they grow too large to hold.
 */
const limitInOnePass = (
  servers: number,
  threads: number,
  ownSeconds: number,
  callSeconds: number,
): number => {
  const TOO_LARGE = 1e250;
  const NEGLIGIBLE = 1e-18;
  let weight = 1;
  let total = 1;
  let busy = 0;
  for (let atServers = 1; atServers <= threads; atServers += 1) {
    weight *=
      ((threads - atServers + 1) * ownSeconds) / (callSeconds * Math.min(atServers, servers));
    total += weight;
    busy += weight * Math.min(atServers, servers);
    if (total > TOO_LARGE) {
      weight /= TOO_LARGE;
      total /= TOO_LARGE;
      busy /= TOO_LARGE;
    }
    if (atServers > servers && weight < total * NEGLIGIBLE) break;
  }
  return busy / total / ownSeconds;
};

if (part === "cost") {
  const ROUNDS = 2000;
  // Servers, threads, own work and call, in seconds. The last four are as wide as an API
  // Gateway, a CDN far from its threads, a CDN near them, and an Object Store.
  const pools: [number, number, number, number][] = [
    [4, 10, 0.03, 0.0525],
    [42, 128, 0.0141, 0.029],
    [64, 256, 0.03, 0.09],
    [103, 4096, 0.00686, 0.05],
    [269, 16384, 0.001345, 0.02],
    [269, 16384, 0.001345, 0.08],
    [587, 16384, 0.1067, 2.9],
  ];
  console.log("servers threads | limit, rps | against the sums | one pass");
  pools.forEach(([servers, threads, ownSeconds, callSeconds]) => {
    // `poolOf` has its own work at `OWN_SECONDS`, so its rate is on that scale of time.
    const design = { servers, threads, callRatio: callSeconds / ownSeconds };
    const fromSums = (poolOf(design).limitRps * OWN_SECONDS) / ownSeconds;
    const limit = limitInOnePass(servers, threads, ownSeconds, callSeconds);
    const started = performance.now();
    let checksum = 0;
    for (let round = 0; round < ROUNDS; round += 1) {
      checksum += limitInOnePass(servers, threads, ownSeconds * (1 + round * 1e-9), callSeconds);
    }
    const microseconds = ((performance.now() - started) / ROUNDS) * 1000;
    if (!Number.isFinite(checksum)) throw new Error("the limit is not a number");
    console.log(
      `${String(servers).padStart(7)} ${String(threads).padStart(7)} | ${limit.toFixed(1).padStart(10)} | ${`${((limit / fromSums - 1) * 100).toExponential(1)}%`.padStart(16)} | ${microseconds.toFixed(1).padStart(5)} µs`,
    );
  });
}
