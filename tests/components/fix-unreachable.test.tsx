import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildRuleRegistry } from "kzkt/registry/loader";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useFindings } from "@/components/canvas/findings-provider";
import { FixPreview } from "@/components/canvas/fix-preview";

import type { Design, Edge } from "kzkt/design/design";

/** "Preview fix" where more replicas clear nothing: the dialog says why, and what to do. */

const RULE_ID = "circuit-breaker.would-be-tripping";
const findBreakerRule = () => {
  const found = buildRuleRegistry().find((each) => each.id === RULE_ID);
  if (!found) throw new Error("the registry should carry the breaker rule");
  return found;
};
const rule = findBreakerRule();

const callTo = (componentId: string, label: string, call: Partial<Edge>): Design => ({
  title: "A call that times out",
  nodes: [
    { id: "client", componentId: "client", replicas: 1, label: "Shoppers" },
    { id: "target", componentId, replicas: 1, label },
  ],
  edges: [
    {
      id: "call",
      from: { nodeId: "client" },
      to: { nodeId: "target" },
      mode: "sync",
      fanout: 1,
      circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000 },
      ...call,
    },
  ],
});

function BreakerFix() {
  const finding = useFindings().find((each) => each.ruleId === RULE_ID);
  return (
    finding && (
      <FixPreview finding={finding} rule={rule} trigger={<button type="button">Preview</button>} />
    )
  );
}

const previewOn = async (design: Design): Promise<HTMLElement> => {
  render(
    <CanvasProviders
      scene={{
        name: "design",
        design: { id: "design-id", design, workload: buildDefaultWorkload("client") },
      }}
    >
      <BreakerFix />
    </CanvasProviders>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
  return screen.findByRole("dialog", { name: `Fix: ${rule.title}` });
};

describe("a fix that no number of replicas gives", () => {
  it("names the timeout to raise where the target is slow with capacity to spare", async () => {
    const dialog = await previewOn(callTo("app-server", "Checkout API", { timeoutMs: 5 }));

    expect(dialog).toHaveTextContent(
      "More replicas of Checkout API do not help: with capacity to spare, too many calls still take longer than the timeout. Raise the timeout on Shoppers → Checkout API, or find what makes Checkout API slow.",
    );
  });

  it("does not offer replicas of a node that a provider runs", async () => {
    const dialog = await previewOn(callTo("external-api", "Payments", { timeoutMs: 300 }));

    expect(dialog).toHaveTextContent(
      "A provider runs Payments, so you cannot add replicas to it. Raise the timeout on Shoppers → Payments.",
    );
  });
});
