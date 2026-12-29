import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { Issues } from "@/components/canvas/inspector/node-status";
import { useIssues } from "@/components/canvas/issues-provider";

const RULE_ID = "retry.without-timeout";

const scenario = buildScenarioRegistry().get("checkout.fan-out");
if (!scenario) throw new Error("the registry should carry checkout.fan-out");
const scene = {
  name: "design" as const,
  design: {
    id: "design-id",
    design: { ...buildScenarioStarterDesign(scenario), scenarioId: undefined },
    workload: scenario.workload,
  },
};

/** The issues of a node's status, with the one issue that the starter fires. */
function StatusIssues() {
  const issues = useIssues().filter((issue) => issue.ruleId === RULE_ID);
  const place = issues[0]?.subjects[0];
  if (place === undefined) return null;
  return <Issues issues={issues} at={place} />;
}

const renderIssues = () => {
  render(
    <CanvasProviders scene={scene}>
      <StatusIssues />
    </CanvasProviders>,
  );
};

const openPreview = async () => {
  await userEvent.click(screen.getByRole("button", { name: "1 issue" }));
  const issues = await screen.findByRole("dialog", { name: "Issues" });
  return within(issues).getByRole("button", { name: /^Preview fix for/ });
};

describe("the fix of an issue, from the status of a node", () => {
  it("applies with a press, because its preview keeps the issues open", async () => {
    renderIssues();
    await userEvent.click(await openPreview());

    await userEvent.click(await screen.findByRole("button", { name: /^Apply (fix|anyway)$/ }));

    expect(screen.queryByRole("button", { name: "1 issue" })).toBeNull();
  });

  it("applies from the keyboard", async () => {
    renderIssues();
    (await openPreview()).focus();
    await userEvent.keyboard("{Enter}");

    const apply = await screen.findByRole("button", { name: /^Apply (fix|anyway)$/ });
    apply.focus();
    await userEvent.keyboard("{Enter}");

    expect(screen.queryByRole("button", { name: "1 issue" })).toBeNull();
  });
});
