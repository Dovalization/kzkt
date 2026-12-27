import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { COLD_CACHE_RULE, COLD_CACHE_SCENE } from "./cold-caches-scene";
import { StandInWorker } from "./stand-in-worker";

/**
 * The warning about an empty cache takes one more solve for each cache, so it has a worker of its
 * own. These hold what that costs the screen: the figures do not wait for it, the issue stays while
 * its reply is on the way, and a reply for an older edit changes nothing.
 */

vi.stubGlobal("Worker", StandInWorker);

// After the stub: the hooks read `typeof Worker` once, when their module is evaluated.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { useInteractionStore } = await import("@/components/canvas/interaction-provider");
const { useSolveInput } = await import("@/components/canvas/solution-provider");
const { useDesignStore } = await import("@/components/canvas/design-provider");
const { useFindings } = await import("@/components/canvas/findings-provider");

type InteractionStore = ReturnType<typeof useInteractionStore>;

type DesignStore = ReturnType<typeof useDesignStore>;

const tap: { store?: InteractionStore; design?: DesignStore } = {};

function Probe() {
  const store = useInteractionStore();
  const design = useDesignStore();
  const input = useSolveInput();
  const isWarned = useFindings().some((finding) => finding.ruleId === COLD_CACHE_RULE);

  useEffect(() => {
    tap.store = store;
    tap.design = design;
  }, [store, design]);

  return (
    <>
      <output data-testid="solved">{`${String(input.trafficFactor ?? 1)}x`}</output>
      <output data-testid="warned">{isWarned ? "warned" : "quiet"}</output>
    </>
  );
}

const readText = (testId: string): string => screen.getByTestId(testId).textContent ?? "";

const listWorkersAsked = (kind: string) =>
  StandInWorker.created.filter((worker) => worker.requests.some((each) => each.kind === kind));

const replyNext = (kind: string) => {
  const worker = listWorkersAsked(kind).at(-1);
  const request = worker?.unanswered().find((each) => each.kind === kind);
  if (!worker || !request) throw new Error(`no ${kind} question waits for a reply`);
  act(() => {
    worker.reply(request.id);
  });
};

/** A change of traffic, and the live answer for it. */
const editTo = (trafficFactor: number) => {
  act(() => {
    tap.store?.setState({ trafficFactor });
  });
  replyNext("solve");
};

const mount = () => {
  render(
    <CanvasProviders scene={COLD_CACHE_SCENE}>
      <Probe />
    </CanvasProviders>,
  );
};

afterEach(() => {
  StandInWorker.created.length = 0;
});

describe("the second solve of an empty cache, in its worker", () => {
  it("shows the figures first, and keeps the issue until the reply for the edit lands", () => {
    mount();
    expect(readText("warned")).toBe("warned");

    // A tenth of the traffic, which the store takes with no cache at all.
    editTo(0.1);

    expect(readText("solved")).toBe("0.1x");
    expect(listWorkersAsked("without-caches")[0]?.unanswered()).toHaveLength(1);
    expect(readText("warned")).toBe("warned");

    replyNext("without-caches");

    expect(readText("warned")).toBe("quiet");
  });

  it("asks nothing after an edit that no figure reads", () => {
    mount();
    editTo(0.1);
    replyNext("without-caches");

    act(() => {
      tap.design
        ?.getState()
        .dispatch({ op: "setNodeLabel", nodeId: "db", label: "Ledger" }, "label");
    });
    replyNext("solve");

    expect(listWorkersAsked("without-caches")[0]?.unanswered()).toEqual([]);
  });

  it("drops the reply to a question that a newer edit replaced", () => {
    mount();

    editTo(0.1);
    editTo(1.1);
    // The reply for 0.1x, which says that no store is too small.
    replyNext("without-caches");

    expect(readText("warned")).toBe("warned");

    replyNext("without-caches");

    expect(readText("warned")).toBe("warned");
    expect(listWorkersAsked("without-caches")[0]?.unanswered()).toEqual([]);
  });
});
