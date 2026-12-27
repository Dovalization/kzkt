import { describe, expect, it } from "vitest";

import { buildStatusBadgeGroups, buildStatusBadges, toBadgeGroupCounts } from "@/board/node-badges";
import {
  buildBodyRows,
  findWaitsOnRowIndex,
  formatWaitedOnLabel,
  getMeterReading,
} from "@/board/node-figures";
import { getIconScale, getRowIcon } from "@/render/type-icons";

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
  throughputRps: 2000,
  utilisation: 0.11,
  backlog: 0,
  latencyP99Ms: 79.7,
  latencyP50Ms: 21.3,
  errorRate: 0,
  replicas: 1,
  costUnits: 0,
  loadStatus: "healthy",
  status: "healthy",
  latencyP99BreakdownMs: { serviceMs: 50.6, queueingMs: 0, callWaitMs: 29.1 },
  ...over,
});

const labelsOf = (node: NodeState | undefined, archetype: Archetype | undefined) =>
  buildBodyRows(node, archetype).map((row) => row.label);

/**
 * The rows after `replicas`, which always leads.
 *
 * Slot zero is fixed to it — `buildStepperLayout` puts the plates there, and picking would
 * otherwise need the solve result to locate them. So every assertion about "what a node
 * leads with" means what it leads with AFTER that.
 */
const figuresOf = (node: NodeState | undefined, archetype: Archetype | undefined) =>
  labelsOf(node, archetype).slice(1);

describe("a card whose load never settles", () => {
  it("leads with never settles, in red, and shows its answers as a muted dash", () => {
    const rows = buildBodyRows(state({ status: "unconverged" }), "service", { unsettled: "loop" });

    expect(rows[0]).toEqual({ label: "never settles", status: "unconverged", isFailing: true });
    expect(rows.find((row) => row.label === "p99")).toMatchObject({ value: "—", isMuted: true });
  });

  it("shows a muted dash on a node that waits on the loop, and keeps its replicas", () => {
    const rows = buildBodyRows(state(), "service", { unsettled: "waits" });

    expect(rows[0]).toEqual({ label: "replicas" });
    expect(rows.find((row) => row.label === "p99")).toMatchObject({ value: "—", isMuted: true });
  });

  it("shows a muted dash for the wait of a client that calls into the loop", () => {
    const rows = buildBodyRows(state(), "client", { hasFixedReplicas: true, unsettled: "waits" });

    expect(rows.find((row) => row.label === "p99")).toMatchObject({ value: "—", isMuted: true });
  });
});

describe("a card whose replicas nobody sets", () => {
  const fixed = { hasFixedReplicas: true };

  it("has no replicas row, so its first figure leads", () => {
    const labels = buildBodyRows(state(), "client", fixed).map((row) => row.label);

    expect(labels).not.toContain("replicas");
    expect(labels[0]).toBe("p99");
    expect(buildBodyRows(undefined, "client", fixed)).toEqual([]);
  });

  it("still leads with its status when the status is worth saying", () => {
    const failing = buildBodyRows(state({ errorRate: 0.84, status: "failing" }), "client", fixed);

    expect(failing[0]).toMatchObject({ label: "failing", isFailing: true });
  });
});

