import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { readLadder, TRAFFIC_LADDER } from "kzkt/simulation/traffic-sweep";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO } from "./scenario-fixture";
import { StandInWorker } from "./stand-in-worker";

import type { SolveRequest } from "@/components/canvas/solve-protocol";

/**
 * Headroom's ladder through the worker pool (ADR-045): nothing asked until
 * asked, one rung per request, the same reading whatever order the rungs come
 * back in, and the last ladder held while the next one is solved so an edit
 * never flickers back to the ask. The live solve's protocol is fixed in
 * `solution-provider-worker.test.tsx`.
 */

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { useDesignStore } = await import("@/components/canvas/design-provider");
const { useHeadroom } = await import("@/components/canvas/headroom");

const components = buildComponentRegistry();

type DesignStore = ReturnType<typeof useDesignStore>;

const tap: { store?: DesignStore; ask?: () => void } = {};

/** What the panel would show: the ask, the wait, or the ladder. */
function HeadroomProbe() {
  const store = useDesignStore();
  const { ask, hasAsked, points } = useHeadroom();

  useEffect(() => {
    tap.store = store;
    tap.ask = ask;
  }, [store, ask]);

  const shown =
    points === undefined
      ? hasAsked
        ? "working"
        : "unasked"
      : points.map((point) => `${point.nodeId}@${String(point.atTrafficFactor)}`).join(" ");

  return <output data-testid="headroom">{shown}</output>;
}

const mount = () =>
  render(
    <CanvasProviders scene={FIXTURE_SCENARIO}>
      <HeadroomProbe />
    </CanvasProviders>,
  );

const headroom = () => screen.getByTestId("headroom").textContent ?? "";

/** The live solve's worker is the first one created; the pool is every one after it. */
const liveWorker = () => {
  const worker = StandInWorker.created[0];
  if (!worker) throw new Error("the live solve's worker is the first created");
  return worker;
};
const poolWorkers = () => StandInWorker.created.slice(1);

const askForHeadroom = () => {
  act(() => {
    tap.ask?.();
  });
};

/** Each rung waiting anywhere in the pool, with the worker holding it. */
const waiting = () =>
  poolWorkers().flatMap((worker) => worker.unanswered().map((request) => ({ worker, request })));

/** Answer rungs until the pool asks for nothing more, newest first when `isReversed`. */
const drain = ({ isReversed }: { isReversed: boolean }) => {
  const pending = waiting();
  if (pending.length === 0) return;

  const ordered = isReversed ? [...pending].reverse() : pending;
  ordered.forEach(({ worker, request }) => {
    act(() => {
      worker.reply(request.id);
    });
  });
  drain({ isReversed });
};

/** What headroom should show for the design a rung request was solving. */
const expectedFor = (request: SolveRequest) => {
  const { design, workload, registryVersion } = request.input;
  return readLadder({ design, workload, registryVersion }, components)
    .points.map((point) => `${point.nodeId}@${String(point.atTrafficFactor)}`)
    .join(" ");
};

afterEach(() => {
  StandInWorker.created.length = 0;
  Reflect.deleteProperty(navigator, "hardwareConcurrency");
  vi.restoreAllMocks();
});

/** A test that solves whole ladders inline takes seconds on a busy machine, more than the default allows. */
const LADDER_TIMEOUT_MS = 30_000;

