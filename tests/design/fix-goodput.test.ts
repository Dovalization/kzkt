import { applyCommand } from "kzkt/design/commands";
import { resolveFixForFinding } from "kzkt/design/fix";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import {
  buildComponentRegistry,
  buildRuleRegistry,
  buildScenarioRegistry,
} from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { servesLess } from "kzkt/simulation/figure-moves";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The case the fix preview's warning exists for: a change that clears a finding and serves less.
 *
 * The timeout that Phase 12 derived from the downstream's DECLARED p99, 64 ms on each call into
 * the ledger, is that case on a saturated checkout. Every call times out. The rule's own fix is
 * capacity now, so the rule does not propose it, but a user can still type it, and the warning
 * must still say so.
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

const findByRule = (
  ruleId: string,
  design: Design,
  solution: SolveResult,
  workload: WorkloadInput,
) => {
  const context = buildRuleContext(design, solution, components, workload, 16);
  return collectFindings(rules, context).find((each) => each.ruleId === ruleId);
};

const LEDGER_CALL = { kind: "edge", id: "history-ledger" } as const;

describe("a fix that clears its finding and serves less", () => {
  it("is what Phase 12's declared timeouts do to a saturated checkout", () => {
    const { design, input, solution } = saturatedCheckout();
    expect(
      findByRule("call.without-timeout", design, solution, input.workload)?.subjects,
    ).toContainEqual(LEDGER_CALL);

    const { design: candidate } = applyCommand(design, declaredTimeouts);
    const after = solve({ ...input, design: candidate }, { components });

    // The defect, stated as numbers: the finding clears and nothing comes back.
    expect(
      findByRule("call.without-timeout", candidate, after, input.workload)?.subjects ?? [],
    ).not.toContainEqual(LEDGER_CALL);
    expect(servesLess(solution.system, after.system)).toBe(true);
    expect(after.system.errorRate).toBeGreaterThan(solution.system.errorRate);

    // And the reason a single headline could not have caught it.
    expect(after.system.p99).toBeLessThan(solution.system.p99);
  });

  it("is not what the ledger offers: its writes fill every replica, so it has no button", () => {
    const { design, input, solution } = saturatedCheckout();
    const finding = findByRule(
      "datastore.writes-fill-every-replica",
      design,
      solution,
      input.workload,
    );
    expect(finding?.subjects).toEqual([{ kind: "node", id: "ledger" }]);
    expect(rules.filter(hasChangeFix).map((rule) => rule.id)).not.toContain(finding?.ruleId);

    // The button of a full node would find no size for it either.
    const rule = rules.filter(hasChangeFix).find((each) => each.id === "capacity.at-limit");
    if (!finding || !rule) throw new Error("the corpus should carry both rules");
    expect(() => resolveFixForFinding(rule, finding, design, components, solution, input)).toThrow(
      expect.objectContaining({ reason: "beyondCapacity" }),
    );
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
