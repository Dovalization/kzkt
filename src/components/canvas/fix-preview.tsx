"use client";

import { cloneElement, useMemo, useRef, useState } from "react";

import { applyCommand } from "kzkt/design/commands";
import { findMessageLoss, findWorstFailure, readLostMessageShares } from "kzkt/design/fix-proof";
import { type FigureMove, listFigureMoves } from "kzkt/simulation/figure-moves";
import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectSplitIssues, compareIssues } from "kzkt/simulation/rules/issues-pipeline";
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
import { plural } from "@/shared/lib/format";
import { findLargeSizes } from "@/simulation/large-sizes";
import { findMovedLimits } from "@/simulation/moved-limits";

import { useDesignStore } from "./design-provider";
import { findShownFocus } from "./find-shown-focus";
import { describeApplied, listSubjectChanges, type SubjectChange } from "./fix-changes";
import { FixLines } from "./fix-lines";
import { findFixMessage, type FixEffects, FixMessageBox, readApplyTone } from "./fix-message";
import { describeNoMove } from "./fix-no-move";
import { listSizedNodeIds, writeFixReason } from "./fix-reason";
import { useIgnoredIssues, useIssues } from "./issues-provider";
import { describeNoFix } from "./no-fix";
import { components, rules } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";
import { runWithUndoToast } from "./undo-toast";
import { type FixWork, useFixResolution } from "./use-fix-resolution";
import { type LoadCheckRequest, useHigherLoadCheck } from "./use-higher-load-check";
import { useShowInInspector } from "./use-show-in-inspector";

import type { FixAsk, FixResolution } from "./solve-protocol";
import type { IgnoreEntry } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ChangeRule } from "kzkt/registry/rule";
import type { Issue, SolveResult } from "kzkt/simulation/output";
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
  issue: Issue;
  rule: ChangeRule;
  /**
   * What opens it. Cloned with an `onClick`, so it has to be a single element
   * that takes one — the issues panel passes a wrench sharing the row's
   * severity slot, where a button reading "Preview fix" would not fit.
   */
  trigger?: ReactElement<{ onClick?: () => void }>;
  /**
   * Where the focus goes after Apply, for a trigger that the fix takes off the screen. Without it,
   * the trigger. After a press on the trigger with the pointer it goes nowhere, and the board has
   * its keys at once.
   */
  findFocusAfterApply?: (() => HTMLElement | null) | undefined;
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
  /** The solve with the fix, at the traffic of the slider. */
  after: SolveResult;
  /** The design now and the design the fix makes, to solve again above the slider. */
  loadCheck: LoadCheckRequest;
}

/**
 * What the toast after "Apply fix" says moved: the headlines that the preview prints as moved,
 * without the cost. Nothing where none does, so the toast never claims a gain the preview does
 * not show.
 */
export const describeFixMoves = (
  preview: Pick<FixEffects, "currentSystem" | "resultingSystem" | "lostMessages">,
): string | undefined => {
  const moved = listFigureMoves(
    preview.currentSystem,
    preview.resultingSystem,
    preview.lostMessages,
  )
    .filter((move) => move.label !== "Cost")
    .map((move) => `${move.label.toLowerCase()} ${move.before} → ${move.after}`);
  return moved.length > 0 ? `${moved.join(", ")}.` : undefined;
};

/** What clicking "Preview fix" found — a resolved preview, or the message a
 *  caught `FixUnreachable` carries. */
type Outcome =
  | { kind: "working" }
  | { kind: "preview"; preview: Preview }
  | { kind: "unreachable"; resolution: Extract<FixResolution, { kind: "unreachable" }> };

/** What a click on the trigger captured: the question for the worker, and the issues now. */
interface PendingFix {
  ruleId: string;
  ask: FixAsk;
  currentIssues: Issue[];
  /** What is switched off, but nothing of the rule that the fix is for. */
  ignoreEntries: readonly IgnoreEntry[];
  /** The trigger was pressed with the keyboard. */
  isFocusShown: boolean;
}

