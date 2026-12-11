"use client";
import { useId, useState } from "react";

import { planCopyRequestClass, planRemoveRequestClass } from "kzkt/design/segment-commands";
import {
  readWriteSegmentsFrom,
  toSimpleWorkload,
  withoutRpsSource,
  withRps,
  withSegmentAdded,
} from "kzkt/simulation/workload";
import { ChevronDown, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { sharePercent } from "@/shared/lib/format";

import { useDesign, useDesignStore } from "../design-provider";
import { nodeLabel } from "../node-label";
import { components } from "../registry";
import { useScenario } from "../solution-provider";
import { useTextBuffer } from "../use-text-buffer";
import { FieldSelect } from "./field-select";
import { FigureSourceMenu } from "./figure-source";
import { ScenarioWorkloadPanel } from "./scenario-workload-panel";
import { SegmentKindTag } from "./segment-kind-tag";

import type { TrafficSegment, WorkloadInput } from "kzkt/simulation/workload";
import type { SimpleWorkload } from "kzkt/simulation/workload";

/**
 * Where a traffic segment comes from.
 *
 * The workload was authorable by nobody until now: `buildDefaultWorkload`
 * declared one segment called "User traffic" and nothing could add a second,
 * so `Edge.carries`, every `BySegment` field and the whole per-segment
 * vector were exercised by exactly one value.
 *
 * It edits through `setWorkload` rather than a `Command`, and that is a
 * decision rather than an omission. The workload is not part of the Design
 * (invariant 4) — it is a pinned input to `solve()` — so it is not undoable,
 * for the same reason the traffic slider is not. What it IS is persisted, which
 * is the guarantee that actually matters here and the one that was missing.
 *
 * `id` is deliberately not editable. It is what `carries` and every
 * `bySegment` key point at, so renaming one would silently unhook an edge's
 * restriction and a per-segment timeout from the segment they were written
 * for. Minted once on add and never shown; `label` is what appears everywhere
 * a human reads.
 */

interface SegmentRowProps {
  trafficSegment: TrafficSegment;
  index: number;
  sourceOptions: readonly { id: string; label: string }[];
  onChange: (index: number, next: TrafficSegment) => void;
  onRemove: (index: number) => void;
}

interface SimpleWorkloadFieldsProps {
  simple: SimpleWorkload;
  sourceOptions: readonly { id: string; label: string }[];
  onSourceChange: (source: string) => void;
  onCustomize: () => void;
}

interface HeadlineRpsFieldProps {
  workload: WorkloadInput;
  onCommit: (next: WorkloadInput) => void;
}

/** Why a rate has the mark, and what removes it. The header says the same on hover. */
export const ASSUMED_RATE_NOTE =
  "The import chose this rate. A manifest states none. Type the rate of your system.";

const RATE_OPTIONS = [
  { value: "share", label: "Share of rps" },
  { value: "fixed", label: "Fixed rate" },
] as const;

const KIND_OPTIONS = [
  { value: "read", label: "Read — a cache can absorb it" },
  { value: "write", label: "Write — every one reaches the store" },
] as const;

/**
 * One past the highest `segment-N` already declared.
 *
 * Ids are minted here and never typed, so this only has to avoid colliding with
 * its own past output. A workload carrying hand-authored ids — a fixture's
 * `read` and `write` — contributes no number and is stepped over rather than
 * renamed, because renaming one is exactly what would unhook a `carries`.
 */
const mintSegmentId = (existing: readonly TrafficSegment[]): string => {
  const numbered = existing
    .map((each) => Number(/^segment-(\d+)$/.exec(each.id)?.[1]))
    .filter((value) => Number.isFinite(value));

  return `segment-${(Math.max(0, ...numbered) + 1).toString()}`;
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
  // Which new class copied its edge settings from which, said under its row until the next add.
  const [copiedFrom, setCopiedFrom] = useState<{ segmentId: string; label: string }>();

  const sourceOptions = nodes.map((node) => ({
    id: node.id,
    label: nodeLabel(node.id, { nodes }, components),
  }));

  // A scenario's workload wins over whatever the store has, the same way it
  // wins for `solve()` — both read `useScenario()`, the one place that
  // question gets asked. Editing it here would change nothing solve() reads,
  // so there is nothing here to edit while it is set.
  const scenario = useScenario();
  if (scenario) {
    return <ScenarioWorkloadPanel scenario={scenario} sourceOptions={sourceOptions} />;
  }

  const commit = (next: WorkloadInput) => {
    store.getState().setWorkload(next);
  };

  const simple = toSimpleWorkload(workload);
  // The full editor whenever the shape can't be a ratio, or the user asked
  // for it — never the reverse: a shape that stops being simple mid-edit (a
  // third segment added) does not snap back on its own.
  const useAdvanced = userWantsAdvanced || !simple;

  const setSimpleSource = (source: string) => {
    if (!simple) return;
    commit({ ...workload, segments: readWriteSegmentsFrom(source, simple.writeShare) });
  };

  const setSegmentAt = (index: number, next: TrafficSegment) => {
    commit({
      ...workload,
      segments: workload.segments.map((each, at) => (at === index ? next : each)),
    });
  };

  const removeSegmentAt = (index: number) => {
    const removed = workload.segments[index];
    commit({ ...workload, segments: workload.segments.filter((_, at) => at !== index) });
    if (!removed) return;

    const removals = planRemoveRequestClass(store.getState().design, removed.id);
    if (removals.length === 0) return;
    const label = `removed ${removed.label} from the edges`;
    store.getState().dispatch({ op: "batch", label, commands: removals }, label);
  };

  const addSegment = () => {
    // Entering at the first node rather than at nothing. A segment whose
    // source names no node injects no traffic at all, which reads as a
    // broken solver rather than an unfinished edit — and there is no
    // "finish configuring this" step anywhere else in this tool either.
    const source = nodes[0]?.id;
    if (!source) return;

    const id = mintSegmentId(workload.segments);
    const label = "New segment";
    commit(withSegmentAdded(workload, { id, label, source }));

    // The new class starts on the paths of the first, with its settings. The workload is outside
    // undo (invariant 4), so the copy is one command of its own: undo takes the copy back and
    // keeps the class.
    const first = workload.segments[0];
    if (!first) return;
    setCopiedFrom({ segmentId: id, label: first.label });
    const copies = planCopyRequestClass(store.getState().design, first.id, id);
    if (copies.length === 0) return;
    const copyLabel = `copied the edge settings of ${first.label} to ${label}`;
    store.getState().dispatch({ op: "batch", label: copyLabel, commands: copies }, copyLabel);
  };

  return (
    <section className="flex flex-col gap-3">
      <HeadlineRpsField workload={workload} onCommit={commit} />

      {useAdvanced ? (
        <>
          {workload.segments.map((trafficSegment, index) => (
            <div key={trafficSegment.id} className="flex flex-col gap-1">
              <SegmentRow
                trafficSegment={trafficSegment}
                index={index}
                sourceOptions={sourceOptions}
                onChange={setSegmentAt}
                onRemove={removeSegmentAt}
              />
              {copiedFrom?.segmentId === trafficSegment.id && (
                <p className="text-sm text-muted-foreground">
                  Its edge settings start as a copy of {copiedFrom.label}.
                </p>
              )}
            </div>
          ))}

          {workload.segments.length === 0 && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              No segments, so nothing enters the graph and every node reads idle. Add one to put
              traffic back on the board.
            </p>
          )}

          <Button variant="outline" size="sm" onClick={addSegment} className="self-start">
            Add a segment
          </Button>

          {/*
              Only when the user asked their way in — a shape that fell out of
              "simple" on its own (a third segment, a fixed rate) has nowhere to
              go back to without losing what made it not-simple.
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
          onCustomize={() => {
            setUserWantsAdvanced(true);
          }}
        />
      )}

      {/*
        The other half of the key, said ONCE rather than per segment.

        A segment's weave is its own, so it belongs on its row. Health is not
        — it is the same three colours on every track on the board — and
        repeating it beside each segment would imply the ramp was somehow per
        segment.

        Only shown when there is traffic to colour. Nothing on an empty board is
        drawing a track, and a key for marks that are not on screen is the kind
        of permanent reassurance the findings panel refuses to print.
      */}
    </section>
  );
}

/**
 * Its own component, not an `<Input>` inline in `WorkloadPanel`, because
 * `useTextBuffer` is a hook: `WorkloadPanel` returns early for a scenario's
 * workload above this field's JSX, and a hook called after a conditional
 * return breaks React's rule that every render call the same hooks in the
 * same order.
 */
function HeadlineRpsField({ workload, onCommit }: HeadlineRpsFieldProps) {
  const fieldId = useId();
  const resolved = typeof workload.rps === "number" ? workload.rps : 0;
  const { text, setText } = useTextBuffer(String(resolved));
  const source = workload.provenance?.rps?.source;

  const handleChange = (raw: string): void => {
    setText(raw);
    const parsed = Number(raw);
    if (raw !== "" && !Number.isNaN(parsed)) onCommit(withRps(workload, parsed));
  };

  const confirm = (): void => {
    onCommit(withoutRpsSource(workload));
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-baseline gap-2 text-sm text-muted-foreground">
        <label htmlFor={fieldId}>Headline rps</label>
        {source && (
          <FigureSourceMenu
            figure="Headline rps"
            source={source}
            offered={["stated"]}
            onChoose={confirm}
          />
        )}
      </span>
      <Input
        id={fieldId}
        type="number"
        className="font-mono"
        min={0}
        step={100}
        value={text}
        onChange={(event) => {
          handleChange(event.target.value);
        }}
      />
      {source === "assumed" && (
        <span className="text-sm text-muted-foreground-subtle">{ASSUMED_RATE_NOTE}</span>
      )}
      <span className="text-sm text-muted-foreground-subtle">
        What the slider multiplies. Share-based segments scale with it; fixed ones do not.
      </span>
    </div>
  );
}

/**
 * The common case: one entry point, one number, and a read/write split that
 * lives in the traffic bar now — beside the slider that scales the same load,
 * rather than behind a selection you have to clear first. What is left here is
 * what the bar has no room for and no reason to hold.
 */
function SimpleWorkloadFields({
  simple,
  sourceOptions,
  onSourceChange,
  onCustomize,
}: SimpleWorkloadFieldsProps) {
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

      <Button variant="outline" size="sm" onClick={onCustomize} className="self-start">
        <ChevronDown aria-hidden data-icon="inline-start" className="-rotate-90" />
        Customize traffic segments
      </Button>
    </>
  );
}

function SegmentRow({ trafficSegment, index, sourceOptions, onChange, onRemove }: SegmentRowProps) {
  const isShare = "share" in trafficSegment.rate;

  // Carrying the number across would read 0.2 as 0.2 rps. A share and a rate
  // are different quantities, so switching restates rather than converts.
  const setRateKind = (value: string) => {
    onChange(index, {
      ...trafficSegment,
      rate: value === "share" ? { share: 0.5 } : { rps: 500 },
    });
  };

  const setKind = (value: string) => {
    onChange(index, { ...trafficSegment, kind: value === "write" ? "write" : "read" });
  };

  const rateAmount = (): number => {
    if ("share" in trafficSegment.rate) return sharePercent(trafficSegment.rate.share);
    return typeof trafficSegment.rate.rps === "number" ? trafficSegment.rate.rps : 0;
  };

  const { text: rateText, setText: setRateText } = useTextBuffer(String(rateAmount()));

  const handleRateAmountChange = (raw: string): void => {
    setRateText(raw);
    const amount = Number(raw);
    if (raw !== "" && !Number.isNaN(amount)) {
      onChange(index, {
        ...trafficSegment,
        rate: isShare ? { share: amount / 100 } : { rps: amount },
      });
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-sm border border-border/60 p-2">
      <div className="flex items-center gap-2">
        {/*
          The legend for the board, and it teaches WEAVE rather than colour now.

          It was a coloured chip per segment, which had become a lie twice
          over. Colour on an edge means how the traffic is FARING — green,
          amber, red — so a fixed segment colour named something the board no
          longer draws. And the chip was per SEGMENT while the colour map
          behind it was keyed by KIND, so two read segments always drew the
          same cyan: the old key implied a granularity the board never had.
          That map is deleted.

          A TAG, not a weave. A swatch used to sample the real dash pattern at
          its real size, which was true while reads and writes drew two
          different weaves; one track carries whatever an edge carries now, so
          every swatch would be identical and say nothing. The R and the W are
          the same tags the edge panel uses.
        */}
        <SegmentKindTag
          isNamed
          kind={trafficSegment.kind ?? "read"}
          className="text-muted-foreground"
        />
        <Input
          type="text"
          aria-label="Segment name"
          value={trafficSegment.label}
          onChange={(event) => {
            onChange(index, { ...trafficSegment, label: event.target.value });
          }}
        />
        <DestructiveDialog
          trigger={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${trafficSegment.label}`}
              className="shrink-0"
            >
              <X aria-hidden />
            </Button>
          }
          title="Remove this segment?"
          subject={{ name: trafficSegment.label || "Unnamed segment" }}
          consequences="Every edge that carries this segment stops carrying it, and the per-segment figures it contributed are dropped. The workload is not part of the design, so undo will not bring it back."
          confirmLabel="Remove segment"
          pendingLabel="Removing…"
          onConfirm={() => {
            onRemove(index);
          }}
        />
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Enters at</span>
        <FieldSelect
          value={trafficSegment.source}
          options={sourceOptions.map((option) => ({ value: option.id, label: option.label }))}
          onValueChange={(source) => {
            onChange(index, { ...trafficSegment, source });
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
            value={rateText}
            onChange={(event) => {
              handleRateAmountChange(event.target.value);
            }}
          />
        </label>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Kind</span>
        <FieldSelect
          value={trafficSegment.kind ?? "read"}
          options={KIND_OPTIONS}
          onValueChange={setKind}
        />
      </label>
    </div>
  );
}
