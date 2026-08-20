import { describe, expect, it } from "vitest";

import { statusBadgeGroupsFor, statusBadgesFor } from "@/board/node-badges";
import { bodyRowsFor } from "@/board/node-figures";
import { iconScaleFor, rowIconFor } from "@/render/type-icons";

import type { Archetype } from "kzkt/registry/component";
import type { Finding, NodeState } from "kzkt/simulation/output";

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
  costUnits: 0,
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
  it("gives a client neither a usage figure nor a queue depth", () => {
    // `client.yaml` says both in its own words: no capacity ceiling, and it does not
    // appear in the latency budget as a hop. The card printed it a usage figure and a
    // `queued 48` anyway — and the 48 was not a queue. `queueDepthFrom` is
    // `inFlight − concurrencyLimit`, and a component declaring `capacity: {}` has no
    // concurrency to subtract, so the figure was its in-flight count wearing the word.
    const rows = labelsOf(state({ queueDepth: 48, utilisation: 0 }), "client");

    expect(rows).not.toContain("usage");
    expect(rows).not.toContain("queued");
    expect(rows).toContain("p99");
    // `replicas` it does have, on every archetype — it is a property of the document.
    expect(rows[0]).toBe("replicas");
  });

  /**
   * A `service` covers both an app server and a socket server, so the card
   * cannot key on the archetype. It keys on `occupancy`, which the solver emits
   * only where the ceiling was derived from `concurrency` — see
   * `ResolvedCapacity.ceilingFromConcurrency`.
   */
  describe("a component whose ceiling is slots", () => {
    const held = (over: Partial<NodeState> = {}) =>
      state({ occupancy: { inFlight: 36_000, limit: 50_000 }, latencyMs: 909_220, ...over });

    it("shows what it is holding instead of a latency it would be read wrong", () => {
      const rows = figuresOf(held(), "service");

      expect(rows).toContain("held");
      expect(rows).not.toContain("p99");
    });

    it("prints both terms, because usage was already the ratio of them", () => {
      const row = bodyRowsFor(held(), "service").find((each) => each.label === "held");

      expect(row?.value).toBe("36k/50k");
    });

    /**
     * The swap is one row for another, not an extra one. The face is 192x120
     * and `node-geometry.ts` records what happens when it grows.
     */
    it("costs the card no rows", () => {
      expect(figuresOf(held(), "service")).toHaveLength(figuresOf(state(), "service").length);
    });

    /** An app server has a concurrency limit too, and its ceiling is a rate. */
    it("leaves a card with no occupancy exactly as it was", () => {
      const rows = figuresOf(state(), "service");

      expect(rows).toContain("p99");
      expect(rows).not.toContain("held");
    });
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

  it("leads a store's figures with skew, ahead of its usage", () => {
    // A hot partition is the failure adding replicas cannot fix, so it outranks the
    // capacity figure that would otherwise suggest the fix.
    const rows = figuresOf(state({ skewPenalty: 3.2 }), "datastore");

    // Ahead of `usage` specifically, because the two recommend opposite things: low
    // usage invites more replicas, and the store's own summary says it "does NOT get
    // faster by adding replicas when one partition is hot".
    expect(rows.indexOf("skew")).toBe(0);
    expect(rows.indexOf("skew")).toBeLessThan(rows.indexOf("usage"));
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
    // Every fault figure is zero on a working design. Printed unconditionally, six of
    // fourteen figures on a three-node board read zero, and a figure going non-zero
    // changed only its digits: nothing about the card said "look here".
    const rows = labelsOf(state(), "service");

    expect(rows).not.toContain("errors");
    expect(rows).not.toContain("healthy");
    // Nor in the band, which is where that figure went.
    expect(statusBadgesFor(state())).toEqual([]);
  });

  it("gains BADGES as things break, which is the signal", () => {
    // The body's rows no longer move — the status and the faults are all badges now, so what
    // grows is the row under the card. That is the channel worth having: it is legible at a
    // zoom where no digit is, and a card whose figures merely changed said nothing.
    const broken = state({
      status: "saturated",
      utilisation: 1.4,
      errorRate: 0.59,
      queueDepth: 1000,
    });

    expect(statusBadgesFor(state())).toHaveLength(0);
    expect(statusBadgesFor(broken).length).toBeGreaterThan(1);
    // And the body is unchanged, which is the other half: nothing shifts under the pointer.
    expect(bodyRowsFor(broken, "service")).toHaveLength(bodyRowsFor(state(), "service").length);
  });

  it("keeps the status out of the body entirely, and leads the badges with it", () => {
    // It was a row, and it came out for the reason the faults did: the same word was already
    // a disc under the card, so a card read `saturated` two lines above a badge saying
    // exactly that. Hovering the disc gives the word AND what it means.
    const saturated = state({ status: "saturated" });

    expect(bodyRowsFor(saturated, "service").map((row) => row.status)).not.toContain("saturated");
    expect(statusBadgesFor(saturated)[0]?.status).toBe("saturated");
  });

  it("marks a failing node whose status is still healthy", () => {
    // `status` comes from capacity and in-flight work, and neither moves when a
    // dependency starts rejecting everything — so a client can be `healthy` and failing
    // at once. Without the flag its status row had no glyph while the badge below the
    // same card had one, and the card's own outline read green.
    const [badge] = statusBadgesFor(state({ errorRate: 0.84 }));

    expect(badge?.label).toBe("failing");
    expect(badge?.status).toBe("healthy");
    expect(badge?.isFailing).toBe(true);
  });

  it("carries the shed fraction on the shedding badge itself", () => {
    // `shed` came out as a mark of its own — it was already folded into `errorRate`
    // via `combineFailures`, so a separate badge was the whole and a piece of the
    // whole side by side. The number survives, just on the word that names it.
    const shedding = state({
      status: "shedding",
      utilisation: 0.92,
      offeredRps: 2000,
      servedRps: 1700,
    });
    const [badge] = statusBadgesFor(shedding);

    expect(badge?.label).toBe("shedding");
    expect(badge?.value).toBeDefined();
  });

  it("carries the queue depth on the queueing badge itself", () => {
    // Same reasoning as `shedding`/`shed`: `queueing`'s own `inFlightRatio >= 1`
    // trigger is the exact point `queueDepth` turns positive, so a separate
    // `queued` badge doubled a word that already said it.
    const queueing = state({ status: "queueing", utilisation: 0.75, queueDepth: 12 });
    const [badge] = statusBadgesFor(queueing);

    expect(badge?.label).toBe("queueing");
    expect(badge?.value).toBeDefined();
  });

  it("leaves the queueing badge bare when nothing is actually queued", () => {
    // `queueing` also fires from utilisation alone, at 70%, with no in-flight
    // backlog behind it — that case has no number to carry.
    const [badge] = statusBadgesFor(state({ status: "queueing", utilisation: 0.75 }));

    expect(badge?.label).toBe("queueing");
    expect(badge?.value).toBeUndefined();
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

    expect(bodyRowsFor(worst, "datastore")).toHaveLength(4);
    expect(bodyRowsFor(worst, "service")).toHaveLength(4);
  });

  it("still offers the replicas row before the first solve", () => {
    // Invariant 6: every design is always simulable, and the count is editable before
    // anything has been solved — so the row and its plates cannot depend on a result.
    expect(bodyRowsFor(undefined, "service")).toEqual([{ label: "replicas" }]);
    expect(statusBadgesFor(undefined)).toEqual([]);
  });

  it("falls back to a service's figures for an unknown archetype", () => {
    // A component whose registry entry failed to resolve still has to draw something,
    // and invariant 6 is that every design is always simulable.
    expect(labelsOf(state(), undefined)).toEqual(labelsOf(state(), "service"));
  });
});

