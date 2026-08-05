"use client";

import { useState } from "react";

import { Eye, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { classesForRatio, simpleWorkloadOf } from "@/engine/workload";
import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";

import { useDesign, useDesignStore } from "../design-provider";
import { nodeLabel } from "../node-label";
import { useScenario } from "../solution-provider";
import { WeaveSwatch } from "../weave-swatch";
import { FieldSelect } from "./field-select";
import { ScenarioWorkloadPanel } from "./scenario-workload-panel";
import { TrackHealthKey } from "./track-health-key";

import type { TrafficClass, WorkloadSpec } from "@/engine/schema";
import type { SimpleWorkload } from "@/engine/workload";

/**
 * Where a traffic class comes from.
 *
 * The workload was authorable by nobody until now: `createDefaultWorkload`
 * declared one class called "User traffic" and nothing could add a second, so
 * `Edge.carries`, every `ByClass` field and the whole per-class vector were
 * exercised by exactly one value.
 *
 * It edits through `setWorkload` rather than a `Command`, and that is a
 * decision rather than an omission. The workload is not part of the Design
 * (invariant 4) — it is a pinned input to `solve()` — so it is not undoable,
 * for the same reason the traffic slider is not. What it IS is persisted, which
 * is the guarantee that actually matters here and the one that was missing.
 *
 * `id` is deliberately not editable. It is what `carries` and every `byClass`
 * key point at, so renaming one would silently unhook an edge's restriction and
 * a per-class timeout from the class they were written for. Minted once on add
 * and never shown; `label` is what appears everywhere a human reads.
 */

interface ClassRowProps {
  trafficClass: TrafficClass;
  index: number;
  sourceOptions: readonly { id: string; label: string }[];
  onChange: (index: number, next: TrafficClass) => void;
  onRemove: (index: number) => void;
}

interface SimpleWorkloadFieldsProps {
  simple: SimpleWorkload;
  sourceOptions: readonly { id: string; label: string }[];
  onSourceChange: (source: string) => void;
  onWriteShareChange: (writeShare: number) => void;
  onCustomize: () => void;
}

const RATE_OPTIONS = [
  { value: "share", label: "Share of rps" },
  { value: "fixed", label: "Fixed rate" },
] as const;

const KIND_OPTIONS = [
  { value: "read", label: "Read — a cache can absorb it" },
  { value: "write", label: "Write — every one reaches the store" },
] as const;

/**
 * One past the highest `class-N` already declared.
 *
 * Ids are minted here and never typed, so this only has to avoid colliding with
 * its own past output. A workload carrying hand-authored ids — a fixture's
 * `read` and `write` — contributes no number and is stepped over rather than
 * renamed, because renaming one is exactly what would unhook a `carries`.
 */
const mintClassId = (existing: readonly TrafficClass[]): string => {
  const numbered = existing
    .map((each) => Number(/^class-(\d+)$/.exec(each.id)?.[1]))
    .filter((value) => Number.isFinite(value));

  return `class-${(Math.max(0, ...numbered) + 1).toString()}`;
};

export function WorkloadPanel() {
  const store = useDesignStore();
  const workload = useDesign((state) => state.workload);
  // `design.nodes` and not `design`: the node list is a stable reference across a
  // drag, so this panel re-renders when someone adds or renames a node rather
  // than on every frame of a move.
  const nodes = useDesign((state) => state.design.nodes);
  // Only meaningful once the shape stops being simple — see `useAdvanced` below.
  const [userWantsAdvanced, setUserWantsAdvanced] = useState(false);

  const sourceOptions = nodes.map((node) => ({
    id: node.id,
    label: nodeLabel(node.id, { nodes }, REGISTRY),
  }));

  // A scenario's workload wins over whatever the store has, the same way it
  // wins for `solve()` — both read `useScenario()`, the one place that
  // question gets asked. Editing it here would change nothing solve() reads,
  // so there is nothing here to edit while it is set.
  const scenario = useScenario();
  if (scenario) {
    return <ScenarioWorkloadPanel scenario={scenario} sourceOptions={sourceOptions} />;
  }

  const commit = (next: WorkloadSpec) => {
    store.getState().setWorkload(next);
  };

  const simple = simpleWorkloadOf(workload);
  // The full editor whenever the shape can't be a ratio, or the reader asked
  // for it — never the reverse: a shape that stops being simple mid-edit (a
  // third class added) does not snap back on its own.
  const useAdvanced = userWantsAdvanced || !simple;

  const setSimpleSource = (source: string) => {
    if (!simple) return;
    commit({ ...workload, classes: classesForRatio(source, simple.writeShare) });
  };

  const setWriteShare = (writeShare: number) => {
    if (!simple) return;
    commit({ ...workload, classes: classesForRatio(simple.source, writeShare) });
  };

  const setClassAt = (index: number, next: TrafficClass) => {
    commit({
      ...workload,
      classes: workload.classes.map((each, at) => (at === index ? next : each)),
    });
  };

  const removeClassAt = (index: number) => {
    commit({ ...workload, classes: workload.classes.filter((_, at) => at !== index) });
  };

  const addClass = () => {
    // Entering at the first node rather than at nothing. A class whose source
    // names no node injects no traffic at all, which reads as a broken solver
    // rather than an unfinished edit — and there is no "finish configuring
    // this" step anywhere else in this tool either.
    const source = nodes[0]?.id;
    if (!source) return;

    commit({
      ...workload,
      classes: [
        ...workload.classes,
        {
          id: mintClassId(workload.classes),
          label: "New class",
          source,
          rate: { share: 0.5 },
        },
      ],
    });
  };

  return (
    <>
      <Separator />
      <section className="flex flex-col gap-3 p-4">
        <h3 className="text-sm tracking-wide text-muted-foreground uppercase">Traffic</h3>

        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">Headline rps</span>
          <Input
            type="number"
            className="font-mono"
            min={0}
            step={100}
            value={typeof workload.rps === "number" ? workload.rps : 0}
            onChange={(event) => {
              commit({ ...workload, rps: Number(event.target.value) });
            }}
          />
          <span className="text-sm text-muted-foreground/70">
            What the slider multiplies. Share-based classes scale with it; fixed ones do not.
          </span>
        </label>

        {useAdvanced ? (
          <>
            {workload.classes.map((trafficClass, index) => (
              <ClassRow
                key={trafficClass.id}
                trafficClass={trafficClass}
                index={index}
                sourceOptions={sourceOptions}
                onChange={setClassAt}
                onRemove={removeClassAt}
              />
            ))}

            {workload.classes.length === 0 && (
              <p className="text-sm leading-relaxed text-muted-foreground/70">
                No classes, so nothing enters the graph and every node reads idle. Add one to put
                traffic back on the board.
              </p>
            )}

            <Button variant="outline" size="sm" onClick={addClass} className="self-start">
              Add a class
            </Button>

            {/*
              Only when the reader asked their way in — a shape that fell out of
              "simple" on its own (a third class, a fixed rate) has nowhere to go
              back to without losing what made it not-simple.
            */}
            {simple && userWantsAdvanced && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setUserWantsAdvanced(false);
                }}
                className="self-start"
              >
                Back to read/write split
              </Button>
            )}
          </>
        ) : (
          <SimpleWorkloadFields
            simple={simple}
            sourceOptions={sourceOptions}
            onSourceChange={setSimpleSource}
            onWriteShareChange={setWriteShare}
            onCustomize={() => {
              setUserWantsAdvanced(true);
            }}
          />
        )}

        {/*
        The other half of the key, said ONCE rather than per class.

        A class's weave is its own, so it belongs on its row. Health is not — it
        is the same three colours on every track on the board — and repeating it
        beside each class would imply the ramp was somehow per class.

        Only shown when there is traffic to colour. Nothing on an empty board is
        drawing a track, and a key for marks that are not on screen is the kind
        of permanent reassurance the findings panel refuses to print.
      */}
        {workload.classes.length > 0 && <TrackHealthKey />}
      </section>
    </>
  );
}

