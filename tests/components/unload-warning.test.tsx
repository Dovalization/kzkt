import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it, vi } from "vitest";

import { createDesignStore } from "@/design/store";
import { startAutosave } from "@/scenario/storage/autosave";
import {
  markUnsavedWork,
  markWritePending,
  waitForPendingWrites,
} from "@/shared/infra/unload-warning";

/** Whether the browser would ask before it leaves the page now. */
const isLeavingStopped = (): boolean => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("the browser's prompt on leaving the page", () => {
  it("is set only while a write is pending", () => {
    expect(isLeavingStopped()).toBe(false);

    const markFirstLanded = markWritePending();
    const markSecondLanded = markWritePending();
    expect(isLeavingStopped()).toBe(true);

    markFirstLanded();
    markFirstLanded();
    expect(isLeavingStopped()).toBe(true);

    markSecondLanded();
    expect(isLeavingStopped()).toBe(false);
  });

  it("is set for work that the browser refused to store, and nothing waits for that work", async () => {
    const markStored = markUnsavedWork();
    expect(isLeavingStopped()).toBe(true);
    await expect(waitForPendingWrites()).resolves.toBeUndefined();

    const markLanded = markWritePending();
    markLanded();
    expect(isLeavingStopped()).toBe(true);

    markStored();
    expect(isLeavingStopped()).toBe(false);
  });

  it("covers an autosave from the edit until its write lands, the wait included", async () => {
    vi.useFakeTimers();
    const design = buildSeedDesign(() => crypto.randomUUID());
    const store = createDesignStore(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
    const write = { finish: () => {} };
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          write.finish = resolve;
        }),
    );
    const stop = startAutosave(store, save);

    const nodeId = design.nodes[0]?.id ?? "";
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 5 }, "up");
    expect(isLeavingStopped()).toBe(true);

    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(isLeavingStopped()).toBe(true);

    write.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(isLeavingStopped()).toBe(false);

    stop();
    vi.useRealTimers();
  });
});
