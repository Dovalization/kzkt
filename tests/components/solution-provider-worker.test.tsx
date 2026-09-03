import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO } from "./scenario-fixture";

import type { SolveReply, SolveRequest } from "@/components/canvas/solve.worker";

/**
 * The protocol between the provider and its worker, with the worker played by
 * a stand-in that answers only when the test says so.
 *
 * jsdom has no `Worker`, which is what keeps every other component test on the
 * inline path — and what means nothing else exercises this one. The stories
 * run the real worker in Chromium and can only say the figures moved; what
 * they cannot say is that a reply to a superseded request was dropped, that a
 * fast slider queued one solve rather than ten, or that a worker that fails
 * hands the solve back rather than freezing the board. Those are the claims a
 * unit test can make, and each was checked against a provider that broke it.
 */

const components = loadComponentRegistry();

class StandInWorker {
  static readonly created: StandInWorker[] = [];

  onmessage: ((event: MessageEvent<SolveReply>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly requests: SolveRequest[] = [];
  isTerminated = false;

  constructor() {
    StandInWorker.created.push(this);
  }

  postMessage(request: SolveRequest): void {
    this.requests.push(request);
  }

  terminate(): void {
    this.isTerminated = true;
  }

  /** Answers one request with the real solver, the way the worker would. */
  reply(id: number): void {
    const request = this.requests.find((each) => each.id === id);
    if (!request) throw new Error(`no request ${String(id)} to reply to`);

    const result = solve(request.input, { components });
    this.onmessage?.(new MessageEvent<SolveReply>("message", { data: { id, result } }));
  }

  fail(): void {
    this.onerror?.(new ErrorEvent("error", { message: "stand-in failure" }));
  }
}

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately: the provider reads `typeof Worker` once, when
// its module is evaluated, and a static import would evaluate it first.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { useInteractionStore } = await import("@/components/canvas/interaction-provider");
const { useSolveInput, useSolution } = await import("@/components/canvas/solution-provider");

type InteractionStore = ReturnType<typeof useInteractionStore>;

const tap: { store?: InteractionStore } = {};

/** The answer that reached a consumer, paired with the input it answers. */
function SolvedProbe() {
  const store = useInteractionStore();
  const input = useSolveInput();
  const solution = useSolution();

  useEffect(() => {
    tap.store = store;
  }, [store]);

  return (
    <output data-testid="solved">
      {`${String(input.trafficFactor ?? 1)}x ${solution.system.totalRps.toFixed(0)}`}
    </output>
  );
}

const mount = () => {
  render(
    <CanvasProviders scene={FIXTURE_SCENARIO}>
      <SolvedProbe />
    </CanvasProviders>,
  );
  const worker = StandInWorker.created[0];
  if (!worker) throw new Error("mounting the provider should have created a worker");
  return worker;
};

const solved = () => screen.getByTestId("solved").textContent ?? "";

const setTraffic = (factor: number) => {
  act(() => {
    tap.store?.setState({ trafficFactor: factor });
  });
};

afterEach(() => {
  StandInWorker.created.length = 0;
  vi.restoreAllMocks();
});

describe("the solve worker protocol", () => {
  it("answers the first render inline and asks the worker for nothing", () => {
    const worker = mount();

    expect(StandInWorker.created).toHaveLength(1);
    expect(worker.requests).toHaveLength(0);
    expect(solved()).toBe("1x 1200");
  });

  it("posts a change and holds the last answer until the reply lands", () => {
    const worker = mount();

    setTraffic(2);

    expect(worker.requests.map((each) => each.input.trafficFactor)).toEqual([2]);
    expect(solved()).toBe("1x 1200");

    act(() => {
      worker.reply(0);
    });

    expect(solved()).toBe("2x 2400");
  });

  it("queues only the newest input behind the one in flight", () => {
    const worker = mount();

    setTraffic(2);
    setTraffic(3);
    setTraffic(4);

    // One request on the wire, whatever the slider did meanwhile.
    expect(worker.requests.map((each) => each.input.trafficFactor)).toEqual([2]);

    act(() => {
      worker.reply(0);
    });

    // The reply lands, and only the NEWEST waiting input goes out — 3 was
    // superseded before it was ever posted.
    expect(solved()).toBe("2x 2400");
    expect(worker.requests.map((each) => each.input.trafficFactor)).toEqual([2, 4]);

    act(() => {
      worker.reply(1);
    });

    expect(solved()).toBe("4x 4800");
  });

  it("drops a reply to a request that was superseded", () => {
    const worker = mount();

    setTraffic(2);
    act(() => {
      worker.reply(0);
    });
    setTraffic(3);

    // A second copy of request 0's answer, arriving after request 1 was posted.
    act(() => {
      worker.reply(0);
    });

    expect(solved()).toBe("2x 2400");

    act(() => {
      worker.reply(1);
    });

    expect(solved()).toBe("3x 3600");
  });

  it("hands the solve back to the main thread when the worker fails, and says so", () => {
    const reported = vi.spyOn(console, "error").mockImplementation(() => {});
    const worker = mount();

    setTraffic(2);
    act(() => {
      worker.fail();
    });

    // Inline from here: the change that was in flight is answered at once,
    // the failure is on the console, and the worker is gone.
    expect(solved()).toBe("2x 2400");
    expect(reported).toHaveBeenCalledOnce();
    expect(worker.isTerminated).toBe(true);

    setTraffic(3);

    expect(solved()).toBe("3x 3600");
    expect(worker.requests).toHaveLength(1);
  });
});
