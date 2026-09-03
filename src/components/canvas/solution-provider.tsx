"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

import { solve } from "kzkt/simulation/solver";

import { useDesign } from "./design-provider";
import { useInteraction } from "./interaction-provider";
import { components, registryVersion, scenarios } from "./registry";

import type { SolveReply, SolveRequest } from "./solve.worker";
import type { Design } from "kzkt/design/design";
import type { Scenario } from "kzkt/scenario/scenario";
import type { SolveInput, SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";
import type { ReactNode } from "react";

/**
 * The scenario a design names, if it names one the registry still has.
 *
 * Exported for `tests/solution-provider.test.ts` only — `SolutionProvider`
 * below is the one production caller, which is exactly why this lives here
 * now rather than in the registry-loading module: resolving
 * one of the registry's documents against a specific design is this file's
 * question, not the registry-loading module's.
 */
export const scenarioById = (
  scenarios: ReadonlyMap<string, Scenario>,
  scenarioId: string | undefined,
): Scenario | undefined => (scenarioId === undefined ? undefined : scenarios.get(scenarioId));

/**
 * The workload `solve()` should actually use, given whichever scenario (if
 * any) is already resolved.
 *
 * Takes `scenario` rather than a `Design`, so `SolutionProvider` — which
 * needs one resolved for `useScenario()` anyway — is not paying for a
 * second `scenarioById` lookup just to ask this question too. Live, not
 * baked in — the same reference-by-id `ComponentDefinition` and `Rule` already
 * get, resolved fresh every time rather than copied once into the design. A
 * scenario that gets a number corrected reaches every design that ever
 * answered it, the same way fixing a component's `rpsPerReplica` does.
 *
 * Falls back to `storeWorkload` when there is no scenario — invariant 6, a
 * stale reference lowers confidence, never availability. For a
 * scenario-seeded design that fallback is a snapshot of `scenario.workload`
 * taken at pick time, not the generic default, so losing the live link
 * degrades to "the numbers stop updating" rather than "the traffic shape
 * silently resets."
 */
export const workloadForSolve = (
  scenario: Scenario | undefined,
  storeWorkload: WorkloadInput,
): WorkloadInput => scenario?.workload ?? storeWorkload;

/**
 * The current answer, computed once and shared — off the main thread where
 * there is one to use, and held until the next answer arrives.
 *
 * `solve` is pure, which is what makes both halves sound rather than a
 * gamble: same design, same workload, same traffic, same result — so a
 * Worker computes exactly what a memo would have, and the only thing either
 * can get wrong is running more often than it needs to.
 *
 * A context rather than a hook each consumer calls, because purity makes a
 * second call correct but not free. The board and the inspector both need the
 * answer, and dragging the traffic slider changes it on every pointer move —
 * two full graph walks per frame, for two views of one number.
 *
 * Subscribes to the whole design on purpose. Every command can change the
 * numbers, so there is no narrower slice to select; this is the one consumer
 * for which "the document changed" is exactly the question.
 *
 * The Worker changes WHEN the answer is current, not what it is. The first
 * answer is computed inline so `solution` is defined from the first render,
 * and it is the markup the server produced, so hydration matches. Every input
 * after that is posted, the last arrived answer is held meanwhile, a reply to
 * a superseded request is dropped, and while one is in flight the newest input
 * waits its turn — so a fast slider queues at most one solve. Wherever there
 * is no Worker — the server, jsdom — the memo is the whole story, as it was.
 * `docs/scoping/scope-solver-performance.md` has the measurement this rests on.
 */
/**
 * The design is carried alongside the answer, not just consumed to produce it.
 *
 * Anything reading a solution has to reason about the design it came from —
 * `Derivation.contributors` names edge ids, `Finding.subjects` names node and
 * edge ids, and a rule matches on topology and solved state together. Handing
 * both out from one place means those readers cannot pair a fresh design with a
 * stale answer, and it keeps this the only whole-design subscriber in the
 * frame: a second one would be a second entry on `check-code-style.ts`'s
 * `WHOLE_DESIGN_SUBSCRIBERS`, and an exemption list is exactly where a rule
 * quietly stops meaning what it says.
 */
interface Solved {
  /** The whole pinned input, not just the design — see `useSolveInput`. */
  input: SolveInput;
  solution: SolveResult;
  /** The scenario `input.workload` came from, if it came from one — see `useScenario`. */
  scenario: Scenario | undefined;
}

const SolutionContext = createContext<Solved | null>(null);

/** `false` on the server and in jsdom, where the answer is computed inline. */
const isWorkerAvailable = typeof Worker !== "undefined";

const solveInline = (input: SolveInput, scenario: Scenario | undefined): Solved => ({
  input,
  solution: solve(input, { components }),
  scenario,
});

/** A request the provider posted, kept so its reply can be paired with what it asked. */
interface Asked {
  input: SolveInput;
  scenario: Scenario | undefined;
}

/**
 * What is on the wire: the request being answered, and the one waiting behind
 * it. Mutated in place from the effects and the reply handler, which is the
 * const-owned object the immutable-flow rule asks a genuine mutation to sit
 * behind.
 */
interface WorkerLine {
  worker: Worker;
  inFlight: (Asked & { id: number }) | undefined;
  pending: Asked | undefined;
  nextId: number;
}

const post = (line: WorkerLine, asked: Asked): void => {
  const id = line.nextId;
  line.nextId += 1;
  line.inFlight = { id, ...asked };
  line.worker.postMessage({ id, input: asked.input } satisfies SolveRequest);
};

interface SolutionProviderProps {
  children: ReactNode;
}

export function SolutionProvider({ children }: SolutionProviderProps) {
  const design = useDesign((state) => state.design);
  const storeWorkload = useDesign((state) => state.workload);
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  // A scenario's own workload wins over the store's when the design names one.
  // The traffic slider still multiplies whichever is in effect; a scenario
  // pins the SHAPE of the load, not the slider.
  //
  // Resolved once, here, rather than by every reader that wants to know
  // whether a scenario is active — `scenarioById` is a single `Map.get`, but
  // "ask the provider" (`useScenario`, below) is the one path, not one of
  // several a reader has to choose correctly between. Even `commit-log.tsx`,
  // which solves N *historical* designs rather than this one: `scenarioId` is
  // invariant across a document's history (no command touches it), so this
  // design's resolved workload is already correct for every one of them — see
  // the comment there.
  const scenario = scenarioById(scenarios, design.scenarioId);
  const workload = workloadForSolve(scenario, storeWorkload);

  const input = useMemo<SolveInput>(
    () => ({ design, workload, registryVersion, trafficFactor }),
    [design, workload, trafficFactor],
  );

  // Inline wherever there is no Worker — and again if the Worker fails. A
  // worker that cannot load would otherwise hold the board on its first answer
  // for ever with nothing in the console, which is the silent failure this
  // repository has been bitten by before.
  const [isInline, setIsInline] = useState(!isWorkerAvailable);
  const inline = useMemo(
    () => (isInline ? solveInline(input, scenario) : undefined),
    [isInline, input, scenario],
  );

  // The Worker's last answer, seeded inline so the first render has one. The
  // seed is what the effect below skips, since the Worker has nothing to add.
  const [arrived, setArrived] = useState<Solved | undefined>(() =>
    isWorkerAvailable ? solveInline(input, scenario) : undefined,
  );
  const seededInput = useRef(input);
  const line = useRef<WorkerLine | undefined>(undefined);

  useEffect(() => {
    if (isInline) return;

    const worker = new Worker(new URL("./solve.worker.ts", import.meta.url), { type: "module" });
    const current: WorkerLine = { worker, inFlight: undefined, pending: undefined, nextId: 0 };
    line.current = current;

    worker.onmessage = (event: MessageEvent<SolveReply>) => {
      const answered = current.inFlight;
      if (!answered || answered.id !== event.data.id) return;

      current.inFlight = undefined;
      setArrived({
        input: answered.input,
        solution: event.data.result,
        scenario: answered.scenario,
      });

      if (current.pending) {
        post(current, current.pending);
        current.pending = undefined;
      }
    };
    worker.onerror = (event) => {
      console.error("The solve worker failed; solving on the main thread instead.", event);
      setIsInline(true);
    };

    return () => {
      worker.terminate();
      line.current = undefined;
    };
  }, [isInline]);

  useEffect(() => {
    const current = line.current;
    if (!current || input === seededInput.current) return;

    if (current.inFlight) current.pending = { input, scenario };
    else post(current, { input, scenario });
  }, [input, scenario]);

  const solved = inline ?? arrived;
  if (!solved) throw new Error("SolutionProvider has neither an inline nor an arrived answer");

  return <SolutionContext value={solved}>{children}</SolutionContext>;
}

const useSolved = (): Solved => {
  const solved = useContext(SolutionContext);
  if (!solved) throw new Error("useSolution must be called inside <SolutionProvider>");
  return solved;
};

export const useSolution = (): SolveResult => useSolved().solution;

/** The design this answer was computed from — see `Solved` above. */
export const useSolvedDesign = (): Design => useSolved().input.design;

/**
 * The scenario the current design answers, if it answers one.
 *
 * The one path to this fact, rather than each reader calling `scenarioById`
 * on `design.scenarioId` itself — that read is cheap enough that duplicating
 * it costs nothing at runtime, but it is a second place that has to agree
 * with `useSolveInput().workload` about whether a scenario is active, and
 * "two places agreeing" is exactly the shape of bug this session already hit
 * once over `workload` specifically.
 */
export const useScenario = (): Scenario | undefined => useSolved().scenario;

/**
 * Every pinned input, for asking a second question of the same design.
 *
 * A counterfactual has to solve the SAME workload, traffic factor and registry
 * version as the answer it is compared against, or the delta reports the
 * difference between two questions rather than the consequence of one change.
 * Re-deriving those from the stores separately is how that goes wrong quietly.
 */
export const useSolveInput = (): SolveInput => useSolved().input;
