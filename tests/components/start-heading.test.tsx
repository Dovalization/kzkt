import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StartHeading } from "@/components/menu/start-heading";
import { HAS_DESIGNS_ATTRIBUTE, HAS_DESIGNS_SCRIPT } from "@/shared/lib/has-designs";
import { writeRecentDesign } from "@/workspace/storage/recent";

const { useRecentDesigns } = vi.hoisted(() => ({
  useRecentDesigns: vi.fn<() => { kind: "reading" } | { kind: "read"; designs: object[] }>(),
}));

vi.mock("@/components/workspace/use-recent-designs", () => ({ useRecentDesigns }));

const STORES = [{ workspaceId: "heading-test", addressSegment: "ada" }];

const isMarked = () => document.documentElement.hasAttribute(HAS_DESIGNS_ATTRIBUTE);

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(HAS_DESIGNS_ATTRIBUTE);
});

describe("the title of the start page", () => {
  it("takes the history of opens before the disk is read, and the disk after", async () => {
    writeRecentDesign("heading-test", "repository", "checkout", 1);
    useRecentDesigns.mockReturnValue({ kind: "reading" });
    const view = render(<StartHeading stores={STORES} />);
    expect(isMarked()).toBe(true);

    // The history names a design that the disk does not have.
    useRecentDesigns.mockReturnValue({ kind: "read", designs: [] });
    view.rerender(<StartHeading stores={STORES} />);

    await waitFor(() => {
      expect(isMarked()).toBe(false);
    });
  });

  it("asks the question of a browser that has opened nothing", () => {
    useRecentDesigns.mockReturnValue({ kind: "reading" });

    render(<StartHeading stores={STORES} />);

    expect(isMarked()).toBe(false);
  });
});

describe("the script of the head", () => {
  /** As the browser runs it, before any code of the app. */
  const run = () => {
    new Function(HAS_DESIGNS_SCRIPT)();
  };

  it("marks the page where the history holds an open", () => {
    writeRecentDesign("any-workspace", "repository", "checkout", 1);

    run();

    expect(isMarked()).toBe(true);
  });

  it("leaves the page unmarked for an empty history and for other keys", () => {
    localStorage.setItem("kzkt.recent.any-workspace", "[]");
    localStorage.setItem("other", "value");

    run();

    expect(isMarked()).toBe(false);
  });
});
