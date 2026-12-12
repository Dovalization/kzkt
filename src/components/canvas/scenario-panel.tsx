"use client";

import { useState } from "react";

import { gradeDesign } from "kzkt/scenario/objective";
import { Check, ChevronDown, DollarSign, Target, X } from "lucide-react";

import { DifficultyBadge } from "@/components/scenarios/difficulty-badge";
import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";
import { SEVERITY_COLOUR, STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatLatency } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useAttempts } from "./attempt-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { useScenario, useSolution, useSolveInput } from "./solution-provider";
import { useTextBuffer } from "./use-text-buffer";

import type { ObjectiveReading } from "kzkt/scenario/objective";
import type { Objective } from "kzkt/scenario/scenario";
import type { Verdict } from "kzkt/scenario/verdict";

/**
 * The problem you are working on, fixed to the corner of the board.
 *
 * Over the canvas rather than in the frame, which `CLAUDE.md` allows on the
 * terms `LegendPopover` already meets: one element, anchored to a SCREEN corner
 * rather than a world position, so a pan or a zoom cannot re-render it. It
 * redraws on a solve, the same as the traffic bar.
 *
 * It left the bar because it is not a control or a system stat — it is the
 * question the board is an answer to, and it belongs where you are looking.
 *
 * Click to open, click to close. Hover was tried and removed: a panel that
 * expands as the pointer crosses it on the way somewhere else is a panel that
 * moves the board out from under you, and this one sits over the corner you
 * pan toward.
 *
 * The height transition is on `grid-template-rows`, the one way to animate to a
 * height nobody has measured: `max-height` needs a guess, and a guess is either
 * a clipped brief or a lazy start.
 *
 * `max-w-72` rather than `w-72`, so the collapsed chip hugs a short title and a
 * long one stops at the same edge the open panel does. The cap is doing real
 * work: the detail stays in the DOM while collapsed — that is what gives the
 * height something to animate — so an uncapped panel shrink-to-fits to the
 * max-content of the brief paragraph it is not showing, and the chip came out
 * four times the width of its own title.
 */

/** One word each. `errors` and `uptime` match what the bar says. */
const SLO_LABEL: Record<Objective["metric"], string> = {
  latencyP95Ms: "p95",
  latencyP99Ms: "p99",
  availability: "uptime",
  errorRate: "errors",
  costUsdPerMonth: "cost",
};

const formatSloValue = (metric: Objective["metric"], value: number): string => {
  switch (metric) {
    case "latencyP95Ms":
    case "latencyP99Ms":
      return formatLatency(value);
    case "availability":
    case "errorRate":
      return `${value < 10 ? value.toFixed(1) : Math.round(value).toString()}%`;
    case "costUsdPerMonth":
      return `$${Math.round(value).toString()}`;
  }
};

interface ObjectiveRowProps {
  reading: ObjectiveReading;
}

interface CostRateFieldProps {
  usdPerCostUnit: number | undefined;
  onCostRateChange: (value: number | undefined) => void;
}