describe("headroom through the worker pool", { timeout: LADDER_TIMEOUT_MS }, () => {
  it("creates no pool and asks nothing until asked", () => {
    mount();

    expect(headroom()).toBe("unasked");
    expect(StandInWorker.created).toHaveLength(1);
  });

  it("asks one rung per request, says it is working meanwhile, and reads the ladder inline would", () => {
    mount();
    askForHeadroom();

    expect(poolWorkers().length).toBeGreaterThan(0);
    const [first] = waiting();
    if (!first) throw new Error("asking should send the first rungs");
    expect(waiting().every(({ request }) => request.kind === "rung")).toBe(true);
    expect(headroom()).toBe("working");

    drain({ isReversed: false });

    expect(headroom()).toBe(expectedFor(first.request));
    expect(headroom()).toMatch(/^\w+@[\d.]+( \w+@[\d.]+)*$/);
  });

  it("reads the same ladder when the rungs come back in reverse", () => {
    mount();
    askForHeadroom();
    const [first] = waiting();
    if (!first) throw new Error("asking should send the first rungs");

    drain({ isReversed: true });

    expect(headroom()).toBe(expectedFor(first.request));
  });

  it("holds the last ladder while an edit's ladder is solved, then shows the new one", () => {
    mount();
    askForHeadroom();
    drain({ isReversed: false });
    const before = headroom();

    act(() => {
      tap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "orders", replicas: 16 }, "spread wide");
    });

    // The edit reaches the live solve first. Headroom ladders the SOLVED
    // design — what is on screen — rather than the store's, so no second
    // ladder goes out until the board has taken the edit, and the first ladder
    // stays on screen throughout.
    expect(liveWorker().requests.map((each) => each.kind)).toEqual(["solve"]);
    expect(waiting()).toHaveLength(0);
    expect(headroom()).toBe(before);

    act(() => {
      liveWorker().reply(0);
    });

    const [edited] = waiting();
    if (!edited) throw new Error("the edit should start a second ladder");
    expect(headroom()).toBe(before);

    drain({ isReversed: false });

    expect(headroom()).toBe(expectedFor(edited.request));
    expect(headroom()).not.toBe(before);
  });

  it("reads a reply to the old ladder as nothing, even one that lands after the new ladder solved its level", () => {
    // Two workers, so one can hold an old rung while the other solves the whole new first batch.
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 4, configurable: true });
    mount();
    askForHeadroom();
    expect(poolWorkers()).toHaveLength(2);

    // The old ladder runs until a worker holds its rung at 6×. Before the edit, `orders` breaks at
    // 4.25 and so is broken at 6×; after it, `orders` holds to 6.25. An old reply at 6× that the new
    // ladder kept would move `orders` back below 6.
    const isOldSix = (request: SolveRequest) =>
      request.kind === "rung" && request.from === "calm" && request.input.trafficFactor === 6;
    const holdOldSix = (): { worker: StandInWorker; request: SolveRequest } => {
      const holding = waiting().find(({ request }) => isOldSix(request));
      if (holding) return holding;
      const [oldest] = waiting();
      if (!oldest) throw new Error("the old ladder ended before it asked for 6×");
      act(() => {
        oldest.worker.reply(oldest.request.id);
      });
      return holdOldSix();
    };
    const held = holdOldSix();
    const other = poolWorkers().find((worker) => worker !== held.worker);
    if (!other) throw new Error("the pool has a second worker");

    act(() => {
      tap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "orders", replicas: 16 }, "spread wide");
    });
    act(() => {
      liveWorker().reply(0);
    });

    // The other worker answers its old rung, then solves the new ladder alone until the new
    // ladder asks for something past its nine rungs.
    const isPastTheRungs = (request: SolveRequest) =>
      request.kind === "rung" &&
      (request.from === "storm" ||
        !TRAFFIC_LADDER.includes(request.input.trafficFactor ?? Number.NaN));
    const solveAlone = (): SolveRequest => {
      const [next] = other.unanswered();
      if (!next) throw new Error("the new ladder ended before its second batch");
      if (isPastTheRungs(next)) return next;
      act(() => {
        other.reply(next.id);
      });
      return solveAlone();
    };
    const newest = solveAlone();

    act(() => {
      held.worker.reply(held.request.id);
    });
    drain({ isReversed: false });

    expect(headroom()).toBe(expectedFor(newest));
    expect(headroom()).toMatch(/orders@6\.25(?!\d)/);
  });
});
