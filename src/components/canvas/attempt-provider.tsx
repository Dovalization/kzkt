"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { type Attempt } from "kzkt/scenario/attempt";
import { type Verdict, verdictFor } from "kzkt/scenario/verdict";

import { loadScenarioAttempts, submitScenarioAttempt } from "@/app/scenarios/actions";
import { sceneHref } from "@/app/scenes";
import { toast } from "@/components/ui/toast";
import { stashPendingAttempt, takePendingAttempt } from "@/storage/scenario/pending-attempt";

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
  /** Whether `saveAndSignIn` is the offer to make — see that function. */
  isSignedIn: boolean;
  submit: () => void;
  startFresh: () => void;
  /** Bridges the latest attempt across sign-in — see `pending-attempt.ts`. */
  saveAndSignIn: () => void;
}

const AttemptContext = createContext<AttemptState | null>(null);

/** No scenario, nothing to submit — every field inert rather than absent. */
const NOT_A_SCENARIO: AttemptState = {
  attempts: [],
  verdict: undefined,
  isRevealed: false,
  isSignedIn: true,
  submit: () => {},
  startFresh: () => {},
  saveAndSignIn: () => {},
};

interface AttemptProviderProps {
  children: ReactNode;
  /** See `design-provider.tsx`'s prop of the same name — same default, same reason. */
  isSignedIn?: boolean;
}

export function AttemptProvider({ children, isSignedIn = true }: AttemptProviderProps) {
  const scenario = useScenario();
  const input = useSolveInput();
  const router = useRouter();
  const costRate = useInteraction((state) => state.costRate);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [isRevealed, setIsRevealed] = useState(false);

  const scenarioId = scenario?.id;

  useEffect(() => {
    // Signed out, there is nothing to load — a stateless preview never wrote
    // anything anywhere to begin with (`docs/MILESTONE-9.md`).
    if (scenarioId === undefined || !isSignedIn) return;

    // Async, and this effect runs twice under Strict Mode, so a resolved load
    // can land after the component has moved on. Same guard as `board.tsx` and
    // `design-provider.tsx` use, for the same reason.
    const active = { current: true };

    // Read synchronously, before anything async — Strict Mode's second,
    // back-to-back invocation of this effect finds `sessionStorage` already
    // empty (the first invocation already cleared it) and falls through to
    // the plain load below, so only one of the two ever submits it.
    const pending = takePendingAttempt();

    const run = async () => {
      if (pending && pending.scenarioId === scenarioId) {
        const submitted = await submitScenarioAttempt(scenarioId, pending.attempt);
        if (active.current && submitted.success) {
          setAttempts(submitted.data);
          setIsRevealed(true);
          return;
        }
      }

      const loaded = await loadScenarioAttempts(scenarioId);
      if (active.current && loaded.success) setAttempts(loaded.data);
    };

    void run();

    return () => {
      active.current = false;
    };
  }, [scenarioId, isSignedIn]);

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

    if (!isSignedIn) {
      // Stateless preview: the verdict below computes and shows immediately —
      // interaction is free — but nothing is persisted, since there is no
      // account to scope a row to. Appended locally so comparing against a
      // prior attempt still works within the visit. `saveAndSignIn` below is
      // the explicit, opt-in path to persistence — submitting itself never
      // forces a redirect nobody asked for.
      setAttempts((previous) => [...previous, attempt]);
      return;
    }

    // The verdict above is already on screen — it comes from a pure solve, not
    // from here. What can fail is KEEPING the attempt, so that is what this says.
    void submitScenarioAttempt(scenarioId, attempt).then((result) => {
      if (result.success) {
        setAttempts(result.data);
        return;
      }

      toast.add({
        title: "This attempt was not saved",
        description: `${result.message} The verdict above still stands for this session.`,
        type: "error",
      });
    });
  }, [scenarioId, input, isSignedIn]);

  const startFresh = useCallback(() => {
    setIsRevealed(false);
  }, []);

  /**
   * The offer made once a signed-out visitor has something worth keeping.
   *
   * Bridges only the latest attempt, not the whole local session's history —
   * "save this one" is the claim `isRevealed` is already making about it.
   * Earlier local-only attempts from the same visit are not recoverable after
   * the redirect; that is the accepted cost of never having persisted them.
   */
  const saveAndSignIn = useCallback(() => {
    if (scenarioId === undefined) return;
    const latest = attempts.at(-1);
    if (!latest) return;

    stashPendingAttempt({ scenarioId, attempt: latest });
    const target = new URLSearchParams({ callbackUrl: sceneHref.scenario(scenarioId) });
    router.push(`/sign-in?${target.toString()}`);
  }, [scenarioId, attempts, router]);

  const value = useMemo<AttemptState>(() => {
    if (!scenario) return NOT_A_SCENARIO;

    return {
      attempts,
      verdict: verdictFor(attempts, scenario, components, costRate),
      isRevealed,
      isSignedIn,
      submit,
      startFresh,
      saveAndSignIn,
    };
  }, [scenario, attempts, isRevealed, isSignedIn, submit, startFresh, saveAndSignIn, costRate]);

  return <AttemptContext value={value}>{children}</AttemptContext>;
}

export function useAttempts(): AttemptState {
  const state = useContext(AttemptContext);
  if (!state) throw new Error("useAttempts must be called inside <AttemptProvider>");
  return state;
}
