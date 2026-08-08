"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { applyCommand } from "@/design/commands";
import { resolveFixForFinding } from "@/design/fix";
import { CLIENT_REGISTRY as REGISTRY, CLIENT_RULES as RULES } from "@/registry/loader";
import { ruleContext } from "@/simulation/rules/context";
import { collectFindings, compareFindings } from "@/simulation/rules/findings-pipeline";
import { compareSolves } from "@/simulation/solve-diff";
import { solve } from "@/simulation/solver";

import { useDesignStore } from "./design-provider";
import { useFindings } from "./findings-provider";
import { Readout } from "./inspector/readout";
import { useSolution, useSolveInput } from "./solution-provider";

import type { Command } from "@/design/history";
import type { Rule } from "@/registry/rule";
import type { Finding } from "@/simulation/output";
import type { FindingsComparison } from "@/simulation/rules/findings-pipeline";
import type { SolveComparison } from "@/simulation/solve-diff";

/**
 * another project can only print "add a replica" as a sentence. This is the answer this
 * project's own document model can give instead: preview the recomputed
 * result, then apply it as the real `Command` the rule's own `fix`
 * resolves to — `docs/MILESTONE-12.md`.
 *
 * Runs on click, not on render, and never touches the store until "Apply" —
 * the same non-committal shape `blast-radius.tsx` already uses for a
 * counterfactual question. This is not a counterfactual: confirming issues
 * a real `Command`, entering undo/diff/history exactly like a hand edit.
 */

interface FixPreviewProps {
  finding: Finding;
  rule: Rule;
}

interface Preview {
  command: Command;
  solves: SolveComparison;
  findings: FindingsComparison;
}

const signed = (value: number, magnitude: string): string =>
  `${value >= 0 ? "+" : "−"}${magnitude}`;

const signedFixed = (value: number, unit: string, digits = 0): string =>
  signed(value, `${Math.abs(value).toFixed(digits)}${unit}`);

export function FixPreview({ finding, rule }: FixPreviewProps) {
  const input = useSolveInput();
  const solution = useSolution();
  const currentFindings = useFindings();
  const designStore = useDesignStore();
  const [preview, setPreview] = useState<Preview | undefined>(undefined);

  const run = () => {
    const command = resolveFixForFinding(rule, finding, input.design, REGISTRY, solution, input);
    const { design: candidate } = applyCommand(input.design, command);
    const after = solve({ ...input, design: candidate }, { components: REGISTRY });
    const candidateFindings = collectFindings(
      RULES,
      ruleContext(candidate, after, REGISTRY, input.workload),
    );

    setPreview({
      command,
      solves: compareSolves(solution, after),
      findings: compareFindings(currentFindings, candidateFindings),
    });
  };

  const apply = () => {
    if (!preview) return;
    designStore.getState().dispatch(preview.command, `applied fix: ${rule.title}`);
    setPreview(undefined);
  };

  return (
    <div className="flex flex-col gap-2 pt-1">
      <Button variant="outline" size="sm" className="self-start" onClick={run}>
        {preview ? "Preview again" : "Preview fix"}
      </Button>

      {preview && (
        <div className="flex flex-col gap-1">
          <Readout
            label="p99"
            value={signedFixed(preview.solves.p99Ms, " ms")}
            isWorse={preview.solves.p99Ms > 0}
          />
          <Readout
            label="errors"
            value={signedFixed(preview.solves.errorRate * 100, "%", 1)}
            isWorse={preview.solves.errorRate > 0}
          />

          {preview.findings.cleared.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Clears: {preview.findings.cleared.map((cleared) => cleared.title).join(", ")}
            </p>
          )}
          {preview.findings.appeared.length > 0 && (
            <p className="text-sm text-destructive">
              Introduces: {preview.findings.appeared.map((appeared) => appeared.title).join(", ")}
            </p>
          )}

          <Button size="sm" className="mt-1 self-start" onClick={apply}>
            Apply fix
          </Button>
        </div>
      )}
    </div>
  );
}
