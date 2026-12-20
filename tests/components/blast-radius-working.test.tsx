import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";
import { StandInWorker } from "./stand-in-worker";

import type { CanvasScene } from "@/app/scenes";
import type { NodeInstance } from "kzkt/design/design";

/**
 * What the inspector shows while the blast radius is being worked out: no figure, and after a
 * short delay the working words. When the answer lands, the rows replace them.
 */

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { useDesignStore } = await import("@/components/canvas/design-provider");
const { BlastRadiusFoot, BlastRadiusRow } =
  await import("@/components/canvas/inspector/blast-radius");
const { useBlastRadius } = await import("@/components/canvas/inspector/use-blast-radius");

const WORDS = "Checking what breaks…";

const SCENE = ((): CanvasScene => {
  const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error("the corpus should carry the fixture scenario");
  const design = buildScenarioStarterDesign(scenario);
  return { name: "design", design: { id: "design-id", design, workload: scenario.workload } };
})();

const tap: { dispatch?: ReturnType<typeof useDesignStore>["getState"] } = {};

function Selected({ nodeId }: { nodeId: string }) {
  const designStore = useDesignStore();
  useEffect(() => {
    tap.dispatch = designStore.getState;
  }, [designStore]);
  const node = designStore.getState().design.nodes.find((each) => each.id === nodeId);
  const work = useBlastRadius((node as NodeInstance).id);
  return (
    <>
      <BlastRadiusRow work={work} nodeId={nodeId} />
      <BlastRadiusFoot work={work} nodeId={nodeId} />
    </>
  );
}

const replyToImpact = (index: number) => {
  const asked = StandInWorker.created.flatMap((worker) =>
    worker.requests
      .filter((request) => request.kind === "impact")
      .map((request) => ({ worker, request })),
  )[index];
  if (!asked) throw new Error(`no impact request ${String(index)}`);
  act(() => {
    asked.worker.reply(asked.request.id);
  });
};

describe("the blast radius while it is worked out", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    render(
      <CanvasProviders scene={SCENE}>
        <Selected nodeId="orders" />
      </CanvasProviders>,
    );
  });

  afterEach(() => {
    StandInWorker.created.length = 0;
    vi.useRealTimers();
  });

  it("shows no figure, and the working words after the delay", () => {
    expect(screen.queryByText("p99 of the answered")).not.toBeInTheDocument();
    expect(screen.queryByText("Nothing else breaks")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(screen.getByRole("status")).toHaveTextContent(WORDS);
  });

  it("shows the rows when the answer lands, and not the words", () => {
    replyToImpact(0);

    expect(screen.getByText("p99 of the answered")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("takes the old rows away when an edit asks again", () => {
    replyToImpact(0);
    expect(screen.getByText("p99 of the answered")).toBeInTheDocument();

    act(() => {
      tap
        .dispatch?.()
        .dispatch(
          { op: "setParam", nodeId: "orders", key: "serviceTimeP50Ms", value: 90 },
          "param",
        );
    });
    StandInWorker.created.forEach((worker) => {
      worker
        .unanswered()
        .filter((request) => request.kind === "solve")
        .forEach((request) => {
          act(() => {
            worker.reply(request.id);
          });
        });
    });

    expect(screen.queryByText("p99 of the answered")).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "If this dies" })).toBeInTheDocument();
    expect(screen.getAllByText("If this dies")).toHaveLength(1);
  });
});
