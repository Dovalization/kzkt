import { render, screen } from "@testing-library/react";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDesignStore } from "@/design/store";

const openHomeFresh = vi.fn();
const addToast = vi.fn();
const keys = { areHeld: true };

vi.mock("@/components/auth/open-home-fresh", () => ({ openHomeFresh: () => openHomeFresh() }));
vi.mock("@/components/ui/toast", () => ({ toast: { add: (item: unknown) => addToast(item) } }));
vi.mock("@/workspace/storage/workspace-key", () => ({
  holdsWorkspaceKey: () => keys.areHeld,
  clearWorkspaceKeys: () => {
    keys.areHeld = false;
  },
}));

/** One page load: it leaves once, so it has its own copy of the modules. */
const openPage = async () => {
  vi.resetModules();
  const { openHomeAfterSignOut } = await import("@/components/auth/open-home-after-sign-out");
  const { markWritePending } = await import("@/shared/infra/unload-warning");
  const { startAutosave } = await import("@/scenario/storage/autosave");
  const { SignOutListener } = await import("@/components/auth/sign-out-listener");
  return { openHomeAfterSignOut, markWritePending, startAutosave, SignOutListener };
};

/** Whether the browser would ask "Leave site?" now. */
const wouldBrowserAsk = (): boolean => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(() => {
  keys.areHeld = true;
  openHomeFresh.mockClear();
  addToast.mockClear();
  window.sessionStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.querySelectorAll("[data-slot=page-cover]").forEach((cover) => {
    cover.remove();
  });
});

describe("a page that leaves after a sign-out", () => {
  it("goes at once where nothing is being written, and forgets the key", async () => {
    const { openHomeAfterSignOut } = await openPage();

    await openHomeAfterSignOut();

    expect(openHomeFresh).toHaveBeenCalledTimes(1);
    expect(keys.areHeld).toBe(false);
  });

  it("lets the write under way land first, with the key still there", async () => {
    const { openHomeAfterSignOut, markWritePending } = await openPage();
    const markLanded = markWritePending();

    const leaving = openHomeAfterSignOut();
    await vi.advanceTimersByTimeAsync(300);
    expect(openHomeFresh).not.toHaveBeenCalled();
    expect(keys.areHeld).toBe(true);

    markLanded();
    await leaving;
    expect(openHomeFresh).toHaveBeenCalledTimes(1);
    expect(keys.areHeld).toBe(false);
  });

  it("counts an edit that waits for the autosave as a write under way", async () => {
    const { openHomeAfterSignOut, startAutosave } = await openPage();
    const design = buildSeedDesign(() => crypto.randomUUID());
    const nodeId = design.nodes[0]?.id ?? "";
    const store = createDesignStore(design, buildDefaultWorkload(nodeId));
    const save = vi.fn(() => Promise.resolve());
    startAutosave(store, save);
    store.getState().dispatch({ op: "setNodeNotes", nodeId, notes: "the last edit" }, "note");

    const leaving = openHomeAfterSignOut();
    await vi.advanceTimersByTimeAsync(600);
    await leaving;

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(
      openHomeFresh.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("covers the page at once, and joins a second call to the first", async () => {
    const { openHomeAfterSignOut, markWritePending } = await openPage();
    const markLanded = markWritePending();

    const first = openHomeAfterSignOut();
    const second = openHomeAfterSignOut();

    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("Signing out…");
    markLanded();
    await Promise.all([first, second]);
    expect(openHomeFresh).toHaveBeenCalledTimes(1);
  });
});

describe("the edits of a page that leaves after a sign-out", () => {
  it("are complete: what is typed in a field is written, and no key or press comes after it", async () => {
    const { openHomeAfterSignOut, markWritePending } = await openPage();
    const written: string[] = [];
    const handleKey = vi.fn();
    const handlePress = vi.fn();
    render(
      <>
        <input aria-label="Notes" onBlur={(event) => written.push(event.target.value)} />
        <button type="button" onClick={handlePress}>
          Add a replica
        </button>
      </>,
    );
    // The board listens on the window, in both phases.
    window.addEventListener("keydown", handleKey);
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Notes" });
    field.focus();
    field.value = "half a sentence";
    const markLanded = markWritePending();

    const leaving = openHomeAfterSignOut();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    screen.getByRole("button", { name: "Add a replica" }).click();

    expect(written).toEqual(["half a sentence"]);
    expect(handleKey).not.toHaveBeenCalled();
    expect(handlePress).not.toHaveBeenCalled();
    markLanded();
    await leaving;
    window.removeEventListener("keydown", handleKey);
  });
});

describe("a write that takes longer than a second", () => {
  const leaveTooEarly = async () => {
    const page = await openPage();
    page.markWritePending();
    const leaving = page.openHomeAfterSignOut();
    await vi.advanceTimersByTimeAsync(999);
    expect(openHomeFresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await leaving;
  };

  it("does not hold the page, and the browser does not ask", async () => {
    await leaveTooEarly();

    expect(openHomeFresh).toHaveBeenCalledTimes(1);
    expect(wouldBrowserAsk()).toBe(false);
  });

  it("is said on the next page, once", async () => {
    await leaveTooEarly();

    const { SignOutListener } = await openPage();
    render(<SignOutListener />).unmount();
    render(<SignOutListener />).unmount();

    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith({
      title: "Your last change may not be saved",
      description: "The sign-out came before it was written. Sign in and check your design.",
      type: "warning",
      timeout: 0,
    });
  });

  it("is not said where every write landed", async () => {
    const { openHomeAfterSignOut } = await openPage();
    await openHomeAfterSignOut();

    const { SignOutListener } = await openPage();
    render(<SignOutListener />);

    expect(addToast).not.toHaveBeenCalled();
  });
});
