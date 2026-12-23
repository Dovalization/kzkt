import { getRequestClassValue, mergeByRequestClass } from "kzkt/simulation/solver/by-request-class";
import { describe, expect, it } from "vitest";

import type { RetryPolicy } from "kzkt/design/design";

/**
 * The write half of the `byRequestClass` shape, which had no tests because it
 * lived in a component and no component here is tested. It moved into the
 * engine for that reason: it is a rule about the schema's shape, not about a
 * panel, and the bug it carried was only reachable once a second traffic
 * request class existed.
 */

const REQUEST_CLASS_IDS = ["read", "write"];

describe("mergeByRequestClass", () => {
  it("keeps the other request classes at the uniform scalar rather than dropping them", () => {
    // The bug, reproduced in the browser the day a second request class could exist:
    // an edge declaring `fanout: 3` and a fan-out edit on reads left writes
    // falling back to 1, because the scalar was replaced by a wrapper naming
    // only the request class being edited.
    const merged = mergeByRequestClass<number>(3, "read", 5, REQUEST_CLASS_IDS);

    expect(getRequestClassValue(merged, "read")).toBe(5);
    expect(getRequestClassValue(merged, "write")).toBe(3);
  });

  it("leaves the other request classes alone when the value is already per request class", () => {
    const merged = mergeByRequestClass<number>(
      { byRequestClass: { read: 2, write: 7 } },
      "read",
      5,
      REQUEST_CLASS_IDS,
    );

    expect(getRequestClassValue(merged, "read")).toBe(5);
    expect(getRequestClassValue(merged, "write")).toBe(7);
  });

  it("materialises a declared default instead of carrying it forward", () => {
    // A `default` survives as values, not as a fallback — which is what makes
    // the clear below able to mean anything.
    const merged = mergeByRequestClass<number>(
      { byRequestClass: { read: 2 }, default: 9 },
      "read",
      5,
      REQUEST_CLASS_IDS,
    );

    expect(getRequestClassValue(merged, "read")).toBe(5);
    expect(getRequestClassValue(merged, "write")).toBe(9);
  });

  it("clears one request class without restoring it through a fallback", () => {
    // The reason `default` was rejected as the representation. Keeping the
    // scalar as `default` would make this read 500 again, and "no timeout on
    // reads" and "the old timeout on reads" are not the same edge.
    const merged = mergeByRequestClass<number>(500, "read", undefined, REQUEST_CLASS_IDS);

    expect(getRequestClassValue(merged, "read")).toBeUndefined();
    expect(getRequestClassValue(merged, "write")).toBe(500);
  });

  it("returns nothing once every request class is cleared", () => {
    const oneLeft = mergeByRequestClass<number>(500, "read", undefined, REQUEST_CLASS_IDS);

    expect(
      mergeByRequestClass<number>(oneLeft, "write", undefined, REQUEST_CLASS_IDS),
    ).toBeUndefined();
  });

  it("sets a request class on a field nothing declared", () => {
    const merged = mergeByRequestClass<number>(undefined, "read", 250, REQUEST_CLASS_IDS);

    expect(getRequestClassValue(merged, "read")).toBe(250);
    expect(getRequestClassValue(merged, "write")).toBeUndefined();
  });

  it("carries object values per request class, not just numbers", () => {
    const merged = mergeByRequestClass<RetryPolicy>(
      { attempts: 3 },
      "read",
      { attempts: 5 },
      REQUEST_CLASS_IDS,
    );

    expect(getRequestClassValue(merged, "read")?.attempts).toBe(5);
    expect(getRequestClassValue(merged, "write")?.attempts).toBe(3);
  });

  it("ignores a request class the workload no longer declares", () => {
    // A request class removed in the workload panel leaves its key behind on every
    // edge that named it. Spreading across the DECLARED ids drops it rather
    // than preserving a value nothing can read.
    const merged = mergeByRequestClass<number>(
      { byRequestClass: { read: 2, retired: 8 } },
      "read",
      5,
      REQUEST_CLASS_IDS,
    );

    expect(getRequestClassValue(merged, "retired")).toBeUndefined();
  });
});
