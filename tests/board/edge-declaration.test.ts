import { describe, expect, it } from "vitest";

import { buildEdgeDeclarationRows } from "@/board/edge-declaration";

import type { Edge } from "kzkt/design/design";

const edge = (extra: Partial<Edge> = {}): Edge => ({
  id: "orders-records",
  from: { nodeId: "orders" },
  to: { nodeId: "records" },
  mode: "sync",
  fanout: 1,
  ...extra,
});

const rowsBy = (subject: Edge) =>
  Object.fromEntries(buildEdgeDeclarationRows(subject, undefined).map((row) => [row.label, row]));

describe("buildEdgeDeclarationRows", () => {
  /*
   * The panel dims what is not set, so a column of `none`s stops competing with
   * the one or two fields the author actually chose.
   */
  it("marks which rows the edge actually declares", () => {
    const rows = rowsBy(edge({ fanout: 3, retry: { attempts: 3 } }));

    expect(rows["fan-out"]?.isDeclared).toBe(true);
    expect(rows["attempts"]?.isDeclared).toBe(true);
    expect(rows["share"]?.isDeclared).toBe(false);
    expect(rows["timeout"]?.isDeclared).toBe(false);
  });

  // A retry with no bound on any attempt — what both headline rules are about.
  it("flags a retry with no timeout as a hazard, and only then", () => {
    expect(rowsBy(edge({ retry: { attempts: 3 } }))["timeout"]?.isHazard).toBe(true);
    expect(rowsBy(edge())["timeout"]?.isHazard).toBeUndefined();
    expect(
      rowsBy(edge({ retry: { attempts: 3 }, timeoutMs: 64 }))["timeout"]?.isHazard,
    ).toBeUndefined();
  });

  /*
   * A fan-out below one is batching, not a share — `ingest.write-path` declares
   * `fanout: 0.01` to mean a rollup job per hundred events. It has to read as
   * itself rather than being rounded into `×0`.
   */
  it("spells a batching fan-out without padding it", () => {
    expect(rowsBy(edge({ fanout: 0.01 }))["fan-out"]?.value).toBe("×0.01");
  });

  /*
   * Picking a representative request class would be picking a request class to be honest
   * about, which is the whole reason `byRequestClass` exists.
   */
  it("gives a range when request classes disagree", () => {
    const perRequestClass = edge({ fanout: { byRequestClass: { reads: 1, writes: 150 } } });
    expect(rowsBy(perRequestClass)["fan-out"]?.value).toBe("×1–150");
  });

  // The inspector calls it a percentage, and so does this — the one place the
  // two coefficients are told apart in words rather than by their row.
  it("reads a share as a percentage and an absent one as all", () => {
    expect(rowsBy(edge({ trafficShare: 0.2 }))["share"]?.value).toBe("20%");
    expect(rowsBy(edge())["share"]?.value).toBe("all");
  });

  it("says when an async edge is awaited", () => {
    expect(rowsBy(edge({ mode: "async" }))["call"]?.value).toBe("async");
    expect(rowsBy(edge({ mode: "async", awaited: true }))["call"]?.value).toBe("async, awaited");
  });

  // Absent optional fields get no row at all, unlike the five that are always
  // present — there is no useful "breaker: none" to state.
  it("omits a breaker, fallback and carries that are not declared", () => {
    const bare = buildEdgeDeclarationRows(edge(), undefined).map((row) => row.label);
    expect(bare).toEqual([
      "call",
      "fan-out",
      "share",
      "attempts",
      "network",
      "timeout",
      "ports",
      "waypoints",
    ]);

    const full = buildEdgeDeclarationRows(
      edge({
        circuitBreaker: { errorRateThreshold: 0.5, openMs: 1000 },
        fallback: "fail",
        carries: ["reads"],
      }),
      undefined,
    ).map((row) => row.label);
    expect(full).toContain("breaker");
    expect(full).toContain("fallback");
    expect(full).toContain("carries");
  });

  it("names each class that an edge carries by its label, and keeps an id with no label", () => {
    const rows = buildEdgeDeclarationRows(
      edge({ carries: ["checkout-reads", "unlabelled"] }),
      undefined,
      new Map([["checkout-reads", "Checkout reads"]]),
    );

    expect(rows.find((row) => row.label === "carries")?.value).toBe("Checkout reads, unlabelled");
  });

  it("names the open share of a breaker, which is the one figure the model reads", () => {
    const breakerRow = (circuitBreaker: NonNullable<Edge["circuitBreaker"]>) =>
      buildEdgeDeclarationRows(edge({ circuitBreaker }), undefined).find(
        (row) => row.label === "breaker",
      )?.value;

    expect(breakerRow({ openShare: 0.2 })).toBe("open share 20%");
    expect(breakerRow({ errorRateThreshold: 0.5, openMs: 1000 })).toBe("opens at 50%");
    expect(breakerRow({})).toBe("declared");
  });
});

