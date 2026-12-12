"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";

import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { type Submission } from "kzkt/scenario/submission";
import { buildVerdict, type Verdict } from "kzkt/scenario/verdict";

import { useDesignStore } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components } from "./registry";
import { useScenario, useSolveInput } from "./solution-provider";

import type { ReactNode } from "react";

/**
 * What has been submitted, and whether the findings are showing.
 *
 * Outside `FindingsProvider` and inside `SolutionProvider`, which is the only
 * order that works: submitting freezes the solve input, and the gate reads
 * whether anything has been submitted.
 *
 * `isRevealed` is session state on purpose. Attempts persist for a signed-in
 * visitor — reloading keeps the record and the comparison — but the gate
 * closes again, because reopening a problem is starting work rather than
 * resuming a verdict. `ROADMAP.md` made the same call for the history
 * timeline.
 */
interface AttemptState {
  submissions: Submission[];
  /** Absent until something is submitted; "not submitted" and "scored nothing" differ. */
  verdict: Verdict | undefined;
  isRevealed: boolean;
  submit: () => void;
  hideFindings: () => void;
  /**
   * Put the board back to the problem as authored, and close the gate.
   *
   * Distinct from `hideFindings`, which only re-hides the findings — the design
   * stays exactly as it was. That difference was invisible on a scenario
   * reopened in a later visit: `readAttempt` restores the saved design with no
   * announcement, so a `hard` starter can arrive as four nodes of its eight and
   * read as the problem rather than as your own earlier work.
   *
   * Nothing clears the stored attempt, deliberately. Autosave writes the
   * document on a debounce, so reseeding IS the reset — and a `clearAttempt`
   * beside it would race that write for the same file.
   */
  resetToStarter: () => void;
}

const AttemptContext = createContext<AttemptState | null>(null);

/** No scenario, nothing to submit — every field inert rather than absent. */
const NOT_A_SCENARIO: AttemptState = {
  submissions: [],
  verdict: undefined,
  isRevealed: false,
  submit: () => {},
  hideFindings: () => {},
  resetToStarter: () => {},
};

interface AttemptProviderProps {
  children: ReactNode;
}

export function AttemptProvider({ children }: AttemptProviderProps) {
  const scenario = useScenario();
  const designStore = useDesignStore();
  const input = useSolveInput();
  const usdPerCostUnit = useInteraction((state) => state.usdPerCostUnit);
  const interaction = useInteractionStore();
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [isRevealed, setIsRevealed] = useState(false);

  const scenarioId = scenario?.id;

  const submit = useCallback(() => {
    if (scenarioId === undefined) return;

    /*
     * An attempt is a design, a workload, a traffic factor and a timestamp —
     * never the solve output. `solve()` is pure, so this re-derives to the same
     * figures, and storing them instead would create the one place a saved
     * number and a computed one could drift.
     *
     * `Date.now()` is read HERE rather than anywhere below: `engine`-side code
     * may not touch a clock (invariant 1), which is why `Submission.submittedAtMs`
     * arrives as data.
     */
    const attempt: Submission = {
      design: input.design,
      workload: input.workload,
      trafficFactor: input.trafficFactor ?? 1,
      registryVersion: input.registryVersion,
      submittedAtMs: Date.now(),
    };

    setIsRevealed(true);

    /*
     * Kept for the visit and no longer.
     *
     * A `Submission` holds a design, a workload and a registry version, which is
     * Design data — and invariant 12 leaves it nowhere durable to live. What is
     * lost is comparing against your own past attempts across visits; what is
     * kept is comparing within one, which is what `isRevealed` is already
     * making a claim about.
     *
     * Nothing can fail here, which is why nothing reports. The verdict comes
     * from a pure solve and is already on screen.
     */
    setSubmissions((previous) => [...previous, attempt]);
  }, [scenarioId, input]);

  const hideFindings = useCallback(() => {
    setIsRevealed(false);
  }, []);

  /*
   * `reseed` rather than a `Command`, which is the one place this departs from
   * invariant 8. Replacing a document wholesale is not an edit anybody made and
   * has no inverse worth writing — the store's own word for it is "the recovery
   * of last resort". What that costs is stated where it is chosen: the control
   * confirms first, because this cannot be undone.
   *
   * The scenario's own workload comes back with the design. It is fixed while a
   * scenario is active, so leaving the previous one would restore the problem
   * against traffic the problem did not describe.
   */
  const resetToStarter = useCallback(() => {
    if (!scenario) return;

    designStore.getState().reseed(buildScenarioStarterDesign(scenario), scenario.workload);
    setIsRevealed(false);

    // The restored design is one this user has not seen, and the camera is
    // wherever their own version left it. `reseed` keeps the camera on purpose
    // — it is the recovery path for a document that mostly has not moved — so
    // the framing is asked for here rather than assumed there.
    interaction.getState().requestFraming();
  }, [designStore, interaction, scenario]);

  const value = useMemo<AttemptState>(() => {
    if (!scenario) return NOT_A_SCENARIO;

    return {
      submissions,
      verdict: buildVerdict(submissions, scenario, components, usdPerCostUnit),
      isRevealed,
      submit,
      hideFindings,
      resetToStarter,
    };
  }, [scenario, submissions, isRevealed, submit, hideFindings, resetToStarter, usdPerCostUnit]);

  return <AttemptContext value={value}>{children}</AttemptContext>;
}

export function useAttempts(): AttemptState {
  const state = useContext(AttemptContext);
  if (!state) throw new Error("useAttempts must be called inside <AttemptProvider>");
  return state;
}
