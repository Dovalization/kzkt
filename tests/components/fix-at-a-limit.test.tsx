import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildRuleRegistry } from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useFindings } from "@/components/canvas/findings-provider";
import { FixPreview } from "@/components/canvas/fix-preview";
import { useInteraction } from "@/components/canvas/interaction-provider";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/** "Preview fix" on a node at a limit that more replicas do not move. */

const RULE_ID = "capacity.at-limit";
const findAtLimitRule = () => {
  const found = buildRuleRegistry()
    .filter(hasChangeFix)
    .find((each) => each.id === RULE_ID);
  if (!found) throw new Error("the registry should carry the rule of a node at its limit");
  return found;
};
const rule = findAtLimitRule();

const WORKLOAD: WorkloadInput = {
  rps: 300,
  requestClasses: [
    { id: "all", label: "Requests", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
  ],
};

/** Three times what the node at the end takes, through an app server. */
const behindApp = (target: Partial<NodeInstance>, call: Partial<Edge> = {}): Design => ({
  title: "A node at its limit",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 2, label: "App server" },
    { id: "target", componentId: "external-api", replicas: 1, label: "Payments", ...target },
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
      id: "api-target",
      from: { nodeId: "api" },
      to: { nodeId: "target" },
      mode: "sync",
      fanout: 1,
      timeoutMs: 3000,
      ...call,
    },
  ],
});

function AtLimitFix() {
  const finding = useFindings().find(
    (each) => each.ruleId === RULE_ID && each.subjects[0]?.id === "target",
  );
  const selection = useInteraction((state) => state.selection);
  const selected = [...selection.nodes, ...selection.edges].join(" ");
  return (
    <>
      <output aria-label="selected">{selected}</output>
      {finding && (
        <FixPreview
          finding={finding}
          rule={rule}
          trigger={<button type="button">Preview</button>}
        />
      )}
    </>
  );
}

const previewOn = async (design: Design): Promise<HTMLElement> => {
  render(
    <CanvasProviders
      scene={{ name: "design", design: { id: "design-id", design, workload: WORKLOAD } }}
    >
      <AtLimitFix />
    </CanvasProviders>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
  return screen.findByRole("dialog", { name: rule.title });
};

describe("a provider at its limit", () => {
  it("gives the limit, and says to send it fewer calls or to ask for more", async () => {
    const dialog = await previewOn(behindApp({ rateLimitRps: 100 }));

    expect(dialog).toHaveTextContent("You cannot add replicas");
    expect(dialog).toHaveTextContent(
      "A provider runs Payments, and it takes at most 100 requests a second. Send it fewer calls, for example with a cache, or ask the provider for a higher limit.",
    );
  });

  it("names a retry budget where a call into it retries", async () => {
    const retried = behindApp(
      { rateLimitRps: 100 },
      { retry: { attempts: 3, backoff: "exponential" } },
    );
    const dialog = await previewOn(retried);

    expect(dialog).toHaveTextContent(
      "Send it fewer calls, for example with a cache or a retry budget, or ask the provider for a higher limit.",
    );
  });

  it("selects the one call into it, and closes", async () => {
    await previewOn(behindApp({ rateLimitRps: 100 }));

    await userEvent.click(screen.getByRole("button", { name: "Show call" }));

    expect(screen.getByLabelText("selected")).toHaveTextContent(/^api-target$/);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("a node at the rate limit that the design states", () => {
  const gateway = behindApp({
    componentId: "api-gateway",
    label: "API gateway",
    rateLimitRps: 100,
  });

  it("says that more replicas do not help, and to raise the limit", async () => {
    const dialog = await previewOn(gateway);

    expect(dialog).toHaveTextContent("More replicas do not help");
    expect(dialog).toHaveTextContent(
      "API gateway refuses each request over its Rate limit of 100 a second. Raise Rate limit.",
    );
  });

  it("selects the node, whose panel has the rate limit, and closes", async () => {
    await previewOn(gateway);

    await userEvent.click(screen.getByRole("button", { name: "Show Rate limit" }));

    expect(screen.getByLabelText("selected")).toHaveTextContent(/^target$/);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
