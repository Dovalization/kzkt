import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildRuleRegistry } from "kzkt/registry/loader";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { useFindings } from "@/components/canvas/findings-provider";
import { FixAction, getFixLabel } from "@/components/canvas/fix-action";
import { useInteraction } from "@/components/canvas/interaction-provider";

import type { Design } from "kzkt/design/design";
import type { Finding } from "kzkt/simulation/output";

/** What the board offers for a finding: a fix to preview, a figure to give, or nothing. */

const rules = buildRuleRegistry();
const ruleFor = (ruleId: string) => rules.find((rule) => rule.id === ruleId);
const CROSSING = "network.cross-zone-sync-call";

const crossing: Design = {
  title: "Two zones",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 2 },
    { id: "ledger", componentId: "sql-store", replicas: 2 },
    { id: "history", componentId: "sql-store", replicas: 2 },
  ],
  edges: ["ledger", "history"].reduce<Design["edges"]>(
    (edges, target) => [
      ...edges,
      {
        id: `api-${target}`,
        from: { nodeId: "api" },
        to: { nodeId: target },
        mode: "sync",
        fanout: 1,
      },
    ],
    [
      {
        id: "client-api",
        from: { nodeId: "client" },
        to: { nodeId: "api" },
        mode: "sync",
        fanout: 1,
      },
    ],
  ),
  groups: [
    { id: "zone", label: "Payments", tags: ["trust-zone"], childIds: ["ledger", "history"] },
  ],
};

function Crossing() {
  const finding = useFindings().find((each) => each.ruleId === CROSSING);
  const selected = useInteraction((state) => [...state.selection.edges].join(" "));
  const edges = useDesign((state) => JSON.stringify(state.design.edges));
  return (
    <>
      <output aria-label="selected">{selected}</output>
      <output aria-label="edges">{edges}</output>
      {finding && <FixAction finding={finding} rule={ruleFor(CROSSING)} />}
    </>
  );
}

describe("the board's help with a finding", () => {
  it("leads to the first edge with no network time, and changes nothing", async () => {
    render(
      <CanvasProviders
        scene={{
          name: "design",
          design: {
            id: "design-id",
            design: crossing,
            workload: buildDefaultWorkload("client"),
          },
        }}
      >
        <Crossing />
      </CanvasProviders>,
    );
    const edgesBefore = screen.getByLabelText("edges").textContent;

    await userEvent.click(await screen.findByRole("button", { name: "Set network time" }));

    expect(screen.getByLabelText("selected")).toHaveTextContent(/^api-ledger$/);
    expect(screen.getByLabelText("edges").textContent).toBe(edgesBefore);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("has words for each rule with help, and none for a rule or a solver finding without", () => {
    const findingOf = (ruleId: string): Finding => ({
      ruleId,
      severity: "error",
      subjects: [],
      title: "",
      message: "",
      meaning: "",
      howToFix: "",
    });

    expect(getFixLabel(ruleFor(CROSSING), findingOf(CROSSING))).toBe("Set network time");
    expect(getFixLabel(ruleFor("retry.storm"), findingOf("retry.storm"))).toBe("Preview fix");
    expect(
      getFixLabel(ruleFor("queue.no-consumer"), findingOf("queue.no-consumer")),
    ).toBeUndefined();
    expect(getFixLabel(undefined, findingOf("solve.oscillates"))).toBeUndefined();
    expect(getFixLabel(undefined, findingOf("solve.did-not-converge"))).toBe("Set a rate limit");
  });
});
