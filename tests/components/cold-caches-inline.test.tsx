import { render, screen } from "@testing-library/react";
import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useFindings } from "@/components/canvas/findings-provider";

import {
  COLD_CACHE_DESIGN,
  COLD_CACHE_RULE,
  COLD_CACHE_SCENE,
  COLD_CACHE_WORKLOAD,
} from "./cold-caches-scene";

function Probe() {
  const rules = useFindings().map((finding) => finding.ruleId);
  return <output data-testid="rules">{rules.join(" ")}</output>;
}

describe("the second solve of an empty cache, with no worker", () => {
  it("runs inline, and the board has the issues that the command line has", () => {
    const components = buildComponentRegistry();
    const solution = solve(
      { design: COLD_CACHE_DESIGN, workload: COLD_CACHE_WORKLOAD, registryVersion: "test" },
      { components },
    );
    const inCommandLine = collectFindings(
      buildRuleRegistry(),
      buildRuleContext(COLD_CACHE_DESIGN, solution, components, COLD_CACHE_WORKLOAD),
    ).map((finding) => finding.ruleId);

    render(
      <CanvasProviders scene={COLD_CACHE_SCENE}>
        <Probe />
      </CanvasProviders>,
    );

    expect(inCommandLine).toContain(COLD_CACHE_RULE);
    expect(screen.getByTestId("rules").textContent).toBe(inCommandLine.join(" "));
  });
});