describe("the network cost, and the timeout it has to fit inside", () => {
  const rowFor = (label: string, patch: Parameters<typeof edge>[0]) =>
    buildEdgeDeclarationRows(edge(patch), undefined).find((row) => row.label === label);

  it("says same rack when nothing declared one, as a reading rather than a silence", () => {
    // The panel's own rule: a user who opened it asked to be told everything,
    // so an absence is a row. "same rack" is what the solver is assuming, and
    // the assumption is worth more to a user than a blank.
    expect(rowFor("network", {})).toEqual({
      label: "network",
      value: "same rack",
      isDeclared: false,
    });
  });

  it("states the round trip once declared", () => {
    expect(rowFor("network", { networkMs: 70 })).toEqual({
      label: "network",
      value: "70ms",
      isDeclared: true,
    });
  });

  it("flags a timeout the round trip already spends", () => {
    // Not a close call to warn about — the far end never gets to answer, so
    // every request on this edge times out.
    expect(rowFor("timeout", { networkMs: 70, timeoutMs: 50 })?.isHazard).toBe(true);
    expect(rowFor("timeout", { networkMs: 70, timeoutMs: 70 })?.isHazard).toBe(true);
    expect(rowFor("timeout", { networkMs: 70, timeoutMs: 200 })?.isHazard).toBeUndefined();
  });

  it("flags it per request class, since one request class's budget can be the short one", () => {
    expect(
      rowFor("timeout", { networkMs: 40, timeoutMs: { byRequestClass: { read: 500, write: 30 } } })
        ?.isHazard,
    ).toBe(true);
  });
});

/**
 * Who shaped the line: two rows, because two things can be the user's.
 *
 * An end with a chosen port is yours; a side alone is the board's. A bend is a bend
 * whoever wrote it — the user or an arrange — so the row says whether there is one
 * and not who put it there. ADR-039.
 */
describe("who shaped the line", () => {
  const rowsWith = (route: Parameters<typeof buildEdgeDeclarationRows>[1]) =>
    Object.fromEntries(buildEdgeDeclarationRows(edge(), route).map((row) => [row.label, row]));

  it("calls the ports automatic when the board chose both", () => {
    const rows = rowsWith({ from: { side: "right" }, to: { side: "left" } });

    expect(rows["ports"]?.value).toBe("automatic");
    expect(rows["ports"]?.isDeclared).toBe(false);
  });

  it("calls the ports yours when either has a chosen port", () => {
    const rows = rowsWith({ from: { side: "right" }, to: { side: "left", slot: 1 } });

    expect(rows["ports"]?.value).toBe("yours");
    expect(rows["ports"]?.isDeclared).toBe(true);
  });

  it("counts the bends, whoever wrote them", () => {
    expect(rowsWith({ waypoints: [{ x: 1, y: 2 }] })["waypoints"]?.value).toBe("1");
    expect(
      rowsWith({
        waypoints: [
          { x: 1, y: 2 },
          { x: 3, y: 2 },
        ],
      })["waypoints"]?.value,
    ).toBe("2");
    expect(rowsWith({ from: { side: "right" } })["waypoints"]?.value).toBe("none");
    expect(rowsWith(undefined)["waypoints"]?.isDeclared).toBe(false);
  });
});
