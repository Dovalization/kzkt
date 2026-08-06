import { describe, expect, it } from "vitest";

import { loadComponentRegistry } from "@/registry/loader";
import { buildDesignIndex } from "@/simulation/solver/design-index";
import {
  classifyStalledOutcome,
  detectOscillation,
  divergenceAt,
} from "@/simulation/solver/propagate";

import type { Design } from "@/design/design";

const REGISTRY = loadComponentRegistry();

/** No class here is a write, and none of these designs has a cache to care. */
const NO_WRITE_CLASSES: ReadonlySet<string> = new Set();

/**
 * Direct tests of the classification helpers, in the tradition of
 * `tests/failure.test.ts` — the end-to-end designs that would exercise
 * `oscillating` specifically are hard to construct (the model's one
 * oscillation source is a narrow per-class shedding interaction), so the
 * classifier is proven against synthetic input instead of a full solve.
 */
describe("classifyStalledOutcome", () => {
  const nodeIds = ["a", "b"];

  it("reports oscillating whenever damping is still engaged, regardless of the trend", () => {
    const offered = new Map([
      ["a", new Map([["default", 100]])],
      ["b", new Map([["default", 100]])],
    ]);
    const previousDelta = new Map([
      ["a", new Map([["default", 0.0001]])],
      ["b", new Map([["default", 0.0001]])],
    ]);

    expect(classifyStalledOutcome(0.5, offered, previousDelta, nodeIds)).toBe("oscillating");
    expect(classifyStalledOutcome(0.125, offered, previousDelta, nodeIds)).toBe("oscillating");
  });

  it("reports growing when undamped and still moving by more than the threshold", () => {
    const offered = new Map([
      ["a", new Map([["default", 1000]])],
      ["b", new Map([["default", 1000]])],
    ]);
    // 500 / 2000 total = 25% round-over-round movement, well past the 1% cut.
    const previousDelta = new Map([
      ["a", new Map([["default", 500]])],
      ["b", new Map([["default", 0]])],
    ]);

    expect(classifyStalledOutcome(1, offered, previousDelta, nodeIds)).toBe("growing");
  });

  it("reports unfinished when undamped and nearly flat", () => {
    const offered = new Map([
      ["a", new Map([["default", 1000]])],
      ["b", new Map([["default", 1000]])],
    ]);
    // 1 / 2000 total = 0.05% round-over-round movement, under the 1% cut.
    const previousDelta = new Map([
      ["a", new Map([["default", 1]])],
      ["b", new Map([["default", 0]])],
    ]);

    expect(classifyStalledOutcome(1, offered, previousDelta, nodeIds)).toBe("unfinished");
  });

  it("reports unfinished rather than growing when there is no delta history at all", () => {
    const offered = new Map([["a", new Map([["default", 1000]])]]);
    expect(classifyStalledOutcome(1, offered, undefined, ["a"])).toBe("unfinished");
  });
});

describe("detectOscillation", () => {
  it("sees two classes flipping in antiphase under a flat node total", () => {
    // The model's one oscillation source IS per-class — share and carries
    // against proportional shedding — and that mechanism can flip two
    // classes in opposite directions while the node's total never moves.
    // A detector on totals would let exactly the oscillation damping exists
    // for walk straight past it.
    const previous = new Map([
      [
        "a",
        new Map([
          ["reads", 100],
          ["writes", -100],
        ]),
      ],
    ]);
    const current = new Map([
      [
        "a",
        new Map([
          ["reads", -100],
          ["writes", 100],
        ]),
      ],
    ]);

    expect(detectOscillation(previous, current)).toBe(true);
  });

  it("stays quiet while every class keeps its direction", () => {
    const previous = new Map([["a", new Map([["reads", 100]])]]);
    const current = new Map([["a", new Map([["reads", 40]])]]);

    expect(detectOscillation(previous, current)).toBe(false);
  });

  it("needs history — the first round cannot flip", () => {
    expect(detectOscillation(undefined, new Map([["a", new Map([["reads", -5]])]]))).toBe(false);
  });
});

describe("divergenceAt", () => {
  const design: Design = {
    schema: "sdc/design@1",
    id: "design-1",
    title: "Two clients",
    nodes: [
      { id: "client", component: "traffic.client", replicas: 1 },
      { id: "api", component: "compute.app_server", replicas: 6 },
    ],
    edges: [],
  };

  it("picks the node offering the most relative to its own ceiling when one exists", () => {
    const designIndex = buildDesignIndex(design, REGISTRY, NO_WRITE_CLASSES);
    const offered = new Map([
      ["client", new Map([["default", 100]])],
      // api's rpsPerReplica × 6 replicas is well above this, so this alone
      // would not be "worst" — the point is just that it resolves to a node.
      ["api", new Map([["default", 1_000_000]])],
    ]);

    const result = divergenceAt(designIndex, offered, undefined);

    expect(result?.nodeId).toBe("api");
    // Named for what it is. `utilisation` here is the same quantity
    // `NodeState.utilisation` reports, so 1_000_000 offered against six
    // replicas is comfortably past 1 rather than merely "greater than 0".
    expect(result?.kind).toBe("over-capacity");
    expect(result?.kind === "over-capacity" && result.utilisation).toBeGreaterThan(1);
  });

  it("falls back to the largest offered total when nothing has a ceiling to divide against", () => {
    // Both nodes are `traffic.client` — no `rpsPerReplica` anywhere.
    const uncapped: Design = {
      ...design,
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "echo", component: "traffic.client", replicas: 1 },
      ],
    };
    const designIndex = buildDesignIndex(uncapped, REGISTRY, NO_WRITE_CLASSES);
    const offered = new Map([
      ["client", new Map([["default", 500]])],
      ["echo", new Map([["default", 2000]])],
    ]);
    const previousDelta = new Map([
      ["client", new Map([["default", 50]])],
      ["echo", new Map([["default", 400]])],
    ]);

    const result = divergenceAt(designIndex, offered, previousDelta);

    // Old bug: this reducer scored 0 everywhere and named no node at all when
    // nothing in the design had a capacity ceiling.
    expect(result?.nodeId).toBe("echo");
    // And a different quantity from the branch above — 20% growth per round,
    // not 20% of a ceiling. Reporting both under one name was the defect this
    // union exists to prevent.
    expect(result?.kind).toBe("growth-per-round");
    expect(result?.kind === "growth-per-round" && result.growthPerRound).toBeCloseTo(400 / 2000, 6);
  });
});
