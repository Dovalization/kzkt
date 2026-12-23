import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO } from "./scenario-fixture";
import { StandInWorker } from "./stand-in-worker";

import type { SolveRequest } from "@/components/canvas/solve-protocol";

/**
 * The rows of Resilience and the compact card while their answers are worked out (ADR-053). After an edit, and on the first load,
 * both cells show the sweep until the ladder settles and the blast radius answers, and then both
 * answers show together. The sweep shows only after 150 ms, and no cell shows loading words: those
 * are the cell's name.
 */

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { HealthCellsProbe, announced, cellOf, probeTap, visibleWithText, workingSweepsIn } =
  await import("./health-cells-probe");

const UPDATE_DELAY_MS = 150;

/** The row of If this dies once the blast radius has answered for a node that others call. */
const TAKES_NODES = /^If this dies\d+ (node goes|nodes go) down$/;

const probeFor = (nodeId: string) => (
  <CanvasProviders scene={FIXTURE_SCENARIO}>
    <HealthCellsProbe nodeId={nodeId} />
  </CanvasProviders>
);

const mount = (nodeId = "orders") => render(probeFor(nodeId));

const unanswered = (kind: SolveRequest["kind"]) =>
  StandInWorker.created.flatMap((worker) =>
    worker
      .unanswered()
      .filter((request) => request.kind === kind)
      .map((request) => ({ worker, request })),
  );

const replyTo = (kind: SolveRequest["kind"]) => {
  unanswered(kind).forEach(({ worker, request }) => {
    act(() => {
      worker.reply(request.id);
    });
  });
};

const answerEveryRung = (afterEachReply?: () => void) => {
  const pending = unanswered("rung");
  if (pending.length === 0) return;

  pending.forEach(({ worker, request }) => {
    act(() => {
      worker.reply(request.id);
    });
    afterEachReply?.();
  });
  answerEveryRung(afterEachReply);
};

const answerBoth = () => {
  answerEveryRung();
  replyTo("impact");
};

const waitForTheDelay = () => {
  act(() => {
    vi.advanceTimersByTime(UPDATE_DELAY_MS);
  });
};

const edit = (key: string, value: number) => {
  act(() => {
    probeTap.store?.getState().dispatch({ op: "setParam", nodeId: "orders", key, value }, key);
  });
  replyTo("solve");
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  StandInWorker.created.length = 0;
  vi.useRealTimers();
});

describe("the Headroom cell while the ladder runs", () => {
  it("shows nothing for the first 150 ms, then the sweep, and no loading words", () => {
    mount();

    act(() => {
      vi.advanceTimersByTime(UPDATE_DELAY_MS - 1);
    });
    expect(workingSweepsIn(cellOf("headroom"))).toBe(0);

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(workingSweepsIn(cellOf("headroom"))).toBe(1);
    expect(workingSweepsIn(cellOf("headroom", "compact"))).toBe(1);
    expect(visibleWithText("Trying traffic up to 16×")).toHaveLength(0);
    expect(cellOf("headroom")).toHaveAccessibleName("If traffic grows: Trying traffic up to 16×");
    expect(announced()).toContain("Updating headroom");
  });

  it("keeps the sweep after the first rung, and shows no partial range", () => {
    mount();
    waitForTheDelay();
    const firstRung = unanswered("rung").find(
      ({ request }) => request.kind === "rung" && request.input.trafficFactor === 1,
    );
    if (!firstRung) throw new Error("the ladder should have asked for its rung at 1×");

    act(() => {
      firstRung.worker.reply(firstRung.request.id);
    });

    expect(workingSweepsIn(cellOf("headroom"))).toBe(1);
    expect(cellOf("headroom")).toHaveAccessibleName("If traffic grows: Trying traffic up to 16×");
    expect(visibleWithText("Holds at 1×")).toHaveLength(0);
  });

  it("settles on the first factor where the node gives way, and names the limit", () => {
    mount();
    answerBoth();

    expect(cellOf("headroom")).toHaveTextContent(/^If traffic growsconcurrency limit at 4\.25×$/);
    // A failure at a higher traffic is not here yet, so the figure takes no colour.
    const compactFigure = within(cellOf("headroom", "compact")).getByText("4.25×");
    expect(compactFigure.className).not.toMatch(/\btext-status-/);
  });

  it("keeps the figure for a run shorter than the delay, and shows no old figure after it", () => {
    mount();
    answerBoth();

    act(() => {
      probeTap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "orders", replicas: 16 }, "spread wide");
    });
    replyTo("solve");
    expect(cellOf("headroom")).toHaveTextContent(/4\.25×$/);

    waitForTheDelay();

    expect(cellOf("headroom")).not.toHaveTextContent(/4\.25×/);
    expect(screen.queryByText("4.25×")).not.toBeInTheDocument();
    expect(workingSweepsIn(cellOf("headroom"))).toBe(1);
  });
});

