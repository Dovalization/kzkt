import { loadComponentRegistry } from "kzkt/registry/loader";
import {
  hasMeasuredServiceTime,
  nodeStretchRatio,
  parallelQueueingFactor,
  resolveCapacity,
  serviceTimeVariability,
} from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

/**
 * The closed form, checked against a queue that actually ran.
 *
 * `queueingFactor` assumes one server. Every component in the registry implies
 * between 15 and 200 — `rpsPerReplica × serviceTimeMs.p50`, which is Little's
 * Law in flight at capacity — and at that parallelism the single-server model
 * overstates latency inflation by up to ten times. Before any of that reaches
 * the solver, the replacement has to be shown correct, and "correct" for a
 * queueing formula means it predicts what a queue does.
 *
 * So this file simulates one. A virtual clock rather than real timers, because
 * the first attempt at this used `setTimeout` and could not resolve the
 * sub-millisecond gaps a wide server needs — it asked for 0.3ms, got 1ms, and
 * measured a system at ρ≈0.3 while believing it was at 0.9. Every number here
 * comes from a seeded run, so the suite is deterministic despite being
 * stochastic. scope-queueing-discipline §10.
 *
 * This is a measurement instrument and not a proposal. CLAUDE.md rules out
 * discrete-event simulation for the SOLVER; checking a closed form against one
 * is how a closed form earns its place.
 */

