"use client";

import { createContext, useContext, useMemo } from "react";

import { useStore } from "zustand";

import { solve } from "@/engine/solver";
import { loadComponentRegistry } from "@/lib/registry";

import { useInteraction } from "./interaction-provider";
import { useSceneStore } from "./scene-provider";

import type { SolveResult } from "@/engine/schema";
import type { ReactNode } from "react";

/**
 * The current answer, computed once and shared.
 *
 * `solve` is pure, which is what makes `useMemo` sound here rather than a
 * gamble: same scene, same workload, same traffic, same result — so the only
 * thing memoisation can get wrong is running more often than it needs to.
 *
 * A context rather than a hook each consumer calls, because purity makes a
 * second call correct but not free. The board and the inspector both need the
 * answer, and dragging the traffic slider changes it on every pointer move —
 * two full graph walks per frame, for two views of one number.
 *
 * Subscribes to the whole scene on purpose. Every command can change the
 * numbers, so there is no narrower slice to select; this is the one consumer
 * for which "the document changed" is exactly the question.
 */
const REGISTRY = loadComponentRegistry();

const SolutionContext = createContext<SolveResult | null>(null);

interface SolutionProviderProps {
  children: ReactNode;
}

export function SolutionProvider({ children }: SolutionProviderProps) {
  const store = useSceneStore();
  const scene = useStore(store, (state) => state.scene);
  const workload = useStore(store, (state) => state.workload);
  const trafficFactor = useInteraction((state) => state.trafficFactor);

  const solution = useMemo(
    () =>
      solve({ scene, workload, registryVersion: "dev", trafficFactor }, { components: REGISTRY }),
    [scene, workload, trafficFactor],
  );

  return <SolutionContext value={solution}>{children}</SolutionContext>;
}

export function useSolution(): SolveResult {
  const solution = useContext(SolutionContext);
  if (!solution) throw new Error("useSolution must be called inside <SolutionProvider>");
  return solution;
}
