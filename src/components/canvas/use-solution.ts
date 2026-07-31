"use client";

import { useMemo } from "react";

import { useStore } from "zustand";

import { solve } from "@/engine/solve";
import { loadComponentRegistry } from "@/lib/registry";

import { useInteraction } from "./interaction-provider";
import { useSceneStore } from "./scene-provider";

import type { SolveResult } from "@/engine/schema";

/**
 * The current answer, recomputed when its inputs change.
 *
 * `solve` is pure, which is what makes `useMemo` sound here rather than a
 * gamble: same scene, same workload, same traffic, same result — so the only
 * thing memoisation can get wrong is running more often than it needs to.
 *
 * Subscribes to the whole scene on purpose. Every command can change the
 * numbers, so there is no narrower slice to select; this is the one consumer
 * for which "the document changed" is exactly the question.
 */
const REGISTRY = loadComponentRegistry();

export function useSolution(): SolveResult {
  const store = useSceneStore();
  const scene = useStore(store, (state) => state.scene);
  const workload = useStore(store, (state) => state.workload);
  const trafficFactor = useInteraction((state) => state.trafficFactor);

  return useMemo(
    () =>
      solve({ scene, workload, registryVersion: "dev", trafficFactor }, { components: REGISTRY }),
    [scene, workload, trafficFactor],
  );
}
