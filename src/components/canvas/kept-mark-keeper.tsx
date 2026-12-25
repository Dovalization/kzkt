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

import type { KeptMark } from "@/board/hovered";
import type { Design } from "kzkt/design/design";
import type { Finding, SolveResult } from "kzkt/simulation/output";

type EdgeMark = Exclude<KeptMark["mark"], { kind: "badgeGroup" }>;

/** Whether the edge still has what the kept panel says: its card, its issue or its mode. */
const isEdgeMarkThere = (
  mark: EdgeMark,
  design: Design,
  solution: SolveResult,
  findings: readonly Finding[],
): boolean => {
  const edge = getEdge(design, mark.edgeId);
  if (!edge) return false;
  const badge = mark.kind === "edgeBadge" ? mark.badge : undefined;
  if (!hasEdgePanel(solution.edges[mark.edgeId]?.attemptedRps ?? 0, badge)) return false;

  if (badge === "finding") {
    return buildWorstFindingBySubject(findings, "edge").has(mark.edgeId);
  }
  const isModeMark = badge === "async" || badge === "awaited";
  if (!isModeMark) return true;
  const isSameAwait = (badge === "awaited") === (edge.awaited === true);
  return edge.mode === "async" && isSameAwait;
};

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
    const isThere =
      mark.kind === "badgeGroup"
        ? groups.some((group) => group.badges.some((each) => each.label === badge))
        : isEdgeMarkThere(mark, design, solution, findings);
    if (!isThere) interaction.getState().setKept(undefined);
  }, [kept, interaction, solution, design, findings]);

  return null;
}
