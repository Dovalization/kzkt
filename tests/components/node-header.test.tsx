import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NodeHeader, splitFigure } from "@/components/canvas/inspector/node-header";

import type { HeaderReading } from "@/components/canvas/inspector/node-readings";
import type { ReactNode } from "react";

const readings: HeaderReading[] = [
  { label: "Offered", value: "1.2k rps" },
  { label: "p99", value: "109ms" },
  { label: "In queue", value: "0ms" },
  { label: "Shed", value: "0.0%" },
  { label: "Backlog", value: "0" },
  { label: "Cost", value: "4 units" },
];
const compactReadings = [readings[0], readings[1], readings[3]].flatMap((reading) =>
  reading ? [reading] : [],
);

const status = { label: "Healthy", value: "10% utilisation", compactValue: "10%" };

interface HeadroomSlots {
  headroom: ReactNode;
  compactHeadroom: ReactNode;
}

interface ConsequenceSlots {
  consequence: ReactNode;
  consequenceFoot: ReactNode;
}

const mountScrolled = (slots?: Partial<HeadroomSlots & ConsequenceSlots>) => {
  const position = { top: 0 };
  const view = render(
    <div data-slot="sidebar-content">
      <NodeHeader
        title="Checkout API"
        subtitle="App server · Compute"
        status={status}
        notes={["Sheds above 95% utilisation, and saturates at 100%."]}
        readings={readings}
        compactReadings={compactReadings}
        headroom={slots?.headroom}
        compactHeadroom={slots?.compactHeadroom}
        consequence={slots?.consequence}
        consequenceFoot={slots?.consequenceFoot}
      />
      <div>The form</div>
    </div>,
  );
  const scroller = view.container.querySelector<HTMLElement>("[data-slot=sidebar-content]");
  if (!scroller) throw new Error("the scroller should be mounted");
  Object.defineProperty(scroller, "scrollTop", { get: () => position.top, configurable: true });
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
    return this.hasAttribute("data-compact") ? 90 : 330;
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
  it("lists every reading, with the kind and the notes", () => {
    mountScrolled();

    ["Offered", "p99", "In queue", "Shed", "Backlog", "Cost"].forEach((label) => {
      expect(screen.getByText(label)).toBeInTheDocument();
    });
    expect(screen.getByText("App server · Compute")).toBeInTheDocument();
    expect(screen.getByText("10% utilisation")).toBeInTheDocument();
    expect(screen.getByText(/Sheds above 95%/)).toBeInTheDocument();
  });
});

describe("the node header once scrolled", () => {
  it("turns compact past 24 px, and keeps the name, the status and three readings", () => {
    const { scrollTo } = mountScrolled();

    scrollTo(24);
    expect(screen.getByText("In queue")).toBeInTheDocument();

    scrollTo(25);
    expect(screen.queryByText("In queue")).toBeNull();
    expect(screen.queryByText("Cost")).toBeNull();
    expect(screen.queryByText("App server · Compute")).toBeNull();
    expect(screen.getByRole("heading", { name: "Checkout API" })).toBeInTheDocument();
    expect(screen.getByText("Healthy")).toBeInTheDocument();
    expect(screen.getByText("10%")).toBeInTheDocument();
    ["Offered", "p99", "Shed"].forEach((label) => {
      expect(screen.getByText(label)).toBeInTheDocument();
    });
  });

  it("stays compact until it is under 20 px from the top", () => {
    const { scrollTo } = mountScrolled();
    scrollTo(40);

    scrollTo(20);
    expect(screen.queryByText("Cost")).toBeNull();

    scrollTo(19);
    expect(screen.getByText("Cost")).toBeInTheDocument();
    expect(screen.getByText("10% utilisation")).toBeInTheDocument();
  });
});

describe("the headroom in the header", () => {
  const slots: HeadroomSlots = {
    headroom: <p>Headroom row</p>,
    compactHeadroom: <span>Compact factor</span>,
  };
  const follows = (earlier: HTMLElement, later: HTMLElement) =>
    Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("puts the row directly under the status, before the shared note", () => {
    mountScrolled(slots);

    const status = screen.getByText("10% utilisation");
    const row = screen.getByText("Headroom row");
    const note = screen.getByText(/Sheds above 95%/);
    expect(follows(status, row)).toBe(true);
    expect(follows(row, note)).toBe(true);
    expect(screen.queryByText("Compact factor")).toBeNull();
  });

  it("swaps the row for the factor after the status figure once compact", () => {
    const { scrollTo } = mountScrolled(slots);

    scrollTo(25);

    expect(screen.queryByText("Headroom row")).toBeNull();
    expect(follows(screen.getByText("10%"), screen.getByText("Compact factor"))).toBe(true);
  });

  it("adds nothing where the status already says it", () => {
    mountScrolled();

    expect(screen.queryByText("Headroom row")).toBeNull();
  });
});

describe("what a stop costs in the header", () => {
  const slots: ConsequenceSlots = {
    consequence: <p>Consequence row</p>,
    consequenceFoot: <p>Consequence foot</p>,
  };
  const follows = (earlier: HTMLElement, later: HTMLElement) =>
    Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("puts the row after the headroom and before the note, and the foot after the readings", () => {
    mountScrolled({ ...slots, headroom: <p>Headroom row</p> });

    const headroom = screen.getByText("Headroom row");
    const row = screen.getByText("Consequence row");
    const note = screen.getByText(/Sheds above 95%/);
    const lastReading = screen.getByText("Cost");
    const foot = screen.getByText("Consequence foot");
    expect(follows(headroom, row)).toBe(true);
    expect(follows(row, note)).toBe(true);
    expect(follows(lastReading, foot)).toBe(true);
  });

  it("leaves the compact header as it was", () => {
    const { scrollTo } = mountScrolled(slots);

    scrollTo(25);

    expect(screen.queryByText("Consequence row")).toBeNull();
    expect(screen.queryByText("Consequence foot")).toBeNull();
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

    expect(screen.queryByText("Cost")).toBeNull();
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
