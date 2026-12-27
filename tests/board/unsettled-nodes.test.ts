import { findUnsettledNodes } from "kzkt/simulation/unsettled-nodes";
import { describe, expect, it } from "vitest";

import { formatNoEndValue } from "@/board/unsettled-nodes";

import type { Design, Edge } from "kzkt/design/design";
import type { Finding } from "kzkt/simulation/output";

const call = (from: string, to: string, mode: Edge["mode"]): Edge => ({
  id: `${from}-${to}`,
  from: { nodeId: from },
  to: { nodeId: to },
  mode,
  fanout: 1,
});

const neverSettles: Finding = {
  ruleId: "solve.did-not-converge",
  severity: "error",
  subjects: [
    { kind: "node", id: "billing" },
    { kind: "node", id: "webhooks" },
  ],
  title: "Load never settles",
  message: "",
  meaning: "",
  howToFix: "",
};

const edges: Design["edges"] = [
  call("shoppers", "billing", "sync"),
  call("reports", "billing", "async"),
  call("billing", "webhooks", "async"),
  call("webhooks", "billing", "async"),
];

describe("the nodes whose figures have no end value", () => {
  it("are the loop, and the nodes that wait on it through a call they await", () => {
    const unsettled = findUnsettledNodes(edges, [neverSettles]);

    expect(Object.fromEntries(unsettled)).toEqual({
      billing: "loop",
      webhooks: "loop",
      shoppers: "waits",
    });
  });

  it("are none while the load settles", () => {
    expect(findUnsettledNodes(edges, []).size).toBe(0);
  });

  it("are said by the names of the loop", () => {
    const unsettled = findUnsettledNodes(edges, [neverSettles]);
    const design: Pick<Design, "nodes"> = {
      nodes: [
        { id: "billing", componentId: "external-api", label: "Billing", replicas: 1 },
        { id: "webhooks", componentId: "external-api", label: "Webhooks", replicas: 1 },
      ],
    };

    expect(formatNoEndValue(unsettled, design, new Map())).toBe(
      "No figure: load never settles at Billing and Webhooks.",
    );
  });
});
