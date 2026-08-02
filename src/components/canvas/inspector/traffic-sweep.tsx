"use client";

import { useMemo, useState } from "react";

import { type BreakingPoint, breakingPoints, TRAFFIC_LADDER } from "@/engine/counterfactual";
import { solve } from "@/engine/solver";
import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";

import { useSolveInput } from "../solution-provider";

import type { NodeStatus } from "@/engine/schema";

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

const STATUS_VERB: Record<NodeStatus, string> = {
  idle: "goes idle",
  healthy: "stays healthy",
  queueing: "starts queueing",
  saturated: "saturates",
  shedding: "starts shedding",
  down: "goes down",
};

const formatFactor = (factor: number): string => `${factor.toString()}×`;

export function TrafficSweep() {
  const input = useSolveInput();
  const [hasAsked, setHasAsked] = useState(false);

  const { scene, workload, registryVersion } = input;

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
          { scene, workload, registryVersion, trafficFactor },
          { components: REGISTRY },
        ),
      })),
    );
  }, [hasAsked, scene, workload, registryVersion]);

  const nameOf = (nodeId: string): string => {
    const node = scene.nodes.find((each) => each.id === nodeId);
    if (node?.label) return node.label;

    return REGISTRY.get(node?.component ?? "")?.name ?? nodeId.slice(0, 8);
  };

  return (
    <section className="flex flex-col gap-2 p-4">
      <h3 className="text-xs tracking-wide text-muted-foreground uppercase">Where it gives way</h3>

      <button
        type="button"
        onClick={() => {
          setHasAsked(true);
        }}
        className="self-start rounded border border-border px-2 py-1 text-xs text-foreground hover:bg-accent/40"
      >
        What breaks first?
      </button>

      {points && (
        <div className="mt-1 flex flex-col gap-1">
          {points.length > 0 ? (
            <>
              {points.map((point) => (
                <BreakingPointRow key={point.nodeId} label={nameOf(point.nodeId)} point={point} />
              ))}
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground/70">
                Turning up user traffic only. A class with an absolute rate — a nightly batch —
                holds still, here and on the slider.
              </p>
            </>
          ) : (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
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
      <span className="min-w-0 truncate text-xs text-foreground">
        {label} <span className="text-muted-foreground">{STATUS_VERB[point.status]}</span>
      </span>
      <span className="shrink-0 font-mono text-xs">
        {/*
          The percentage is the tie-break made visible. Two nodes giving way on
          the same rung is the ordinary case under backpressure, and without
          this the reader cannot tell which one is full and which is merely
          waiting behind it.
        */}
        <span className="text-muted-foreground/70">{Math.round(point.utilisation * 100)}% · </span>
        <span className="text-destructive">{formatFactor(point.atTrafficFactor)}</span>
      </span>
    </div>
  );
}
