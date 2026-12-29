import { act, render, screen } from "@testing-library/react";
import { applyCommand } from "kzkt/design/commands";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry, REGISTRY_VERSION } from "kzkt/registry/loader";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StandInWorker } from "./stand-in-worker";

import type { LoadCheckRequest } from "@/components/canvas/use-higher-load-check";
import type { HigherLoadLoss } from "@/simulation/higher-load-check";
import type { Command } from "kzkt/design/history";

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { useHigherLoadCheck } = await import("@/components/canvas/use-higher-load-check");

/** The checkout with the retry timeouts Phase 12 derived from the declared p99, which serve less from 4×. */
const buildCheckoutRequest = (): LoadCheckRequest => {
  const scenario = buildScenarioRegistry().get("checkout.fan-out");
  if (!scenario) throw new Error("the corpus should carry `checkout.fan-out`");
  const design = buildScenarioStarterDesign(scenario);
  const fix: Command = {
    op: "batch",
    label: "Retries with no timeout",
    commands: [
      { op: "patchEdge", edgeId: "orders-records", patch: { timeoutMs: 36 } },
      { op: "patchEdge", edgeId: "orders-ledger", patch: { timeoutMs: 64 } },
    ],
  };
  const current = {
    design,
    workload: scenario.workload,
    registryVersion: REGISTRY_VERSION,
    trafficFactor: 1,
  };
  return { current, candidate: { ...current, design: applyCommand(design, fix).design } };
};

function Check({ request }: { request: LoadCheckRequest | undefined }) {
  const check = useHigherLoadCheck(request);
  const written = JSON.stringify(check);
  return <output aria-label="check">{written}</output>;
}

const readCheck = () =>
  JSON.parse(screen.getByLabelText("check").textContent) as {
    kind: string;
    loss?: HigherLoadLoss;
  };

const replyToAll = (): void => {
  const isWaiting = () =>
    StandInWorker.created.some((worker) => !worker.isTerminated && worker.unanswered().length > 0);
  while (isWaiting()) {
    StandInWorker.created
      .filter((worker) => !worker.isTerminated)
      .forEach((worker) => {
        worker.unanswered().forEach((request) => {
          act(() => {
            worker.reply(request.id);
          });
        });
      });
  }
};

afterEach(() => {
  StandInWorker.created.splice(0);
  vi.restoreAllMocks();
});

describe("the higher-load check on workers", () => {
  it("asks for the system totals at each multiple, and reads checking until the last reply", () => {
    render(<Check request={buildCheckoutRequest()} />);

    expect(readCheck().kind).toBe("checking");
    replyToAll();

    const asks = StandInWorker.created.flatMap((worker) => worker.requests);
    expect(asks).toHaveLength(8);
    expect(asks.every((ask) => ask.kind === "system")).toBe(true);
    expect(readCheck()).toMatchObject({
      kind: "checked",
      loss: { beforeStorm: { fromTrafficFactor: 4 } },
    });
  });

  it("drops the workers of a request that a new one replaced", () => {
    const { rerender } = render(<Check request={buildCheckoutRequest()} />);
    const first = [...StandInWorker.created];

    rerender(<Check request={buildCheckoutRequest()} />);

    expect(first.every((worker) => worker.isTerminated)).toBe(true);
    replyToAll();
    expect(readCheck().kind).toBe("checked");
  });

  it("does nothing when a worker that it dropped fails after that", () => {
    const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { rerender } = render(<Check request={buildCheckoutRequest()} />);
    const [dropped] = StandInWorker.created;

    rerender(<Check request={undefined} />);
    const event = dropped?.fail();

    expect(reported).not.toHaveBeenCalled();
    expect(event?.defaultPrevented).toBe(true);
  });

  it("checks on the main thread when a worker fails", () => {
    render(<Check request={buildCheckoutRequest()} />);

    act(() => {
      StandInWorker.created[0]?.fail();
    });

    expect(readCheck()).toMatchObject({
      kind: "checked",
      loss: { beforeStorm: { fromTrafficFactor: 4 } },
    });
  });
});
