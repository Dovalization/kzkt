/**
 * @vitest-environment jsdom
 */

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useReframeOnStripToggle } from "@/components/canvas/use-reframe-on-strip-toggle";

const mountStrip = (isOpen: boolean) => {
  const reframe = vi.fn();
  const view = renderHook(
    (props: { isOpen: boolean }) => {
      useReframeOnStripToggle(props.isOpen, reframe);
    },
    { initialProps: { isOpen } },
  );
  return { reframe, rerender: view.rerender };
};

describe("useReframeOnStripToggle", () => {
  it("holds still when the board mounts, open or shut", () => {
    expect(mountStrip(false).reframe).not.toHaveBeenCalled();
    expect(mountStrip(true).reframe).not.toHaveBeenCalled();
  });

  it("reframes when the strip opens, and again when it shuts", () => {
    const { reframe, rerender } = mountStrip(false);

    rerender({ isOpen: true });
    expect(reframe).toHaveBeenCalledTimes(1);

    rerender({ isOpen: false });
    expect(reframe).toHaveBeenCalledTimes(2);
  });

  it("holds still for a render that changes nothing", () => {
    const { reframe, rerender } = mountStrip(false);

    rerender({ isOpen: false });

    expect(reframe).not.toHaveBeenCalled();
  });
});
