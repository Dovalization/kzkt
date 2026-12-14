"use client";

import { cloneElement, useMemo, useState } from "react";

import { applyCommand } from "kzkt/design/commands";
import { getNode } from "kzkt/design/lookup";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings, compareFindings } from "kzkt/simulation/rules/findings-pipeline";
import { compareSolves } from "kzkt/simulation/solve-diff";
import { solve } from "kzkt/simulation/solver";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatErrorRate, formatLatency, formatRps, isVisibleChange } from "@/shared/lib/format";

import { useDesignStore } from "./design-provider";
import { useFindings } from "./findings-provider";
import { Reading } from "./inspector/reading";
import { edgeLabel, nodeLabel } from "./node-label";
import { components, rules } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";
import { runWithUndoToast } from "./undo-toast";
import { type FixWork, useFixResolution } from "./use-fix-resolution";
import {
  type HigherLoadCheck,
  type LoadCheckRequest,
  useHigherLoadCheck,
} from "./use-higher-load-check";

import type { FixAsk } from "./solve-protocol";
import type { HigherLoadLoss } from "@/simulation/higher-load-check";
import type { Design, EdgePatch } from "kzkt/design/design";
import type { FixUnreachableReason } from "kzkt/design/fix";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Rule } from "kzkt/registry/rule";
import type { Finding, FindingSubject, SolveResult } from "kzkt/simulation/output";
import type { FindingsComparison } from "kzkt/simulation/rules/findings-pipeline";
import type { SolveComparison } from "kzkt/simulation/solve-diff";
import type { ReactElement } from "react";

/**
 * A competing tool can only print "add a replica" as a sentence. This is the answer this
 * project's own document model can give instead: preview the recomputed
 * result, then apply it as the real `Command` the rule's own `fix`
 * resolves to — Phase 12.
 *
 * Resolves on click, on a worker, and never touches the store until "Apply" —
 * the same non-committal property `blast-radius.tsx`'s own counterfactual
 * already has. This is not a counterfactual: confirming issues a real
 * `Command`, entering undo/diff/history exactly like a hand edit.
 *
 * Shown in a `Dialog` — the first one in this codebase. Every other preview
 * here renders inline, and node properties were explicitly kept OUT of a
 * modal twice over (`CLAUDE.md`, "Do not put node properties in a modal" —
 * a popover and a toggling card were both built and both removed for that
 * surface). Neither precedent quite fits here: a fix's own content — a full
 * sentence, two readings, two lists of cleared/introduced findings, and a
 * real commit action — outgrew a findings-popover row expanding in place,
 * and unlike a node's properties, a preview is one transient decision, not
 * a workspace someone leaves open while working. Re-examine if a future
 * preview needs the same weight; this is not a precedent for reaching for a
 * modal elsewhere by default.
 *
 * A capacity search that genuinely found nothing comes back as "unreachable",
 * not a bug (Phase 13), and its message shows in place of the numeric preview;
 * anything else `resolveFix` throws is a rule authoring bug and still
 * crashes loudly, on purpose.
 */

interface FixPreviewProps {
  finding: Finding;
  rule: Rule;
  /**
   * What opens it. Cloned with an `onClick`, so it has to be a single element
   * that takes one — the issues panel passes a wrench sharing the row's
   * severity slot, where a button reading "Preview fix" would not fit.
   */
  trigger?: ReactElement<{ onClick?: () => void }>;
}

interface Preview {
  command: Command;
  solves: SolveComparison;
  findings: FindingsComparison;
  /**
   * Where the headline numbers END UP, not only how far they moved.
   *
   * The dialog showed deltas alone, and a delta cannot say how bad the result
   * is: `retry-without-timeout` on a saturated App Server reported "+22.8%
   * errors" while taking the system from 77% failing to **100%** — a fix that
   * cleared its finding and left nothing succeeding, which reads as a
   * reasonable trade until you know the destination.
   */
  currentSystem: SolveResult["system"];
  resultingSystem: SolveResult["system"];
  /** The design now and the design the fix makes, to solve again above the slider. */
  loadCheck: LoadCheckRequest;
}

interface Headline {
  p99Ms: number;
  errorRate: number;
  /** Requests per second that actually succeed — `totalRps` net of failures. */
  throughputRps: number;
}

