"use client";

import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  ChartNoAxesColumn,
  Hourglass,
  Minus,
  Plus,
  PowerOff,
  TrendingDown,
  TriangleAlert,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress, ProgressIndicator, ProgressTrack } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import {
  ERROR_FLOOR,
  formatErrorRate,
  formatLatency,
  formatRps,
  shedFractionOf,
} from "@/engine/format";
import { placedNodes } from "@/engine/layout";
import { CONTROL_RADIUS, controlCentre } from "@/engine/node-geometry";
import { createProjector } from "@/engine/projection";
import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";
import { cn } from "@/lib/utils";

import { useInteraction } from "./interaction-provider";
import { useScene, useSceneStore } from "./scene-provider";
import { useSolution } from "./solution-provider";

import type { ComponentDef, NodeInstance, NodeState, NodeStatus } from "@/engine/schema";
import type { LucideIcon } from "lucide-react";

/**
 * One button per node, and everything the strip gave up behind it.
 *
 * The face is 192 × 48 and carries a name, a count and a gauge — no figures at
 * all. This is where they went, and the trade is deliberate: the board answers
 * "what shape is this system and where does it hurt", and this answers "by how
 * much". Half the board area, and more detail than the old card ever held.
 *
 * ── Why the button is also the status mark ───────────────────
 *
 * They were two things — a Pixi-drawn glyph and a hover — and collapsing them
 * into one element is what made the row fit. It also fixed the part that was
 * only ever a workaround: a status glyph drawn into the canvas had to go through
 * Pixi's SVG parser, which is why `zap` is unusable here at all. As a
 * `lucide-react` component it just renders, and being a real `<button>` gives it
 * a focus ring, a label a screen reader can read, and a keyboard path.
 *
 * ── Why HTML over the canvas rather than more canvas ─────────
 *
 * Because a popover is a solved problem and re-solving it in Pixi means writing
 * text layout, flip-when-it-would-clip and focus management from scratch. The
 * seam is narrow: this overlay is `pointer-events: none` except on the buttons
 * themselves, so the canvas underneath keeps every drag, every marquee and every
 * connection gesture, and world-space hit testing stays the only picking model.
 */

/**
 * Four glyphs chosen to differ in SILHOUETTE, not in hue — because the point of
 * having them is that hue was not enough. An hourglass, a falling line, a warning
 * triangle and a killed switch read apart at 16px; amber and orange do not.
 *
 * `idle` and `healthy` fall through to a neutral mark. Badging the default would
 * put a warning on every node in a working design, which is the same as marking
 * none of them — but the BUTTON still has to be there, because it is how you open
 * the numbers, so the neutral case gets a chart glyph rather than nothing.
 */
const STATUS_GLYPH: Partial<Record<NodeStatus, LucideIcon>> = {
  queueing: Hourglass,
  shedding: TrendingDown,
  saturated: TriangleAlert,
  down: PowerOff,
};

/** What the status means in words, since the face only carries a shape. */
const STATUS_WORD: Record<NodeStatus, string> = {
  idle: "no traffic reaches this",
  healthy: "healthy",
  queueing: "queueing — work is waiting",
  shedding: "shedding — dropping requests",
  saturated: "saturated — past capacity",
  down: "down",
};

const STATUS_TONE: Partial<Record<NodeStatus, string>> = {
  queueing: "text-foreground",
  shedding: "text-foreground",
  saturated: "text-destructive",
  down: "text-destructive",
};

interface NodePanelProps {
  node: NodeInstance;
  component: ComponentDef;
  state: NodeState | undefined;
  onStep: (delta: -1 | 1) => void;
}

/** The board's own size, which the projector needs and React has to observe. */
const useHostSize = (ref: RefObject<HTMLElement | null>) => {
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const host = ref.current;
    if (!host) return;

    const observer = new ResizeObserver(() => {
      setSize({ width: host.clientWidth, height: host.clientHeight });
    });
    observer.observe(host);
    setSize({ width: host.clientWidth, height: host.clientHeight });

    return () => {
      observer.disconnect();
    };
  }, [ref]);

  return size;
};

