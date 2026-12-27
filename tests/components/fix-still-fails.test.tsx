import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildRuleRegistry } from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useFindings } from "@/components/canvas/findings-provider";
import { FixPreview } from "@/components/canvas/fix-preview";
import { useInteraction } from "@/components/canvas/interaction-provider";

import type { Design, Edge } from "kzkt/design/design";

/** "Preview fix" where a size clears the issue and as many requests still fail: no button to it. */

const rules = buildRuleRegistry().filter(hasChangeFix);

const storeBehindAFleet = (call: Partial<Edge>): Design => ({
  title: "A fleet that calls a store",
  nodes: [
    { id: "client", componentId: "client", replicas: 1, label: "Shoppers" },
    { id: "api", componentId: "app-server", replicas: 8, label: "Orders API" },
    { id: "db", componentId: "sql-store", replicas: 2, label: "Order ledger" },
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
      ...call,
    },
  ],
});

function FixOf({ ruleId }: { ruleId: string }) {
  const finding = useFindings().find((each) => each.ruleId === ruleId);
  const rule = rules.find((each) => each.id === ruleId);
  const selection = useInteraction((state) => state.selection);
  return (
    <>
      <output aria-label="selected">{[...selection.nodes, ...selection.edges].join(" ")}</output>
      {finding && rule && (
        <FixPreview
          finding={finding}
          rule={rule}
          trigger={<button type="button">Preview</button>}
        />
      )}
    </>
  );
}

const previewOn = async (design: Design, rps: number, ruleId: string): Promise<HTMLElement> => {
  render(
    <CanvasProviders
      scene={{
        name: "design",
        design: { id: "design-id", design, workload: { ...buildDefaultWorkload("client"), rps } },
      }}
    >
      <FixOf ruleId={ruleId} />
    </CanvasProviders>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
  return screen.findByRole("dialog");
};

describe("a size that clears the issue and leaves the requests failing", () => {
  const waitingFleet = () =>
    previewOn(storeBehindAFleet({ timeoutMs: 500 }), 36_000, "scale.fixed-fleet-saturated");

  it("says what share still fails and where, and offers no fix", async () => {
    const dialog = await waitingFleet();

    expect(dialog).toHaveTextContent(
      /With more replicas of Orders API, \d+(\.\d)?% of the requests still fail, most of them at Order ledger\./,
    );
    expect(screen.queryByRole("button", { name: /^Apply/ })).toBeNull();
  });

  it("selects the node where they fail", async () => {
    await waitingFleet();

    await userEvent.click(screen.getByRole("button", { name: "Show Order ledger" }));

    expect(screen.getByLabelText("selected")).toHaveTextContent(/^db$/);
  });

  it("leads to the timeout of the call where most of them time out", async () => {
    const breaker = { timeoutMs: 12, circuitBreaker: { errorRateThreshold: 0.5 } };
    const dialog = await previewOn(
      storeBehindAFleet(breaker),
      7000,
      "circuit-breaker.would-be-tripping",
    );

    expect(dialog).toHaveTextContent(
      /most of them where Orders API to Order ledger reaches its timeout\./,
    );
    await userEvent.click(screen.getByRole("button", { name: "Show timeout" }));

    expect(screen.getByLabelText("selected")).toHaveTextContent(/^api-db$/);
  });
});