/** mulberry32 — small, fast, and good enough for queueing statistics. */
const seededRandom = (seed: number): (() => number) => {
  const state = { value: seed };

  return () => {
    state.value = (state.value + 0x6d2b79f5) | 0;
    const drafted = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
    const mixed = (drafted + Math.imul(drafted ^ (drafted >>> 7), 61 | drafted)) ^ drafted;

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

const MEAN_SERVICE_MS = 10;

/** `Cs² = 1`. Named because it is an assumption, not a constant of nature. */
const EXPONENTIAL = 1;

/** What `hasMeasuredServiceTime` returns, spelled so the cases read. */
const MEASURED = true;
const ASSUMED = false;

/**
 * One M/G/c queue, run to `requests` arrivals.
 *
 * Poisson arrivals, `parallelServers` servers, first-come-first-served onto
 * whichever server frees first — which is the discipline Erlang-C describes.
 * Returns mean latency as a multiple of mean service time, so it compares
 * directly against the closed form.
 *
 * The first tenth is discarded: a queue starts empty, and averaging that in
 * reports a system quieter than the one being measured.
 */
const simulatedInflation = (
  parallelServers: number,
  utilisation: number,
  serviceMs: () => number,
  random: () => number,
  requests = 200_000,
): number => {
  const arrivalsPerMs = (utilisation * parallelServers) / MEAN_SERVICE_MS;
  const freeAt = new Float64Array(parallelServers);
  const tally = { clock: 0, latency: 0, counted: 0 };
  const warmup = Math.floor(requests / 10);

  Array.from({ length: requests }).forEach((_, index) => {
    tally.clock += -Math.log(1 - random()) / arrivalsPerMs;

    const earliest = freeAt.reduce((best, at, slot) => (at < (freeAt[best] ?? 0) ? slot : best), 0);
    const startedAt = Math.max(tally.clock, freeAt[earliest] ?? 0);
    const duration = serviceMs();
    freeAt[earliest] = startedAt + duration;

    if (index >= warmup) {
      tally.latency += startedAt - tally.clock + duration;
      tally.counted += 1;
    }
  });

  return tally.latency / tally.counted / MEAN_SERVICE_MS;
};

const exponentialService = (random: () => number) => (): number =>
  -Math.log(1 - random()) * MEAN_SERVICE_MS;

describe("the closed form generalises the one it replaces", () => {
  it("is exactly `1 / (1 − ρ)` at one server, not approximately", () => {
    /*
     * The property that makes this a generalisation rather than a different
     * model: Erlang-C reduces algebraically to the current formula when there
     * is one server. If this ever stops holding, the replacement has changed
     * the single-server case as a side effect, which is the one case the
     * current model gets right.
     */
    [0, 0.25, 0.5, 0.7, 0.9, 0.95].forEach((utilisation) => {
      expect(parallelQueueingFactor(1, utilisation, EXPONENTIAL)).toBeCloseTo(
        1 / (1 - utilisation),
        10,
      );
    });
  });

  it("clamps at the same ceiling, so neither model draws an infinity", () => {
    expect(parallelQueueingFactor(1, 1, EXPONENTIAL)).toBeCloseTo(1 / (1 - 0.985), 6);
    expect(parallelQueueingFactor(1, 50, EXPONENTIAL)).toBe(
      parallelQueueingFactor(1, 1, EXPONENTIAL),
    );
  });

  it("survives a parallelism the registry actually declares", () => {
    // `cache.cdn` implies 200. The textbook Erlang-C divides by `200!`, which
    // is `Infinity` in a double and makes the whole expression `NaN` — so this
    // is a real component's number, not a boundary probe.
    expect(parallelQueueingFactor(200, 0.9, EXPONENTIAL)).toBeGreaterThan(1);
    expect(parallelQueueingFactor(200, 0.9, EXPONENTIAL)).toBeLessThan(1.05);
  });
});

/**
 * How closely a run is expected to track the prediction, per case.
 *
 * The tolerance grows with load, and that is a property of the queue rather
 * than slack in the check. Successive waits at high utilisation are strongly
 * autocorrelated — one busy period holds thousands of arrivals that all see a
 * long queue — so the effective sample size is far below the arrival count and
 * the mean converges slowly. The autocorrelation time scales roughly with
 * `1 / (1 − ρ)²`, which at ρ = 0.9 is a hundredfold reduction, and buying it
 * back with samples would mean tens of millions of arrivals per case.
 *
 * It stays discriminating at every row: the single-server and 36-server
 * predictions differ NINE-fold at ρ = 0.9, and no tolerance here is within an
 * order of magnitude of that. A formula that had the parallelism wrong could
 * not pass these by being lucky.
 */
const CASES = [
  { parallelServers: 1, utilisation: 0.5, tolerance: 0.03, requests: 400_000 },
  { parallelServers: 1, utilisation: 0.7, tolerance: 0.05, requests: 400_000 },
  { parallelServers: 1, utilisation: 0.9, tolerance: 0.12, requests: 400_000 },
  { parallelServers: 4, utilisation: 0.5, tolerance: 0.03, requests: 300_000 },
  { parallelServers: 4, utilisation: 0.7, tolerance: 0.05, requests: 300_000 },
  { parallelServers: 4, utilisation: 0.9, tolerance: 0.12, requests: 300_000 },
  { parallelServers: 36, utilisation: 0.5, tolerance: 0.03, requests: 150_000 },
  { parallelServers: 36, utilisation: 0.7, tolerance: 0.05, requests: 150_000 },
  { parallelServers: 36, utilisation: 0.9, tolerance: 0.12, requests: 150_000 },
] as const;

describe("the closed form against a queue that ran", () => {
  CASES.forEach(({ parallelServers, utilisation, tolerance, requests }, index) => {
    it(`predicts ${String(parallelServers)} server(s) at ρ=${String(utilisation)}`, () => {
      const random = seededRandom(index + 1);
      const simulated = simulatedInflation(
        parallelServers,
        utilisation,
        exponentialService(random),
        random,
        requests,
      );
      const predicted = parallelQueueingFactor(parallelServers, utilisation, EXPONENTIAL);

      expect(Math.abs(simulated / predicted - 1)).toBeLessThan(tolerance);
    });
  });

  it("would fail if the parallelism were ignored, which is the point", () => {
    /*
     * The mutation this file exists to catch. A 36-server queue at ρ=0.9 runs
     * at about 1.12× and the current model says 10×, so pointing the check at
     * `queueingFactor` has to fail — otherwise every assertion above passes for
     * reasons unrelated to parallelism.
     */
    const random = seededRandom(99);
    const simulated = simulatedInflation(36, 0.9, exponentialService(random), random, 150_000);

    expect(Math.abs(simulated / parallelQueueingFactor(36, 0.9, EXPONENTIAL) - 1)).toBeLessThan(
      0.12,
    );
    expect(Math.abs(simulated / (1 / (1 - 0.9)) - 1)).toBeGreaterThan(0.8);
  });
});

describe("what this changes, stated as a test rather than as prose", () => {
  it("agrees with the current model nowhere it matters and everywhere it is right", () => {
    /*
     * The coincidence argument `scope-sharding.md` §3 used for `toCapacity`: a
     * replacement that agreed nowhere would be a different model, and one that
     * agreed everywhere would be a no-op. This one agrees exactly at c=1 and
     * diverges by roughly ten times at the parallelism the registry implies.
     */
    expect(parallelQueueingFactor(1, 0.9, EXPONENTIAL)).toBeCloseTo(10, 6);
    expect(parallelQueueingFactor(36, 0.9, EXPONENTIAL)).toBeLessThan(1.2);
    expect(parallelQueueingFactor(15, 0.9, EXPONENTIAL)).toBeLessThan(1.5);
  });

  it("is monotonic in load and decreasing in parallelism", () => {
    // Neither is guaranteed by the algebra at a glance, and both are what makes
    // the number legible on a board: more traffic never helps, more servers
    // never hurt.
    const rising = [0.3, 0.5, 0.7, 0.9].map((each) => parallelQueueingFactor(8, each, EXPONENTIAL));
    const falling = [1, 4, 16, 64].map((each) => parallelQueueingFactor(each, 0.8, EXPONENTIAL));

    expect(rising).toEqual([...rising].sort((left, right) => left - right));
    expect(falling).toEqual([...falling].sort((left, right) => right - left));
  });
});

/**
 * Service-time distributions with a known `Cs²`, to check the variability term
 * against rather than only the multi-server one.
 *
 * Each returns its own squared coefficient of variation analytically, so the
 * test never derives the value it is checking from the data it is checking it
 * against.
 */
const lognormalService = (
  p99OverP50: number,
  random: () => number,
): { draw: () => number; variability: number } => {
  const sigma = Math.log(p99OverP50) / 2.326;
  const mu = Math.log(MEAN_SERVICE_MS) - sigma ** 2 / 2;
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

  return { draw: () => Math.exp(mu + sigma * gaussian()), variability: Math.exp(sigma ** 2) - 1 };
};

describe("the variability term, which is what Erlang-C alone gets wrong", () => {
  it("derives `Cs²` from the pair the registry declares, once it is measured", () => {
    // An app server states p50 1.6 / p99 6 — a ratio of 3.75, which is LESS
    // variable than exponential, not more.
    expect(serviceTimeVariability({ p50: 1.6, p99: 6 }, MEASURED)).toBeCloseTo(0.381, 3);
    // Deterministic service: no spread, no variability, and M/D/1 falls out.
    expect(serviceTimeVariability({ p50: 10, p99: 10 }, MEASURED)).toBe(0);
  });

  it("refuses to go below exponential on a tail nobody measured", () => {
    /*
     * The gate. `Cs² = 1` sits at a p99/p50 of about 6.93 and EVERY ratio in
     * the corpus is tighter, so taking them at face value would make the
     * variability term optimistic on all thirteen components at once — on
     * numbers that are `rule_of_thumb` and `estimate`, with not one
     * `serviceTimeMs` in the registry `benchmarked`. A guessed tail is the last
     * thing that should buy a model headroom.
     */
    const tight = { p50: 1.6, p99: 6 };

    expect(serviceTimeVariability(tight, ASSUMED)).toBe(1);
    expect(serviceTimeVariability(tight, MEASURED)).toBeLessThan(1);
  });

  it("never gates the pessimistic direction, whatever the tier", () => {
    // A model may always be told it is in more trouble than it thought. A fat
    // tail raises `Cs²` above 1 and makes the answer worse on a guess, because
    // that is the direction this project accepts being wrong in.
    const fat = { p50: 1, p99: 20 };

    expect(serviceTimeVariability(fat, ASSUMED)).toBeGreaterThan(2);
    expect(serviceTimeVariability(fat, ASSUMED)).toBe(serviceTimeVariability(fat, MEASURED));
  });

  it("reduces to M/D/1 when service does not vary", () => {
    /*
     * Pollaczek–Khinchine at `Cs² = 0`: a deterministic single server waits
     * exactly half what an exponential one does. This is the reduction that
     * makes the formula worth having over Erlang-C, and it is exact.
     */
    [0.5, 0.7, 0.9].forEach((utilisation) => {
      const exponential = parallelQueueingFactor(1, utilisation, 1) - 1;

      expect(parallelQueueingFactor(1, utilisation, 0) - 1).toBeCloseTo(exponential / 2, 10);
    });
  });

  it("predicts a deterministic single server, where Erlang-C is 84% high", () => {
    const random = seededRandom(11);
    const simulated = simulatedInflation(1, 0.9, () => MEAN_SERVICE_MS, random, 400_000);

    expect(Math.abs(simulated / parallelQueueingFactor(1, 0.9, 0) - 1)).toBeLessThan(0.05);
    // The mutation guard: Erlang-C alone cannot pass this row.
    expect(simulated / parallelQueueingFactor(1, 0.9, EXPONENTIAL)).toBeLessThan(0.7);
  });

  it("predicts a heavy tail, where Erlang-C is 56% LOW", () => {
    /*
     * The direction that matters. Understating congestion is the failure this
     * project does not accept, and it is the one plain Erlang-C makes on every
     * component whose tail is worse than exponential.
     */
    const random = seededRandom(12);
    const service = lognormalService(20, random);
    const simulated = simulatedInflation(1, 0.9, service.draw, random, 400_000);

    expect(
      Math.abs(simulated / parallelQueueingFactor(1, 0.9, service.variability) - 1),
    ).toBeLessThan(0.15);
    expect(simulated / parallelQueueingFactor(1, 0.9, EXPONENTIAL)).toBeGreaterThan(1.8);
  });

  it("predicts a realistic app server at the parallelism it implies", () => {
    // The case the registry actually describes: 36 servers, p99/p50 = 3.75.
    const random = seededRandom(13);
    const service = lognormalService(3.75, random);
    const simulated = simulatedInflation(36, 0.9, service.draw, random, 200_000);

    expect(
      Math.abs(simulated / parallelQueueingFactor(36, 0.9, service.variability) - 1),
    ).toBeLessThan(0.06);
  });
});

describe("what the gate does to the corpus as it stands", () => {
  it("leaves every registry component at exponential, so the term is inert today", () => {
    /*
     * The corpus-level statement of the gate, and the one that would notice a
     * component arriving with a `benchmarked` tail. Every declared ratio is
     * tighter than the 6.93 where `Cs² = 1`, and none is measured — so the
     * variability term multiplies by exactly 1 and the model is pure Erlang-C
     * until somebody measures something.
     *
     * scope-queueing-discipline §12 has the table. If this
     * fails because a component became `benchmarked`, that is the feature
     * working: check the new figure and move it here deliberately.
     */
    const measured = [...loadComponentRegistry().values()].filter((component) => {
      const serviceTimeMs = component.baseline?.serviceTimeMs;
      if (!serviceTimeMs) return false;
      const measured = hasMeasuredServiceTime({}, component);

      return serviceTimeVariability(serviceTimeMs, measured) !== 1;
    });

    expect(measured).toEqual([]);
  });
});

describe("what counts as measured", () => {
  const appServer = [...loadComponentRegistry().values()].find(
    (component) => component.id === "compute.app_server",
  );

  it("reads the provenance an OpenTelemetry import already writes", () => {
    /*
     * Not a new mechanism. `import-traces.ts` observes a real p50 and p99 per
     * service and stamps `{ source: "measured" }` on both, so a design built
     * from an export earns the variability term without anyone tagging
     * anything — which is CLAUDE.md's sizing claim as arithmetic.
     */
    const imported = {
      provenance: {
        serviceTimeP50Ms: { source: "measured" as const },
        serviceTimeP99Ms: { source: "measured" as const },
      },
    };

    expect(hasMeasuredServiceTime(imported, appServer)).toBe(true);
  });

  it("refuses a measured median under an assumed tail", () => {
    /*
     * The ordinary case rather than a hypothetical: the importer withholds a
     * p99 when an export has too few spans to place one (`TAIL_SAMPLE_FLOOR`),
     * which leaves exactly this shape. The ratio is the whole input, so half of
     * it being real is not enough.
     */
    const halfMeasured = {
      provenance: { serviceTimeP50Ms: { source: "measured" as const } },
    };

    expect(hasMeasuredServiceTime(halfMeasured, appServer)).toBe(false);
  });

  it("does not count a figure the tool back-computed as one somebody measured", () => {
    // `derived` exists precisely so the importer can be honest about
    // rpsPerReplica. Treating it as measured here would launder that.
    const derived = {
      provenance: {
        serviceTimeP50Ms: { source: "derived" as const },
        serviceTimeP99Ms: { source: "derived" as const },
      },
    };

    expect(hasMeasuredServiceTime(derived, appServer)).toBe(false);
  });
});

describe("the share of service time that actually queues", () => {
  const componentsById = loadComponentRegistry();
  const capacityOf = (componentId: string) =>
    resolveCapacity(
      { id: "n", component: componentId, replicas: 1 },
      componentsById.get(componentId),
    );

  it("leaves every ordinary component undamped, so this changes nothing for them", () => {
    /*
     * `parallelServers` absent resolves to `rpsPerReplica ×` the mean service
     * time — the count held at saturation — so the contended share is 1 and
     * `nodeStretchRatio` reduces to `parallelQueueingFactor`. Every component
     * that declares no count takes this path and must be untouched by the
     * carve-out.
     */
    const undamped = ["compute.app_server", "storage.sql", "storage.nosql", "cache.cdn"];

    undamped.forEach((componentId) => {
      const capacity = capacityOf(componentId);
      const direct = parallelQueueingFactor(
        capacity.parallelServers,
        0.9,
        serviceTimeVariability(capacity.serviceTimeMs, false),
      );

      expect(nodeStretchRatio(capacity, 0.9, false)).toBeCloseTo(direct, 10);
    });
  });

  it("damps Redis to the share that sits behind its one thread", () => {
    /*
     * The carve-out itself. Redis holds 50 requests in flight and serves them
     * on one thread, so at 50,000 rps a command takes 20µs — a fiftieth of the
     * declared millisecond queues, and the other 980µs is a network round trip.
     *
     * The number is bracketed by the two readings that are each wrong on their
     * own: treating the whole millisecond as single-server says 10×, treating
     * it as 50-way parallel says it never queues.
     */
    const redis = nodeStretchRatio(capacityOf("cache.redis"), 0.9, false);

    expect(redis).toBeCloseTo(1.18, 2);
    expect(redis).toBeGreaterThan(parallelQueueingFactor(50, 0.9, 1));
    expect(redis).toBeLessThan(1 / (1 - 0.9));
  });

  it("moves the key-value store with the cache, because it is the same engine", () => {
    expect(nodeStretchRatio(capacityOf("storage.keyvalue"), 0.9, false)).toBeCloseTo(
      nodeStretchRatio(capacityOf("cache.redis"), 0.9, false),
      10,
    );
  });

  it("clamps the share when a node's own params undercut the declaration", () => {
    /*
     * The schema check keeps `parallelServers` at or below the in-flight count
     * — but it runs on the REGISTRY, and a node's params override
     * `rpsPerReplica` and `serviceTimeMs` afterwards. Turn Redis's throughput
     * down far enough and the declared single server exceeds everything the
     * component now holds in flight, which would put the share above 1 and
     * inflate more service time than exists.
     *
     * Found by mutation: removing the clamp passed every other test here.
     */
    const undercut = {
      ...capacityOf("cache.redis"),
      rpsPerReplica: 100,
      serviceTimeMs: { p50: 1, p99: 4 },
      parallelServers: 1,
    };
    const singleServer = parallelQueueingFactor(
      1,
      0.9,
      serviceTimeVariability(undercut.serviceTimeMs, false),
    );

    // 0.1 in flight against 1 declared server: the share is 10 before clamping.
    expect(nodeStretchRatio(undercut, 0.9, false)).toBeCloseTo(singleServer, 10);
    expect(nodeStretchRatio(undercut, 0.9, false)).toBeLessThanOrEqual(singleServer);
  });

  it("matches a queue that ran, with the uncontended part added back", () => {
    /*
     * The composition checked against a simulation rather than against its own
     * algebra. A 500ms request of which 10ms is served by one thread and 490ms
     * is a delay that queues behind nothing: simulate the 10ms, add the 490
     * back, and the total inflation must be what `nodeStretchRatio` predicts for
     * the same 2% share.
     *
     * Adding the fixed part afterwards is exact rather than an approximation —
     * that is precisely the claim the damping makes, so a run that disagreed
     * would falsify it.
     */
    const random = seededRandom(21);
    const queued = simulatedInflation(1, 0.9, exponentialService(random), random, 400_000);
    const fixedMs = 490;
    const composite = (fixedMs + MEAN_SERVICE_MS * queued) / (fixedMs + MEAN_SERVICE_MS);

    /*
     * 100 rps at a 500ms median holds 50 in flight, and one server among those
     * fifty is a 2% share — which puts 10ms on the thread and 490ms elsewhere,
     * the same shape as the simulation above. The first draft of this used
     * 2 rps, which makes the share 1 and quietly tests nothing; the run caught
     * it.
     */
    const capacity = {
      ...capacityOf("cache.redis"),
      rpsPerReplica: 100,
      serviceTimeMs: { p50: 500, p99: 500 },
      parallelServers: 1,
    };

    expect(Math.abs(nodeStretchRatio(capacity, 0.9, false) / composite - 1)).toBeLessThan(0.12);
  });
});
