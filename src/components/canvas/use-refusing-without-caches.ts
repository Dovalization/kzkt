"use client";

import { useEffect, useMemo, useState } from "react";

import {
  buildColdCacheDesigns,
  findRefusingWithoutCaches,
} from "kzkt/simulation/rules/empty-caches";

import { components } from "./registry";
import { useSolveWorker } from "./use-solve-worker";

import type { SolveInput } from "kzkt/simulation/output";

const NONE: ReadonlySet<string> = new Set();

/**
 * The nodes that refuse with one cache empty, for the one rule that asks. One solve for each cache,
 * which can take far longer than the live answer, so it has a worker of its own and follows that
 * answer: the figures come first, and the issue comes with this reply.
 *
 * The last reply is held until one lands for the input on screen, so an edit does not take an issue
 * away and give it back. A reply for an older input is dropped.
 */
export function useRefusingWithoutCaches(input: SolveInput, isAsked: boolean): ReadonlySet<string> {
  const hasCache = useMemo(
    () => buildColdCacheDesigns(input.design, components).length > 0,
    [input.design],
  );
  const isNeeded = isAsked && hasCache;
  const { isInline, latest, ask } = useSolveWorker(isNeeded);

  // Inline wherever there is no Worker, and again if the Worker fails.
  const inline = useMemo(
    () => (isInline && isNeeded ? findRefusingWithoutCaches(input, components) : undefined),
    [isInline, isNeeded, input],
  );

  // The first answer is computed here, so the first render has the markup that the server produced.
  const [seed] = useState(() =>
    !isInline && isNeeded
      ? { input, refusing: findRefusingWithoutCaches(input, components) }
      : undefined,
  );

  useEffect(() => {
    if (isNeeded && input !== seed?.input) ask({ kind: "without-caches", input });
  }, [ask, input, isNeeded, seed]);

  const arrived =
    latest?.asked.kind === "without-caches" &&
    latest.asked.input === input &&
    latest.answer.kind === "without-caches"
      ? latest.answer.refusing
      : undefined;

  const [held, setHeld] = useState<ReadonlySet<string>>(seed?.refusing ?? NONE);
  if (arrived && arrived !== held) setHeld(arrived);

  if (!isNeeded) return NONE;

  return inline ?? arrived ?? held;
}