/**
 * The finding badge, which is the second KIND of mark this row carries.
 *
 * A fault is a reading about this instant; a finding is a graded claim about the
 * design. They share the row and the tooltip, and `severity` is the only thing
 * separating them — colour and glyph both branch on it, so a rule whose title
 * happens to read like a fault cannot borrow a fault's mark.
 */
describe("a finding on the badge row", () => {
  const finding: Finding = {
    ruleId: "spof.single-instance-store",
    severity: "warn",
    subjects: [{ kind: "node", id: "db" }],
    title: "One instance holding state",
    message: "This is the only instance, and it holds state.",
    explain: "Utilisation says nothing about this.",
  };

  it("leads the row, so the marks beside it append rather than shove", () => {
    // Everything after a finding comes and goes with the traffic slider. At slot
    // 0 the finding holds still while a node picks up a status and three faults
    // on its way to saturation.
    const saturated = state({ status: "saturated", errorRate: 0.4, utilisation: 3 });
    const badges = statusBadgesFor(saturated, finding);

    expect(badges[0]?.severity).toBe("warn");
    expect(badges[0]?.label).toBe("One instance holding state");
    expect(badges.length).toBeGreaterThan(1);
  });

  it("carries the finding's own words into the hover", () => {
    // `StatusBadge` already had the shape — label and description — so the
    // tooltip reads a finding with no branch of its own.
    const [badge] = statusBadgesFor(state(), finding);

    expect(badge?.description).toBe(finding.message);
  });

  it("is the only mark on an otherwise healthy node", () => {
    // A rule can fire on a node that is comfortably inside every limit —
    // `spof.single-instance-store` is exactly that — and the row exists for it.
    const badges = statusBadgesFor(state(), finding);

    expect(badges).toHaveLength(1);
    expect(badges[0]?.severity).toBe("warn");
  });

  it("leaves the row alone when no rule fired", () => {
    expect(statusBadgesFor(state())).toEqual([]);
  });

  it("sets no severity on a fault, which is what keeps the two kinds apart", () => {
    const faults = statusBadgesFor(state({ status: "saturated", errorRate: 0.4 }));

    faults.forEach((badge) => {
      expect(badge.severity).toBeUndefined();
    });
  });
});

