import { describe, expect, it } from "vitest";

import { isTimeoutOnly } from "@/components/canvas/fix-reason";

import type { Command } from "kzkt/design/history";

const timeout = (edgeId: string): Command => ({
  op: "patchEdge",
  edgeId,
  patch: { timeoutMs: 100 },
});

describe("a fix that only sets timeouts", () => {
  it("is one timeout, or a batch of them", () => {
    expect(isTimeoutOnly(timeout("a"))).toBe(true);
    expect(
      isTimeoutOnly({ op: "batch", label: "fix", commands: [timeout("a"), timeout("b")] }),
    ).toBe(true);
  });

  it("is not a fix that also changes another setting or a size", () => {
    expect(
      isTimeoutOnly({ op: "patchEdge", edgeId: "a", patch: { timeoutMs: 100, fanout: 2 } }),
    ).toBe(false);
    expect(
      isTimeoutOnly({
        op: "batch",
        label: "fix",
        commands: [timeout("a"), { op: "setReplicas", nodeId: "n", replicas: 3 }],
      }),
    ).toBe(false);
  });
});
