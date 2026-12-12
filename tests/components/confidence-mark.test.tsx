import { describe, expect, it } from "vitest";

import { toTermSoftTier } from "@/components/canvas/inspector/confidence-mark";
import { components } from "@/components/canvas/registry";

const appServer = components.get("app-server");
if (!appServer) throw new Error("the registry should carry `app-server`");

describe("the confidence mark beside a term of the WHY panel", () => {
  it("marks the registry's service time where the node states no setting for it", () => {
    expect(toTermSoftTier(appServer, "serviceTimeMs", undefined)).toBeDefined();
    expect(toTermSoftTier(appServer, "serviceTimeMs", { concurrency: 64 })).toBeDefined();
  });

  it("drops the mark where the node states the service time", () => {
    expect(toTermSoftTier(appServer, "serviceTimeMs", { serviceTimeP50Ms: 20 })).toBeUndefined();
  });
});
