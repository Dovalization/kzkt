import { describe, expect, it } from "vitest";

import {
  getSharedValue,
  hasOwnValue,
  withLinkedClass,
  withOwnValue,
  withSharedValue,
} from "@/components/canvas/inspector/shared-class-value";

describe("a value shared by the request classes", () => {
  it("is bare until a class takes its own", () => {
    expect(hasOwnValue(800, "orders")).toBe(false);
    expect(getSharedValue(800)).toBe(800);
  });

  it("becomes a mapping with a default when the first class takes its own", () => {
    expect(withOwnValue(800, "exports", 5000)).toEqual({
      byRequestClass: { exports: 5000 },
      default: 800,
    });
  });

  it("changes for every linked class and leaves an own value alone", () => {
    const value = withOwnValue(800, "exports", 5000);

    expect(withSharedValue(value, 1200)).toEqual({
      byRequestClass: { exports: 5000 },
      default: 1200,
    });
  });

  it("goes back to the bare value when the last class links again", () => {
    const value = withOwnValue(800, "exports", 5000);

    expect(withLinkedClass(value, "exports")).toBe(800);
  });

  it("takes the value on screen as the shared one where there was none", () => {
    const value = { byRequestClass: { orders: 3, exports: 1 } };

    expect(withLinkedClass(value, "orders")).toEqual({
      byRequestClass: { exports: 1 },
      default: 3,
    });
    expect(hasOwnValue(value, "orders")).toBe(true);
  });

  it("names no class as its own in a file that names every class", () => {
    const value = { byRequestClass: { orders: 3, exports: 1 } };

    expect(hasOwnValue(value, "exports")).toBe(true);
    expect(getSharedValue(value)).toBeUndefined();
  });

  it("clears the shared value and keeps the own ones", () => {
    const value = withOwnValue(800, "exports", 5000);

    expect(withSharedValue(value, undefined)).toEqual({ byRequestClass: { exports: 5000 } });
    expect(withSharedValue(800, undefined)).toBeUndefined();
  });
});
