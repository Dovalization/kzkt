import { buildNewDesignFrom, NewDesign } from "kzkt/design/new-design";
import { describe, expect, it } from "vitest";

/**
 * The boundary a Server Action parses at.
 *
 * Imported rather than restated. `createDesign` is a `"use server"` module and
 * may only export async functions, so a schema declared in there is one no test
 * can reach -- and a test that re-declares the rule guards its own copy while
 * the real one drifts. The schema lives in `design/` for exactly that reason.
 */

const accepts = (input: unknown) => NewDesign.safeParse(input).success;

describe("what a new design accepts", () => {
  it("takes a name and a rate", () => {
    expect(accepts({ title: "Checkout path", rps: 8000 })).toBe(true);
  });

  /**
   * The dialog trims and disables its button on an empty name, but neither is a
   * guarantee: this action is a public endpoint reachable whatever the UI
   * shows, and `min(1)` AFTER `trim()` is what makes a whitespace-only title
   * impossible rather than merely unlikely.
   */
  it("refuses a name that is blank or only whitespace", () => {
    expect(accepts({ title: "", rps: 2000 })).toBe(false);
    expect(accepts({ title: "   ", rps: 2000 })).toBe(false);
  });

  it("refuses a rate that is not a usable number", () => {
    expect(accepts({ title: "Fine", rps: 0 })).toBe(false);
    expect(accepts({ title: "Fine", rps: -1 })).toBe(false);
    expect(accepts({ title: "Fine", rps: Number.NaN })).toBe(false);
    expect(accepts({ title: "Fine", rps: Number.POSITIVE_INFINITY })).toBe(false);
    // The ceiling's real job. Zod rejects NaN and Infinity on its own; a large
    // FINITE number is the one it takes and a fat finger produces.
    expect(accepts({ title: "Fine", rps: 1e12 })).toBe(false);
    expect(accepts({ title: "Fine", rps: 10_000_000 })).toBe(true);
    // The dialog holds its field as text, so a string that looks like a number
    // is the exact mistake a caller can make.
    expect(accepts({ title: "Fine", rps: "8000" })).toBe(false);
  });

  it("refuses a payload missing either half", () => {
    expect(accepts({ title: "Fine" })).toBe(false);
    expect(accepts({ rps: 2000 })).toBe(false);
    expect(accepts(undefined)).toBe(false);
  });
});

describe("what a new design starts as", () => {
  // A const-owned counter rather than a bare `let`: the ids have to be stable
  // per test, so each one resets it before calling `buildNewDesignFrom`.
  const counter = { next: 0 };
  const ids = () => `id-${String((counter.next += 1))}`;

  it("carries the name into the document, trimmed", () => {
    counter.next = 0;
    const { design } = buildNewDesignFrom({ title: "  Checkout path  ", rps: 2000 }, ids);

    expect(design.title).toBe("Checkout path");
  });

  /**
   * A workload as well as a document. A row saved with a null workload is not
   * complete: the canvas would synthesise the same one on open, and only one of
   * those two is something another client can read back.
   */
  it("pins the rate onto a workload aimed at the seed node", () => {
    counter.next = 0;
    const { design, workload } = buildNewDesignFrom({ title: "Checkout path", rps: 8000 }, ids);

    expect(workload.rps).toBe(8000);
    expect(workload.requestClasses[0]?.entryNodeId).toBe(design.nodes[0]?.id);
  });

  it("starts as one client and nothing else, whatever the request said", () => {
    counter.next = 0;
    const { design } = buildNewDesignFrom({ title: "Checkout path", rps: 8000 }, ids);

    expect(design.nodes).toHaveLength(1);
    expect(design.nodes[0]?.componentId).toBe("client");
    expect(design.edges).toEqual([]);
  });
});
