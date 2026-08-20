"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";

import { type Attempt } from "kzkt/scenario/attempt";
import { type Verdict, verdictFor } from "kzkt/scenario/verdict";

import { useInteraction } from "./interaction-provider";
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
  attempts: Attempt[];
  /** Absent until something is submitted; "not submitted" and "scored nothing" differ. */
  verdict: Verdict | undefined;
  isRevealed: boolean;
  submit: () => void;
  startFresh: () => void;
}

const AttemptContext = createContext<AttemptState | null>(null);

/** No scenario, nothing to submit — every field inert rather than absent. */
const NOT_A_SCENARIO: AttemptState = {
  attempts: [],
  verdict: undefined,
  isRevealed: false,
  submit: () => {},
  startFresh: () => {},
};

interface AttemptProviderProps {
  children: ReactNode;
}

export function AttemptProvider({ children }: AttemptProviderProps) {
  const scenario = useScenario();
  const input = useSolveInput();
  const costRate = useInteraction((state) => state.costRate);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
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
     * may not touch a clock (invariant 1), which is why `Attempt.submittedAt`
     * arrives as data.
     */
    const attempt: Attempt = {
      design: input.design,
      workload: input.workload,
      trafficFactor: input.trafficFactor ?? 1,
      registryVersion: input.registryVersion,
      submittedAt: Date.now(),
    };

    setIsRevealed(true);

    /*
     * Kept for the visit and no longer.
     *
     * An `Attempt` holds a design, a workload and a registry version, which is
     * Design data — and invariant 12 leaves it nowhere durable to live. What is
     * lost is comparing against your own past attempts across visits; what is
     * kept is comparing within one, which is what `isRevealed` is already
     * making a claim about.
     *
     * Nothing can fail here, which is why nothing reports. The verdict comes
     * from a pure solve and is already on screen.
     */
    setAttempts((previous) => [...previous, attempt]);
  }, [scenarioId, input]);

  const startFresh = useCallback(() => {
    setIsRevealed(false);
  }, []);

  const value = useMemo<AttemptState>(() => {
    if (!scenario) return NOT_A_SCENARIO;

    return {
      attempts,
      verdict: verdictFor(attempts, scenario, components, costRate),
      isRevealed,
      submit,
      startFresh,
    };
  }, [scenario, attempts, isRevealed, submit, startFresh, costRate]);

  return <AttemptContext value={value}>{children}</AttemptContext>;
}

export function useAttempts(): AttemptState {
  const state = useContext(AttemptContext);
  if (!state) throw new Error("useAttempts must be called inside <AttemptProvider>");
  return state;
}
