import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildRuleRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useFindings } from "@/components/canvas/findings-provider";
import { FixPreview } from "@/components/canvas/fix-preview";

import type { CanvasScene } from "@/app/scenes";
import type { ChangeRule } from "kzkt/registry/rule";

/** A fix preview also solves at 2× to 8×, and says where the fix starts to serve less. */

const rules = buildRuleRegistry().filter(hasChangeFix);

/** The starter as a plain design: a scenario's attempt withholds its findings until revealed. */
const sceneOf = (starterId: string): CanvasScene => {
  const scenario = buildScenarioRegistry().get(starterId);
  if (!scenario) throw new Error(`the corpus should carry \`${starterId}\``);
  const { scenarioId: _scenarioId, ...design } = buildScenarioStarterDesign(scenario);
  return { name: "design", design: { id: "design-id", design, workload: scenario.workload } };
};

/**
 * A timeout from the caller wait at 1× with no margin. ADR-049 chose 8× and 4 because a fix
 * like this one fails calls at a busier hour, so it is the loss the note exists to show.
 */
const withTightTimeout = (rule: ChangeRule): ChangeRule => ({
  ...rule,
  fix: {
    kind: "change",
    field: "timeoutMs",
    valueFrom: { kind: "callerWait", trafficFactor: 1, percentile: "p99", marginFactor: 1 },
  },
});

function FixFor({ ruleId, adjust }: { ruleId: string; adjust?: (rule: ChangeRule) => ChangeRule }) {
  const finding = useFindings().find((each) => each.ruleId === ruleId);
  const shipped = rules.find((each) => each.id === ruleId);
  if (!finding || !shipped) return null;
  const rule = adjust ? adjust(shipped) : shipped;

  return (
    <FixPreview finding={finding} rule={rule} trigger={<button type="button">Preview</button>} />
  );
}

const preview = async (
  starterId: string,
  ruleId: string,
  adjust?: (rule: ChangeRule) => ChangeRule,
) => {
  render(
    <CanvasProviders scene={sceneOf(starterId)}>
      <FixFor ruleId={ruleId} {...(adjust ? { adjust } : {})} />
    </CanvasProviders>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
};

describe("a fix preview at higher traffic", () => {
  it("says where a timeout from the 1× wait starts to serve less, and how bad it gets", async () => {
    await preview("checkout.fan-out", "retry.without-timeout", withTightTimeout);

    expect(await screen.findByText("From 4× this serves up to 72% less.")).toBeInTheDocument();
    expect(screen.queryByText(/serves fewer requests than the design does now/)).toBeNull();
    expect(screen.getByRole("button", { name: "Apply anyway" })).toBeInTheDocument();
  });

  it("says the checkout's own retry fix serves as much as before", async () => {
    await preview("checkout.fan-out", "retry.without-timeout");

    expect(
      await screen.findByText("Checked 2× to 8×: serves as much as before."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply fix" })).toBeInTheDocument();
  });

  it("says the fix serves as much as before where no multiple loses traffic", async () => {
    await preview("ingest.write-path", "spof.single-instance-store");

    expect(
      await screen.findByText("Checked 2× to 8×: serves as much as before."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply fix" })).toBeInTheDocument();
  });
});