describe("the figures a card shows", () => {
  it("gives a client that calls nothing a dash for its p99, as the headline does", () => {
    const valueOf = (node: NodeState) =>
      buildBodyRows(node, "client").find((row) => row.label === "p99")?.value;

    expect(valueOf(state({ latencyP99Ms: 0 }))).toBe("—");
    expect(valueOf(state({ latencyP99Ms: 79.7 }))).toBe("79.7ms");
  });

  it("gives a client neither a usage figure nor a queue depth", () => {
    // `client.yaml` says both in its own words: no capacity ceiling, and it does not
    // appear in the latency budget as a hop. The card printed it a usage figure and a
    // `queued 48` anyway — and the 48 was not a queue. `toQueueDepth` is
    // `inFlight − concurrencyLimit`, and a component declaring `baseline: {}` has no
    // concurrency to subtract, so the figure was its in-flight count wearing the word.
    const rows = labelsOf(state({ backlog: 48, utilisation: 0 }), "client");

    expect(rows).not.toContain("utilisation");
    expect(rows).not.toContain("queued");
    expect(rows).toContain("p99");
    // `replicas` it does have, on every archetype — it is a property of the document.
    expect(rows[0]).toBe("replicas");
  });

  /**
   * A `service` covers both an app server and a socket server, so the card
   * cannot key on the archetype. It keys on `inFlight`, which the solver emits
   * only where the ceiling was derived from `concurrency` — see
   * `ResolvedCapacity.isRateFromConcurrency`.
   */
  describe("a component whose ceiling is slots", () => {
    const held = (over: Partial<NodeState> = {}) =>
      state({ inFlight: { count: 36_000, limit: 50_000 }, latencyP99Ms: 909_220, ...over });

    it("shows what it is holding instead of a latency it would be read wrong", () => {
      const rows = figuresOf(held(), "service");

      expect(rows).toContain("in flight");
      expect(rows).not.toContain("p99");
    });

    it("prints both terms, because usage was already the ratio of them", () => {
      const row = buildBodyRows(held(), "service").find((each) => each.label === "in flight");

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
      expect(rows).not.toContain("in flight");
    });

    it("keeps a store's p99 beside what it holds, because its caller waits it", () => {
      // A17. Cold Storage's ceiling is a restore quota, and a restore takes minutes.
      const rows = figuresOf(held(), "datastore");

      expect(rows).toContain("in flight");
      expect(rows).toContain("p99");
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

    // Ahead of `utilisation` specifically, because the two recommend opposite things: low
    // usage invites more replicas, and the store's own summary says it "does not get
    // faster by adding replicas when one partition is hot".
    expect(rows.indexOf("skew penalty")).toBe(0);
    expect(rows.indexOf("skew penalty")).toBeLessThan(rows.indexOf("utilisation"));
  });

  it("says nothing about skew on an evenly-keyed store", () => {
    // `skewPenalty` is 1 when the key is even, and `×1.0` is not a finding.
    expect(labelsOf(state({ skewPenalty: 1 }), "datastore")).not.toContain("skew penalty");
    expect(labelsOf(state(), "datastore")).not.toContain("skew penalty");
  });

  it("drops the waiting row for a leaf, which is itself the reading", () => {
    // A node that calls nothing has no downstream term. Suppressed rather than printed
    // as `0.0ms`, so the row's absence says "this one is doing its own work".
    const leaf = state({
      latencyP99BreakdownMs: { serviceMs: 21.6, queueingMs: 0, callWaitMs: 0 },
    });

    expect(labelsOf(leaf, "service")).not.toContain("call wait");
    expect(labelsOf(state(), "service")).toContain("call wait");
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
    expect(buildStatusBadges(state())).toEqual([]);
  });

  it("gains BADGES as things break, which is the signal", () => {
    // The body's rows no longer move — the status and the faults are all badges now, so what
    // grows is the row under the card. That is the channel worth having: it is legible at a
    // zoom where no digit is, and a card whose figures merely changed said nothing.
    const broken = state({
      status: "saturated",
      utilisation: 1.4,
      errorRate: 0.59,
      backlog: 1000,
    });

    expect(buildStatusBadges(state())).toHaveLength(0);
    expect(buildStatusBadges(broken).length).toBeGreaterThan(1);
    // And the body is unchanged, which is the other half: nothing shifts under the pointer.
    expect(buildBodyRows(broken, "service")).toHaveLength(buildBodyRows(state(), "service").length);
  });

  it("lets the status SHARE the row of the figure it pairs with, costing none", () => {
    /*
     * **This asserted the status was out of the body entirely, until 2026-09-09.**
     *
     * It came out as its own ROW, for the reason the faults did: the word sat two lines
     * above a badge saying exactly the same thing. What returns is not that row. The
     * status takes the label of the figure that IS it — `saturated · 143%` rather than
     * `usage 143%` — so the card gains a word and spends nothing, and the badge below is
     * no longer a restatement but the same fact at a zoom where no digit is legible.
     *
     * The row count is what proves it costs nothing, which is why it is asserted beside
     * the word rather than trusted.
     */
    const saturated = state({ status: "saturated", utilisation: 1.43 });
    const rows = buildBodyRows(saturated, "service");

    expect(rows.map((row) => row.label)).toContain("saturated");
    expect(rows.map((row) => row.label)).not.toContain("utilisation");
    expect(rows).toHaveLength(buildBodyRows(state(), "service").length);
    expect(buildStatusBadges(saturated)[0]?.status).toBe("saturated");
  });

  it("writes shedding in the usage row, which shows it, and keeps the usage", () => {
    const rows = buildBodyRows(state({ status: "shedding", utilisation: 0.93 }), "service", {
      shedAbove: 0.9,
    });

    expect(rows.find((row) => row.status === "shedding")).toMatchObject({
      label: "shedding",
      limit: ">90%",
      value: "93%",
    });
    expect(rows.map((row) => row.label)).not.toContain("utilisation");
  });

  describe("names where the state starts, beside the load figure (A79)", () => {
    it.each([
      [0.9, "90%"],
      [0.95, "95%"],
      [0.97, "97%"],
      [0.98, "98%"],
      [0.99, "99%"],
    ])("says shedding starts above the component's own %s", (shedAbove, limit) => {
      const rows = buildBodyRows(state({ status: "shedding", utilisation: 0.995 }), "service", {
        shedAbove,
      });

      expect(rows.find((row) => row.status === "shedding")).toMatchObject({
        label: "shedding",
        limit: `>${limit}`,
      });
    });

    it.each([0.9, 0.95, 0.99, 1, undefined])(
      "says saturation starts at 100% whatever the shed band is (%s)",
      (shedAbove) => {
        const rows = buildBodyRows(state({ status: "saturated", utilisation: 1.52 }), "datastore", {
          shedAbove,
        });

        expect(rows.find((row) => row.status === "saturated")).toMatchObject({
          label: "saturated",
          limit: "≥100%",
          value: "152%",
        });
      },
    );

    it.each([1, 0, undefined])(
      "names no limit for shedding where the component has no shed band (%s)",
      (shedAbove) => {
        const rows = buildBodyRows(state({ status: "shedding", utilisation: 0.93 }), "service", {
          shedAbove,
        });

        const shedding = rows.find((row) => row.status === "shedding");

        expect(shedding?.label).toBe("shedding");
        expect(shedding).not.toHaveProperty("limit");
      },
    );

    it("names the limit on every archetype that shows a utilisation figure", () => {
      const archetypes = ["service", "proxy", "datastore", "cache", "queue", "stream"] as const;

      for (const archetype of archetypes) {
        const rows = buildBodyRows(state({ status: "saturated", utilisation: 1.2 }), archetype, {
          shedAbove: 0.95,
        });

        expect(rows.find((row) => row.status === "saturated")).toMatchObject({
          label: "saturated",
          limit: "≥100%",
        });
      }
    });
  });

  it("writes a full pool as the word alone, on the replicas row, and keeps every figure", () => {
    const full = state({ status: "queueing", inFlight: { count: 16, limit: 16 } });
    const rows = buildBodyRows(full, "service", { waitedOnLabel: "Ledger" });

    expect(rows.map((row) => row.label)).toEqual([
      "thread pool full",
      "utilisation",
      "in flight",
      "waits on",
    ]);
    expect(rows[0]).toEqual({ label: "thread pool full", status: "queueing" });
    expect(rows.slice(1).map((row) => row.status)).toEqual([undefined, undefined, undefined]);
  });

  it("writes failing as the word alone on the replicas row, with no error rate", () => {
    const rows = buildBodyRows(
      state({ errorRate: 0.5, throughputRps: 1000, status: "failing" }),
      "service",
    );

    expect(rows[0]).toEqual({ label: "failing", status: "failing", isFailing: true });
    expect(rows.map((row) => row.label)).toContain("utilisation");
  });

  it("writes down as the word alone on the replicas row", () => {
    expect(buildBodyRows(state({ status: "down", replicas: 0 }), "service")[0]).toEqual({
      label: "down",
      status: "down",
    });
  });

  it("leaves the replicas row alone when the usage row already writes the status", () => {
    for (const status of ["shedding", "saturated"] as const) {
      const rows = buildBodyRows(state({ status, utilisation: 1.1 }), "service");
      expect(rows[0]).toEqual({ label: "replicas" });
    }
  });

  it("puts the status on the replicas row when the card has no usage row to share", () => {
    const rows = buildBodyRows(state({ status: "saturated", utilisation: 1.2 }), "client");

    expect(rows[0]).toEqual({ label: "saturated", status: "saturated" });
  });

  it("writes nothing for idle and healthy, so a working board stays quiet", () => {
    for (const status of ["idle", "healthy"] as const) {
      const rows = buildBodyRows(state({ status }), "service");
      expect(rows.map((row) => row.status)).toEqual(rows.map(() => undefined));
      expect(rows[0]).toEqual({ label: "replicas" });
    }
  });

  it("names the node a full pool waits on, in the waiting row's place", () => {
    const full = state({ status: "queueing", utilisation: 0.64 });
    const rows = buildBodyRows(full, "service", { waitedOnLabel: "Ledger" });

    expect(rows.map((row) => row.label)).toContain("waits on");
    expect(rows.map((row) => row.label)).not.toContain("call wait");
    expect(rows.find((row) => row.label === "waits on")?.value).toBe("Ledger");
  });

  it("cuts a long waited-on name to the width of the row", () => {
    const rows = buildBodyRows(state({ status: "queueing" }), "service", {
      waitedOnLabel: "orders-history-replica",
    });

    expect(rows.find((row) => row.label === "waits on")?.value).toBe("order…lica");
  });

  it("drops the space beside the ellipsis", () => {
    const rows = buildBodyRows(state({ status: "queueing" }), "service", {
      waitedOnLabel: "Checkout API",
    });

    expect(rows.find((row) => row.label === "waits on")?.value).toBe("Check…API");
  });

  it("marks a failing node whose load is still healthy", () => {
    const [badge] = buildStatusBadges(
      state({ errorRate: 0.84, loadStatus: "healthy", status: "failing" }),
    );

    expect(badge?.label).toBe("failing");
    expect(badge?.status).toBe("failing");
    expect(badge?.isFailing).toBe(true);
  });

  it("gives a shedding badge no figure of its own, because its panel has the utilisation", () => {
    const shedding = state({
      status: "shedding",
      utilisation: 0.92,
      offeredRps: 2000,
      throughputRps: 1700,
    });
    const [badge] = buildStatusBadges(shedding);

    expect(badge?.label).toBe("shedding");
    expect(badge?.value).toBeUndefined();
  });

  it("gives a full pool's badge the level of shedding, and leaves the share refused to Errors", () => {
    const full = state({
      status: "queueing",
      utilisation: 0.64,
      backlog: 12,
      offeredRps: 2000,
      throughputRps: 1500,
    });
    const groups = buildStatusBadgeGroups(full);
    const [badge] = buildStatusBadges(full);

    expect(badge?.label).toBe("thread pool full");
    expect(badge?.value).toBeUndefined();
    expect(groups[0]?.level).toBe("refused");
  });

  it("leaves a full pool's badge bare when it refuses nothing", () => {
    const [badge] = buildStatusBadges(
      state({ status: "queueing", utilisation: 0.75, backlog: 12 }),
    );

    expect(badge?.label).toBe("thread pool full");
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
      throughputRps: 500,
      backlog: 1000,
      skewPenalty: 4,
    });

    expect(buildBodyRows(worst, "datastore")).toHaveLength(4);
    expect(buildBodyRows(worst, "service")).toHaveLength(4);
  });

  it("still offers the replicas row before the first solve", () => {
    // Invariant 6: every design is always simulable, and the count is editable before
    // anything has been solved — so the row and its plates cannot depend on a result.
    expect(buildBodyRows(undefined, "service")).toEqual([{ label: "replicas" }]);
    expect(buildStatusBadges(undefined)).toEqual([]);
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
    meaning: "Utilisation says nothing about this.",
    howToFix: "Add a replica.",
  };

  it("leads the row, so the marks beside it append rather than shove", () => {
    // Everything after a finding comes and goes with the traffic slider. At slot
    // 0 the finding holds still while a node picks up a status and three faults
    // on its way to saturation.
    const saturated = state({ status: "saturated", errorRate: 0.4, utilisation: 3 });
    const badges = buildStatusBadges(saturated, finding);

    expect(badges[0]?.severity).toBe("warn");
    expect(badges[0]?.label).toBe("One instance holding state");
    expect(badges.length).toBeGreaterThan(1);
  });

  it("carries the finding's own words into the hover", () => {
    // `StatusBadge` already had the shape — label and description — so the
    // tooltip reads a finding with no branch of its own.
    const [badge] = buildStatusBadges(state(), finding);

    expect(badge?.description).toBe(finding.message);
  });

  it("is the only mark on an otherwise healthy node", () => {
    // A rule can fire on a node that is comfortably inside every limit —
    // `spof.single-instance-store` is exactly that — and the row exists for it.
    const badges = buildStatusBadges(state(), finding);

    expect(badges).toHaveLength(1);
    expect(badges[0]?.severity).toBe("warn");
  });

  it("leaves the row alone when no rule fired", () => {
    expect(buildStatusBadges(state())).toEqual([]);
  });

  it("sets no severity on a fault, which is what keeps the two kinds apart", () => {
    const faults = buildStatusBadges(state({ status: "saturated", errorRate: 0.4 }));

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
    meaning: "Utilisation says nothing about this.",
    howToFix: "Add a replica.",
  };

  it("puts a finding and a fault of equal level in ONE run", () => {
    // The deliberate half. They are different KINDS of claim — one graded, one
    // measured — and a user triaging a node wants everything at a level
    // together. The glyphs still say which is which inside the run.
    const errorFinding: Finding = { ...warnFinding, severity: "error" };
    const failing = state({ status: "saturated", errorRate: 0.4 });
    const groups = buildStatusBadgeGroups(failing, errorFinding);
    const lost = groups.find((group) => group.level === "lost");

    expect(lost?.badges.map((badge) => badge.label)).toContain("One instance holding state");
    expect(lost?.badges.length).toBeGreaterThan(1);
  });

  it("orders the runs worst first", () => {
    const failing = state({ status: "saturated", errorRate: 0.4, backlog: 12 });
    const levels = buildStatusBadgeGroups(failing, warnFinding).map((group) => group.level);

    // The errors and the status are lost, and the warning waits, so both levels are there.
    const lost = levels.indexOf("lost");
    const waiting = levels.indexOf("waiting");
    expect(lost).toBeGreaterThanOrEqual(0);
    expect(lost).toBeLessThan(waiting);
  });

  it("emits no empty runs", () => {
    buildStatusBadgeGroups(state({ status: "saturated", errorRate: 0.4 })).forEach((group) => {
      expect(group.badges.length).toBeGreaterThan(0);
    });
  });

  it("gives the geometry the size of each group, worst first", () => {
    const errorFinding: Finding = { ...warnFinding, severity: "error" };
    const badgeGroupCounts = toBadgeGroupCounts(
      buildStatusBadgeGroups(state({ status: "saturated", errorRate: 0.4 }), errorFinding),
    );

    expect(badgeGroupCounts).toEqual([3]);
  });

  it("keeps every mark — grouping reorders, it does not drop", () => {
    const busy = state({ status: "saturated", errorRate: 0.4, backlog: 90 });
    const flat = buildStatusBadges(busy, warnFinding);
    const grouped = buildStatusBadgeGroups(busy, warnFinding).flatMap((group) => group.badges);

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
    const [first] = buildStatusBadgeGroups(failing);

    expect(first?.level).toBe("lost");
  });

  it("says nothing at all about a node with nothing wrong", () => {
    expect(buildStatusBadgeGroups(state())).toEqual([]);
  });
});

describe("every row a card can draw", () => {
  /**
   * The guard the `in flight` row went in without.
   *
   * `FIGURE_ICON` is keyed by the row's LABEL, so a figure added in
   * `node-figures.ts` and not added there draws a bare row — no error, no
   * warning, just a line that reads differently from the ones above it.
   * `format.ts` already warns that these strings are keys and that "the first
   * one missed fails silently"; this is that warning, paid for.
   */
  const everything: NodeState = state({
    inFlight: { count: 36_000, limit: 50_000 },
    hitRate: 0.85,
    backlog: 2_400,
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
      buildBodyRows(everything, archetype)
        .filter((row) => getRowIcon(row) === undefined)
        .map((row) => `${archetype}: ${row.label}`),
    );

    expect(missing).toEqual([]);
  });

  /** The suppressed half of the pair needs one too, or the app server loses its. */
  it("has one for the figures the occupancy case hides", () => {
    const missing = ARCHETYPES.flatMap((archetype) =>
      buildBodyRows(state(), archetype)
        .filter((row) => getRowIcon(row) === undefined)
        .map((row) => `${archetype}: ${row.label}`),
    );

    expect(missing).toEqual([]);
  });
});

describe("icon sizing", () => {
  /**
   * Every icon is drawn to one radius. `in flight` is the one exception, because
   * `Plug2` leaves more of its 24-unit grid empty than its neighbours do — so
   * the correction has to stay ON that figure rather than becoming a nudge
   * every icon quietly inherits.
   */
  it("nudges held and nothing else", () => {
    expect(getRowIcon({ label: "in flight" })?.sizeRatio).toBeGreaterThan(1);

    [
      "utilisation",
      "p99",
      "call wait",
      "replicas",
      "hit rate",
      "backlog",
      "errors",
      "skew penalty",
    ].forEach((label) => {
      expect(getRowIcon({ label })?.sizeRatio).toBeUndefined();
    });
  });

  /** The correction has to survive the trip into the renderer, not just exist. */
  it("carries the nudge into the size the renderer applies", () => {
    const held = getRowIcon({ label: "in flight" });
    const usage = getRowIcon({ label: "utilisation" });
    if (!held || !usage) throw new Error("fixture: both figures have icons");

    expect(getIconScale(8, held)).toBeGreaterThan(getIconScale(8, usage));
    expect(getIconScale(8, held)).toBeCloseTo(getIconScale(8, usage) * 1.15, 10);
    // Radius still does the work; the correction only multiplies it.
    expect(getIconScale(16, usage)).toBeCloseTo(getIconScale(8, usage) * 2, 10);
  });
});

describe("the name a waits-on row shows", () => {
  it("keeps a name that fits", () => {
    expect(formatWaitedOnLabel("Ledger")).toBe("Ledger");
    expect(formatWaitedOnLabel("Order book")).toBe("Order book");
  });

  it("cuts a long name in the middle, so it keeps its start and its end", () => {
    expect(formatWaitedOnLabel("Order ledger")).toBe("Order…dger");
    expect(formatWaitedOnLabel("Authorization")).toBe("Autho…tion");
  });

  it("drops the space a cut leaves beside the ellipsis", () => {
    expect(formatWaitedOnLabel("Order records")).toBe("Order…ords");
    expect(formatWaitedOnLabel("Customer accounts")).toBe("Custo…unts");
  });

  it("keeps names that share a first word apart", () => {
    const cut = ["Order records", "Order ledger", "Order database"].map(formatWaitedOnLabel);

    expect(cut).toEqual(["Order…ords", "Order…dger", "Order…base"]);
    expect(new Set(cut).size).toBe(3);
  });

  it("keeps names that share a last word apart", () => {
    const cut = ["Orders database", "Users database"].map(formatWaitedOnLabel);

    expect(new Set(cut).size).toBe(2);
  });
});

describe("which row names what a node waits on", () => {
  it("is the row the call wait gives up", () => {
    const waiting = state({ waitedOnEdgeId: "api-ledger" });
    const index = findWaitsOnRowIndex(waiting, "service");

    expect(index).toBeDefined();
    expect(buildBodyRows(waiting, "service", { waitedOnLabel: "Ledger" })[index ?? -1]?.label).toBe(
      "waits on",
    );
  });

  it("is none for a node that waits on nothing", () => {
    expect(findWaitsOnRowIndex(state(), "service")).toBeUndefined();
    expect(findWaitsOnRowIndex(undefined, "service")).toBeUndefined();
  });
});

describe("the reading beside a card's meter", () => {
  it("reads the offered rate against the capacity of the fill, which counts the skew", () => {
    // Posts in feed.read-path at 16x: 2 replicas of 12k is 24k nominal, a skew of 1.8 leaves
    // 13.3k, and 13.6k is offered, so the bar is full. A reading of 14k / 24k beside it read as
    // spare room.
    const posts = state({ offeredRps: 13_600, utilisation: 1.02, skewPenalty: 1.8 });

    expect(getMeterReading(posts, 24_000)).toBe("14k / 13k rps");
  });

  it("reads the nominal capacity of an evenly keyed node that serves only reads", () => {
    const evenlyKeyed = state({ offeredRps: 2000, utilisation: 2000 / 6000 });

    expect(getMeterReading(evenlyKeyed, 6000)).toBe("2.0k / 6.0k rps");
  });

  it("reads the capacity at today's mix for a store that charges its writes", () => {
    // Order ledger in checkout.fan-out at 8x: 2 replicas of 4k is 8k nominal, but each write
    // costs 4 reads, so 2.5k offered, 2.0k of it writes, fills 105% of the bar. A reading of
    // 2.5k / 8.0k beside a full bar read as spare room.
    const ledger = state({ offeredRps: 2458, utilisation: 1.0513 });

    expect(getMeterReading(ledger, 8000)).toBe("2.5k / 2.3k rps");
  });

  it("gives a rate past the break two digits, so it agrees with the fill beside it", () => {
    // Order ledger in checkout at 5x sheds above 90%: one digit read "≈2k / 2.4k" on a full bar.
    const ledger = state({ offeredRps: 2380, utilisation: 0.99, isRatePastBreak: true });

    expect(getMeterReading(ledger, 8000)).toBe("≈2.4k / 2.4k rps");
  });

  it("keeps a rate past the break exact where two digits would move the fill", () => {
    const small = state({ offeredRps: 105, utilisation: 1, isRatePastBreak: true });

    expect(getMeterReading(small, 400)).toBe("105 / 105 rps");
  });

  it("leaves out what a rate limit refuses, so the two figures give the fill", () => {
    // One gateway of 15k with a limit of 800: it works on 800 of the 2.0k that it is offered.
    const limited = state({
      offeredRps: 2000,
      throughputRps: 800,
      utilisation: 800 / 15_000,
      status: "limited",
      rateLimit: { limitRps: 800, conformingRps: 800 },
    });

    expect(getMeterReading(limited, 15_000)).toBe("800 / 15k rps");
    expect(getMeterReading(limited, 0)).toBe("800 rps");
  });

  it("falls back to the nominal capacity for a node whose limit lets nothing in", () => {
    const closed = state({
      offeredRps: 2000,
      throughputRps: 0,
      utilisation: 0,
      status: "limited",
      rateLimit: { limitRps: 0, conformingRps: 0 },
    });

    expect(getMeterReading(closed, 15_000)).toBe("0 / 15k rps");
  });

  it("falls back to the nominal capacity for a node that is offered nothing", () => {
    expect(getMeterReading(state({ offeredRps: 0, utilisation: 0 }), 8000)).toBe("0 / 8.0k rps");
  });

  it("gives the rate alone to a node with no capacity", () => {
    expect(getMeterReading(state({ offeredRps: 2000 }), 0)).toBe("2.0k rps");
  });
});

describe("a node at its stated rate limit", () => {
  const limited = (over: Partial<NodeState> = {}): NodeState =>
    state({
      offeredRps: 176,
      throughputRps: 100,
      utilisation: 0,
      latencyP99Ms: 1200,
      latencyP99BreakdownMs: { serviceMs: 1200, queueingMs: 0, callWaitMs: 0 },
      status: "limited",
      rateLimit: { limitRps: 100, conformingRps: 100 },
      ...over,
    });

  it("states the word, the limit, the share refused as a 429, and the p99", () => {
    const rows = buildBodyRows(limited(), "service");

    expect(rows.map((row) => [row.label, row.value])).toEqual([
      ["rate limited", undefined],
      ["limit", "100 rps"],
      ["refused", "43% (429)"],
      ["p99", "1.2s"],
    ]);
    expect(rows.map((row) => getRowIcon(row)?.name)).toEqual(["funnel", "limit", "refused", "p99"]);
  });

  it("still states its limit below it, and refuses nothing", () => {
    const below = limited({
      offeredRps: 80,
      throughputRps: 80,
      status: "healthy",
      rateLimit: { limitRps: 100, conformingRps: 80 },
    });

    expect(labelsOf(below, "service")).toEqual(["replicas", "limit", "p99"]);
  });

  it("says a limit per request class has no one total", () => {
    const perClass = limited({ rateLimit: { conformingRps: 100 } });
    expect(buildBodyRows(perClass, "proxy").find((row) => row.label === "limit")?.value).toBe(
      "per class",
    );
  });

  it("shows no limit row where the node states none", () => {
    expect(labelsOf(state(), "service")).not.toContain("limit");
  });
});
