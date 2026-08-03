import { describe, expect, it } from "vitest";

import { bodyRowsFor, consequenceMarksFor } from "@/engine/node-figures";

import type { Archetype, NodeState } from "@/engine/schema";

/**
 * Which figures a card shows, and in what order.
 *
 * Tests rather than a screenshot because the selection is conditional in four ways at
 * once — the archetype, whether a figure has anything to say, whether the node is
 * failing, and a four-row cap — and the failure mode of getting it wrong is a card
 * that looks plausible while showing the wrong thing. Every case below was found by
 * looking at a real board and being surprised.
 */
const state = (over: Partial<NodeState> = {}): NodeState => ({
  offeredRps: 2000,
  servedRps: 2000,
  utilisation: 0.11,
  queueDepth: 0,
  latencyMs: 79.7,
  errorRate: 0,
  status: "healthy",
  latencyBreakdownMs: { serviceMs: 50.6, queueingMs: 0, downstreamMs: 29.1 },
  ...over,
});

const labelsOf = (node: NodeState | undefined, archetype: Archetype | undefined) =>
  bodyRowsFor(node, archetype).map((row) => row.label);

/**
 * The rows after `replicas`, which always leads.
 *
 * Slot zero is pinned to it — `stepperLayout` puts the plates there, and picking would
 * otherwise need the solve result to locate them. So every assertion about "what a node
 * leads with" means what it leads with AFTER that.
 */
const figuresOf = (node: NodeState | undefined, archetype: Archetype | undefined) =>
  labelsOf(node, archetype).slice(1);

describe("the figures a card shows", () => {
  it("gives a client neither a headroom nor a queue depth", () => {
    // `client.yaml` says both in its own words: no capacity ceiling, and it does not
    // appear in the latency budget as a hop. The card printed it a headroom and a
    // `queued 48` anyway — and the 48 was not a queue. `queueDepthOf` is
    // `inFlight − concurrencyLimit`, and a component declaring `capacity: {}` has no
    // concurrency to subtract, so the figure was its in-flight count wearing the word.
    const rows = labelsOf(state({ queueDepth: 48, utilisation: 0 }), "client");

    expect(rows).not.toContain("headroom");
    expect(rows).not.toContain("queued");
    expect(rows).toContain("p99");
    // `replicas` it does have, on every archetype — it is a property of the document.
    expect(rows[0]).toBe("replicas");
  });

  it("leads a cache with its hit rate, which had been on no surface at all", () => {
    // The figure a cache exists FOR, and the one that moves every other number on the
    // board. Without it a cache was a service with a different icon.
    expect(figuresOf(state({ hitRate: 0.87 }), "cache")[0]).toBe("hit rate");
  });

  it("shows a cache hit rate of zero, rather than treating it as absent", () => {
    // Keyed on the archetype, not on the number being non-zero: a cache configured to
    // miss everything is the most interesting reading it can produce, and suppressing
    // it would hide exactly the design error the figure exists to reveal.
    expect(figuresOf(state({ hitRate: 0 }), "cache")).toContain("hit rate");
  });

  it("leads a store's figures with skew, ahead of its headroom", () => {
    // A hot partition is the failure adding replicas cannot fix, so it outranks the
    // capacity figure that would otherwise suggest the fix.
    const rows = figuresOf(state({ skewPenalty: 3.2 }), "datastore");

    // Ahead of `headroom` specifically, because the two recommend opposite things:
    // headroom invites more replicas, and the store's own summary says it "does NOT get
    // faster by adding replicas when one partition is hot".
    expect(rows.indexOf("skew")).toBe(0);
    expect(rows.indexOf("skew")).toBeLessThan(rows.indexOf("headroom"));
  });

  it("says nothing about skew on an evenly-keyed store", () => {
    // `skewPenalty` is 1 when the key is even, and `×1.0` is not a finding.
    expect(labelsOf(state({ skewPenalty: 1 }), "datastore")).not.toContain("skew");
    expect(labelsOf(state(), "datastore")).not.toContain("skew");
  });

  it("drops the waiting row for a leaf, which is itself the reading", () => {
    // A node that calls nothing has no downstream term. Suppressed rather than printed
    // as `0.0ms`, so the row's absence says "this one is doing its own work".
    const leaf = state({ latencyBreakdownMs: { serviceMs: 21.6, queueingMs: 0, downstreamMs: 0 } });

    expect(labelsOf(leaf, "service")).not.toContain("waiting");
    expect(labelsOf(state(), "service")).toContain("waiting");
  });
});

