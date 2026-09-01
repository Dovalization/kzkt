import { queueingFactorAtParallelism } from "kzkt/simulation/solver";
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
 * stochastic. `docs/scoping/scope-queueing-discipline.md` §10.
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
      expect(queueingFactorAtParallelism(1, utilisation)).toBeCloseTo(1 / (1 - utilisation), 10);
    });
  });

  it("clamps at the same ceiling, so neither model draws an infinity", () => {
    expect(queueingFactorAtParallelism(1, 1)).toBeCloseTo(1 / (1 - 0.985), 6);
    expect(queueingFactorAtParallelism(1, 50)).toBe(queueingFactorAtParallelism(1, 1));
  });

  it("survives a parallelism the registry actually declares", () => {
    // `cache.cdn` implies 200. The textbook Erlang-C divides by `200!`, which
    // is `Infinity` in a double and makes the whole expression `NaN` — so this
    // is a real component's number, not a boundary probe.
    expect(queueingFactorAtParallelism(200, 0.9)).toBeGreaterThan(1);
    expect(queueingFactorAtParallelism(200, 0.9)).toBeLessThan(1.05);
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
      const predicted = queueingFactorAtParallelism(parallelServers, utilisation);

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

    expect(Math.abs(simulated / queueingFactorAtParallelism(36, 0.9) - 1)).toBeLessThan(0.12);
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
    expect(queueingFactorAtParallelism(1, 0.9)).toBeCloseTo(10, 6);
    expect(queueingFactorAtParallelism(36, 0.9)).toBeLessThan(1.2);
    expect(queueingFactorAtParallelism(15, 0.9)).toBeLessThan(1.5);
  });

  it("is monotonic in load and decreasing in parallelism", () => {
    // Neither is guaranteed by the algebra at a glance, and both are what makes
    // the number legible on a board: more traffic never helps, more servers
    // never hurt.
    const rising = [0.3, 0.5, 0.7, 0.9].map((each) => queueingFactorAtParallelism(8, each));
    const falling = [1, 4, 16, 64].map((each) => queueingFactorAtParallelism(each, 0.8));

    expect(rising).toEqual([...rising].sort((left, right) => left - right));
    expect(falling).toEqual([...falling].sort((left, right) => right - left));
  });
});
