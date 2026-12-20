import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO } from "./scenario-fixture";
import { StandInWorker } from "./stand-in-worker";

import type { SolveRequest } from "@/components/canvas/solve-protocol";

/**
 * The health card while its answers are worked out (ADR-052). Before the first rung the Headroom
 * cell shows the sweep, and while the blast radius runs the third cell shows it too. Both
 * show only after 150 ms, and neither shows loading words: those are the cell's name.
 */

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { HealthCellsProbe, announced, cellOf, probeTap, visibleWithText, workingSweepsIn } =
  await import("./health-cells-probe");

const UPDATE_DELAY_MS = 150;

const mount = (nodeId = "orders") =>
  render(
    <CanvasProviders scene={FIXTURE_SCENARIO}>
      <HealthCellsProbe nodeId={nodeId} />
    </CanvasProviders>,
  );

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
    expect(cellOf("headroom")).toHaveAccessibleName("Headroom: Trying traffic up to 16×");
    expect(announced()).toContain("Updating headroom");
  });

  it("shows what the finished rungs prove, as a partial answer", () => {
    mount();
    waitForTheDelay();
    const firstRung = unanswered("rung").find(
      ({ request }) => request.kind === "rung" && request.input.trafficFactor === 1,
    );
    if (!firstRung) throw new Error("the ladder should have asked for its rung at 1×");

    act(() => {
      firstRung.worker.reply(firstRung.request.id);
    });

    const cell = within(cellOf("headroom"));
    expect(cell.getByText("above 1×")).toBeInTheDocument();
    expect(cell.getByText("Holds at 1×")).toBeInTheDocument();
    expect(visibleWithText("Holds at 1×, still trying higher")).toHaveLength(0);
    expect(cellOf("headroom")).toHaveAccessibleName(
      "Headroom above 1×. Holds at 1×, still trying higher",
    );
    expect(workingSweepsIn(cellOf("headroom"))).toBe(0);
  });

  it("settles on the first factor where the node gives way, and names the limit under the card", () => {
    mount();
    answerEveryRung();

    const cell = within(cellOf("headroom"));
    expect(cell.getByText("4.25×")).toBeInTheDocument();
    expect(cell.getByText("then exhausts its thread pool")).toBeInTheDocument();
    expect(screen.getByTestId("reason")).toHaveTextContent(
      "exhausts its thread pool · 43% utilisation",
    );
    expect(within(cellOf("headroom", "compact")).getByText("4.25×")).toBeInTheDocument();
  });

  it("keeps the figure for a run shorter than the delay, and shows no old figure after it", () => {
    mount();
    answerEveryRung();

    act(() => {
      probeTap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "orders", replicas: 16 }, "spread wide");
    });
    replyTo("solve");
    expect(within(cellOf("headroom")).getByText("4.25×")).toBeInTheDocument();

    waitForTheDelay();

    expect(screen.queryByText("4.25×")).not.toBeInTheDocument();
    expect(workingSweepsIn(cellOf("headroom"))).toBe(1);
  });
});

describe("a node that gives way at today's traffic", () => {
  const underOne = /\b0\.\d+×|below 1×/;

  it("shows no headroom as soon as the rung at 1× fails, and never a figure under 1×", () => {
    mount();
    answerEveryRung();

    edit("serviceTimeP50Ms", 5000);
    waitForTheDelay();
    answerEveryRung(() => {
      expect(cellOf("headroom").textContent).not.toMatch(underOne);
      expect(cellOf("headroom", "compact").textContent).not.toMatch(underOne);
    });

    expect(within(cellOf("headroom")).getByText("—")).toBeInTheDocument();
    expect(cellOf("headroom")).toHaveAccessibleName(/^No headroom: /);
  });
});

describe("a node that recovers", () => {
  it("drops the held No headroom at once when the live status is quiet again", () => {
    mount();
    answerEveryRung();
    edit("serviceTimeP50Ms", 5000);
    answerEveryRung();
    expect(cellOf("headroom")).toHaveAccessibleName(/^No headroom: /);

    edit("serviceTimeP50Ms", 12);

    expect(cellOf("headroom")).not.toHaveAccessibleName(/^No headroom/);
    expect(within(cellOf("headroom")).queryByText("—")).not.toBeInTheDocument();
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

  it("shows the count when the answer lands", () => {
    mount();
    replyTo("impact");

    const cell = within(cellOf("dies"));
    expect(cell.getByText(/^go(es)? down with it$/)).toBeInTheDocument();
    expect(workingSweepsIn(cellOf("dies"))).toBe(0);
  });

  it("keeps the last answer through the delay when an edit asks again, then shows the sweep", () => {
    mount();
    replyTo("impact");
    const answered = cellOf("dies").textContent;

    edit("serviceTimeP50Ms", 90);
    expect(cellOf("dies").textContent).toBe(answered);

    waitForTheDelay();

    expect(within(cellOf("dies")).queryByText(/with it$/)).not.toBeInTheDocument();
    expect(workingSweepsIn(cellOf("dies"))).toBe(1);
  });
});