export const headline = (system: SolveResult["system"]): Headline => ({
  p99Ms: system.p99,
  errorRate: system.errorRate,
  throughputRps: system.totalRps * (1 - system.errorRate),
});

/** The most decimals the served rates are printed with. A drop below that is not one. */
const SERVED_DECIMALS = 2;

/**
 * Whether applying this would leave the system doing LESS work than it does
 * now, which is the one outcome a control labelled "Apply fix" must not present
 * as an improvement.
 *
 * Goodput rather than any single headline, because the headlines disagree by
 * design: adding a timeout is SUPPOSED to lower p99 and raise errors, so
 * "errors went up" fires on every good timeout fix and says nothing. What
 * separates a trade from a regression is whether fewer requests come back at
 * the end of it.
 */
export const servesLess = (
  before: SolveResult["system"],
  after: SolveResult["system"],
): boolean => {
  const beforeRps = headline(before).throughputRps;
  const afterRps = headline(after).throughputRps;
  return (
    afterRps < beforeRps && afterRps.toFixed(SERVED_DECIMALS) !== beforeRps.toFixed(SERVED_DECIMALS)
  );
};

/**
 * The served rates before and after, precise enough to show the drop that `servesLess` reads:
 * the compact form when it already tells them apart, otherwise the fewest decimals that do.
 */
export const formatServedChange = (beforeRps: number, afterRps: number): string => {
  const compactBefore = formatRps(beforeRps);
  const compactAfter = formatRps(afterRps);
  const decimals = [0, 1, SERVED_DECIMALS].find(
    (count) => beforeRps.toFixed(count) !== afterRps.toFixed(count),
  );
  if (compactBefore !== compactAfter || decimals === undefined) {
    return `${compactBefore} → ${compactAfter}`;
  }
  return `${beforeRps.toFixed(decimals)} → ${afterRps.toFixed(decimals)}`;
};

/**
 * What the toast after "Apply fix" says moved: each headline that changes at the precision the
 * preview prints it, in the preview's order. Where none does, the findings it clears, so the
 * toast never claims a gain the preview does not show.
 */
export const describeFixMoves = (
  preview: Pick<Preview, "currentSystem" | "resultingSystem" | "findings">,
): string => {
  const before = headline(preview.currentSystem);
  const after = headline(preview.resultingSystem);
  const readings = [
    { label: "p99", from: formatLatency(before.p99Ms), to: formatLatency(after.p99Ms) },
    {
      label: "errors",
      from: formatErrorRate(before.errorRate),
      to: formatErrorRate(after.errorRate),
    },
    {
      label: "served",
      change: formatServedChange(before.throughputRps, after.throughputRps),
      from: before.throughputRps.toFixed(SERVED_DECIMALS),
      to: after.throughputRps.toFixed(SERVED_DECIMALS),
    },
  ];
  const moved = readings
    .filter((reading) => reading.from !== reading.to)
    .map(
      (reading) =>
        `${reading.label} ${"change" in reading ? reading.change : `${reading.from} → ${reading.to}`}`,
    );
  if (moved.length > 0) return `${moved.join(", ")}.`;

  const cleared = preview.findings.cleared.map((finding) => `“${finding.title}”`);
  const clears = cleared.length > 0 ? ` Clears ${cleared.join(", ")}.` : "";
  return `No figure moves at this precision.${clears}`;
};

/** What clicking "Preview fix" found — a resolved preview, or the message a
 *  caught `FixUnreachable` carries. */
type Outcome =
  | { kind: "working" }
  | { kind: "preview"; preview: Preview }
  | { kind: "unreachable"; message: string };

/** What a click on the trigger captured: the question for the worker, and the findings now. */
interface PendingFix {
  ask: FixAsk;
  currentFindings: Finding[];
}

/** A param's own authored label ("Shards", "Key skew") rather than its raw
 *  camelCase key — the same text the inspector already shows for this field. */
const paramLabel = (
  nodeId: string,
  key: string,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const node = getNode(design, nodeId);
  const component = node ? components.get(node.componentId) : undefined;
  return component?.params.find((param) => param.key === key)?.label ?? key;
};

