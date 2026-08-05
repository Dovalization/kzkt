"use client";

import { Eye, Pencil } from "lucide-react";

import { classesForRatio, simpleWorkloadOf } from "@/engine/workload";

import { useDesignStore } from "./design-provider";
import { useScenario, useSolveInput } from "./solution-provider";

/**
 * The read/write split, beside the traffic slider it belongs with.
 *
 * Both of these are the load: one says how much, the other says what kind. The
 * split lived in the inspector, which is selection-driven — so changing the
 * shape of the traffic meant first clearing your selection, while the slider
 * that scales it sat here the whole time.
 *
 * Renders nothing rather than a disabled control in the two cases it cannot
 * answer for: a scenario pins the workload (the inspector says so in words),
 * and a workload with classes a ratio cannot express is the advanced editor's
 * to own. `disabled` on a range input looks like something to try.
 */
export function ReadWriteField() {
  const store = useDesignStore();
  const scenario = useScenario();
  // The RESOLVED workload, so this reads the same claim `solve()` answered.
  const { workload } = useSolveInput();

  const simple = simpleWorkloadOf(workload);
  if (scenario || !simple) return null;

  const writePercent = Math.round(simple.writeShare * 100);

  return (
    <label className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
      <Eye aria-hidden className="size-3.5 shrink-0" />
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={writePercent}
        aria-label="Read / write split"
        onChange={(event) => {
          store.getState().setWorkload({
            ...workload,
            classes: classesForRatio(simple.source, event.target.valueAsNumber / 100),
          });
        }}
        className="h-1 w-24 cursor-pointer appearance-none rounded-full bg-border accent-primary"
      />
      <Pencil aria-hidden className="size-3.5 shrink-0" />
      <span className="w-24 text-right font-mono text-foreground tabular-nums">
        {100 - writePercent}/{writePercent}
      </span>
    </label>
  );
}
