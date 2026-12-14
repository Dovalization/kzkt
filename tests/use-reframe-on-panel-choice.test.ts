/**
 * @vitest-environment jsdom
 */

import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useReframeOnPanelChoice } from "@/components/canvas/use-reframe-on-panel-choice";

interface PanelLayout {
  panelHeight: number;
  activeId: string;
  isCollapsed: boolean;
}

const OPEN_ON_ISSUES: PanelLayout = { panelHeight: 120, activeId: "issues", isCollapsed: false };

const mountPanel = (layout: PanelLayout = OPEN_ON_ISSUES) => {
  const reframe = vi.fn();
  const view = renderHook(
    (props: PanelLayout) => {
      useReframeOnPanelChoice(props, reframe);
    },
    { initialProps: layout },
  );
  return { reframe, rerender: view.rerender };
};

describe("useReframeOnPanelChoice", () => {
  it("reframes once for the first height the panel measures", () => {
    const { reframe, rerender } = mountPanel({ ...OPEN_ON_ISSUES, panelHeight: 0 });

    rerender(OPEN_ON_ISSUES);

    expect(reframe).toHaveBeenCalledExactlyOnceWith(120);
  });

  it("holds still when the Issues list grows and shrinks by itself", () => {
    const { reframe, rerender } = mountPanel();

    rerender({ ...OPEN_ON_ISSUES, panelHeight: 168 });
    rerender({ ...OPEN_ON_ISSUES, panelHeight: 96 });

    expect(reframe).not.toHaveBeenCalled();
  });

  it("reframes when the user collapses the panel, with the height it settles at", () => {
    const { reframe, rerender } = mountPanel();

    rerender({ ...OPEN_ON_ISSUES, isCollapsed: true });
    expect(reframe).not.toHaveBeenCalled();

    rerender({ panelHeight: 36, activeId: "issues", isCollapsed: true });
    expect(reframe).toHaveBeenCalledExactlyOnceWith(36);
  });

  it("reframes when the user opens the panel again", () => {
    const { reframe, rerender } = mountPanel({
      panelHeight: 36,
      activeId: "issues",
      isCollapsed: true,
    });

    rerender({ panelHeight: 36, activeId: "issues", isCollapsed: false });
    rerender(OPEN_ON_ISSUES);

    expect(reframe).toHaveBeenCalledExactlyOnceWith(120);
  });

  it("reframes when the user picks a tab of another height, and only once", () => {
    const { reframe, rerender } = mountPanel();

    rerender({ ...OPEN_ON_ISSUES, activeId: "history" });
    rerender({ panelHeight: 260, activeId: "history", isCollapsed: false });
    rerender({ panelHeight: 300, activeId: "history", isCollapsed: false });

    expect(reframe).toHaveBeenCalledExactlyOnceWith(260);
  });

  describe("a choice that leaves the height as it was", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("is dropped, so a later growth of the Issues list does not reframe", () => {
      vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
      const { reframe, rerender } = mountPanel();

      rerender({ ...OPEN_ON_ISSUES, activeId: "history" });
      vi.advanceTimersByTime(40);
      rerender({ panelHeight: 168, activeId: "history", isCollapsed: false });

      expect(reframe).not.toHaveBeenCalled();
    });

    it("still reframes when the height arrives within those frames", () => {
      vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
      const { reframe, rerender } = mountPanel();

      rerender({ ...OPEN_ON_ISSUES, activeId: "history" });
      vi.advanceTimersByTime(16);
      rerender({ panelHeight: 260, activeId: "history", isCollapsed: false });

      expect(reframe).toHaveBeenCalledExactlyOnceWith(260);
    });
  });
});