/**
 * A `patchEdge`'s one changed field, phrased in full — a lookup rather than
 * an if-chain, since each field reads differently ("makes X asynchronous"
 * vs. "sets the timeout on X to Yms") and a shared template would fit none
 * of them well.
 */
const EDGE_PATCH_PHRASES: Record<string, (target: string, value: unknown) => string> = {
  mode: (target, value) => `makes ${target} ${value === "async" ? "asynchronous" : "synchronous"}`,
  timeoutMs: (target, value) => `sets the timeout on ${target} to ${String(value)}ms`,
  fanout: (target, value) => `sets fan-out on ${target} to ${String(value)}`,
};

/** For any field a fix hasn't used yet — a plain description rather than
 *  silence, so a future fix that patches something new still says what it did. */
const describeUnknownPatchField = (key: string, target: string, value: unknown): string =>
  `sets ${key} on ${target} to ${String(value)}`;

const describeEdgePatch = (patch: EdgePatch, target: string): string => {
  const [key, value] = Object.entries(patch)[0] ?? [];
  if (key === undefined) return `changes ${target}`;

  const phrase = EDGE_PATCH_PHRASES[key];
  return phrase ? phrase(target, value) : describeUnknownPatchField(key, target, value);
};

/**
 * One `Command` this file's fixes ever build, as a sentence someone can read
 * without knowing what a `Command` is. Deliberately narrower than
 * `describe-changes.ts`: that one reads a structural DIFF, whose
 * `edgesChanged` carries only the field NAMES that moved, not their values
 * (`EdgePatch` is minimal by construction — `design/diff.ts` — so there is
 * no "from" to show). A fix's own `Command` already carries the exact new
 * value, so describing it directly says more than re-deriving a diff would.
 */
const describeMutation = (
  command: Command,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  switch (command.op) {
    case "setReplicas": {
      const target = nodeLabel(command.nodeId, design, components);
      return `sets replicas on ${target} to ${command.replicas}`;
    }
    case "setParam": {
      const target = nodeLabel(command.nodeId, design, components);
      const field = paramLabel(command.nodeId, command.key, design, components);
      return `sets ${field} on ${target} to ${String(command.value)}`;
    }
    case "patchEdge": {
      const target = edgeLabel(command.edgeId, design, components);
      return describeEdgePatch(command.patch, target);
    }
    // The three cases above are the only ops a fix ever builds — everything
    // else in `Command`'s union is a real op elsewhere in the app, just not
    // one this file's `describeMutation` needs to have an opinion about.
    default:
      return "applies a change";
  }
};

const describeCommand = (
  command: Command,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const clauses =
    command.op === "batch"
      ? command.commands.map((sub) => describeMutation(sub, design, components))
      : [describeMutation(command, design, components)];
  const sentence = clauses.join(", and ");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
};

