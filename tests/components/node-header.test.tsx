import { act, render, screen, waitFor } from "@testing-library/react";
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

const mountScrolled = (slots: Partial<CardSlots> = CARD, name?: ReactNode) => {
  stubLayout();
  const position = { top: 0 };
  const view = render(
    <div data-slot="sidebar-content">
      <NodeHeader
        title="Checkout API"
        {...(name === undefined ? {} : { name })}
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

  return { scrollTo, scroller };
};

/** jsdom lays nothing out: the whole form is 330 px high and the compact one 130, so it folds over 200 px. */
const stubLayout = () => {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    const form = this.dataset.headerForm;
    if (form === "whole") return 330;
    return form === "compact" ? 130 : 0;
  });
};

const stubReducedMotion = () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce"),
    media: query,
  }));
};

const getHeader = () => screen.getByRole("region", { name: "Checkout API, now" });
const getForm = (form: "whole" | "compact") => {
  const element = getHeader().querySelector<HTMLElement>(`[data-header-form=${form}]`);
  if (!element) throw new Error(`the ${form} form should be mounted`);
  return element;
};
/** A part of the whole form that fades as it folds. */
const getStatus = () => screen.getByText("The status");
const getReadings = () => {
  const readings = getForm("compact").querySelector<HTMLElement>("[data-fold=appear]");
  if (!readings) throw new Error("the compact form should have its readings");
  return readings;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the node header at rest", () => {
  it("shows the kind and the status, and the compact form is out of reach", () => {
    mountScrolled();

    expect(screen.getByText("App server · Compute")).toBeInTheDocument();
    expect(screen.getByText("The status")).toBeInTheDocument();
    expect(getForm("whole")).not.toHaveAttribute("inert");
    expect(getForm("compact")).toHaveAttribute("inert");
    expect(getForm("compact")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getAllByRole("heading", { name: "Checkout API" })).toHaveLength(1);
  });

  it("puts the name and the kind on the muted ground, with the status straight under it", () => {
    mountScrolled();

    const strip = document.querySelector<HTMLElement>("[data-slot=title-strip]");
    expect(strip).toHaveClass("bg-muted");
    expect(strip).toHaveTextContent("App server · Compute");
    expect(strip?.nextElementSibling).toHaveTextContent(/^The status$/);
  });
});

describe("the node header as the panel scrolls", () => {
  it("folds as far as the panel scrolls, so its lower edge stays on the content", () => {
    const { scrollTo } = mountScrolled();

    scrollTo(1);
    expect(getHeader().style.clipPath).toBe("inset(0 0 0px 0)");
    scrollTo(100);
    expect(getHeader().style.clipPath).toBe("inset(0 0 99px 0)");
    scrollTo(500);
    expect(getHeader().style.clipPath).toBe("inset(0 0 199px 0)");
  });

  it("fades the whole form in the first half and shows the two readings in the second", () => {
    const { scrollTo } = mountScrolled();

    scrollTo(50);
    expect(Number(getStatus().style.opacity)).toBeCloseTo(0.45);
    expect(getReadings().style.opacity).toBe("0");

    scrollTo(200);
    expect(getStatus().style.opacity).toBe("0");
    expect(getReadings().style.opacity).toBe("1");
  });

  it("gives the pointer and the keys to the compact form past the half of the fold", () => {
    const { scrollTo } = mountScrolled();

    scrollTo(99);
    expect(getHeader()).not.toHaveAttribute("data-compact");
    expect(getForm("compact")).toHaveAttribute("inert");

    scrollTo(100);
    expect(getHeader()).toHaveAttribute("data-compact");
    expect(getForm("whole")).toHaveAttribute("inert");
    expect(getForm("compact")).not.toHaveAttribute("inert");
    expect(getForm("compact")).toHaveTextContent("The compact status");
    expect(screen.getAllByRole("heading", { name: "Checkout API" })).toHaveLength(1);

    scrollTo(0);
    expect(getHeader()).not.toHaveAttribute("data-compact");
  });

  it("under reduced motion, still follows the scroll and changes form at the half without a fade", () => {
    stubReducedMotion();
    const { scrollTo } = mountScrolled();

    scrollTo(50);
    expect(getHeader().style.clipPath).toBe("inset(0 0 49px 0)");
    expect(getStatus().style.opacity).toBe("1");
    expect(getStatus().style.transform).toBe("");
    expect(getReadings().style.opacity).toBe("0");

    scrollTo(100);
    expect(getStatus().style.opacity).toBe("0");
    expect(getReadings().style.opacity).toBe("1");
  });

  it("keeps its form while a field in it is edited, and takes the scroll's form after", async () => {
    const { scrollTo } = mountScrolled(CARD, <input aria-label="Name" />);
    const field = screen.getByRole("textbox", { name: "Name" });

    act(() => {
      field.focus();
    });
    scrollTo(200);
    expect(getHeader()).not.toHaveAttribute("data-compact");
    expect(getStatus().style.opacity).toBe("1");

    act(() => {
      field.blur();
    });
    await waitFor(() => {
      expect(getHeader()).toHaveAttribute("data-compact");
    });
  });

  it("does not fold without a status, as before a solve", () => {
    const { scrollTo } = mountScrolled({});

    scrollTo(200);
    expect(getHeader().style.clipPath).toBe("");
    expect(getHeader().querySelector("[data-header-form=compact]")).toBeNull();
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
