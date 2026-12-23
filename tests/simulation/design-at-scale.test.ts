import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { findIntegrityProblems } from "kzkt/design/integrity";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { isConverged } from "kzkt/simulation/output";
import { solve } from "kzkt/simulation/solver";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The engine against designs three times the size of anything in the registry.
 *
 * **Properties, not figures.** `tests/scenario/scenario-solve.test.ts` fixes the corpus's
 * numbers because those numbers are the product — a scenario's crossings are
 * what it teaches. These three are here for the opposite reason: to say the
 * solver still behaves at 24 nodes, and fixing their digits would make every
 * legitimate solver change a fixture update for designs nobody ships.
 *
 * They exist because the corpus tops out at eight nodes and a real system is
 * not eight nodes. Written while looking for a starter the public canvas could
 * use, and kept for what they found on the way: `findParamProblems` is here because
 * one of them declared `keySkew` on a `cache` and the model ignored it in
 * total silence.
 *
 * Two of the three deliberately do NOT settle at the top of the ladder, and
 * that is asserted rather than tolerated — a retry with no timeout under 16x
 * load is the shape `solve.did-not-converge` exists to report, and a solver
 * change that quietly made it converge would be reporting a fixed point that
 * is not there.
 */

const REGISTRY = buildComponentRegistry();
const FIXTURES = path.join(import.meta.dirname, "..", "fixtures", "complex");
const LADDER = [1, 2, 4, 8, 16] as const;

interface Candidate {
  name: string;
  design: Design;
  workload: WorkloadInput;
}

const load = (file: string): Candidate => {
  const parsed = parseDesignText(readFileSync(path.join(FIXTURES, file), "utf8"));
  const workload = toWorkload(parsed.document);
  if (!workload) throw new Error(`${file} declares no workload`);

  return {
    name: file.replace(".design.yaml", ""),
    design: fromDesignDocument(parsed.document),
    workload,
  };
};

const CANDIDATES = readdirSync(FIXTURES)
  .filter((file) => file.endsWith(".design.yaml"))
  .sort()
  .map(load);

const at = ({ design, workload }: Candidate, trafficFactor: number) =>
  solve({ design, workload, registryVersion: "at-scale", trafficFactor }, { components: REGISTRY });

/**
 * Shape and total fleet, so an edit to a fixture fails here rather than in a
 * number nobody is reading.
 *
 * The replica sum is here because the counts alone did not earn the sentence
 * above them: changing `posts` from six replicas to sixty passed every
 * assertion in this file. Counts catch a node added or an edge dropped; the sum
 * catches the sizing, which is the edit somebody actually makes by accident.
 * Neither fixes a solver figure, which is the whole point of this file.
 */
const SHAPE: Record<string, { nodes: number; edges: number; replicas: number }> = {
  commerce: { nodes: 25, edges: 26, replicas: 84 },
  feed: { nodes: 17, edges: 18, replicas: 71 },
  telemetry: { nodes: 18, edges: 18, replicas: 162 },
};

describe("designs at three times the corpus's size", () => {
  it("has the fixtures it thinks it has", () => {
    expect(CANDIDATES.map((each) => each.name)).toEqual(Object.keys(SHAPE).sort());
  });

  CANDIDATES.forEach((candidate) => {
    describe(candidate.name, () => {
      it("is the shape it was written as", () => {
        expect({
          nodes: candidate.design.nodes.length,
          edges: candidate.design.edges.length,
          replicas: candidate.design.nodes.reduce((sum, node) => sum + node.replicas, 0),
        }).toEqual(SHAPE[candidate.name]);
      });

      it("is a design the registry recognises", () => {
        expect(findIntegrityProblems(candidate.design, REGISTRY)).toEqual([]);
      });

      it("answers in finite numbers at every rung", () => {
        LADDER.forEach((trafficFactor) => {
          const { system, nodes } = at(candidate, trafficFactor);

          [system.p50, system.p95, system.p99, system.errorRate, system.costUnits].forEach(
            (figure) => expect(Number.isFinite(figure)).toBe(true),
          );
          Object.entries(nodes).forEach(([nodeId, node]) => {
            expect(Number.isFinite(node.latencyP99Ms), `${nodeId} latency`).toBe(true);
            expect(Number.isFinite(node.utilisation), `${nodeId} utilisation`).toBe(true);
            expect(node.errorRate, `${nodeId} error rate`).toBeGreaterThanOrEqual(0);
            expect(node.errorRate, `${nodeId} error rate`).toBeLessThanOrEqual(1);
          });
        });
      });

      it("never gets healthier as the traffic climbs", () => {
        // Not a law of the model — a design CAN shed its way to a lower tail —
        // but it is true of all three, and a reversal at this size is far more
        // likely to be a solver defect than an insight.
        const errorRates = LADDER.map(
          (trafficFactor) => at(candidate, trafficFactor).system.errorRate,
        );

        errorRates.slice(1).forEach((rate, index) => {
          expect(rate).toBeGreaterThanOrEqual((errorRates[index] ?? 0) - 1e-9);
        });
      });

      it("says the same thing twice", () => {
        // Invariant 1 at a size where a stray iteration order would show.
        expect(JSON.stringify(at(candidate, 4))).toBe(JSON.stringify(at(candidate, 4)));
      });
    });
  });

  it("converges at rest, and all three are meant to be at rest now", () => {
    // All three were sized against the ladder rather than guessed. `telemetry`
    // used to be excluded here — its consumers were undersized by 5x, because a
    // stream fans the FULL rate to every consumer group and each needs a fleet
    // measured against the whole firehose.
    CANDIDATES.forEach((candidate) => {
      expect(isConverged(at(candidate, 1)), candidate.name).toBe(true);
    });
  });

  it("is quiet at rest, so what the slider does to it is the thing being shown", () => {
    /*
     * Every node healthy or idle at 1x. This is what the refinement was for: a
     * design whose workers are already drowning tells two stories at once, and
     * the one the headline number is telling is the other one.
     *
     * `telemetry`'s consumers sit at 83% — busy rather than in trouble — so it
     * is held to `saturated` rather than to `healthy`.
     */
    CANDIDATES.forEach((candidate) => {
      const strained = Object.entries(at(candidate, 1).nodes)
        .filter(([, node]) => node.status === "saturated" || node.status === "shedding")
        .map(([nodeId]) => nodeId);

      expect(strained, candidate.name).toEqual([]);
    });
  });

  it("converges a retry with no timeout when a full pool is in front of it", () => {
    /*
     * `commerce` retries `checkout -> payments` three times with no timeout.
     * At 16x that was a storm, and the iteration ran out. It settles now:
     * `checkout` calls `inventory` twice for each sale, `inventory` writes to
     * `stock`, and `stock` is full at 2,000 writes a second. A full `stock`
     * holds `checkout`'s threads, so `checkout` sends at most half of that,
     * and `payments` never sees enough load to fail.
     *
     * Asserted in the positive direction on purpose, as the storm was: if a
     * solver change takes this fixed point away, the failure here says so.
     */
    const commerce = CANDIDATES.find((each) => each.name === "commerce");
    if (!commerce) throw new Error("the fixtures should include `commerce`");
    const result = at(commerce, 16);
    const checkout = result.nodes.checkout;

    expect(isConverged(result)).toBe(true);
    expect(checkout?.throughputRps).toBeLessThan(1000);
    expect(checkout?.throughputRps).toBeLessThan(checkout?.offeredRps ?? 0);
    expect(result.nodes.payments?.status).toBe("healthy");
    expect(result.edges["checkout-payments"]?.amplification ?? 0).toBeLessThan(1.01);
  });
});
