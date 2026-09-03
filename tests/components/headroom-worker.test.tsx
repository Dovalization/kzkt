import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { breakingPointsAlongLadder } from "kzkt/simulation/traffic-sweep";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO } from "./scenario-fixture";
import { StandInWorker } from "./stand-in-worker";

/**
 * Headroom's ladder through the worker: nothing asked until asked, one request
 * for nine rungs, and the last ladder held while the next one is solved so an
 * edit never flickers back to the ask. The protocol's own invariants — a stale
 * reply dropped, one question queued, the fallback — are pinned in
 * `solution-provider-worker.test.tsx`, through the hook both share.
 */

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { useDesignStore } = await import("@/components/canvas/design-provider");
const { useHeadroom } = await import("@/components/canvas/headroom");

const components = loadComponentRegistry();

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

/** Headroom's own worker. The live solve's is the first one created. */
const ladderWorker = () => {
  const worker = StandInWorker.created[1];
  if (!worker) throw new Error("asking should have created headroom's own worker");
  return worker;
};

const askForHeadroom = () => {
  act(() => {
    tap.ask?.();
  });
};

afterEach(() => {
  StandInWorker.created.length = 0;
  vi.restoreAllMocks();
});

describe("headroom through the worker", () => {
  it("creates no worker and asks nothing until asked", () => {
    mount();

    expect(headroom()).toBe("unasked");
    expect(StandInWorker.created).toHaveLength(1);
  });

  it("asks for the whole ladder in one request, and says it is working meanwhile", () => {
    mount();
    askForHeadroom();
    const worker = ladderWorker();

    expect(worker.requests.map((each) => each.kind)).toEqual(["ladder"]);
    expect(headroom()).toBe("working");

    act(() => {
      worker.reply(0);
    });

    expect(headroom()).toMatch(/^\w+@[\d.]+( \w+@[\d.]+)*$/);
  });

  it("holds the last ladder while an edit's ladder is solved, then shows the new one", () => {
    mount();
    askForHeadroom();
    const worker = ladderWorker();
    act(() => {
      worker.reply(0);
    });
    const before = headroom();

    act(() => {
      tap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "records", replicas: 16 }, "spread wide");
    });

    // The edit reaches the live solve first. Headroom ladders the SOLVED
    // design — what is on screen — rather than the store's, so no second
    // ladder goes out until the board has taken the edit, and the first ladder
    // stays on screen throughout.
    const live = StandInWorker.created[0];
    if (!live) throw new Error("the live solve's worker is the first created");
    expect(live.requests.map((each) => each.kind)).toEqual(["solve"]);
    expect(worker.requests.map((each) => each.kind)).toEqual(["ladder"]);
    expect(headroom()).toBe(before);

    act(() => {
      live.reply(0);
    });

    expect(worker.requests.map((each) => each.kind)).toEqual(["ladder", "ladder"]);
    expect(headroom()).toBe(before);

    act(() => {
      worker.reply(1);
    });

    const edited = worker.requests[1];
    if (!edited || edited.kind !== "ladder") throw new Error("the second request is the ladder");
    const expected = breakingPointsAlongLadder(edited.input, components)
      .map((point) => `${point.nodeId}@${String(point.atTrafficFactor)}`)
      .join(" ");

    expect(headroom()).toBe(expected);
    expect(headroom()).not.toBe(before);
  });
});
