import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO } from "./scenario-fixture";
import { StandInWorker } from "./stand-in-worker";

/**
 * The headroom line of the node inspector (ADR-052): it needs no ask, it narrows while the ladder
 * runs, it shows no figure of an old design once the update shows, and it shows only after 150 ms.
 */

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { useDesignStore } = await import("@/components/canvas/design-provider");
const { NodeHeadroom } = await import("@/components/canvas/inspector/node-headroom");

const UPDATE_DELAY_MS = 150;

type DesignStore = ReturnType<typeof useDesignStore>;

const tap: { store?: DesignStore } = {};

function NodeHeadroomProbe() {
  const store = useDesignStore();

  useEffect(() => {
    tap.store = store;
  }, [store]);

  return <NodeHeadroom nodeId="orders" />;
}

const mount = () =>
  render(
    <CanvasProviders scene={FIXTURE_SCENARIO}>
      <NodeHeadroomProbe />
    </CanvasProviders>,
  );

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

describe("the headroom line of a node", () => {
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
    expect(screen.queryByText("Headroom …")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(screen.getByText("Headroom …")).toBeInTheDocument();
    expect(screen.getByText("Trying traffic up to 16×")).toBeInTheDocument();
    expect(screen.getByText("Updating headroom")).toBeInTheDocument();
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

    expect(screen.getByText("Headroom above 1×")).toBeInTheDocument();
    expect(screen.getByText("Holds at 1×, still trying higher")).toBeInTheDocument();
  });

  it("settles on the first factor where the node gives way, with no ask", () => {
    mount();
    drain();

    expect(screen.getByText("Headroom", { exact: false })).toHaveTextContent("Headroom 4.25×");
    expect(screen.queryByText("Updating headroom")).not.toBeInTheDocument();
  });

  it("keeps the figure for a run shorter than the delay, and shows no old figure after it", () => {
    mount();
    drain();
    expect(screen.getByText("Headroom", { exact: false })).toHaveTextContent("Headroom 4.25×");

    act(() => {
      tap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "orders", replicas: 16 }, "spread wide");
    });
    act(() => {
      liveWorker().reply(0);
    });

    expect(screen.getByText("Headroom", { exact: false })).toHaveTextContent("Headroom 4.25×");

    waitForUpdateToShow();

    expect(screen.queryByText(/4\.25×/)).not.toBeInTheDocument();
    expect(screen.getByText("Headroom …")).toBeInTheDocument();
  });
});
