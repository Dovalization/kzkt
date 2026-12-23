"use client";

import { useEffect } from "react";

import { getEdge } from "kzkt/design/lookup";
import { buildWorstFindingBySubject } from "kzkt/simulation/rules/findings-pipeline";

import { buildStatusBadgeGroups } from "@/board/node-badges";
import { buildNodeMarks } from "@/board/status-explanations";

import { hasEdgePanel } from "./edge-panel-overlay";
import { useFindings } from "./findings-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { useSolution, useSolveInput } from "./solution-provider";

/**
 * Closes a kept panel when its mark goes, or has nothing to show: after an edit, an undo or a
 * solve, or at once for Enter on an edge that carries nothing. A panel that stayed would show
 * nothing and would still stand in the way of every other mark's panel.
 */
export function KeptMarkKeeper() {
  const kept = useInteraction((state) => state.kept);
  const interaction = useInteractionStore();
  const solution = useSolution();
  const { design } = useSolveInput();
  const findings = useFindings();

  useEffect(() => {
    if (!kept) return;
    const { mark, badge } = kept;
    const groups =
      mark.kind === "badgeGroup"
        ? buildStatusBadgeGroups(
            solution.nodes[mark.nodeId],
            buildNodeMarks(findings, solution).get(mark.nodeId),
          )
        : [];
    const isIssueMark = mark.kind === "edgeBadge" && mark.badge === "finding";
    const isThere =
      mark.kind === "badgeGroup"
        ? groups.some((group) => group.badges.some((each) => each.label === badge))
        : getEdge(design, mark.edgeId) !== undefined &&
          hasEdgePanel(
            solution.edges[mark.edgeId]?.attemptedRps ?? 0,
            mark.kind === "edgeBadge" ? mark.badge : undefined,
          ) &&
          !(isIssueMark && !buildWorstFindingBySubject(findings, "edge").has(mark.edgeId));
    if (!isThere) interaction.getState().setKept(undefined);
  }, [kept, interaction, solution, design, findings]);

  return null;
}
