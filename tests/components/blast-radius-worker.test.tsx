import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";
import { StandInWorker } from "./stand-in-worker";

import type { CanvasScene } from "@/app/scenes";

/**
 * The blast radius through a worker of its own: asked with no click, asked again only when what it
 * solves changes, and never showing a comparison for an earlier question.
 */

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { useDesignStore } = await import("@/components/canvas/design-provider");
const { useInteractionStore } = await import("@/components/canvas/interaction-provider");
const { useBlastRadius } = await import("@/components/canvas/inspector/use-blast-radius");

type DesignState = ReturnType<ReturnType<typeof useDesignStore>["getState"]>;
type InteractionState = ReturnType<ReturnType<typeof useInteractionStore>["getState"]>;

const tap: { design?: () => DesignState; interaction?: () => InteractionState } = {};

function BlastRadiusProbe({ nodeId }: { nodeId: string | undefined }) {
  const designStore = useDesignStore();
  const interactionStore = useInteractionStore();
  const work = useBlastRadius(nodeId);

  useEffect(() => {
    tap.design = designStore.getState;
    tap.interaction = interactionStore.getState;
  }, [designStore, interactionStore]);

  const shown =
    work.kind === "answered" ? `errors ${work.comparison.errorRate.toFixed(4)}` : work.kind;
  return <output data-testid="blast-radius">{shown}</output>;
}

const DESIGN_SCENE = ((): CanvasScene => {
  const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error("the corpus should carry the fixture scenario");
  const { scenarioId, ...design } = buildScenarioStarterDesign(scenario);

  return { name: "design", design: { id: "design-id", design, workload: scenario.workload } };
})();

const mount = (nodeId: string | undefined) =>
  render(
    <CanvasProviders scene={DESIGN_SCENE}>
      <BlastRadiusProbe nodeId={nodeId} />
    </CanvasProviders>,
  );

const shown = () => screen.getByTestId("blast-radius").textContent ?? "";

const impactRequests = () =>
  StandInWorker.created.flatMap((worker) =>
    worker.requests
      .filter((request) => request.kind === "impact")
      .map((request) => ({ worker, request })),
  );

const replyToImpact = (index: number) => {
  const asked = impactRequests()[index];
  if (!asked) throw new Error(`no impact request ${String(index)}`);
  act(() => {
    asked.worker.reply(asked.request.id);
  });
};

/** The live answer lands, so the board takes the edit. */
const settleLiveSolves = () => {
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
};

const edit = (change: () => void) => {
  act(change);
  settleLiveSolves();
};

const design = () => {
  if (!tap.design) throw new Error("the probe should hold the design store");
  return tap.design();
};

afterEach(() => {
  StandInWorker.created.length = 0;
});

describe("the blast radius", () => {
  it("asks once with no click, and shows the answer when it lands", () => {
    mount("orders");

    expect(impactRequests()).toHaveLength(1);
    expect(shown()).toBe("working");

    replyToImpact(0);

    expect(shown()).toMatch(/^errors /);
  });

  it("asks nothing for a node with no capacity, and makes no worker for it", () => {
    mount(undefined);

    expect(impactRequests()).toHaveLength(0);
    expect(shown()).toBe("none");
  });

  it.each<[string, () => void]>([
    [
      "a move",
      () => design().dispatch({ op: "move", nodeId: "orders", to: { x: 480, y: 320 } }, "move"),
    ],
    [
      "a node label",
      () =>
        design().dispatch(
          { op: "setNodeLabel", nodeId: "orders", label: "Order service" },
          "label",
        ),
    ],
    ["a design title", () => design().dispatch({ op: "setTitle", title: "Renamed" }, "rename")],
  ])("asks for none after %s, and keeps the answer it has", (_kind, change) => {
    mount("orders");
    replyToImpact(0);
    const answered = shown();

    edit(change);

    expect(impactRequests()).toHaveLength(1);
    expect(shown()).toBe(answered);
  });

  it.each<[string, () => void]>([
    [
      "a param",
      () =>
        design().dispatch(
          { op: "setParam", nodeId: "orders", key: "serviceTimeP50Ms", value: 90 },
          "param",
        ),
    ],
    ["the traffic", () => tap.interaction?.().setTrafficFactor(2)],
  ])("asks again after %s, and shows no old answer meanwhile", (_kind, change) => {
    mount("orders");
    replyToImpact(0);

    edit(change);

    expect(impactRequests()).toHaveLength(2);
    expect(shown()).toBe("working");

    replyToImpact(1);

    expect(shown()).toMatch(/^errors /);
  });

  it("drops the answer for a node that is no longer selected", () => {
    const { rerender } = mount("orders");

    rerender(
      <CanvasProviders scene={DESIGN_SCENE}>
        <BlastRadiusProbe nodeId="ledger" />
      </CanvasProviders>,
    );
    replyToImpact(0);

    expect(shown()).toBe("working");

    replyToImpact(1);

    expect(impactRequests()[1]?.request).toMatchObject({ nodeId: "ledger" });
    expect(shown()).toMatch(/^errors /);
  });
});
