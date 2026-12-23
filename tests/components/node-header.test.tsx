import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { splitFigure } from "@/components/canvas/inspector/inspector-header";
import { NodeHeader } from "@/components/canvas/inspector/node-header";

import type { HeaderReading } from "@/components/canvas/inspector/node-readings";
import type { ReactNode } from "react";

const compactReadings: HeaderReading[] = [
  { label: "p99", value: "109ms" },
  { label: "Errors", value: "0.0%" },
];

interface CardSlots {
  status: ReactNode;
  compactStatus: ReactNode;
}

const CARD: CardSlots = {
  status: <p>The status</p>,
  compactStatus: <p>The compact status</p>,
};

const mountScrolled = (slots: Partial<CardSlots> = CARD) => {
  stubLayout();
  const position = { top: 0 };
  const view = render(
    <div data-slot="sidebar-content">
      <NodeHeader
        title="Checkout API"
        subtitle="App server · Compute"
        status={slots.status}
        compactStatus={slots.compactStatus}
        compactReadings={compactReadings}
      />
      <div>The form</div>
    </div>,
  );
  const scroller = view.container.querySelector<HTMLElement>("[data-slot=sidebar-content]");
  if (!scroller) throw new Error("the scroller should be mounted");
  Object.defineProperty(scroller, "scrollTop", {
    get: () => position.top,
    set: (next: number) => {
      position.top = next;
    },
    configurable: true,
  });
  const scrollTo = (next: number) => {
    position.top = next;
    act(() => {
      scroller.dispatchEvent(new Event("scroll"));
    });
  };

  return { scrollTo };
};

/** jsdom lays nothing out, so a name sits lower and the header is taller until it turns compact. */
const stubLayout = () => {
  const isCompactAt = (element: Element) => element.closest("[data-compact]") !== null;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const top = isCompactAt(this) ? 0 : 20;
    return new DOMRect(0, top, 100, 20);
  });
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(2000);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.hasAttribute("data-compact") ? 130 : 330;
  });
};

const stubMotion = ({ isReduced }: { isReduced: boolean }) => {
  const animate = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: isReduced && query.includes("reduce"),
    media: query,
  }));
  stubLayout();
  return animate;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
});

describe("the node header at rest", () => {
  it("shows the kind and the status", () => {
    mountScrolled();

    expect(screen.getByText("App server · Compute")).toBeInTheDocument();
    expect(screen.getByText("The status")).toBeInTheDocument();
    expect(screen.queryByText("Offered")).toBeNull();
  });

  it("puts the name and the kind on the muted ground, with the status straight under it", () => {
    mountScrolled();

    const strip = document.querySelector<HTMLElement>("[data-slot=title-strip]");
    expect(strip).toHaveClass("bg-muted");
    expect(strip).toHaveTextContent("App server · Compute");
    expect(strip?.nextElementSibling).toHaveTextContent(/^The status$/);
  });
});

describe("the node header once scrolled", () => {
  it("turns compact past 24 px, and keeps the name, the status and two readings", () => {
    const { scrollTo } = mountScrolled();

    scrollTo(24);
    expect(screen.getByText("The status")).toBeInTheDocument();

    scrollTo(25);
    expect(screen.queryByText("The status")).toBeNull();
    expect(screen.queryByText("App server · Compute")).toBeNull();
    expect(screen.getByRole("heading", { name: "Checkout API" })).toBeInTheDocument();
    expect(screen.getByText("The compact status")).toBeInTheDocument();
    ["p99", "Errors"].forEach((label) => {
      expect(screen.getByText(label)).toBeInTheDocument();
    });
  });

  it("stays compact until it is under 20 px from the top", () => {
    const { scrollTo } = mountScrolled();
    scrollTo(40);

    scrollTo(20);
    expect(screen.queryByText("The status")).toBeNull();

    scrollTo(19);
    expect(screen.getByText("The status")).toBeInTheDocument();
    expect(screen.queryByText("The compact status")).toBeNull();
  });

  it("stays whole where the panel cannot stay scrolled under the compact form", () => {
    const { scrollTo } = mountScrolled();
    // The compact form is 200 px shorter, and leaves 20 px to scroll: under the 24 px it needs.
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() =>
      document.querySelector("[data-compact]") ? 20 : 220,
    );

    scrollTo(25);
    expect(screen.getByText("The status")).toBeInTheDocument();
    expect(screen.queryByText("The compact status")).toBeNull();

    scrollTo(30);
    expect(screen.getByText("The status")).toBeInTheDocument();
  });
});

describe("the move between the two", () => {
  it("plays over 180 ms on the curve of the decision", () => {
    const animate = stubMotion({ isReduced: false });
    const { scrollTo } = mountScrolled();

    scrollTo(30);

    expect(animate).toHaveBeenCalled();
    expect(animate.mock.calls.every(([, timing]) => timing.duration === 180)).toBe(true);
    expect(
      animate.mock.calls.every(([, timing]) => timing.easing === "cubic-bezier(0.2, 0, 0, 1)"),
    ).toBe(true);
  });

  it("is instant under reduced motion", () => {
    const animate = stubMotion({ isReduced: true });
    const { scrollTo } = mountScrolled();

    scrollTo(30);

    expect(screen.queryByText("The status")).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });
});

describe("splitFigure", () => {
  it.each([
    ["1.2k rps", "1.2k", "rps"],
    ["109ms", "109", "ms"],
    ["0.0%", "0.0%", ""],
    ["<1ms", "<1", "ms"],
    ["2.5k", "2.5k", ""],
  ])("splits %s into its figure and its unit", (value, figure, unit) => {
    expect(splitFigure(value)).toEqual({ figure, unit });
  });
});
