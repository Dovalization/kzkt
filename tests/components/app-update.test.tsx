import { afterEach, describe, expect, it, vi } from "vitest";

import { claimReloadForUpdate, requestReloadForUpdate } from "@/shared/infra/app-update";
import { markWritePending } from "@/shared/infra/unload-warning";

afterEach(() => {
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("the reload after an update", () => {
  it("is claimed once, and again only after a minute, so a failing page does not reload for ever", () => {
    const storage = window.sessionStorage;
    expect(claimReloadForUpdate(storage, 1_000_000)).toBe(true);
    expect(claimReloadForUpdate(storage, 1_000_000 + 59_999)).toBe(false);
    expect(claimReloadForUpdate(storage, 1_000_000 + 60_000)).toBe(true);
  });

  it("waits until a pending write lands, and reloads once", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    const markLanded = markWritePending();

    const first = requestReloadForUpdate();
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();

    markLanded();
    expect(await first).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    expect(await requestReloadForUpdate()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
