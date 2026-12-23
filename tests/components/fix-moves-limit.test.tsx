import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildRuleRegistry } from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useFindings } from "@/components/canvas/findings-provider";
import { FixPreview } from "@/components/canvas/fix-preview";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/** A fix that clears its finding and fills the next node says so, and does not call it fixed. */

const RULE_ID = "sync.without-timeout-into-saturated";

const inARow = (storeReplicas: number): Design => ({
  title: "In a row",
  nodes: [
    { id: "client", componentId: "client", replicas: 1, label: "Shoppers" },
    { id: "api", componentId: "app-server", replicas: 1, label: "Checkout API" },
    { id: "db", componentId: "sql-store", replicas: storeReplicas, label: "Orders" },
  ],
  edges: [
    {
      id: "client-api",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: 1,
    },
    {
      id: "api-db",
      from: { nodeId: "api" },
      to: { nodeId: "db" },
      mode: "sync",
      fanout: 1,
      timeoutMs: 2000,
    },
  ],
});

function WaitFix() {
  const finding = useFindings().find((each) => each.ruleId === RULE_ID);
  const rule = buildRuleRegistry()
    .filter(hasChangeFix)
    .find((each) => each.id === RULE_ID);
  if (!finding || !rule) return null;
  return (
    <FixPreview finding={finding} rule={rule} trigger={<button type="button">Preview</button>} />
  );
}

const previewOn = async (
  design: Design,
  workload: WorkloadInput = { ...buildDefaultWorkload("client"), rps: 9000 },
): Promise<HTMLElement> => {
  render(
    <CanvasProviders scene={{ name: "design", design: { id: "design-id", design, workload } }}>
      <WaitFix />
    </CanvasProviders>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
  return screen.findByRole("dialog");
};

describe("a fix that moves the limit", () => {
  it("names the node that is full next, and offers to apply it anyway", async () => {
    const dialog = await previewOn(inARow(1));

    expect(dialog).toHaveTextContent(/Sets replicas on Checkout API to \d+/);
    expect(dialog).toHaveTextContent(
      /This moves the limit and does not remove it\. Orders then refuses \d+% of its requests\./,
    );
    expect(screen.getByRole("button", { name: "Apply anyway" })).toBeInTheDocument();
  });

  it("says nothing of the kind where the next node has room", async () => {
    const dialog = await previewOn(inARow(4));

    expect(dialog).not.toHaveTextContent(/moves the limit/);
    expect(screen.getByRole("button", { name: "Apply fix" })).toBeInTheDocument();
  });

  it("does not make a size of many times today's look like good advice", async () => {
    const workload = { ...buildDefaultWorkload("client"), rps: 60_000 };
    const dialog = await previewOn(inARow(100), workload);

    expect(dialog).toHaveTextContent(
      /Checkout API gets \d+ times today's size, so look first at the traffic\./,
    );
    expect(screen.getByRole("button", { name: "Apply anyway" })).toBeInTheDocument();
  });
});