const subjectLabel = (
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string =>
  subject.kind === "node"
    ? nodeLabel(subject.id, design, components)
    : edgeLabel(subject.id, design, components);

/**
 * `FixUnreachable`'s own message names its subject by raw id — accurate for
 * a stack trace, unreadable in a dialog. Each reason has one "why", so this
 * rebuilds the sentence from the finding's own subjects (already in hand —
 * `resolveFixForFinding` was called with the same `finding`) resolved through
 * the same `nodeLabel`/`edgeLabel` chain every other label in this file goes
 * through, rather than parsing the thrown string.
 */
const describeUnreachable = (
  finding: Pick<Finding, "subjects">,
  reason: FixUnreachableReason,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const labels = finding.subjects
    .map((subject) => subjectLabel(subject, design, components))
    .join(", ");
  return reason === "statedRateLimit"
    ? `No fix can be worked out for ${labels} — the node it would size states a rate limit, so the rate it is offered is not the rate it serves.`
    : `No amount of capacity on ${labels} clears this — the offered load exceeds what any amount of capacity here can serve.`;
};

/** The preview of a resolved command: one solve at the slider, and the findings it leaves. */
const buildOutcome = (
  pending: PendingFix,
  work: FixWork,
  finding: Pick<Finding, "subjects">,
): Outcome | undefined => {
  if (work.kind === "none") return undefined;
  if (work.kind === "working") return { kind: "working" };
  const { input, solution } = pending.ask;
  if (work.resolution.kind === "unreachable") {
    const message = describeUnreachable(finding, work.resolution.reason, input.design, components);
    return { kind: "unreachable", message };
  }

  const { command } = work.resolution;
  const { design: candidate } = applyCommand(input.design, command);
  const after = solve({ ...input, design: candidate }, { components: components });
  const candidateFindings = collectFindings(
    rules,
    buildRuleContext(candidate, after, components, input.workload),
  );
  return {
    kind: "preview",
    preview: {
      command,
      solves: compareSolves(solution, after),
      findings: compareFindings(pending.currentFindings, candidateFindings),
      currentSystem: solution.system,
      resultingSystem: after.system,
      loadCheck: { current: input, candidate: { ...input, design: candidate } },
    },
  };
};

export function FixPreview({ finding, rule, trigger }: FixPreviewProps) {
  const input = useSolveInput();
  const solution = useSolution();
  const currentFindings = useFindings();
  const designStore = useDesignStore();
  const [pending, setPending] = useState<PendingFix | undefined>(undefined);
  const work = useFixResolution(pending?.ask);
  const outcome = useMemo(
    () => (pending ? buildOutcome(pending, work, finding) : undefined),
    [pending, work, finding],
  );
  const loadCheckRequest = outcome?.kind === "preview" ? outcome.preview.loadCheck : undefined;
  const loadCheck = useHigherLoadCheck(loadCheckRequest);

  const run = () => {
    setPending({
      ask: { kind: "fix", rule, subjects: finding.subjects, input, solution },
      currentFindings,
    });
  };

  const apply = () => {
    if (outcome?.kind !== "preview") return;
    const { command } = outcome.preview;
    const message = {
      title: `Applied: ${describeCommand(command, input.design, components)}.`,
      description: describeFixMoves(outcome.preview),
    };
    runWithUndoToast(
      designStore,
      () => {
        designStore.getState().dispatch(command, `applied fix: ${rule.title}`);
      },
      message,
    );
    setPending(undefined);
  };

  // Any close — the X, the backdrop, Escape, or "Cancel"/"Close" — discards
  // the outcome rather than leaving a stale one behind for the dialog's next
  // open. Named rather than inlined onto `onOpenChange`: `Dialog` calls it
  // with `open` on every transition, not just on close.
  const discardOutcomeIfClosed = (open: boolean): void => {
    if (!open) setPending(undefined);
  };

  return (
    <>
      {trigger ? (
        cloneElement(trigger, { onClick: run })
      ) : (
        <Button variant="outline" size="sm" className="mt-1 self-start" onClick={run}>
          Preview fix
        </Button>
      )}

      <Dialog open={pending !== undefined} onOpenChange={discardOutcomeIfClosed}>
        {outcome?.kind === "working" && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{rule.title}</DialogTitle>
            </DialogHeader>

            <p className="text-sm text-muted-foreground">Working out the fix…</p>

            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            </DialogFooter>
          </DialogContent>
        )}

        {outcome?.kind === "preview" && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{rule.title}</DialogTitle>
            </DialogHeader>

            <p className="text-sm text-foreground">
              {describeCommand(outcome.preview.command, input.design, components)}
            </p>

            <PreviewReadings preview={outcome.preview} />

            {outcome.preview.findings.cleared.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Clears:{" "}
                {outcome.preview.findings.cleared.map((cleared) => cleared.title).join(", ")}
              </p>
            )}
            {outcome.preview.findings.appeared.length > 0 && (
              <p className="text-sm text-destructive">
                Introduces:{" "}
                {outcome.preview.findings.appeared.map((appeared) => appeared.title).join(", ")}
              </p>
            )}

            <RegressionNote preview={outcome.preview} />
            <HigherLoadNote check={loadCheck} />

            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <ApplyButton preview={outcome.preview} loadCheck={loadCheck} onApply={apply} />
            </DialogFooter>
          </DialogContent>
        )}

        {outcome?.kind === "unreachable" && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{rule.title}</DialogTitle>
            </DialogHeader>

            <p className="text-sm text-foreground">{outcome.message}</p>

            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

/**
 * The three headline readings, as `now → after` rather than as deltas.
 *
 * A delta cannot say how bad the result is. `sync.without-timeout-into-saturated` on
 * a saturated checkout reported "+29% errors" while taking the system from 71%
 * failing to 100% — a reasonable-looking trade, and a design where nothing comes
 * back. `served` is the row that says it outright.
 */
function PreviewReadings({ preview }: { preview: Preview }) {
  const before = headline(preview.currentSystem);
  const after = headline(preview.resultingSystem);
  const servedChange = formatServedChange(before.throughputRps, after.throughputRps);

  return (
    <div className="flex flex-col gap-1">
      <Reading
        label="p99"
        value={`${formatLatency(before.p99Ms)} → ${formatLatency(after.p99Ms)}`}
        isWorse={preview.solves.p99Ms > 0 && isVisibleChange(preview.solves.p99Ms)}
      />
      <Reading
        label="errors"
        value={`${formatErrorRate(before.errorRate)} → ${formatErrorRate(after.errorRate)}`}
        isWorse={preview.solves.errorRate > 0 && isVisibleChange(preview.solves.errorRate * 100, 1)}
      />
      <Reading
        label="served"
        value={servedChange}
        isWorse={servesLess(preview.currentSystem, preview.resultingSystem)}
      />
    </div>
  );
}

/**
 * Applying is never refused — the fix is still the rule's honest answer, and a
 * gate here would be a gate on editing. What changes is that a regression stops
 * being offered in the same words as an improvement, at this traffic or above it.
 */
function ApplyButton({
  preview,
  loadCheck,
  onApply,
}: {
  preview: Preview;
  loadCheck: HigherLoadCheck;
  onApply: () => void;
}) {
  const isLossAtHigherLoad = loadCheck.kind === "checked" && loadCheck.loss !== undefined;
  const regresses =
    servesLess(preview.currentSystem, preview.resultingSystem) || isLossAtHigherLoad;

  return (
    <Button onClick={onApply} variant={regresses ? "destructive" : "default"}>
      {regresses ? "Apply anyway" : "Apply fix"}
    </Button>
  );
}

/**
 * The sentence the deltas could not say.
 *
 * A user who sees "+29% errors" beside a cleared finding reads a trade. The
 * same user seeing that the system ends up serving nothing does not — and the
 * numbers alone were never going to carry that, because `served → 0` is the
 * only row where the destination is the whole story.
 */
function RegressionNote({ preview }: { preview: Preview }) {
  if (!servesLess(preview.currentSystem, preview.resultingSystem)) return null;

  return (
    <p className="text-sm text-destructive">
      This serves fewer requests than the design does now. Clearing the finding is not the same as
      improving the system.
    </p>
  );
}

const formatTrafficFactor = (trafficFactor: number): string => `${trafficFactor.toString()}×`;

const formatCheckedRange = (trafficFactors: readonly number[]): string => {
  const lowest = trafficFactors.at(0);
  const highest = trafficFactors.at(-1);
  if (lowest === undefined || highest === undefined) return "";
  return lowest === highest
    ? formatTrafficFactor(lowest)
    : `${formatTrafficFactor(lowest)} to ${formatTrafficFactor(highest)}`;
};

/** The loss above the slider, as the dialog says it: where it starts, and how bad it gets. */
export const describeHigherLoadLoss = (loss: HigherLoadLoss): string => {
  const percentAtFrom = Math.round(loss.lossShareAtFrom * 100);
  const worstPercent = Math.round(loss.worstLossShare * 100);
  const amount =
    worstPercent > percentAtFrom
      ? `up to ${worstPercent.toString()}%`
      : `${worstPercent.toString()}%`;
  return `From ${formatTrafficFactor(loss.fromTrafficFactor)} this serves ${amount} less.`;
};

/**
 * What the fix does at higher traffic than the slider shows. The readings above are for one
 * multiple, and a timeout that holds there can turn slow calls into failures at a busier one.
 */
function HigherLoadNote({ check }: { check: HigherLoadCheck }) {
  if (check.kind === "none") return null;

  const range = formatCheckedRange(check.trafficFactors);
  if (check.kind === "checking") {
    return <p className="text-sm text-muted-foreground">Checking {range}…</p>;
  }
  if (!check.loss) {
    return (
      <p className="text-sm text-muted-foreground">Checked {range}: serves as much as before.</p>
    );
  }

  const sentence = describeHigherLoadLoss(check.loss);
  return <p className="text-sm text-destructive">{sentence}</p>;
}
