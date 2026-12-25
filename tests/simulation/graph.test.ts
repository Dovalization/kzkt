import { buildComponentRegistry } from "kzkt/registry/loader";
import { buildDesignIndex } from "kzkt/simulation/solver/design-index";
import { classifyStalledStatus, getDivergence, isOscillating } from "kzkt/simulation/solver/graph";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";

const REGISTRY = buildComponentRegistry();

/** No request class here is a write, and none of these designs has a cache to care. */
const NO_WRITE_REQUEST_CLASSES: ReadonlySet<string> = new Set();

/**
 * Direct tests of the classification helpers, in the tradition of
 * `tests/simulation/edge.test.ts`'s failure-arithmetic cases — the end-to-end designs that would exercise
 * `oscillating` specifically are hard to construct (the model's one
 * oscillation source is a narrow per request class shedding interaction), so the
 * classifier is proven against synthetic input instead of a full solve.
 */
describe("classifyStalledStatus", () => {
  const nodeIds = ["a", "b"];

  it("reports oscillating whenever the iteration flipped, regardless of the trend", () => {
    const offered = new Map([
      ["a", new Map([["default", 100]])],
      ["b", new Map([["default", 100]])],
    ]);
    const previousDelta = new Map([
      ["a", new Map([["default", 0.0001]])],
      ["b", new Map([["default", 0.0001]])],
    ]);

    expect(classifyStalledStatus(true, offered, previousDelta, nodeIds)).toBe("oscillating");
  });

  it("reports growing when it never flipped and still moves by more than the threshold", () => {
    const offered = new Map([
      ["a", new Map([["default", 1000]])],
      ["b", new Map([["default", 1000]])],
    ]);
    // 500 / 2000 total = 25% round-over-round movement, well past the 1% cut.
    const previousDelta = new Map([
      ["a", new Map([["default", 500]])],
      ["b", new Map([["default", 0]])],
    ]);

    expect(classifyStalledStatus(false, offered, previousDelta, nodeIds)).toBe("diverging");
  });

  it("reports unfinished when it never flipped and is nearly flat", () => {
    const offered = new Map([
      ["a", new Map([["default", 1000]])],
      ["b", new Map([["default", 1000]])],
    ]);
    // 1 / 2000 total = 0.05% round-over-round movement, under the 1% cut.
    const previousDelta = new Map([
      ["a", new Map([["default", 1]])],
      ["b", new Map([["default", 0]])],
    ]);

    expect(classifyStalledStatus(false, offered, previousDelta, nodeIds)).toBe("unfinished");
  });

  it("reports unfinished rather than growing when there is no delta history at all", () => {
    const offered = new Map([["a", new Map([["default", 1000]])]]);
    expect(classifyStalledStatus(false, offered, undefined, ["a"])).toBe("unfinished");
  });
});

describe("isOscillating", () => {
  it("sees two request classes flipping in antiphase under a flat node total", () => {
    // The model's one oscillation source IS per request class — share and carries
    // against proportional shedding — and that mechanism can flip two
    // request classes in opposite directions while the node's total never moves.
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

    expect(isOscillating(previous, current)).toBe(true);
  });

  it("stays quiet while every request class keeps its direction", () => {
    const previous = new Map([["a", new Map([["reads", 100]])]]);
    const current = new Map([["a", new Map([["reads", 40]])]]);

    expect(isOscillating(previous, current)).toBe(false);
  });

  it("needs history — the first round cannot flip", () => {
    expect(isOscillating(undefined, new Map([["a", new Map([["reads", -5]])]]))).toBe(false);
  });
});

describe("getDivergence", () => {
  const design: Design = {
    title: "Two clients",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 6 },
    ],
    edges: [],
  };

  it("picks the node offering the most relative to its own ceiling when one exists", () => {
    const designIndex = buildDesignIndex(design, REGISTRY, NO_WRITE_REQUEST_CLASSES);
    const offered = new Map([
      ["client", new Map([["default", 100]])],
      // api's replicaCapacityRps × 6 replicas is well above this, so this alone
      // would not be "worst" — the point is just that it resolves to a node.
      ["api", new Map([["default", 1_000_000]])],
    ]);

    const result = getDivergence(designIndex, offered, undefined);

    expect(result?.nodeId).toBe("api");
    // Named for what it is. `utilisation` here is the same quantity
    // `NodeState.utilisation` reports, so 1_000_000 offered against six
    // replicas is comfortably past 1 rather than merely "greater than 0".
    expect(result?.kind).toBe("over-capacity");
    expect(result?.kind === "over-capacity" && result.trafficIntensity).toBeGreaterThan(1);
  });

  it("counts the work of a write on each copy, as the utilisation of the node does", () => {
    const withLedger: Design = {
      ...design,
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "ledger", componentId: "sql-store", replicas: 21 },
      ],
    };
    const designIndex = buildDesignIndex(withLedger, REGISTRY, new Set(["order"]));
    const loads = new Map([
      ["browse", 7600],
      ["order", 7000],
    ]);
    const offered = new Map([
      ["client", loads],
      ["ledger", loads],
    ]);

    const result = getDivergence(designIndex, offered, new Map());

    expect(result?.nodeId).toBe("ledger");
    expect(result?.kind).toBe("over-capacity");
  });

  it("falls back to the largest offered total when nothing has a ceiling to divide against", () => {
    // Both nodes are `client` — no `replicaCapacityRps` anywhere.
    const uncapped: Design = {
      ...design,
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "echo", componentId: "client", replicas: 1 },
      ],
    };
    const designIndex = buildDesignIndex(uncapped, REGISTRY, NO_WRITE_REQUEST_CLASSES);
    const offered = new Map([
      ["client", new Map([["default", 500]])],
      ["echo", new Map([["default", 2000]])],
    ]);
    const previousDelta = new Map([
      ["client", new Map([["default", 50]])],
      ["echo", new Map([["default", 400]])],
    ]);

    const result = getDivergence(designIndex, offered, previousDelta);

    // Old bug: this reducer scored 0 everywhere and named no node at all when
    // nothing in the design had a capacity ceiling.
    expect(result?.nodeId).toBe("echo");
    // And a different quantity from the branch above — 20% growth per round,
    // not 20% of a ceiling. Reporting both under one name was the defect this
    // union exists to prevent.
    expect(result?.kind).toBe("growth-per-iteration");
    expect(result?.kind === "growth-per-iteration" && result.growthPerIteration).toBeCloseTo(
      400 / 2000,
      6,
    );
  });
});
