import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BOTTOM_PANEL_ATTRIBUTE } from "@/components/canvas/find-bottom-panel-tab";
import { INSPECTOR_TOGGLE_ATTRIBUTE } from "@/components/canvas/inspector-toggle";
import { useKeptFocus } from "@/components/canvas/use-kept-focus";

interface FrameProps {
  hasEdge: boolean;
}

/** The two panels of the canvas, each with a control for an edge that can go away. */
function Frame({ hasEdge }: FrameProps) {
  useKeptFocus();
  return (
    <>
      <button type="button" {...{ [INSPECTOR_TOGGLE_ATTRIBUTE]: "" }}>
        Inspector
      </button>
      {hasEdge && <button type="button">Edge menu</button>}
      <section {...{ [BOTTOM_PANEL_ATTRIBUTE]: "" }}>
        <button type="button" role="tab" aria-selected>
          Issues
        </button>
        <button type="button" role="tab" aria-selected={false}>
          History
        </button>
        {hasEdge && <button type="button">Edge link</button>}
      </section>
    </>
  );
}

const settle = (forMs = 200) => new Promise((resolve) => setTimeout(resolve, forMs));

const loseTheEdge = async (focus: () => void) => {
  const view = render(<Frame hasEdge />);
  focus();
  view.rerender(<Frame hasEdge={false} />);
  await settle();
};

const { matches } = Element.prototype;
/** jsdom guesses it from the events of the tests before, and a browser knows it. */
const setFocusShown = (isShown: boolean) => {
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector) {
    return selector === ":focus-visible" ? isShown : matches.call(this, selector);
  });
};

beforeEach(() => {
  setFocusShown(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the focus of a control that goes away", () => {
  it.each([
    { control: "Edge link", place: { role: "tab", name: "Issues" } },
    { control: "Edge menu", place: { role: "button", name: "Inspector" } },
  ])("goes from $control to the panel where it was", async ({ control, place }) => {
    await loseTheEdge(() => {
      screen.getByRole("button", { name: control }).focus();
    });
    expect(screen.getByRole(place.role, { name: place.name })).toHaveFocus();
  });

  it("goes nowhere where somebody gave it to another control meanwhile", async () => {
    const view = render(<Frame hasEdge />);
    screen.getByRole("button", { name: "Edge link" }).focus();
    view.rerender(<Frame hasEdge={false} />);
    await settle(20);
    screen.getByRole("tab", { name: "History" }).focus();
    await settle();
    expect(screen.getByRole("tab", { name: "History" })).toHaveFocus();
  });

  it("stays on the page after a press with the pointer, whose focus does not show", async () => {
    setFocusShown(false);
    await loseTheEdge(() => {
      screen.getByRole("button", { name: "Edge menu" }).focus();
    });
    expect(document.body).toHaveFocus();
  });

  it("stays on the page where nothing had it", async () => {
    await loseTheEdge(() => undefined);
    expect(document.body).toHaveFocus();
  });
});