describe("what a card says when something is wrong", () => {
  it("stays quiet on a healthy node, so the zeroes are not a table", () => {
    // Every fault figure is zero on a working design — `shed` by construction, since
    // shedding starts past `shedAbove`. Printed unconditionally, six of fourteen
    // figures on a three-node board read zero, and a figure going non-zero changed
    // only its digits: nothing about the card said "look here".
    const rows = labelsOf(state(), "service");

    expect(rows).not.toContain("errors");
    expect(rows).not.toContain("shed");
    expect(rows).not.toContain("queued");
    expect(rows).not.toContain("healthy");
    // Nor in the band, which is where those figures went.
    expect(consequenceMarksFor(state())).toEqual([]);
  });

  it("gains rows as things break, which is the signal", () => {
    const quiet = bodyRowsFor(state(), "service").length;
    const broken = bodyRowsFor(
      state({ status: "saturated", utilisation: 1.4, errorRate: 0.59, queueDepth: 1000 }),
      "service",
    ).length;

    expect(broken).toBeGreaterThan(quiet);
  });

  it("puts the status right after replicas once it is worth saying, and not before", () => {
    expect(bodyRowsFor(state(), "service")[1]?.status).toBeUndefined();
    expect(bodyRowsFor(state({ status: "saturated" }), "service")[1]?.status).toBe("saturated");
  });

  it("marks a failing node whose status is still healthy", () => {
    // `status` comes from capacity and in-flight work, and neither moves when a
    // dependency starts rejecting everything — so a client can be `healthy` and failing
    // at once. Without the flag its status row had no glyph while the badge below the
    // same card had one, and the card's own outline read green.
    const [, status] = bodyRowsFor(state({ errorRate: 0.84 }), "client");

    expect(status?.label).toBe("failing");
    expect(status?.status).toBe("healthy");
    expect(status?.failing).toBe(true);
    // And the same fact reaches the band, so it is legible without reading the row.
    expect(consequenceMarksFor(state({ errorRate: 0.84 }))[0]?.failing).toBe(true);
  });

  it("never exceeds the four rows the card has", () => {
    // A saturated store has more to say than the card can hold. `FIGURES` is ordered by
    // what you would act on first, so what falls off the end is the least urgent thing
    // that was true — never an arbitrary one.
    const worst = state({
      status: "saturated",
      utilisation: 3.2,
      errorRate: 0.59,
      servedRps: 500,
      queueDepth: 1000,
      skewPenalty: 4,
    });

    expect(bodyRowsFor(worst, "datastore")).toHaveLength(5);
    expect(bodyRowsFor(worst, "service")).toHaveLength(5);
  });

  it("still offers the replicas row before the first solve", () => {
    // Invariant 6: every scene is always simulable, and the count is editable before
    // anything has been solved — so the row and its plates cannot depend on a result.
    expect(bodyRowsFor(undefined, "service")).toEqual([{ label: "replicas" }]);
    expect(consequenceMarksFor(undefined)).toEqual([]);
  });

  it("falls back to a service's figures for an unknown archetype", () => {
    // A component whose registry entry failed to resolve still has to draw something,
    // and invariant 6 is that every scene is always simulable.
    expect(labelsOf(state(), undefined)).toEqual(labelsOf(state(), "service"));
  });
});