export function NodeControls() {
  const overlay = useRef<HTMLDivElement>(null);
  const size = useHostSize(overlay);
  const sceneStore = useSceneStore();
  // The two slices `placedNodes` reads, not the whole scene: an edge change must
  // not re-render every button on the board.
  const nodes = useScene((each) => each.scene.nodes);
  const layout = useScene((each) => each.scene.layout);
  const solution = useSolution();
  const camera = useInteraction((each) => each.camera);

  /**
   * Screen positions, recomputed from the camera rather than captured once, so a
   * button stays on its node while you pan or zoom under it. `placedNodes`
   * resolves the layout sidecar exactly as the renderer does — including the
   * fallback for a node with no recorded position — so a button cannot end up
   * somewhere its node is not.
   */
  const buttons = useMemo(() => {
    if (size.width === 0) return [];

    const projector = createProjector(camera, size);

    return placedNodes({ nodes, layout }).flatMap(({ node, position }) => {
      const component = REGISTRY.get(node.component);
      if (!component) return [];

      const centre = projector.project(controlCentre(position));
      const radius = Math.max(7, CONTROL_RADIUS * projector.scaleAt(position));

      return [{ node, component, centre, radius, state: solution.nodes[node.id] }];
    });
  }, [nodes, layout, camera, size, solution]);

  const step = useCallback(
    (node: NodeInstance, delta: -1 | 1) => {
      const replicas = Math.max(0, node.replicas + delta);
      if (replicas === node.replicas) return;

      sceneStore
        .getState()
        .dispatch(
          { op: "setReplicas", nodeId: node.id, replicas },
          `scaled to ${String(replicas)}`,
        );
    },
    [sceneStore],
  );

  return (
    <div ref={overlay} className="pointer-events-none absolute inset-0 overflow-hidden">
      {buttons.map(({ node, component, centre, radius, state }) => {
        const Glyph = (state && STATUS_GLYPH[state.status]) ?? ChartNoAxesColumn;
        const isLoud = state ? Boolean(STATUS_TONE[state.status]) : false;

        return (
          <Popover key={node.id}>
            <PopoverTrigger
              // Only the buttons take pointer events. Everything else on this
              // overlay is transparent to them, so the canvas keeps dragging,
              // marquee and connect exactly as it had them.
              className={cn(
                "pointer-events-auto absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center",
                "rounded-md text-muted-foreground/70 transition-colors",
                "hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                isLoud && "text-destructive",
              )}
              style={{
                left: centre.x,
                top: centre.y,
                width: radius * 2,
                height: radius * 2,
              }}
              aria-label={`${component.name} — ${state ? STATUS_WORD[state.status] : "not solved yet"}`}
            >
              <Glyph style={{ width: radius * 1.2, height: radius * 1.2 }} />
            </PopoverTrigger>

            <PopoverContent side="right" align="start" sideOffset={10} className="w-60">
              <NodeStats
                node={node}
                component={component}
                state={state}
                onStep={(delta) => {
                  step(node, delta);
                }}
              />
            </PopoverContent>
          </Popover>
        );
      })}
    </div>
  );
}

function Stat({ label, value, isLoud }: { label: string; value: string; isLoud?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span
        className={cn(
          "font-mono text-sm tabular-nums",
          isLoud ? "text-destructive" : "text-foreground",
        )}
      >
        {value}
      </span>
    </div>
  );
}

function NodeStats({ node, component, state, onStep }: NodePanelProps) {
  const shed = state ? shedFractionOf(state) : 0;
  const hasCeiling = (component.capacity.rpsPerReplica ?? 0) > 0;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{component.name}</span>
        <Badge variant="outline" className="font-mono">
          {component.archetype}
        </Badge>
      </div>

      <p className={cn("text-sm", (state && STATUS_TONE[state.status]) ?? "text-muted-foreground")}>
        {state ? STATUS_WORD[state.status] : "not solved yet"}
      </p>

      <Separator />

      {/* The count and its controls. They used to be plates drawn on the face,
          and a strip has no room for them — but a popover under the pointer is
          not the sidebar round trip `node-geometry` warned against, and these
          are real buttons a keyboard can reach. */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">replicas</span>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-xs"
            aria-label="Remove a replica"
            onClick={() => {
              onStep(-1);
            }}
          >
            <Minus />
          </Button>
          <span className="w-8 text-center font-mono text-sm tabular-nums">{node.replicas}</span>
          <Button
            variant="outline"
            size="icon-xs"
            aria-label="Add a replica"
            onClick={() => {
              onStep(1);
            }}
          >
            <Plus />
          </Button>
        </div>
      </div>

      {state && (
        <>
          <Separator />

          {/* The gauge again, at a size that can carry its own figure — which the
              6-unit strip along the face's foot cannot. Suppressed for a node
              with no throughput ceiling: a client cannot saturate, so a meter on
              one is not a reading of zero, it is a false claim of idleness. */}
          {hasCeiling && (
            <div className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground">utilisation</span>
                <span className="font-mono text-sm tabular-nums">
                  {`${Math.round(state.utilisation * 100).toString()}%`}
                </span>
              </div>
              <Progress value={Math.min(100, state.utilisation * 100)}>
                <ProgressTrack>
                  <ProgressIndicator />
                </ProgressTrack>
              </Progress>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <Stat label="p99" value={formatLatency(state.latencyMs)} />
            <Stat
              label="errors"
              value={formatErrorRate(state.errorRate)}
              isLoud={state.errorRate >= ERROR_FLOOR}
            />
            <Stat label="shed" value={formatErrorRate(shed)} isLoud={shed >= ERROR_FLOOR} />
            <Stat label="offered" value={`${formatRps(state.offeredRps)} rps`} />
            <Stat label="served" value={`${formatRps(state.servedRps)} rps`} />
            <Stat label="queued" value={formatRps(state.queueDepth)} />
          </div>
        </>
      )}
    </div>
  );
}
