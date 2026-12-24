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

/** The form under the header, and the panel's height: with the whole header, it scrolls 5 px. */
const FORM_HEIGHT_PX = 300;
const PANEL_HEIGHT_PX = 625;

/**
 * jsdom lays nothing out: the whole form is 330 px high and the compact one 130, so it folds over
 * 200 px. The header is as high as its style says, and the panel holds it, the form and its padding.
 */
const stubLayout = () => {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    const form = this.dataset.headerForm;
    if (form === "whole") return 330;
    if (form === "compact") return 130;
    return this.tagName === "SECTION" ? Number.parseFloat(this.style.height) || 330 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    const header = this.querySelector("section");
    const headerHeight = header ? Number.parseFloat(header.style.height) || 330 : 0;
    const paddingPx = Number.parseFloat(this.style.paddingBottom) || 0;
    return headerHeight + FORM_HEIGHT_PX + paddingPx;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(PANEL_HEIGHT_PX);
};

/** Animation frames that run only when a test moves the time on, 16 ms at a time. */
const stubFrames = () => {
  const queue = new Map<number, FrameRequestCallback>();
  const clock = { now: 0, lastId: 0 };
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    clock.lastId += 1;
    queue.set(clock.lastId, callback);
    return clock.lastId;
  });
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
    queue.delete(handle);
  });
  return (durationMs: number) => {
    const end = clock.now + durationMs;
    while (clock.now < end) {
      clock.now += 16;
      const due = [...queue.values()];
      queue.clear();
      act(() => {
        due.forEach((callback) => {
          callback(clock.now);
        });
      });
    }
  };
};

/** Longer than the change between the forms takes. */
const PAST_THE_CHANGE_MS = 500;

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
  it("starts to fold on a scroll, and the change runs by itself to the compact form", () => {
    const passTime = stubFrames();
    const { scrollTo } = mountScrolled();

    scrollTo(5);
    passTime(160);
    const heightMidway = Number.parseFloat(getHeader().style.height);
    expect(heightMidway).toBeGreaterThan(130);
    expect(heightMidway).toBeLessThan(330);

    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader().style.height).toBe("130px");
    expect(getHeader()).toHaveAttribute("data-compact");
    expect(getStatus().style.opacity).toBe("0");
    expect(getReadings().style.opacity).toBe("1");
    expect(getReadings().style.transform).toBe("");
  });

  it("folds after a few pixels of scroll, and opens again only at the top", () => {
    const passTime = stubFrames();
    const { scrollTo } = mountScrolled();

    scrollTo(3);
    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader()).not.toHaveAttribute("data-compact");

    scrollTo(50);
    passTime(PAST_THE_CHANGE_MS);
    scrollTo(3);
    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader()).toHaveAttribute("data-compact");

    scrollTo(0);
    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader()).not.toHaveAttribute("data-compact");
    expect(getHeader().style.height).toBe("330px");
    expect(getStatus().style.opacity).toBe("1");
    expect(getReadings().style.opacity).toBe("0");
  });

  it("turns round from where it is when the scroll goes back to the top during the change", () => {
    const passTime = stubFrames();
    const { scrollTo } = mountScrolled();

    scrollTo(50);
    passTime(160);
    const heightWhenTurned = Number.parseFloat(getHeader().style.height);
    scrollTo(0);
    passTime(32);
    expect(Number.parseFloat(getHeader().style.height)).toBeGreaterThan(heightWhenTurned);
    expect(Number.parseFloat(getHeader().style.height)).toBeLessThan(330);

    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader().style.height).toBe("330px");
  });

  it("takes no pointer during the change, and hides what only a hover shows until it ends", () => {
    const passTime = stubFrames();
    const { scrollTo } = mountScrolled();

    scrollTo(50);
    passTime(16);
    expect(getHeader()).toHaveAttribute("data-changing");
    expect(getHeader().style.pointerEvents).toBe("none");
    expect(getHeader()).toHaveClass("[&[data-changing]_[data-hover-only]]:invisible");

    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader()).not.toHaveAttribute("data-changing");
    expect(getHeader().style.pointerEvents).toBe("");
  });

  it("gives the pointer and the keys to the form that a change goes to, from its start", () => {
    const passTime = stubFrames();
    const { scrollTo } = mountScrolled();

    scrollTo(100);
    expect(getForm("whole")).toHaveAttribute("inert");
    expect(getForm("compact")).not.toHaveAttribute("inert");
    expect(getForm("compact")).toHaveTextContent("The compact status");
    expect(screen.getAllByRole("heading", { name: "Checkout API" })).toHaveLength(1);

    passTime(PAST_THE_CHANGE_MS);
    scrollTo(0);
    expect(getForm("whole")).not.toHaveAttribute("inert");
    expect(getForm("compact")).toHaveAttribute("inert");
  });

  it("ends a change at once when the focus enters the header, so the form stands still", () => {
    const passTime = stubFrames();
    const { scrollTo } = mountScrolled(CARD, <button type="button">Rename</button>);

    scrollTo(50);
    passTime(32);
    act(() => {
      screen.getByRole("button", { name: "Rename", hidden: true }).focus();
    });
    expect(getHeader().style.height).toBe("130px");
    expect(getHeader()).not.toHaveAttribute("data-changing");
    expect(getReadings().style.opacity).toBe("1");
  });

  it("keeps some scroll in the compact form of a panel that scrolled only a little", () => {
    const passTime = stubFrames();
    const { scrollTo, scroller } = mountScrolled();

    scrollTo(5);
    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader()).toHaveAttribute("data-compact");
    expect(scroller.scrollHeight - scroller.clientHeight).toBe(24);

    scrollTo(0);
    passTime(PAST_THE_CHANGE_MS);
    expect(scroller.style.paddingBottom).toBe("");
    expect(scroller.scrollHeight - scroller.clientHeight).toBe(5);
  });

  it("under reduced motion, changes form at once", () => {
    stubFrames();
    stubReducedMotion();
    const { scrollTo } = mountScrolled();

    scrollTo(5);
    expect(getHeader().style.height).toBe("130px");
    expect(getHeader()).toHaveAttribute("data-compact");
    expect(getStatus().style.opacity).toBe("0");
    expect(getReadings().style.opacity).toBe("1");
    expect(getReadings().style.transform).toBe("");

    scrollTo(0);
    expect(getHeader().style.height).toBe("330px");
    expect(getStatus().style.opacity).toBe("1");
    expect(getStatus().style.transform).toBe("");
  });

  it("keeps its form while a field in it is edited, and takes the scroll's form after", () => {
    const passTime = stubFrames();
    const { scrollTo } = mountScrolled(CARD, <input aria-label="Name" />);
    const field = screen.getByRole("textbox", { name: "Name" });

    act(() => {
      field.focus();
    });
    scrollTo(200);
    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader()).not.toHaveAttribute("data-compact");
    expect(getStatus().style.opacity).toBe("1");

    act(() => {
      field.blur();
    });
    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader()).toHaveAttribute("data-compact");
  });

  it("does not fold without a status, as before a solve", () => {
    const passTime = stubFrames();
    const { scrollTo } = mountScrolled({});

    scrollTo(200);
    passTime(PAST_THE_CHANGE_MS);
    expect(getHeader().style.height).toBe("");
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
