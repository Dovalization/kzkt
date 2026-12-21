"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import { buildLadderInputKey } from "kzkt/simulation/solver";
import {
  type BreakingPoint,
  buildLadderKey,
  findHeadroomRanges,
  getDesignHeadroomRange,
  type HeadroomRange,
  type LadderInput,
  type LadderReading,
  readLadder,
  type RungSummary,
  TRAFFIC_LADDER,
} from "kzkt/simulation/traffic-sweep";

import { components } from "./registry";
import { useSolveInput } from "./solution-provider";
import { useLadderPool } from "./use-ladder-pool";

export interface Headroom {
  /** Absent while a run goes: a figure of the design before the edit is not shown. Empty means nothing gives way. */
  points: BreakingPoint[] | undefined;
  /** `LadderReading.recoversUpTo`. Absent while a run goes, and where each level recovers. */
  recoversUpTo: number | undefined;
  /** A ladder for the design on screen is not finished yet. */
  isRunning: boolean;
  /** The ladder key of the design on screen, which a blast radius of the same design shares. */
  inputKey: string;
  /** What the finished solves of the run prove for each node. Complete once the run is not running. */
  nodeRanges: ReadonlyMap<string, HeadroomRange>;
  /** The smallest bounds of the nodes. */
  designRange: HeadroomRange;
  /** The solve at the top of the ladder, once the run has reached it. */
  ceilingRung: RungSummary | undefined;
}

interface HeadroomProviderProps {
  children: ReactNode;
}

const HeadroomContext = createContext<Headroom | undefined>(undefined);

const NO_SOLVES: ReadonlyMap<string, RungSummary> = new Map();

const CEILING_KEY = buildLadderKey({
  trafficFactor: TRAFFIC_LADDER[TRAFFIC_LADDER.length - 1] ?? 1,
  from: "calm",
});

interface InlineLadder {
  asked: LadderInput;
  reading: LadderReading;
  known: ReadonlyMap<string, RungSummary>;
}

/**
 * The headroom of the design on screen, which runs on each change of the solver input (ADR-052).
 *
 * `trafficFactor` is deliberately NOT a dependency. The ladder sets its own traffic, so a drag of
 * the slider would solve nine rungs per frame to give the same answer.
 *
 * An edit that no rung figure reads, a move or a name, keeps the ladder input it had, so it asks for
 * no ladder. The last ladder is held, but never shown, while the next one is solved.
 */
export function HeadroomProvider({ children }: HeadroomProviderProps) {
  const { design, workload, registryVersion } = useSolveInput();
  const solvedInput = useMemo<LadderInput>(
    () => ({ design, workload, registryVersion }),
    [design, workload, registryVersion],
  );
  const solvedKey = useMemo(() => buildLadderInputKey(solvedInput, components), [solvedInput]);
  const [held, setHeld] = useState({ key: solvedKey, input: solvedInput });
  if (held.key !== solvedKey) setHeld({ key: solvedKey, input: solvedInput });
  const input = held.key === solvedKey ? held.input : solvedInput;

  const { isInline, latest, finished, ask } = useLadderPool(true);
  const inline = useMemo((): InlineLadder | undefined => {
    if (!isInline) return undefined;

    const known = new Map<string, RungSummary>();
    const reading = readLadder(input, components, (solved, summary) => {
      known.set(buildLadderKey(solved), summary);
    });
    return { asked: input, reading, known };
  }, [isInline, input]);

  useEffect(() => {
    if (!isInline) ask(input);
  }, [isInline, ask, input]);

  const reading = inline?.reading ?? (latest?.asked === input ? latest.reading : undefined);
  const known = inline?.known ?? (finished?.asked === input ? finished.known : NO_SOLVES);

  const value = useMemo((): Headroom => {
    const nodeRanges = findHeadroomRanges(known);
    return {
      points: reading?.points,
      recoversUpTo: reading?.recoversUpTo,
      isRunning: reading === undefined,
      inputKey: held.key,
      nodeRanges,
      designRange: getDesignHeadroomRange(nodeRanges),
      ceilingRung: known.get(CEILING_KEY),
    };
  }, [reading, known, held.key]);

  return <HeadroomContext.Provider value={value}>{children}</HeadroomContext.Provider>;
}

export function useHeadroom(): Headroom {
  const headroom = useContext(HeadroomContext);
  if (!headroom) throw new Error("useHeadroom needs a HeadroomProvider above it");
  return headroom;
}
