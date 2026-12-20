import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkingLine } from "@/components/ui/working-line";

const WORDS = "Checking what breaks…";

describe("the working line", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is hidden until 150 ms have passed, and said to a screen reader once it shows", () => {
    render(<WorkingLine words={WORDS} />);

    const visible = document.querySelector("[data-slot=working-line]");
    expect(visible).toHaveClass("invisible");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    act(() => {
      vi.advanceTimersByTime(149);
    });
    expect(visible).toHaveClass("invisible");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(visible).not.toHaveClass("invisible");
    expect(screen.getByRole("status")).toHaveTextContent(WORDS);
  });

  it("hides the shimmering copy from a screen reader, so the words are said once", () => {
    render(<WorkingLine words={WORDS} />);

    expect(document.querySelector("[data-slot=working-line]")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });
});
