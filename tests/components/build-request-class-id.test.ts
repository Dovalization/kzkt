import { describe, expect, it } from "vitest";

import { buildRequestClassId } from "@/components/canvas/inspector/build-request-class-id";

import type { RequestClass } from "kzkt/simulation/workload";

const requestClassNamed = (id: string): RequestClass => ({
  id,
  label: id,
  entryNodeId: "client",
  traffic: { share: 0.5 },
});

describe("buildRequestClassId", () => {
  it("starts at request-class-1 when no id carries a number", () => {
    expect(buildRequestClassId([requestClassNamed("read"), requestClassNamed("write")])).toBe(
      "request-class-1",
    );
  });

  it("is one past the highest request-class-N", () => {
    const existing = [requestClassNamed("request-class-1"), requestClassNamed("request-class-4")];

    expect(buildRequestClassId(existing)).toBe("request-class-5");
  });

  it("reads the segment-N ids of a file written before the rename, so no new id clashes with one", () => {
    const existing = [requestClassNamed("read"), requestClassNamed("segment-2")];

    expect(buildRequestClassId(existing)).toBe("request-class-3");
  });

  it("counts the two prefixes together", () => {
    const existing = [requestClassNamed("segment-3"), requestClassNamed("request-class-1")];

    expect(buildRequestClassId(existing)).toBe("request-class-4");
  });
});
