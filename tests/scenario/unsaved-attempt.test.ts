import { createDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { listUnsavedDesigns, writeUnsavedDesign } from "@/design/storage/unsaved";
import { readUnsavedAttempt, writeUnsavedAttempt } from "@/scenario/storage/unsaved-attempt";

import type { Design } from "kzkt/design/design";

/** A `Storage` with no quota, which is all an attempt's round trip needs. */
const memoryStorage = (): Storage => {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear: () => {
      entries.clear();
    },
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    removeItem: (key) => {
      entries.delete(key);
    },
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
};

const design: Design = {
  schema: "sdc/design@1",
  title: "The checkout that retries itself down",
  nodes: [{ id: "api", component: "compute.app_server", replicas: 3 }],
  edges: [],
};
const attempt = { design, workload: createDefaultWorkload("api") };

describe("a visitor's scenario attempt in the tab", () => {
  it("reads back what was written for the scenario", () => {
    const storage = memoryStorage();

    expect(writeUnsavedAttempt(storage, "checkout.fan-out", attempt).success).toBe(true);
    expect(readUnsavedAttempt(storage, "checkout.fan-out")?.design.nodes[0]?.replicas).toBe(3);
  });

  it("gives nothing for a scenario this tab never opened", () => {
    expect(readUnsavedAttempt(memoryStorage(), "checkout.fan-out")).toBeUndefined();
  });

  it("gives nothing for a record it cannot read, so the starter opens", () => {
    const storage = memoryStorage();
    storage.setItem("kzkt.attempt.checkout.fan-out", "not a record");

    expect(readUnsavedAttempt(storage, "checkout.fan-out")).toBeUndefined();
  });

  it("is not one of the designs the tab lists, and a design is not an attempt", () => {
    const storage = memoryStorage();
    writeUnsavedAttempt(storage, "checkout.fan-out", attempt);
    writeUnsavedDesign(storage, "checkout.fan-out", attempt);

    expect(listUnsavedDesigns(storage).map(({ name }) => name)).toEqual(["checkout.fan-out"]);
    expect(storage.length).toBe(2);
  });
});
