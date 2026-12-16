import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  claimReloadForUpdate,
  claimUpdateNotice,
  requestReloadForUpdate,
} from "@/shared/infra/app-update";
import { markWritePending } from "@/shared/infra/unload-warning";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@/components/ui/toast", () => ({ toast: { add: addToast } }));

import { AppUpdateListener } from "@/components/app-update-listener";

afterEach(() => {
  window.sessionStorage.clear();
  addToast.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("the reload after an update", () => {
  it("is claimed once, and again only after a minute, so a failing page does not reload for ever", () => {
    const storage = window.sessionStorage;
    expect(claimReloadForUpdate(storage, 1_000_000)).toBe(true);
    expect(claimReloadForUpdate(storage, 1_000_000 + 59_999)).toBe(false);
    expect(claimReloadForUpdate(storage, 1_000_000 + 60_000)).toBe(true);
  });

  it("gives one page load the same claim, so the error page and the listener agree", async () => {
    const { claimReloadInThisPage } = await import("@/shared/infra/app-update");
    expect(claimReloadInThisPage()).toBe(true);
    expect(claimReloadInThisPage()).toBe(true);

    vi.resetModules();
    const { claimReloadInThisPage: claimInTheNextPage } = await import("@/shared/infra/app-update");
    expect(claimInTheNextPage()).toBe(false);
  });

  it("waits until a pending write lands, then reloads", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    const markLanded = markWritePending();

    const reloading = requestReloadForUpdate();
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();

    markLanded();
    await reloading;
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("the notice after a reload for an update", () => {
  it("is claimed once for a fresh reload, and never for a stale one or with no reload", () => {
    const storage = window.sessionStorage;
    expect(claimUpdateNotice(storage, 1_000_000)).toBe(false);

    claimReloadForUpdate(storage, 1_000_000);
    expect(claimUpdateNotice(storage, 1_000_000 + 30_001)).toBe(false);
    expect(claimUpdateNotice(storage, 1_000_000 + 2_000)).toBe(true);
    expect(claimUpdateNotice(storage, 1_000_000 + 3_000)).toBe(false);
  });

  it("shows a toast on the load after the reload, and not on the load after that", () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    claimReloadForUpdate(window.sessionStorage, 1_000_000);
    vi.setSystemTime(1_001_500);

    const firstLoad = render(<AppUpdateListener />);
    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "KZKT was updated",
        description: expect.stringMatching(/so the page reloaded\. Your work is saved\./),
      }),
    );
    firstLoad.unmount();

    render(<AppUpdateListener />);
    expect(addToast).toHaveBeenCalledTimes(1);
  });

  it("shows no toast on a plain visit long after a reload", () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    claimReloadForUpdate(window.sessionStorage, 1_000_000);
    vi.setSystemTime(1_000_000 + 5 * 60_000);

    render(<AppUpdateListener />);
    expect(addToast).not.toHaveBeenCalled();
  });
});
