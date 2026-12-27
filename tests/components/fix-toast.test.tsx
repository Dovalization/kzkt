import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { applyCommand } from "kzkt/design/commands";
import { getNodeDisplayName } from "kzkt/design/display-name";
import { resolveFixForFinding } from "kzkt/design/fix";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import {
  buildComponentRegistry,
  buildRuleRegistry,
  buildScenarioRegistry,
} from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { useFindings } from "@/components/canvas/findings-provider";
import { describeApplied, type SubjectChange } from "@/components/canvas/fix-changes";
import { describeFixMoves, FixPreview } from "@/components/canvas/fix-preview";
import { toast } from "@/components/ui/toast";

import type { CanvasScene } from "@/app/scenes";
import type { SolveResult } from "kzkt/simulation/output";

/** "Apply fix" says what it changed and what moved, and offers Undo (A77). */

const components = buildComponentRegistry();
const rules = buildRuleRegistry();

const loadStarter = (starterId: string) => {
  const scenario = buildScenarioRegistry().get(starterId);
  if (!scenario) throw new Error(`the corpus should carry \`${starterId}\``);
  return { design: buildScenarioStarterDesign(scenario), workload: scenario.workload };
};

/** The starter's fix for one rule at 1×, as the preview reads it. */
const previewFix = (starterId: string, ruleId: string) => {
  const { design, workload } = loadStarter(starterId);
  const input = { design, workload, registryVersion: "test", trafficFactor: 1 } as const;
  const solution = solve(input, { components });
  const findings = collectFindings(rules, buildRuleContext(design, solution, components, workload));
  const finding = findings.find((each) => each.ruleId === ruleId);
  const rule = rules.filter(hasChangeFix).find((each) => each.id === ruleId);
  if (!finding || !rule) throw new Error(`${starterId} should raise ${ruleId}`);

  const { command } = resolveFixForFinding(rule, finding, design, components, solution, input);
  const { design: candidate } = applyCommand(design, command);
  const after = solve({ ...input, design: candidate }, { components });
  return { currentSystem: solution.system, resultingSystem: after.system };
};

const system = (p99: number, errorRate: number, totalRps: number): SolveResult["system"] =>
  ({ p99, errorRate, totalRps, costUnits: 1 }) as SolveResult["system"];

describe("what the toast after a fix says moved", () => {
  it("names only the p99 where only the p99 moves", () => {
    const moves = describeFixMoves({
      currentSystem: system(117, 0.001, 1000),
      resultingSystem: system(112, 0.001, 1000),
    });

    expect(moves).toBe("p99 117ms → 112ms.");
  });

  it("says nothing where the checkout's retry timeouts never fire below 8×", () => {
    expect(
      describeFixMoves(previewFix("checkout.fan-out", "retry.without-timeout")),
    ).toBeUndefined();
  });

  it("names the errors beside the p99 where a timeout trades one for the other", () => {
    const moves = describeFixMoves({
      currentSystem: system(191, 0.52, 1000),
      resultingSystem: system(101, 0.97, 1000),
    });

    expect(moves).toBe("p99 191ms → 101ms, errors 52% → 97%, served 480 rps → 30 rps.");
  });

  it("names the messages not delivered where only they move", () => {
    const moves = describeFixMoves({
      currentSystem: system(117, 0.001, 1000),
      resultingSystem: system(117, 0.001, 1000),
      lostMessages: { before: 0.525, after: 0 },
    });

    expect(moves).toBe("messages not delivered 53% → 0.0%.");
  });

  it("says nothing of a gain that the preview's precision does not show", () => {
    const moves = describeFixMoves({
      currentSystem: system(117, 0.001, 4794.8),
      resultingSystem: system(117, 0.001, 4794.9),
    });

    expect(moves).toBeUndefined();
  });
});

describe("the title of the toast after a fix", () => {
  const { design, workload } = loadStarter("checkout.fan-out");
  const input = { design, workload };
  const [first, second] = design.nodes.filter((node) => node.componentId !== "client");
  const [firstEdge, secondEdge] = design.edges;
  if (!first || !second || !firstEdge || !secondEdge) throw new Error("the starter is too small");

  const firstName = getNodeDisplayName(first.id, design, components);
  const setting = (label: string, before = "1") => ({ label, before, after: "2" });
  const onNode = (nodeId: string, ...labels: string[]): SubjectChange => ({
    subject: { kind: "node", nodeId },
    settings: labels.map((label) => setting(label)),
  });
  const newTimeout = (edgeId: string): SubjectChange => ({
    subject: { kind: "edge", edgeId },
    settings: [setting("Timeout", "None")],
  });

  it.each([
    {
      case: "a value that was empty on two edges",
      changes: [newTimeout(firstEdge.id), newTimeout(secondEdge.id)],
      title: "Timeout added to 2 calls",
    },
    {
      case: "one changed value on one node",
      changes: [onNode(first.id, "Replicas")],
      title: `Replicas changed on ${firstName}`,
    },
    {
      case: "one value on two nodes",
      changes: [onNode(first.id, "Replicas"), onNode(second.id, "Replicas")],
      title: "Replicas changed on 2 nodes",
    },
    {
      case: "two values on one node",
      changes: [onNode(first.id, "Replicas", "Shards")],
      title: `Replicas and shards changed on ${firstName}`,
    },
    {
      case: "three values",
      changes: [onNode(first.id, "Replicas", "Shards", "Concurrency")],
      title: `Settings changed on ${firstName}`,
    },
  ])("names $case", ({ changes, title }) => {
    expect(describeApplied(changes, input, components)).toBe(title);
  });
});

/** The starter as a plain design: a scenario's attempt withholds its findings until revealed. */
const { design: starterDesign, workload: checkoutWorkload } = loadStarter("checkout.fan-out");
const { scenarioId: _scenarioId, ...checkoutDesign } = starterDesign;
const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design: checkoutDesign, workload: checkoutWorkload },
};

function RetryFix() {
  const finding = useFindings().find((each) => each.ruleId === "retry.without-timeout");
  const rule = rules.filter(hasChangeFix).find((each) => each.id === "retry.without-timeout");
  const edges = useDesign((state) => state.design.edges);
  const timeouts = JSON.stringify(edges.map((edge) => edge.timeoutMs ?? null));

  return (
    <>
      <output aria-label="timeouts">{timeouts}</output>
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("applying a fix", () => {
  it("shows a toast that names the change and what moved, and its Undo reverses the fix", async () => {
    const add = vi.spyOn(toast, "add").mockReturnValue("toast-id");
    vi.spyOn(toast, "close").mockImplementation(() => undefined);
    render(
      <CanvasProviders scene={scene}>
        <RetryFix />
      </CanvasProviders>,
    );
    const timeoutsBefore = screen.getByLabelText("timeouts").textContent;

    await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
    await userEvent.click(await screen.findByRole("button", { name: "Apply fix" }));

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Timeout added to 2 calls" }),
    );
    expect(add.mock.calls[0]?.[0]).not.toHaveProperty("description");
    expect(screen.getByLabelText("timeouts").textContent).not.toBe(timeoutsBefore);

    const onClick = add.mock.calls[0]?.[0].actionProps?.onClick;
    if (!onClick) throw new Error("the toast should offer Undo");
    onClick({} as never);
    expect(await screen.findByLabelText("timeouts")).toHaveTextContent(timeoutsBefore ?? "");
  });
});