export function ScenarioPanel() {
  const scenario = useScenario();
  const solution = useSolution();
  const solveInput = useSolveInput();
  const interaction = useInteractionStore();
  const usdPerCostUnit = useInteraction((state) => state.usdPerCostUnit);
  const { verdict, isRevealed, submit, hideFindings, resetToStarter } = useAttempts();
  const [isOpen, setIsOpen] = useState(false);

  if (!scenario) return null;

  const readings = gradeDesign(
    scenario.objectives,
    solveInput.design,
    solveInput.workload,
    solution.system,
    usdPerCostUnit,
  );
  const met = readings.filter((reading) => reading.status === "pass").length;
  const gradable = readings.filter((reading) => reading.status !== "not-modelled").length;
  const isEveryObjectiveMet = met === gradable;
  const hasCostObjective = scenario.objectives.some(
    (objective) => objective.metric === "costUsdPerMonth",
  );

  return (
    <aside className="absolute top-3 left-3 z-10 max-w-72 overflow-hidden rounded-lg bg-card/80 ring-1 ring-foreground/10 backdrop-blur-sm">
      <button
        type="button"
        onClick={() => {
          setIsOpen(!isOpen);
        }}
        aria-expanded={isOpen}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors outline-none hover:bg-accent/40 focus-ring focus-visible:ring-inset"
      >
        <ChevronDown
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            !isOpen && "-rotate-90",
          )}
        />
        <Target aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{scenario.title}</span>
        {gradable > 0 && (
          <span
            className={cn(
              "shrink-0 font-mono text-sm",
              TEXT_TONE[isEveryObjectiveMet ? STATUS_COLOUR.healthy : SEVERITY_COLOUR.error],
            )}
          >
            {met}/{gradable}
          </span>
        )}
      </button>

      {/* Clipped to nothing is still PRESENT — so it has to be hidden from a
          user who cannot see the clipping, and taken out of the tab order
          for one who navigates by keyboard. `aria-hidden` alone did only the
          first, which axe calls `aria-hidden-focus`: content announced as
          hidden that you can still Tab into. `inert` does both and implies
          `aria-hidden`, so it replaces it rather than joining it. */}
      <div
        inert={!isOpen}
        className={cn(
          "grid transition-[grid-template-rows] duration-200 ease-out",
          isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <div className="flex flex-col gap-3 border-t border-border px-3 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm tracking-wide text-muted-foreground uppercase">Brief</span>
              <DifficultyBadge difficulty={scenario.difficulty} />
            </div>

            <p className="text-sm leading-snug text-muted-foreground">{scenario.brief}</p>

            {/* No tick beside a requirement, deliberately. They are prose, and
              nothing here can check them — a mark that looked like a verdict
              would be the tool claiming to grade what it cannot read. The
              objectives below are the half it CAN check. */}
            <ol className="flex list-inside list-decimal flex-col gap-1.5">
              {scenario.requirements.map((requirement) => (
                <li key={requirement} className="text-sm leading-snug text-foreground">
                  {requirement}
                </li>
              ))}
            </ol>

            {readings.length > 0 && (
              <div className="flex flex-col gap-1.5 border-t border-border pt-3">
                <span className="text-sm tracking-wide text-muted-foreground uppercase">
                  Objectives
                </span>

                {/* Only where a `costUsdPerMonth` objective actually needs it — the
                    one assumption the model refuses to make silently. Blank
                    is what makes the row below read `not modelled` rather than
                    a rate nobody chose. */}
                {hasCostObjective && (
                  <CostRateField
                    usdPerCostUnit={usdPerCostUnit}
                    onCostRateChange={(value) => {
                      interaction.getState().setUsdPerCostUnit(value);
                    }}
                  />
                )}

                {readings.map((reading) => (
                  <ObjectiveRow
                    key={`${reading.objective.metric}-${reading.objective.comparison}`}
                    reading={reading}
                  />
                ))}
              </div>
            )}

            {/* The objectives above are LIVE — they grade whatever is on the
                board right now. What submitting adds is a fixed point to
                compare against, and the findings that say why. */}
            <div className="flex flex-col gap-2 border-t border-border pt-3">
              {verdict && <VerdictSnapshot verdict={verdict} />}

              <div className="flex flex-col gap-2">
                {/* Always reachable, which is the whole point. `Hide the
                    findings` only appears once the gate is open, so a scenario
                    reopened in a later visit — where `readAttempt` has quietly
                    restored a saved design — had no way back to the problem as
                    authored without submitting first. */}
                <ResetToStarterDialog title={scenario.title} onResetToStarter={resetToStarter} />

                {isRevealed ? (
                  <Button variant="outline" size="sm" className="flex-1" onClick={hideFindings}>
                    Hide the findings
                  </Button>
                ) : (
                  <Button size="sm" className="flex-1" onClick={submit}>
                    {verdict ? "Submit again" : "Submit"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

/**
 * Putting the board back to the problem as authored.
 *
 * A `DestructiveDialog` rather than a bare button because `reseed` replaces the
 * document and its log wholesale — there is no undo behind this, and the store
 * calls that shape "the recovery of last resort". No `confirmPhrase`: the work
 * at risk is one scenario attempt in one browser, which is a smaller thing than
 * the repository `ForgetRepository` guards, and a phrase to type on every reset
 * would be the nagging ADR-033 rules out.
 */
function ResetToStarterDialog({
  title,
  onResetToStarter,
}: {
  title: string;
  onResetToStarter: () => void;
}) {
  return (
    <DestructiveDialog
      trigger={
        <Button variant="outline" size="sm">
          Reset to the starter
        </Button>
      }
      title="Reset to the starter?"
      subject={{ icon: <Target aria-hidden className="size-7" />, name: title }}
      consequences="This puts the scenario back to the problem as it was authored, at its own traffic. The design on the board is discarded and cannot be recovered."
      confirmLabel="Reset to the starter"
      // Never rendered: `reseed` is a synchronous store write, so `isPending`
      // stays false. Required by the prop type, which was shaped around the
      // async deletes this dialog was built for.
      pendingLabel="Resetting…"
      onConfirm={onResetToStarter}
    />
  );
}

/**
 * Its own component, not an `<input>` inline in `ScenarioPanel`, because
 * `useTextBuffer` is a hook: `ScenarioPanel` returns early for no scenario
 * above this field's JSX, and a hook called after a conditional return
 * breaks React's rule that every render call the same hooks in the same
 * order.
 */
function CostRateField({ usdPerCostUnit, onCostRateChange }: CostRateFieldProps) {
  const { text, setText } = useTextBuffer(String(usdPerCostUnit ?? ""));

  const handleChange = (raw: string): void => {
    setText(raw);
    if (raw === "") {
      onCostRateChange(undefined);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isNaN(parsed)) onCostRateChange(parsed);
  };

  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      <DollarSign aria-hidden className="size-3.5 shrink-0" />
      <span className="flex-1">per cost unit·mo</span>
      <input
        type="number"
        min={0}
        step={1}
        value={text}
        placeholder="rate"
        aria-label="Dollars per cost unit, per month"
        onChange={(event) => {
          handleChange(event.target.value);
        }}
        className="w-14 shrink-0 rounded-sm border border-input bg-transparent px-1.5 py-0.5 text-right font-mono text-foreground transition-colors focus-ring disabled:pointer-events-none disabled:opacity-50"
      />
    </label>
  );
}

/** `value / target`, the card's own idiom, with the mark the Objectives panel earns. */
function ObjectiveRow({ reading }: ObjectiveRowProps) {
  const { objective } = reading;
  const target = `${objective.comparison === "<=" ? "≤" : "≥"} ${formatSloValue(objective.metric, objective.threshold)}`;
  const passed = reading.status === "pass";
  const colour =
    reading.status === "not-modelled"
      ? undefined
      : TEXT_TONE[passed ? STATUS_COLOUR.healthy : SEVERITY_COLOUR.error];

  return (
    <div className="flex items-baseline gap-2 text-sm">
      {reading.status === "not-modelled" ? (
        <span aria-hidden className="w-3.5 shrink-0 text-center text-muted-foreground">
          —
        </span>
      ) : (
        <span aria-hidden className={cn("shrink-0 self-center", colour)}>
          {passed ? <Check className="size-3.5" /> : <X className="size-3.5" />}
        </span>
      )}

      <span className="text-foreground">{SLO_LABEL[objective.metric]}</span>
      <span className="text-muted-foreground">{target}</span>

      <span className={cn("ml-auto font-mono", colour)}>
        {reading.status === "not-modelled"
          ? "not modelled"
          : formatSloValue(objective.metric, reading.value)}
      </span>
    </div>
  );
}

/**
 * What the last attempt scored, and how it moved.
 *
 * Re-solved from the stored design rather than recalled, so these are the
 * figures the user saw and will see again. The delta is the sentence this
 * phase exists to be able to write — "p99 340ms, now 180ms" — and it is absent
 * on a first submission because there is nothing yet to move from.
 */
function VerdictSnapshot({ verdict }: { verdict: Verdict }) {
  const { latest, previous } = verdict;
  const passed = latest.metCount === latest.gradableCount;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm tracking-wide text-muted-foreground uppercase">
          Attempt {latest.submissionNumber}
        </span>
        <span
          className={cn(
            "font-mono text-sm",
            TEXT_TONE[passed ? STATUS_COLOUR.healthy : SEVERITY_COLOUR.error],
          )}
        >
          {latest.metCount}/{latest.gradableCount}
        </span>
      </div>

      {previous && (
        <span className="text-sm text-muted-foreground">
          {previous.metCount === latest.metCount
            ? `Same as attempt ${previous.submissionNumber.toString()}.`
            : `Attempt ${previous.submissionNumber.toString()} met ${previous.metCount.toString()}.`}
        </span>
      )}
    </div>
  );
}
