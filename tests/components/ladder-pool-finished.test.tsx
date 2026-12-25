import { useEffect } from "react";

import { act, render } from "@testing-library/react";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { buildLadderKey, findHeadroomRanges, readLadder } from "kzkt/simulation/traffic-sweep";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";
import { StandInWorker } from "./stand-in-worker";

import type { LadderPool } from "@/components/canvas/use-ladder-pool";
import type { LadderInput, LadderSolve, RungSummary } from "kzkt/simulation/traffic-sweep";

/** The ladder pool reports each solve of the newest ladder as it comes back, and nothing older. */

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { useLadderPool } = await import("@/components/canvas/use-ladder-pool");

const components = buildComponentRegistry();

const tap: { pool?: LadderPool } = {};

function PoolProbe() {
  const pool = useLadderPool(true);

  useEffect(() => {
    tap.pool = pool;
  }, [pool]);

  return null;
}

const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
if (!scenario) throw new Error("the corpus should carry the fixture scenario");
const design = buildScenarioStarterDesign(scenario);
const before: LadderInput = { design, workload: scenario.workload, registryVersion: "test" };
const after: LadderInput = {
  ...before,
  design: {
    ...design,
    nodes: design.nodes.map((node) => (node.id === "orders" ? { ...node, replicas: 16 } : node)),
  },
};

const askFor = (input: LadderInput) => {
  act(() => {
    tap.pool?.ask(input);
  });
};

const onlyWorker = () => {
  const [worker] = StandInWorker.created;
  if (!worker) throw new Error("the pool should have made a worker");
  return worker;
};

const answerAll = (): void => {
  const [next] = onlyWorker().unanswered();
  if (!next) return;
  act(() => {
    onlyWorker().reply(next.id);
  });
  answerAll();
};

afterEach(() => {
  StandInWorker.created.length = 0;
  Reflect.deleteProperty(navigator, "hardwareConcurrency");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A test that solves whole ladders takes seconds on a busy machine, more than the default allows. */
const LADDER_TIMEOUT_MS = 30_000;

describe("the solves the ladder pool has finished", { timeout: LADDER_TIMEOUT_MS }, () => {
  it("drops a late reply to a superseded ladder", () => {
    // One worker, so the old ladder's first solve is still out when the new ladder starts.
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 3, configurable: true });
    render(<PoolProbe />);
    askFor(before);
    const [old] = onlyWorker().unanswered();
    if (!old) throw new Error("asking should send a solve");

    askFor(after);
    act(() => {
      onlyWorker().reply(old.id);
    });

    expect(tap.pool?.finished?.asked).toBe(after);
    expect(tap.pool?.finished?.known.size).toBe(0);
  });

  it("ends with every solve that the ladder on one thread reports", () => {
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 3, configurable: true });
    render(<PoolProbe />);
    askFor(after);
    answerAll();

    const solves: [LadderSolve, RungSummary][] = [];
    readLadder(after, components, (solve, summary) => {
      solves.push([solve, summary]);
    });
    const onOneThread = new Map(solves.map(([solve, summary]) => [buildLadderKey(solve), summary]));
    const known = tap.pool?.finished?.known ?? new Map<string, RungSummary>();

    expect([...known.keys()].sort()).toEqual([...onOneThread.keys()].sort());
    expect(findHeadroomRanges(known)).toEqual(findHeadroomRanges(onOneThread));
  });
});

describe("a solve of a superseded ladder", { timeout: LADDER_TIMEOUT_MS }, () => {
  const startOneWorkerPool = () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 3, configurable: true });
    render(<PoolProbe />);
    askFor(before);
    const [old] = onlyWorker().unanswered();
    if (!old) throw new Error("asking should send a solve");
    askFor(after);
    return old;
  };

  it("ends its worker, and a new worker solves the new ladder, when it runs past the limit", () => {
    startOneWorkerPool();

    act(() => {
      vi.advanceTimersByTime(250);
    });
    const [stale, replacement] = StandInWorker.created;

    expect(stale?.isTerminated).toBe(true);
    expect(replacement?.unanswered()).toHaveLength(1);
  });

  it("stays on its workers when the ended one fails after that", () => {
    const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
    startOneWorkerPool();
    act(() => {
      vi.advanceTimersByTime(250);
    });
    const [stale] = StandInWorker.created;

    act(() => {
      stale?.fail();
    });

    expect(tap.pool?.isInline).toBe(false);
    expect(reported).not.toHaveBeenCalled();
  });

  it("keeps its worker when it answers inside the limit", () => {
    const old = startOneWorkerPool();

    act(() => {
      onlyWorker().reply(old.id);
      vi.advanceTimersByTime(250);
    });

    expect(onlyWorker().isTerminated).toBe(false);
    expect(StandInWorker.created).toHaveLength(1);
    expect(onlyWorker().unanswered()).toHaveLength(1);
  });
});
