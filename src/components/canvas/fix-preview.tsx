"use client";

import { cloneElement, useMemo, useRef, useState } from "react";

import { applyCommand } from "kzkt/design/commands";
import { getEdgeDisplayName, getNodeDisplayName } from "kzkt/design/display-name";
import { getNode } from "kzkt/design/lookup";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings, compareFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { Check, Wrench } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PanelCardFooter } from "@/components/ui/panel";
import { formatErrorRate, formatLatency, plural } from "@/shared/lib/format";
import { findLargeSizes } from "@/simulation/large-sizes";
import { findMovedLimits } from "@/simulation/moved-limits";

import { useDesignStore } from "./design-provider";
import { useFindings } from "./findings-provider";
import { listSubjectChanges, type SubjectChange } from "./fix-changes";
import {
  type FigureMove,
  formatServedChange,
  listFigureMoves,
  readHeadline,
  SERVED_DECIMAL_COUNT,
} from "./fix-figures";
import { FixLines } from "./fix-lines";
import { findFixMessage, type FixEffects, FixMessageBox, readApplyTone } from "./fix-message";
import { listSizedNodeIds, writeFixReason } from "./fix-reason";
import { describeNoFix } from "./no-fix";
import { components, rules } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";
import { runWithUndoToast } from "./undo-toast";
import { type FixWork, useFixResolution } from "./use-fix-resolution";
import { type LoadCheckRequest, useHigherLoadCheck } from "./use-higher-load-check";
import { useShowInInspector } from "./use-show-in-inspector";

import type { FixAsk, FixResolution } from "./solve-protocol";
import type { Design, EdgePatch } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { ChangeRule } from "kzkt/registry/rule";
import type { Finding, SolveInput } from "kzkt/simulation/output";
import type { ReactElement } from "react";

/**
 * Previews the recomputed result of a rule's fix, then applies it as the real `Command` the fix resolves
 * to.
 *
 * It resolves on click, on a worker, and never touches the store until "Apply". Confirming issues a real
 * `Command`, which enters undo, diff and history like a hand edit.
 *
 * A capacity search that genuinely found nothing comes back as "unreachable", not a bug, and its message
 * shows in place of the numeric preview. Anything else `resolveFix` throws is a rule authoring bug and
 * still crashes loudly, on purpose.
 */

interface FixPreviewProps {
  finding: Finding;
  rule: ChangeRule;
  /**
   * What opens it. Cloned with an `onClick`, so it has to be a single element
   * that takes one — the issues panel passes a wrench sharing the row's
   * severity slot, where a button reading "Preview fix" would not fit.
   */
  trigger?: ReactElement<{ onClick?: () => void }>;
}

interface ApplyButtonProps {
  tone: ReturnType<typeof readApplyTone>;
  onApply: () => void;
}

interface Preview {
  command: Command;
  changes: readonly SubjectChange[];
  moves: readonly FigureMove[];
  effects: FixEffects;
  /** The design now and the design the fix makes, to solve again above the slider. */
  loadCheck: LoadCheckRequest;
}

/**
 * What the toast after "Apply fix" says moved: each headline that changes at the precision the
 * preview prints it, in the preview's order. Where none does, the findings it clears, so the
 * toast never claims a gain the preview does not show.
 */