describe("a node that gives way at today's traffic", () => {
  const underOne = /\b0\.\d+×|below 1×/;

  it("waits for the settle like any answer, and never shows a figure under 1×", () => {
    mount();
    answerBoth();

    edit("serviceTimeP50Ms", 5000);
    waitForTheDelay();
    replyTo("impact");
    answerEveryRung(() => {
      expect(cellOf("headroom").textContent).not.toMatch(underOne);
      expect(cellOf("headroom", "compact").textContent).not.toMatch(underOne);
    });

    // The failure is already here, so this figure alone wears the tone of the status now.
    expect(within(cellOf("headroom", "compact")).getByText("≤1×").className).toMatch(
      /\btext-status-/,
    );
    expect(cellOf("headroom", "compact")).toHaveAccessibleName(/^Headroom at most 1×, \w/);
    expect(cellOf("headroom")).toHaveAccessibleName("If traffic grows: at its limit now");

    // Its panel says what happens, and has no traffic to give: the failure is at today's.
    expect(cellOf("headroom")).toHaveAccessibleDescription(/What happens/);
    expect(cellOf("headroom")).not.toHaveAccessibleDescription(/Traffic/);
  });
});

describe("a node that recovers", () => {
  it("drops the held No headroom at once when the live status is quiet again", () => {
    mount();
    answerBoth();
    edit("serviceTimeP50Ms", 5000);
    answerBoth();
    expect(cellOf("headroom", "compact")).toHaveAccessibleName(/^Headroom at most 1×/);
    expect(cellOf("headroom")).toHaveAccessibleName("If traffic grows: at its limit now");

    edit("serviceTimeP50Ms", 12);

    expect(cellOf("headroom", "compact")).not.toHaveAccessibleName(/^Headroom at most 1×/);
    expect(within(cellOf("headroom", "compact")).queryByText("≤1×")).not.toBeInTheDocument();
    expect(cellOf("headroom")).not.toHaveTextContent(/at its limit now/);
    expect(workingSweepsIn(cellOf("headroom"))).toBe(1);
  });
});

describe("the If this dies cell while the blast radius runs", () => {
  it("shows nothing before the delay, then the sweep, and no loading words", () => {
    mount();
    expect(workingSweepsIn(cellOf("dies"))).toBe(0);

    waitForTheDelay();

    expect(workingSweepsIn(cellOf("dies"))).toBe(1);
    expect(workingSweepsIn(cellOf("dies", "compact"))).toBe(1);
    expect(visibleWithText("Checking what breaks")).toHaveLength(0);
    expect(cellOf("dies")).toHaveAccessibleName("If this dies: checking what breaks");
    expect(announced()).toContain("Checking what breaks");
  });

  it("shows the count once the ladder has settled too", () => {
    mount();
    answerBoth();

    expect(cellOf("dies")).toHaveTextContent(TAKES_NODES);
    expect(workingSweepsIn(cellOf("dies"))).toBe(0);
  });

  it("keeps the last answer through the delay when an edit asks again, then shows the sweep", () => {
    mount();
    answerBoth();
    const answered = cellOf("dies").textContent;

    edit("serviceTimeP50Ms", 90);
    expect(cellOf("dies").textContent).toBe(answered);

    waitForTheDelay();

    expect(answered).toMatch(TAKES_NODES);
    expect(cellOf("dies")).not.toHaveTextContent(TAKES_NODES);
    expect(workingSweepsIn(cellOf("dies"))).toBe(1);
  });
});

describe("the two answers of an edit", () => {
  it("holds a blast radius that lands first until the ladder settles, then shows both", () => {
    mount();
    waitForTheDelay();

    replyTo("impact");
    expect(workingSweepsIn(cellOf("dies"))).toBe(1);
    expect(workingSweepsIn(cellOf("headroom"))).toBe(1);

    answerEveryRung();
    expect(cellOf("headroom")).toHaveTextContent(/4\.25×$/);
    expect(cellOf("dies")).toHaveTextContent(TAKES_NODES);
  });

  it("holds a settled headroom until the blast radius answers, then shows both", () => {
    mount();
    waitForTheDelay();

    answerEveryRung();
    expect(workingSweepsIn(cellOf("headroom"))).toBe(1);
    expect(screen.queryByText("4.25×")).not.toBeInTheDocument();
    expect(workingSweepsIn(cellOf("dies"))).toBe(1);

    replyTo("impact");
    expect(cellOf("headroom")).toHaveTextContent(/4\.25×$/);
    expect(cellOf("dies")).toHaveTextContent(TAKES_NODES);
  });

  it("leaves the Headroom figure alone on a selection, and shows the sweep in If this dies only", () => {
    const { rerender } = mount();
    answerBoth();

    rerender(probeFor("ledger"));
    waitForTheDelay();

    expect(cellOf("headroom", "compact")).toHaveAccessibleName("Headroom 4.25×, shed threshold");
    expect(workingSweepsIn(cellOf("headroom"))).toBe(0);
    expect(workingSweepsIn(cellOf("dies"))).toBe(1);
  });
});