/**
 * The common case: one entry point, one number, one slider between reads and
 * writes. What most designs actually needed from the full class editor below —
 * a third class or a second source is now the exception that opens it, rather
 * than the tax every workload paid to reach a split at all.
 */
function SimpleWorkloadFields({
  simple,
  sourceOptions,
  onSourceChange,
  onWriteShareChange,
  onCustomize,
}: SimpleWorkloadFieldsProps) {
  const writePercent = Math.round(simple.writeShare * 100);

  return (
    <>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Enters at</span>
        <FieldSelect
          value={simple.source}
          options={sourceOptions.map((option) => ({ value: option.id, label: option.label }))}
          onValueChange={onSourceChange}
        />
      </label>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-muted-foreground">Read / write split</span>
        <div className="flex items-center gap-2">
          <Eye aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={writePercent}
            onChange={(event) => {
              onWriteShareChange(event.target.valueAsNumber / 100);
            }}
            className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary"
          />
          <Pencil aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </div>
        <span className="font-mono text-sm text-muted-foreground/70 tabular-nums">
          {100 - writePercent}% reads · {writePercent}% writes
        </span>
      </div>

      <Button variant="outline" size="sm" onClick={onCustomize} className="self-start">
        Customize traffic classes
      </Button>
    </>
  );
}

