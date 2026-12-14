import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildRuleRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useFindings } from "@/components/canvas/findings-provider";
import { FixPreview } from "@/components/canvas/fix-preview";

import type { CanvasScene } from "@/app/scenes";

/** A fix preview also solves at 2× to 8×, and says where the fix starts to serve less. */

const rules = buildRuleRegistry();

/** The starter as a plain design: a scenario's attempt withholds its findings until revealed. */
const sceneOf = (starterId: string): CanvasScene => {
  const scenario = buildScenarioRegistry().get(starterId);
  if (!scenario) throw new Error(`the corpus should carry \`${starterId}\``);
  const { scenarioId: _scenarioId, ...design } = buildScenarioStarterDesign(scenario);
  return { name: "design", design: { id: "design-id", design, workload: scenario.workload } };
};

function FixFor({ ruleId }: { ruleId: string }) {
  const finding = useFindings().find((each) => each.ruleId === ruleId);
  const rule = rules.find((each) => each.id === ruleId);
  if (!finding || !rule) return null;

  return (
    <FixPreview finding={finding} rule={rule} trigger={<button type="button">Preview</button>} />
  );
}

const preview = async (starterId: string, ruleId: string) => {
  render(
    <CanvasProviders scene={sceneOf(starterId)}>
      <FixFor ruleId={ruleId} />
    </CanvasProviders>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
};

describe("a fix preview at higher traffic", () => {
  it("says where the checkout's retry timeouts start to serve less, and how bad it gets", async () => {
    await preview("checkout.fan-out", "retry.without-timeout");

    expect(await screen.findByText("From 4× this serves up to 72% less.")).toBeInTheDocument();
    expect(screen.queryByText(/serves fewer requests than the design does now/)).toBeNull();
    expect(screen.getByRole("button", { name: "Apply anyway" })).toBeInTheDocument();
  });

  it("says the fix serves as much as before where no multiple loses traffic", async () => {
    await preview("ingest.write-path", "spof.single-instance-store");

    expect(
      await screen.findByText("Checked 2× to 8×: serves as much as before."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply fix" })).toBeInTheDocument();
  });
});