/**
 * Grouping the row by level.
 *
 * Three reds beside each other say one thing three times, and hovering each in
 * turn to find out which three was the cost of treating every mark as its own
 * target. What is under test is that the grouping is by LEVEL rather than by
 * kind — a finding and a fault of equal severity share a run deliberately — and
 * that the runs come out worst first.
 */
describe("badge groups", () => {
  const warnFinding: Finding = {
    ruleId: "spof.single-instance-store",
    severity: "warn",
    subjects: [{ kind: "node", id: "db" }],
    title: "One instance holding state",
    message: "This is the only instance, and it holds state.",
    explain: "Utilisation says nothing about this.",
  };

  it("puts a finding and a fault of equal level in ONE run", () => {
    // The deliberate half. They are different KINDS of claim — one graded, one
    // measured — and a reader triaging a node wants everything at a level
    // together. The glyphs still say which is which inside the run.
    const queueing = state({ status: "queueing", queueDepth: 340, utilisation: 0.95 });
    const groups = statusBadgeGroupsFor(queueing, warnFinding);
    const waiting = groups.find((group) => group.level === "waiting");

    expect(waiting?.badges.map((badge) => badge.label)).toContain("One instance holding state");
    expect(waiting?.badges.length).toBeGreaterThan(1);
  });

  it("orders the runs worst first", () => {
    const failing = state({ status: "saturated", errorRate: 0.4, queueDepth: 12 });
    const levels = statusBadgeGroupsFor(failing, warnFinding).map((group) => group.level);

    // Whatever fired, `lost` cannot come after `waiting`.
    const lost = levels.indexOf("lost");
    const waiting = levels.indexOf("waiting");
    if (lost !== -1 && waiting !== -1) expect(lost).toBeLessThan(waiting);
  });

  it("emits no empty runs", () => {
    statusBadgeGroupsFor(state({ status: "saturated", errorRate: 0.4 })).forEach((group) => {
      expect(group.badges.length).toBeGreaterThan(0);
    });
  });

  it("keeps every mark — grouping reorders, it does not drop", () => {
    const busy = state({ status: "saturated", errorRate: 0.4, queueDepth: 90 });
    const flat = statusBadgesFor(busy, warnFinding);
    const grouped = statusBadgeGroupsFor(busy, warnFinding).flatMap((group) => group.badges);

    expect(grouped).toHaveLength(flat.length);
    expect(new Set(grouped.map((badge) => badge.label))).toEqual(
      new Set(flat.map((badge) => badge.label)),
    );
  });

  it("reads a failing node as lost whatever its status says", () => {
    // `status` is derived from capacity and stays healthy while a dependency
    // rejects everything, so trusting it would put a quiet level on a node
    // losing every request.
    const failing = state({ status: "healthy", errorRate: 0.6 });
    const [first] = statusBadgeGroupsFor(failing);

    expect(first?.level).toBe("lost");
  });

  it("says nothing at all about a node with nothing wrong", () => {
    expect(statusBadgeGroupsFor(state())).toEqual([]);
  });
});