/** The preview of a resolved command: one solve at the slider, and the issues it leaves. */
const buildOutcome = (pending: PendingFix, work: FixWork): Outcome | undefined => {
  if (work.kind === "none") return undefined;
  if (work.kind === "working") return { kind: "working" };
  const { input, solution } = pending.ask;
  if (work.resolution.kind === "unreachable") {
    return { kind: "unreachable", resolution: work.resolution };
  }

  const { command, after } = work.resolution;
  const { design: candidate } = applyCommand(input.design, command);
  const candidateIssues = collectSplitIssues(
    rules,
    buildRuleContext(candidate, after, components, input.workload, input.trafficFactor),
    pending.ignoreEntries,
  ).issues;
  const sizedNodeIds = listSizedNodeIds(command);
  const current = { design: input.design, solution };
  const resulting = { design: candidate, solution: after };
  const lostMessages = readLostMessageShares(current, resulting);
  const moves = listFigureMoves(solution.system, after.system, lostMessages);
  const isErrorsShown = moves.some((move) => move.label === "Errors");
  const worstFailure = findWorstFailure(after);
  const isFailureHidden = !isErrorsShown && after.system.errorRate >= FAILING_ERROR_SHARE;
  const unmovedFailure =
    isFailureHidden && worstFailure
      ? { share: after.system.errorRate, subject: worstFailure }
      : undefined;
  return {
    kind: "preview",
    preview: {
      command,
      changes: listSubjectChanges(command, input.design, components),
      moves,
      after,
      effects: {
        design: input.design,
        currentSystem: solution.system,
        resultingSystem: after.system,
        issues: compareIssues(pending.currentIssues, candidateIssues),
        remainingIssue: candidateIssues.find((each) => each.ruleId === pending.ruleId),
        sizedNodeIds,
        movedLimits: findMovedLimits(solution, after, sizedNodeIds),
        largeSizes: findLargeSizes(input.design, candidate, after, input.workload, components),
        messageLoss: findMessageLoss(current, resulting),
        lostMessages,
        ...(unmovedFailure === undefined ? {} : { unmovedFailure }),
      },
      loadCheck: { current: input, candidate: { ...input, design: candidate } },
    },
  };
};

export function FixPreview({ issue, rule, trigger, findFocusAfterApply }: FixPreviewProps) {
  const isAppliedRef = useRef(false);
  const isFocusShownRef = useRef(false);
  const input = useSolveInput();
  const solution = useSolution();
  const shownIssues = useIssues();
  const ignored = useIgnoredIssues();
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
      ask: { kind: "fix", rule, subjects: issue.subjects, input, solution },
      // The issue that the fix is for stays in the comparison, also where its rule is switched off.
      currentIssues: [...shownIssues, ...ignored.issues.filter((each) => each.ruleId === rule.id)],
      ignoreEntries: [
        ...[...ignored.ruleIds].map((ruleId) => ({ rule: ruleId })),
        ...ignored.designEntries,
      ].filter((entry) => entry.rule !== rule.id),
      isFocusShown: findShownFocus() !== null,
    });
  };

  const apply = () => {
    if (!pending || outcome?.kind !== "preview") return;
    const { command, changes, effects } = outcome.preview;
    const description = describeFixMoves(effects);
    const message = {
      title: describeApplied(changes, input, components),
      ...(description === undefined ? {} : { description }),
    };
    isAppliedRef.current = true;
    isFocusShownRef.current = pending.isFocusShown;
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

  /** `true` is the dialog's own answer, which is the trigger. */
  const findFocusAfterClose = (): HTMLElement | boolean => {
    if (!isAppliedRef.current) return true;
    if (!isFocusShownRef.current) return false;
    return findFocusAfterApply?.() ?? true;
  };

  // Any close — the X, the backdrop, Escape, or "Cancel"/"Close" — discards
  // the outcome rather than leaving a stale one behind for the dialog's next
  // open. Named rather than inlined onto `onOpenChange`: `Dialog` calls it
  // with `open` on every transition, not just on close.
  const discardOutcomeIfClosed = (open: boolean): void => {
    if (open) return;
    isAppliedRef.current = false;
    clearOutcome();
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
  const noMoveNote =
    preview &&
    describeNoMove({ command: preview.command, after: preview.after, onSelect: clearOutcome });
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
            finalFocus={findFocusAfterClose}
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
                    noMoveNote={noMoveNote}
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
const countCleared = ({ issues, remainingIssue }: FixEffects): number =>
  remainingIssue ? 0 : issues.cleared.length;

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
