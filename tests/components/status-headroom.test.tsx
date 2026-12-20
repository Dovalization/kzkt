import { useEffect } from "react";

import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO } from "./scenario-fixture";
import { StandInWorker } from "./stand-in-worker";

/**
 * The headroom row of the node inspector (ADR-052): it needs no ask, it narrows while the ladder
 * runs, it shows no figure of an old design once the update shows, and it shows only after 150 ms.
 * The compact header carries the same figure after the status figure.
 */

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { useDesignStore } = await import("@/components/canvas/design-provider");
const { NodeHeadroomFigure, NodeHeadroomRow, StatusHeadroomRow } =
  await import("@/components/canvas/inspector/status-headroom");

const UPDATE_DELAY_MS = 150;

type DesignStore = ReturnType<typeof useDesignStore>;

const tap: { store?: DesignStore } = {};

function NodeHeadroomProbe() {
  const store = useDesignStore();

  useEffect(() => {
    tap.store = store;
  }, [store]);

  return (
    <>
      <NodeHeadroomRow nodeId="orders" />
      <p data-testid="compact">
        <NodeHeadroomFigure nodeId="orders" />
      </p>
    </>
  );
}

const mount = () =>
  render(
    <CanvasProviders scene={FIXTURE_SCENARIO}>
      <NodeHeadroomProbe />
    </CanvasProviders>,
  );

const row = () => within(screen.getByRole("group", { name: "Headroom" }));
const compact = () => within(screen.getByTestId("compact"));

const liveWorker = () => {
  const worker = StandInWorker.created.at(-1);
  if (!worker) throw new Error("the live solve's worker is the last created");
  return worker;
};
const poolWorkers = () => StandInWorker.created.slice(0, -1);

const waiting = () =>
  poolWorkers().flatMap((worker) => worker.unanswered().map((request) => ({ worker, request })));

const drain = () => {
  const pending = waiting();
  if (pending.length === 0) return;

  pending.forEach(({ worker, request }) => {
    act(() => {
      worker.reply(request.id);
    });
  });
  drain();
};

const waitForUpdateToShow = () => {
  act(() => {
    vi.advanceTimersByTime(UPDATE_DELAY_MS);
  });
};

describe("the headroom row of a node", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    StandInWorker.created.length = 0;
    vi.useRealTimers();
  });

  it("shows nothing for the first 150 ms, and then the first state of a run", () => {
    mount();

    act(() => {
      vi.advanceTimersByTime(UPDATE_DELAY_MS - 1);
    });
    expect(row().queryByText("…")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(row().getByText("Headroom")).toBeInTheDocument();
    expect(row().getByText("…")).toBeInTheDocument();
    expect(row().getByText("Trying traffic up to 16×")).toBeInTheDocument();
    expect(row().getByText("Updating headroom")).toBeInTheDocument();
  });

  it("narrows to what the finished solves prove", () => {
    mount();
    waitForUpdateToShow();
    const firstRung = waiting().find(
      ({ request }) => request.kind === "rung" && request.input.trafficFactor === 1,
    );
    if (!firstRung) throw new Error("the ladder should have asked for its rung at 1×");

    act(() => {
      firstRung.worker.reply(firstRung.request.id);
    });

    expect(row().getByText("above 1×")).toBeInTheDocument();
    expect(row().getByText("Holds at 1×, still trying higher")).toBeInTheDocument();
  });

  it("settles on the first factor where the node gives way, with no ask, and names a limit of its own", () => {
    mount();
    drain();

    expect(row().getByText("4.25×")).toBeInTheDocument();
    expect(row().getByText("exhausts its thread pool · 43% utilisation")).toBeInTheDocument();
    expect(row().queryByText("Updating headroom")).not.toBeInTheDocument();
  });

  it("keeps the figure for a run shorter than the delay, and shows no old figure after it", () => {
    mount();
    drain();
    expect(row().getByText("4.25×")).toBeInTheDocument();

    act(() => {
      tap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "orders", replicas: 16 }, "spread wide");
    });
    act(() => {
      liveWorker().reply(0);
    });

    expect(row().getByText("4.25×")).toBeInTheDocument();

    waitForUpdateToShow();

    expect(screen.queryByText("4.25×")).not.toBeInTheDocument();
    expect(row().getByText("…")).toBeInTheDocument();
  });
});

describe("a node that gives way at today's traffic", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    StandInWorker.created.length = 0;
    vi.useRealTimers();
  });

  const overloadOrders = () => {
    act(() => {
      tap.store
        ?.getState()
        .dispatch(
          { op: "setParam", nodeId: "orders", key: "serviceTimeP50Ms", value: 5000 },
          "overload",
        );
    });
    act(() => {
      liveWorker().reply(0);
    });
  };

  it("has no headroom row and no compact factor, since its status says it", () => {
    mount();
    drain();
    expect(row().getByText("4.25×")).toBeInTheDocument();

    overloadOrders();
    drain();

    expect(screen.queryByRole("group", { name: "Headroom" })).not.toBeInTheDocument();
    expect(screen.getByTestId("compact")).toBeEmptyDOMElement();
  });
});

describe("the headroom figure of the compact header", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    StandInWorker.created.length = 0;
    vi.useRealTimers();
  });

  it("shows the settled factor after the status figure", () => {
    mount();
    drain();

    expect(compact().getByText("4.25×")).toBeInTheDocument();
    expect(compact().getByText("·")).toBeInTheDocument();
  });

  it("shows only the update, and not the old factor, while a run narrows it", () => {
    mount();
    drain();
    act(() => {
      tap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "orders", replicas: 16 }, "spread wide");
    });
    act(() => {
      liveWorker().reply(0);
    });
    waitForUpdateToShow();

    expect(compact().queryByText("4.25×")).not.toBeInTheDocument();
    expect(compact().getByText("…")).toHaveClass("working-line");
  });

  it("shows nothing before the first solve and before the delay", () => {
    mount();

    expect(screen.getByTestId("compact")).toBeEmptyDOMElement();
  });
});

describe("the reason under a settled row", () => {
  const settled = { lowerFactor: 4, upperFactor: 4.25 };

  it("shows the reason that names another limit, under the figure", () => {
    render(
      <StatusHeadroomRow
        range={settled}
        isRunning={false}
        settledReason="exhausts its thread pool · 43% utilisation"
        tone="status-shedding"
      />,
    );

    expect(row().getByText("4.25×")).toHaveClass("text-status-shedding");
    expect(row().getByText("exhausts its thread pool · 43% utilisation")).toHaveClass("text-right");
  });

  it("shows no second line when the reason only repeats the note", () => {
    render(
      <StatusHeadroomRow
        range={settled}
        isRunning={false}
        settledReason={undefined}
        tone="status-shedding"
      />,
    );

    expect(row().getByText("4.25×")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Headroom" }).querySelectorAll("p")).toHaveLength(0);
  });

  it("says past 16× when nothing breaks", () => {
    render(
      <StatusHeadroomRow
        range={{ lowerFactor: 16, upperFactor: undefined }}
        isRunning={false}
        settledReason={undefined}
        tone="status-idle"
      />,
    );

    expect(row().getByText("past 16×")).toBeInTheDocument();
  });
});