export const describeFixMoves = (
  preview: Pick<FixEffects, "currentSystem" | "resultingSystem" | "findings">,
): string => {
  const before = readHeadline(preview.currentSystem);
  const after = readHeadline(preview.resultingSystem);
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
      from: before.throughputRps.toFixed(SERVED_DECIMAL_COUNT),
      to: after.throughputRps.toFixed(SERVED_DECIMAL_COUNT),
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
  | { kind: "unreachable"; resolution: Extract<FixResolution, { kind: "unreachable" }> };

/** What a click on the trigger captured: the question for the worker, and the findings now. */
interface PendingFix {
  ruleId: string;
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
/** What a sentence about a fix names its subjects from: the design, and the workload's classes. */
type NamedInput = Pick<SolveInput, "design" | "workload">;

const describeMutation = (
  command: Command,
  input: NamedInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  switch (command.op) {
    case "setReplicas": {
      const target = getNodeDisplayName(command.nodeId, input.design, components);
      return `sets replicas on ${target} to ${command.replicas}`;
    }
    case "setParam": {
      const target = getNodeDisplayName(command.nodeId, input.design, components);
      const field = paramLabel(command.nodeId, command.key, input.design, components);
      return `sets ${field} on ${target} to ${String(command.value)}`;
    }
    case "patchEdge": {
      const target = getEdgeDisplayName(
        command.edgeId,
        input.design,
        components,
        input.workload.requestClasses,
      );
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
  input: NamedInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const clauses =
    command.op === "batch"
      ? command.commands.map((sub) => describeMutation(sub, input, components))
      : [describeMutation(command, input, components)];
  const sentence = clauses.join(", and ");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
};

/** The preview of a resolved command: one solve at the slider, and the findings it leaves. */
const buildOutcome = (pending: PendingFix, work: FixWork): Outcome | undefined => {
  if (work.kind === "none") return undefined;
  if (work.kind === "working") return { kind: "working" };
  const { input, solution } = pending.ask;
  if (work.resolution.kind === "unreachable") {
    return { kind: "unreachable", resolution: work.resolution };
  }

  const { command } = work.resolution;
  const { design: candidate } = applyCommand(input.design, command);
  const after = solve({ ...input, design: candidate }, { components: components });
  const candidateFindings = collectFindings(
    rules,
    buildRuleContext(candidate, after, components, input.workload),
  );
  const sizedNodeIds = listSizedNodeIds(command);
  return {
    kind: "preview",
    preview: {
      command,
      changes: listSubjectChanges(command, input.design, components),
      moves: listFigureMoves(solution.system, after.system),
      effects: {
        design: input.design,
        currentSystem: solution.system,
        resultingSystem: after.system,
        findings: compareFindings(pending.currentFindings, candidateFindings),
        remainingIssue: candidateFindings.find((each) => each.ruleId === pending.ruleId),
        sizedNodeIds,
        movedLimits: findMovedLimits(solution, after, sizedNodeIds),
        largeSizes: findLargeSizes(input.design, candidate, after, input.workload, components),
      },
      loadCheck: { current: input, candidate: { ...input, design: candidate } },
    },
  };
};

export function FixPreview({ finding, rule, trigger }: FixPreviewProps) {
  const input = useSolveInput();
  const solution = useSolution();
  const currentFindings = useFindings();
  const designStore = useDesignStore();
  const showInInspector = useShowInInspector();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<PendingFix | undefined>(undefined);
  const work = useFixResolution(pending?.ask);
  const outcome = useMemo(
    () => (pending ? buildOutcome(pending, work) : undefined),
    [pending, work],
  );
  const loadCheckRequest = outcome?.kind === "preview" ? outcome.preview.loadCheck : undefined;
  const loadCheck = useHigherLoadCheck(loadCheckRequest);

  const run = () => {
    setPending({
      ruleId: rule.id,
      ask: { kind: "fix", rule, subjects: finding.subjects, input, solution },
      currentFindings,
    });
  };

  const apply = () => {
    if (outcome?.kind !== "preview") return;
    const { command, effects } = outcome.preview;
    const message = {
      title: `Applied: ${describeCommand(command, input, components)}.`,
      description: describeFixMoves(effects),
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

  const clearOutcome = (): void => {
    setPending(undefined);
  };

  // Any close — the X, the backdrop, Escape, or "Cancel"/"Close" — discards
  // the outcome rather than leaving a stale one behind for the dialog's next
  // open. Named rather than inlined onto `onOpenChange`: `Dialog` calls it
  // with `open` on every transition, not just on close.
  const discardOutcomeIfClosed = (open: boolean): void => {
    if (!open) clearOutcome();
  };

  const noFix =
    outcome?.kind === "unreachable"
      ? describeNoFix(outcome.resolution, input.design, components, clearOutcome)
      : undefined;
  const showWhatHelps = () => {
    if (!noFix) return;
    showInInspector(noFix.action.subject, noFix.action.field);
    clearOutcome();
  };

  const preview = outcome?.kind === "preview" ? outcome.preview : undefined;
  const message = preview && findFixMessage(preview.effects, loadCheck);
  const clearedCount = preview ? countCleared(preview.effects) : 0;
  const applyTone = readApplyTone(message);
  const reason =
    preview &&
    writeFixReason({
      rule,
      command: preview.command,
      design: preview.effects.design,
      components,
      onSelect: clearOutcome,
    });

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
        {outcome && (
          // The names in it light their nodes and edges on the board, so the board stays sharp.
          <DialogContent
            initialFocus={cancelRef}
            overlayClassName="supports-backdrop-filter:backdrop-blur-none"
            className="gap-0 sm:max-w-105"
          >
            <DialogHeader icon={<Wrench aria-hidden />}>
              <DialogTitle>{rule.title}</DialogTitle>
            </DialogHeader>

            <div className="pt-2.5">
              {outcome.kind === "working" && (
                <p className="leading-6 text-muted-foreground">Working out the fix…</p>
              )}
              {noFix && (
                <>
                  <h3 className="mb-1 leading-5 font-semibold text-foreground">{noFix.title}</h3>
                  <p className="leading-5 text-muted-foreground">{noFix.message}</p>
                </>
              )}
              {preview && (
                <div ref={keepFootInPlace}>
                  <FixLines
                    changes={preview.changes}
                    moves={preview.moves}
                    design={preview.effects.design}
                    onSelect={clearOutcome}
                  />
                  <div aria-live="polite">
                    {message && (
                      <div className="pt-3">
                        <FixMessageBox
                          message={message}
                          effects={preview.effects}
                          onSelect={clearOutcome}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="items-center pt-3">
              {clearedCount > 0 && (
                <p className="mr-auto flex items-center gap-1.5 text-improved">
                  <Check aria-hidden className="size-3.75" />
                  {clearedCount === 1
                    ? "Issue cleared"
                    : `${plural(clearedCount, "issue", "issues")} cleared`}
                </p>
              )}
              <DialogClose ref={cancelRef} render={<Button variant="outline" />}>
                {noFix ? "Close" : "Cancel"}
              </DialogClose>
              {noFix && <Button onClick={showWhatHelps}>{noFix.action.label}</Button>}
              {preview && <ApplyButton tone={applyTone} onApply={apply} />}
            </DialogFooter>

            {reason && (
              <PanelCardFooter className="-mx-4 mt-3.5 -mb-4 rounded-b-lg px-4">
                {reason}
              </PanelCardFooter>
            )}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

/** Nothing where the issue of the window stays, because the others are not what the fix is for. */
const countCleared = ({ findings, remainingIssue }: FixEffects): number =>
  remainingIssue ? 0 : findings.cleared.length;

/**
 * The check above the slider can end while the pointer is on its way to a button. The dialog is
 * centred, so a message that comes then would move the buttons down by half of its height. This
 * lets the dialog grow upwards alone, from the height that it opened with.
 */
const keepFootInPlace = (body: HTMLElement | null): (() => void) | undefined => {
  const popup = body?.closest<HTMLElement>("[data-slot=dialog-content]");
  if (!popup || typeof ResizeObserver === "undefined") return undefined;

  const openingHeight = popup.offsetHeight;
  const observer = new ResizeObserver(() => {
    popup.style.marginTop = `${String((openingHeight - popup.offsetHeight) / 2)}px`;
  });
  observer.observe(popup);
  return () => {
    observer.disconnect();
    popup.style.marginTop = "";
  };
};

/**
 * Applying is never refused — the fix is still the rule's honest answer, and a
 * gate here would be a gate on editing. What changes is that a regression stops
 * being offered in the same words as an improvement, at this traffic or above it.
 *
 * It is as wide as its longer label from the start, so it does not move when the check changes it.
 */
function ApplyButton({ tone, onApply }: ApplyButtonProps) {
  return (
    <Button onClick={onApply} variant={tone === "destructive" ? "destructive" : "default"}>
      <span className="grid *:[grid-area:1/1]">
        <span aria-hidden className="invisible">
          Apply anyway
        </span>
        <span>{tone === "none" ? "Apply fix" : "Apply anyway"}</span>
      </span>
    </Button>
  );
}