function ClassRow({ trafficClass, index, sourceOptions, onChange, onRemove }: ClassRowProps) {
  const isShare = "share" in trafficClass.rate;

  // Carrying the number across would read 0.2 as 0.2 rps. A share and a rate
  // are different quantities, so switching restates rather than converts.
  const setRateKind = (value: string) => {
    onChange(index, {
      ...trafficClass,
      rate: value === "share" ? { share: 0.5 } : { rps: 500 },
    });
  };

  const setRateAmount = (raw: string) => {
    const amount = Number(raw);
    onChange(index, { ...trafficClass, rate: isShare ? { share: amount / 100 } : { rps: amount } });
  };

  const setKind = (value: string) => {
    onChange(index, { ...trafficClass, kind: value === "write" ? "write" : "read" });
  };

  const rateAmount = (): number => {
    if ("share" in trafficClass.rate) return Math.round(trafficClass.rate.share * 100);
    return typeof trafficClass.rate.rps === "number" ? trafficClass.rate.rps : 0;
  };

  return (
    <div className="flex flex-col gap-2 rounded border border-border/60 p-2">
      <div className="flex items-center gap-2">
        {/*
          The legend for the board, and it teaches WEAVE rather than colour now.

          It was a coloured chip per class, which had become a lie twice over.
          Colour on an edge means how the traffic is FARING — green, amber, red —
          so a fixed class colour named something the board no longer draws. And
          the chip was per CLASS while the colour map behind it was keyed by
          KIND, so two read classes always drew the same cyan: the old key
          implied a granularity the board never had. That map is deleted.

          A sample of the actual weave says the true thing, at the true size.
          `READ_DASH` and `WRITE_DASH` are screen-space units, so this renders
          them 1:1 — what is in the swatch is what is on the curve.
        */}
        <WeaveSwatch kind={trafficClass.kind ?? "read"} />
        <Input
          type="text"
          aria-label="Class name"
          value={trafficClass.label}
          onChange={(event) => {
            onChange(index, { ...trafficClass, label: event.target.value });
          }}
        />
        <Button
          variant="outline"
          size="icon"
          aria-label={`Remove ${trafficClass.label}`}
          onClick={() => {
            onRemove(index);
          }}
          className="shrink-0"
        >
          ×
        </Button>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Enters at</span>
        <FieldSelect
          value={trafficClass.source}
          options={sourceOptions.map((option) => ({ value: option.id, label: option.label }))}
          onValueChange={(source) => {
            onChange(index, { ...trafficClass, source });
          }}
        />
      </label>

      <div className="flex gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm text-muted-foreground">Rate</span>
          <FieldSelect
            value={isShare ? "share" : "fixed"}
            options={RATE_OPTIONS}
            onValueChange={setRateKind}
          />
        </label>

        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm text-muted-foreground">{isShare ? "Percent" : "Rps"}</span>
          <Input
            type="number"
            className="font-mono"
            min={0}
            step={isShare ? 5 : 100}
            value={rateAmount()}
            onChange={(event) => {
              setRateAmount(event.target.value);
            }}
          />
        </label>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Kind</span>
        <FieldSelect
          value={trafficClass.kind ?? "read"}
          options={KIND_OPTIONS}
          onValueChange={setKind}
        />
      </label>
    </div>
  );
}