describe("every row a card can draw", () => {
  /**
   * The guard the `held` row went in without.
   *
   * `FIGURE_ICON` is keyed by the row's LABEL, so a figure added in
   * `node-figures.ts` and not added there draws a bare row — no error, no
   * warning, just a line that reads differently from the ones above it.
   * `format.ts` already warns that these strings are keys and that "the first
   * one missed fails silently"; this is that warning, paid for.
   */
  const everything: NodeState = state({
    occupancy: { inFlight: 36_000, limit: 50_000 },
    hitRate: 0.85,
    queueDepth: 2_400,
    evenlyDistributedUtilisation: 0.4,
    skewPenalty: 2,
    errorRate: 0.4,
  });

  const ARCHETYPES: Archetype[] = [
    "client",
    "proxy",
    "service",
    "datastore",
    "cache",
    "queue",
    "stream",
  ];

  it("has an icon, on every archetype", () => {
    const missing = ARCHETYPES.flatMap((archetype) =>
      bodyRowsFor(everything, archetype)
        .filter((row) => rowIconFor(row) === undefined)
        .map((row) => `${archetype}: ${row.label}`),
    );

    expect(missing).toEqual([]);
  });

  /** The suppressed half of the pair needs one too, or the app server loses its. */
  it("has one for the figures the occupancy case hides", () => {
    const missing = ARCHETYPES.flatMap((archetype) =>
      bodyRowsFor(state(), archetype)
        .filter((row) => rowIconFor(row) === undefined)
        .map((row) => `${archetype}: ${row.label}`),
    );

    expect(missing).toEqual([]);
  });
});

describe("icon sizing", () => {
  /**
   * Every icon is drawn to one radius. `held` is the one exception, because
   * `Plug2` leaves more of its 24-unit grid empty than its neighbours do — so
   * the correction has to stay ON that figure rather than becoming a nudge
   * every icon quietly inherits.
   */
  it("nudges held and nothing else", () => {
    expect(rowIconFor({ label: "held" })?.scale).toBeGreaterThan(1);

    ["usage", "p99", "waiting", "replicas", "hit rate", "backlog", "errors", "skew"].forEach(
      (label) => {
        expect(rowIconFor({ label })?.scale).toBeUndefined();
      },
    );
  });

  /** The correction has to survive the trip into the renderer, not just exist. */
  it("carries the nudge into the size the renderer applies", () => {
    const held = rowIconFor({ label: "held" });
    const usage = rowIconFor({ label: "usage" });
    if (!held || !usage) throw new Error("fixture: both figures have icons");

    expect(iconScaleFor(8, held)).toBeGreaterThan(iconScaleFor(8, usage));
    expect(iconScaleFor(8, held)).toBeCloseTo(iconScaleFor(8, usage) * 1.15, 10);
    // Radius still does the work; the correction only multiplies it.
    expect(iconScaleFor(16, usage)).toBeCloseTo(iconScaleFor(8, usage) * 2, 10);
  });
});
