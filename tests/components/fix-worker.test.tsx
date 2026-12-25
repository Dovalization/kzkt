import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildRuleRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StandInWorker } from "./stand-in-worker";

import type { CanvasScene } from "@/app/scenes";

vi.stubGlobal("Worker", StandInWorker);

// After the stub, deliberately — see `StandInWorker`.
const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
const { useFindings } = await import("@/components/canvas/findings-provider");
const { FixPreview } = await import("@/components/canvas/fix-preview");

/** A timeout fix solves the design at 8×, so the dialog asks a worker for it (ADR-049). */

const rules = buildRuleRegistry().filter(hasChangeFix);
const RULE_ID = "retry.without-timeout";

const scenario = buildScenarioRegistry().get("checkout.fan-out");
if (!scenario) throw new Error("the corpus should carry `checkout.fan-out`");
const { scenarioId: _scenarioId, ...design } = buildScenarioStarterDesign(scenario);
const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design, workload: scenario.workload },
};

function RetryFix() {
  const finding = useFindings().find((each) => each.ruleId === RULE_ID);
  const rule = rules.find((each) => each.id === RULE_ID);
  if (!finding || !rule) return null;
  return (
    <FixPreview finding={finding} rule={rule} trigger={<button type="button">Preview</button>} />
  );
}

const findFixWorker = (): StandInWorker => {
  const worker = StandInWorker.created.find((each) =>
    each.requests.some((request) => request.kind === "fix"),
  );
  if (!worker) throw new Error("the dialog should ask a worker for the fix");
  return worker;
};

const openPreview = async (): Promise<StandInWorker> => {
  render(
    <CanvasProviders scene={scene}>
      <RetryFix />
    </CanvasProviders>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
  return findFixWorker();
};

afterEach(() => {
  StandInWorker.created.splice(0);
  vi.restoreAllMocks();
});

/** The arrow between the values is drawn, and a screen reader hears "to". */
const THE_CHANGE = /Checkout API to Order records.*Timeout None to 97ms/;

describe("a fix worked out on a worker", () => {
  it("says it is working until the worker replies, then shows the fix", async () => {
    const worker = await openPreview();

    expect(screen.getByText("Working out the fix…")).toBeInTheDocument();
    expect(worker.requests).toMatchObject([{ kind: "fix", rule: { id: RULE_ID } }]);

    act(() => {
      worker.reply(0);
    });

    expect(screen.queryByText("Working out the fix…")).toBeNull();
    expect(screen.getByRole("dialog")).toHaveTextContent(THE_CHANGE);
  });

  it("keeps one preview once the fix lands, so the check above the slider can finish", async () => {
    const worker = await openPreview();
    act(() => {
      worker.reply(0);
    });

    const checkWorkers = StandInWorker.created.filter((each) =>
      each.requests.some((request) => request.kind === "system"),
    );
    const isWaiting = () =>
      checkWorkers.some((each) => !each.isTerminated && each.unanswered().length > 0);
    while (isWaiting()) {
      checkWorkers.forEach((checkWorker) => {
        checkWorker.unanswered().forEach((request) => {
          act(() => {
            checkWorker.reply(request.id);
          });
        });
      });
    }

    expect(checkWorkers.length).toBeGreaterThan(0);
    expect(checkWorkers.some((checkWorker) => checkWorker.isTerminated)).toBe(false);
    expect(screen.queryByText("Serves less when traffic grows")).toBeNull();
    expect(screen.getByRole("button", { name: "Apply fix" })).toBeInTheDocument();
  });

  it("drops the worker when the dialog closes before the reply", async () => {
    const worker = await openPreview();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(worker.isTerminated).toBe(true);
    expect(screen.queryByText("Working out the fix…")).toBeNull();
  });

  it("does nothing when the worker of a closed dialog fails after that", async () => {
    const worker = await openPreview();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const event = worker.fail();

    expect(reported).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it("works out the fix on the main thread when the worker fails", async () => {
    const worker = await openPreview();
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    act(() => {
      worker.fail();
    });

    expect(screen.getByRole("dialog")).toHaveTextContent(THE_CHANGE);
  });
});
