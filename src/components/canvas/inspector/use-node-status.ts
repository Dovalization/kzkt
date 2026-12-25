import { formatErrorRate } from "kzkt/simulation/figure-format";
import { findErrorSources, findWaitSources } from "kzkt/simulation/figure-sources";
import { getRefusedShare } from "kzkt/simulation/refused-share";
import { STATUS_LABEL } from "kzkt/simulation/status-label";

import { findNodeCause } from "@/board/node-cause";
import { hasNoAnswers, isFailingBehindItsStatus } from "@/board/node-figures";

import { useSolution, useSolveInput } from "../solution-provider";
import { buildNodeReadings } from "./node-readings";
import { buildReadingSources } from "./reading-sources";
import { describeRateLimit, findClassesAboveTheirLimit, formatUtilisationReading } from "./status";
import { useNoEndValue } from "./use-no-end-value";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { NodeState } from "kzkt/simulation/output";

/**
 * What the status of a node is made of, for the inspector's section and for the card of a node
 * link, so that the two say the same.
 */
export const useNodeStatus = (
  node: NodeInstance,
  component: ComponentDefinition,
  state: NodeState | undefined,
) => {
  const solution = useSolution();
  const { design, workload } = useSolveInput();
  const noEndValue = useNoEndValue(node.id);

  // This component's own limits, the ones `node-state.ts` reads (A79).
  const shedAbove = component.baseline.shedAbove ?? 1;
  const utilisationReading = state ? formatUtilisationReading(state.utilisation, shedAbove) : "";
  const statusReading =
    state?.status === "limited"
      ? `${formatErrorRate(getRefusedShare(state))} refused`
      : utilisationReading;
  // A component that states neither a rate nor a pool has no ceiling, as a third-party API.
  const hasCeiling =
    component.baseline.replicaCapacityRps !== undefined ||
    component.baseline.concurrency !== undefined;
  const rateLimitCaption =
    node.rateLimitRps === undefined ? "" : describeRateLimit(node.rateLimitRps);
  const classesAboveTheirLimit = findClassesAboveTheirLimit(
    node.rateLimitRps,
    state?.byRequestClass,
    workload.requestClasses,
  );
  const errorSources = findErrorSources(node.id, { design, workload }, solution);
  const cause =
    state &&
    findNodeCause({
      state,
      edges: design.edges,
      shedAbove,
      mainErrorSource: errorSources.main,
    });
  const hasSources = state !== undefined && !hasNoAnswers(state);
  const readings =
    state &&
    buildNodeReadings(component.archetype, state, {
      noEndValueReason: noEndValue?.reason,
      ...(hasSources && {
        sources: buildReadingSources({
          node,
          component,
          state,
          cause,
          errorSources,
          waitSources: findWaitSources(node.id, design, solution),
        }),
      }),
    });
  const failedShare =
    state && isFailingBehindItsStatus(state) ? formatErrorRate(state.errorRate) : undefined;

  return {
    shedAbove,
    hasCeiling,
    readings,
    /** The words of the status cell. */
    cellInput: {
      nodeId: node.id,
      status: state?.status ?? "idle",
      statusLabel: state ? STATUS_LABEL[state.status] : "",
      statusValue: statusReading,
      limits: {
        rateLimitNote: rateLimitCaption || undefined,
        classesAboveTheirLimit,
      },
      hasNoAnswers: state !== undefined && hasNoAnswers(state),
      failedShare,
      cause,
      neverSettlesReason: noEndValue?.unsettled === "loop" ? noEndValue.reason : undefined,
    },
  };
};
