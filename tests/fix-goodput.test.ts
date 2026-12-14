import { applyCommand } from "kzkt/design/commands";
import { resolveFixForFinding } from "kzkt/design/fix";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import {
  buildComponentRegistry,
  buildRuleRegistry,
  buildScenarioRegistry,
} from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { servesLess } from "@/components/canvas/fix-preview";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The case the fix preview's warning exists for: a change that clears a finding and serves less.
 *
 * The timeout that Phase 12 derived from the downstream's DECLARED p99, 64 ms on each call into
 * the ledger, is that case on a saturated checkout. Every call times out. ADR-049 moved the
 * rule's own fix to the caller wait at 8×, so the rule no longer proposes it, but a user can
 * still type it, and the warning must still say so.
 *
 * **Goodput is the test rather than any single headline**, and this is the
 * measurement that settles it: p99 IMPROVES here, which is exactly what a
 * timeout is for, so "worse on every headline" would have missed the case
 * entirely.
 *
 * 16x rather than 8x: at 8x the orders service's threads fill first, so it
 * sends the ledger less than the ledger can serve, and the ledger sheds a tenth
 * of its load rather than being saturated.
 */
const components = buildComponentRegistry();
const rules = buildRuleRegistry();

const saturatedCheckout = () => {
  const scenario = buildScenarioRegistry().get("checkout.fan-out");
  if (!scenario) throw new Error("the corpus should carry `checkout.fan-out`");

  const design = buildScenarioStarterDesign(scenario);
  const input = {
    design,
    workload: scenario.workload,
    registryVersion: "test",
    trafficFactor: 16,
  } as const;

  return { scenario, design, input, solution: solve(input, { components }) };
};

const declaredTimeouts: Command = {
  op: "batch",
  label: "Phase 12's timeouts",
  commands: [
    { op: "patchEdge", edgeId: "history-ledger", patch: { timeoutMs: 64 } },
    { op: "patchEdge", edgeId: "orders-ledger", patch: { timeoutMs: 64 } },
  ],
};

const findSaturatedWait = (design: Design, solution: SolveResult, workload: WorkloadInput) => {
  const findings = collectFindings(rules, buildRuleContext(design, solution, components, workload));
  return findings.find((each) => each.ruleId === "sync.without-timeout-into-saturated");
};

describe("a fix that clears its finding and serves less", () => {
  it("is what Phase 12's declared timeouts do to a saturated checkout", () => {
    const { design, input, solution } = saturatedCheckout();
    expect(
      findSaturatedWait(design, solution, input.workload),
      "the starter at 16x should be waiting on something saturated",
    ).toBeDefined();

    const { design: candidate } = applyCommand(design, declaredTimeouts);
    const after = solve({ ...input, design: candidate }, { components });

    // The defect, stated as numbers: the finding clears and nothing comes back.
    expect(findSaturatedWait(candidate, after, input.workload)?.subjects ?? []).not.toContainEqual({
      kind: "edge",
      id: "orders-ledger",
    });
    expect(servesLess(solution.system, after.system)).toBe(true);
    expect(after.system.errorRate).toBeGreaterThan(solution.system.errorRate);

    // And the reason a single headline could not have caught it.
    expect(after.system.p99).toBeLessThan(solution.system.p99);
  });

  it("is not what the rule's own fix does there, since the fix reads the caller wait at 8×", () => {
    const { design, input, solution } = saturatedCheckout();
    const finding = findSaturatedWait(design, solution, input.workload);
    if (!finding) throw new Error("the starter at 16x should be waiting on something saturated");
    const rule = rules.find((each) => each.id === finding.ruleId);
    if (!rule) throw new Error(`no rule \`${finding.ruleId}\``);

    const command = resolveFixForFinding(rule, finding, design, components, solution, input);
    const { design: candidate } = applyCommand(design, command);
    const after = solve({ ...input, design: candidate }, { components });

    expect(findSaturatedWait(candidate, after, input.workload)).toBeUndefined();
    expect(servesLess(solution.system, after.system)).toBe(false);
  });

  it("stays quiet when a solve serves more", () => {
    const { solution } = saturatedCheckout();

    expect(servesLess(solution.system, solution.system)).toBe(false);
    expect(
      servesLess(solution.system, { ...solution.system, errorRate: solution.system.errorRate / 2 }),
    ).toBe(false);
  });

  it("does not call a drop that no printed figure can show a regression", () => {
    const { solution } = saturatedCheckout();
    const nearlyAll = { ...solution.system, totalRps: solution.system.totalRps - 1e-6 };

    expect(servesLess(solution.system, nearlyAll)).toBe(false);
  });
});
