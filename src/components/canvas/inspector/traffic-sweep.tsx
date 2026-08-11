"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatUtilisation } from "@/shared/lib/format";
import { solve } from "@/simulation/solver";
import { type BreakingPoint, breakingPoints, TRAFFIC_LADDER } from "@/simulation/traffic-sweep";

import { nodeLabel } from "../node-label";
import { useRegistry } from "../registry-provider";
import { useSolveInput } from "../solution-provider";
import { STATUS_VERB } from "./status";

/**
 * The second interrogation: not what breaks if something dies, but what breaks
 * first if nothing does.
 *
 * Lives in the inspector's empty state on purpose. The inspector is
 * selection-driven, so "nothing selected" has always been a dead end — and a
 * question about the whole design is exactly what belongs there. Select a node
 * and you get that node; select nothing and you get the design.
 */

interface BreakingPointRowProps {
  label: string;
  point: BreakingPoint;
}

const formatFactor = (factor: number): string => `${factor.toString()}×`;

export function TrafficSweep() {
  const { components } = useRegistry();
  const input = useSolveInput();
  const [hasAsked, setHasAsked] = useState(false);

  const { design, workload, registryVersion } = input;

  /*
   * `trafficFactor` is deliberately NOT a dependency. The sweep supplies its
   * own ladder, so its answer does not depend on where the slider happens to
   * be — and including it would re-run nine solves on every frame of a slider
   * drag to produce the identical result.
   *
   * Once asked, it stays live: edit the design and the answer moves, which is
   * the point. Add replicas to whatever gives way first and watch the ordering
   * change under you.
   */
  const points = useMemo(() => {
    if (!hasAsked) return undefined;

    return breakingPoints(
      TRAFFIC_LADDER.map((trafficFactor) => ({
        trafficFactor,
        solution: solve(
          { design, workload, registryVersion, trafficFactor },
          { components: components },
        ),
      })),
    );
  }, [hasAsked, design, workload, registryVersion, components]);

  return (
    <section className="flex flex-col gap-2 p-4">
      <h3 className="text-sm tracking-wide text-muted-foreground uppercase">Where it gives way</h3>

      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          setHasAsked(true);
        }}
      >
        What breaks first?
      </Button>

      {points && (
        <div className="mt-1 flex flex-col gap-1">
          {points.length > 0 ? (
            <>
              {points.map((point) => (
                <BreakingPointRow
                  key={point.nodeId}
                  label={nodeLabel(point.nodeId, design, components)}
                  point={point}
                />
              ))}
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground/70">
                Turning up user traffic only. A segment with an absolute rate — a nightly batch —
                holds still, here and on the slider.
              </p>
            </>
          ) : (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {`Nothing gives way up to ${formatFactor(TRAFFIC_LADDER[TRAFFIC_LADDER.length - 1] ?? 0)}.`}{" "}
              Either there is real headroom here, or the traffic is not reaching what you think it
              is.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function BreakingPointRow({ label, point }: BreakingPointRowProps) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="min-w-0 truncate text-sm text-foreground">
        {label} <span className="text-muted-foreground">{STATUS_VERB[point.status]}</span>
      </span>
      <span className="shrink-0 font-mono text-sm">
        {/*
          The percentage is the tie-break made visible. Two nodes giving way on
          the same rung is the ordinary case under backpressure, and without
          this the reader cannot tell which one is full and which is merely
          waiting behind it.
        */}
        <span className="text-muted-foreground/70">{formatUtilisation(point.utilisation)} · </span>
        <span className="text-destructive">{formatFactor(point.atTrafficFactor)}</span>
      </span>
    </div>
  );
}
