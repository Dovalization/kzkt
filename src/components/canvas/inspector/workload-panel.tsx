"use client";
import { useId, useState } from "react";

import {
  readWriteRequestClassesFrom,
  toSimpleWorkload,
  withoutRpsSource,
  withRequestClassAdded,
  withRps,
} from "kzkt/simulation/workload";
import { ChevronDown, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";
import { InfoHint } from "@/components/ui/info-hint";
import { Input } from "@/components/ui/input";
import { sharePercent } from "@/shared/lib/format";
import { splitFirstSentence } from "@/shared/lib/sentences";

import { useDesign, useDesignStore } from "../design-provider";
import { nodeLabel } from "../node-label";
import { components } from "../registry";
import { useScenario } from "../solution-provider";
import { useTextBuffer } from "../use-text-buffer";
import { buildRequestClassId } from "./build-request-class-id";
import { FieldSelect } from "./field-select";
import { FigureSourceMenu } from "./figure-source";
import { RequestClassKindTag } from "./request-class-kind-tag";
import { ScenarioWorkloadPanel } from "./scenario-workload-panel";

import type { RequestClass, WorkloadInput } from "kzkt/simulation/workload";
import type { SimpleWorkload } from "kzkt/simulation/workload";

/**
 * Where a request class comes from.
 *
 * The workload was authorable by nobody until now: `buildDefaultWorkload`
 * declared one request class called "User traffic" and nothing could add a second,
 * so `Edge.carries`, every `ByRequestClass` field and the whole per request class
 * vector were exercised by exactly one value.
 *
 * It edits through `setWorkload` rather than a `Command`, and that is a
 * decision rather than an omission. The workload is not part of the Design
 * (invariant 4) — it is a pinned input to `solve()` — so it is not undoable,
 * for the same reason the traffic slider is not. What it IS is persisted, which
 * is the guarantee that actually matters here and the one that was missing.
 *
 * `id` is deliberately not editable. It is what `carries` and every
 * `byRequestClass` key point at, so renaming one would silently unhook an edge's
 * restriction and a per request class timeout from the request class they were written
 * for. Minted once on add and never shown; `label` is what appears everywhere
 * a human reads.
 */

interface RequestClassRowProps {
  requestClass: RequestClass;
  index: number;
  sourceOptions: readonly { id: string; label: string }[];
  onChange: (index: number, next: RequestClass) => void;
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
const SLIDER_NOTE =
  "The slider and the request classes are one control. The slider multiplies this rate, so share-based classes scale with it and fixed-rate classes do not.";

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

export function WorkloadPanel() {
  const store = useDesignStore();
  const workload = useDesign((state) => state.workload);
  // `design.nodes` and not `design`: the node list is a stable reference across a
  // drag, so this panel re-renders when someone adds or renames a node rather
  // than on every frame of a move.
  const nodes = useDesign((state) => state.design.nodes);
  // Only meaningful once the shape stops being simple — see `useAdvanced` below.
  const [userWantsAdvanced, setUserWantsAdvanced] = useState(false);
  // The class just added, and the one it copied its edge settings from, said under its row until the next add.
  const [added, setAdded] = useState<{
    requestClassId: string;
    copiedFromLabel: string | undefined;
  }>();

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
  // third request class added) does not snap back on its own.
  const useAdvanced = userWantsAdvanced || !simple;

  const setSimpleSource = (source: string) => {
    if (!simple) return;
    commit({ ...workload, requestClasses: readWriteRequestClassesFrom(source, simple.writeShare) });
  };

  const setRequestClassAt = (index: number, next: RequestClass) => {
    commit({
      ...workload,
      requestClasses: workload.requestClasses.map((each, at) => (at === index ? next : each)),
    });
  };

  const removeRequestClassAt = (index: number) => {
    commit({
      ...workload,
      requestClasses: workload.requestClasses.filter((_, at) => at !== index),
    });
  };

  const addRequestClass = () => {
    // Entering at the first node rather than at nothing. A request class whose
    // `entryNodeId` names no node injects no traffic at all, which reads as a
    // broken solver rather than an unfinished edit — and there is no
    // "finish configuring this" step anywhere else in this tool either.
    const source = nodes[0]?.id;
    if (!source) return;

    const id = buildRequestClassId(workload.requestClasses);
    commit(
      withRequestClassAdded(workload, { id, label: "New request class", entryNodeId: source }),
    );

    setAdded({ requestClassId: id, copiedFromLabel: workload.requestClasses[0]?.label });
  };

  return (
    <section className="flex flex-col gap-3">
      <HeadlineRpsField workload={workload} onCommit={commit} />

      {useAdvanced ? (
        <>
          {workload.requestClasses.map((requestClass, index) => (
            <div key={requestClass.id} className="flex flex-col gap-1">
              <RequestClassRow
                requestClass={requestClass}
                index={index}
                sourceOptions={sourceOptions}
                onChange={setRequestClassAt}
                onRemove={removeRequestClassAt}
              />
              {added?.requestClassId === requestClass.id && (
                <p className="text-sm text-muted-foreground">
                  <span>Its kind starts as Read, so a cache can absorb it.</span>
                  {added.copiedFromLabel !== undefined && (
                    <span> Its edge settings start as a copy of {added.copiedFromLabel}.</span>
                  )}
                </p>
              )}
            </div>
          ))}

          {workload.requestClasses.length === 0 && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              No request classes, so nothing enters the graph and every node reads idle. Add one to
              put traffic back on the board.
            </p>
          )}

          <Button variant="outline" size="sm" onClick={addRequestClass} className="self-start">
            Add a request class
          </Button>

          {/*
              Only when the user asked their way in — a shape that fell out of
              "simple" on its own (a third request class, a fixed rate) has nowhere to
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
        The other half of the key, said ONCE rather than per request class.

        A request class's weave is its own, so it belongs on its row. Health is not
        — it is the same three colours on every track on the board — and
        repeating it beside each request class would imply the ramp was somehow per
        request class.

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
  const { text, setText, resetText } = useTextBuffer(String(resolved));
  const source = workload.provenance?.rps?.source;
  const sliderNoteFirstSentence = splitFirstSentence(SLIDER_NOTE).first;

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
        <InfoHint subject="Headline rps" text={SLIDER_NOTE} />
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
        onBlur={resetText}
      />
      {source === "assumed" && (
        <span className="text-sm text-muted-foreground-subtle">{ASSUMED_RATE_NOTE}</span>
      )}
      <span className="text-sm text-muted-foreground-subtle">{sliderNoteFirstSentence}</span>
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
        Customize request classes
      </Button>
    </>
  );
}

function RequestClassRow({
  requestClass,
  index,
  sourceOptions,
  onChange,
  onRemove,
}: RequestClassRowProps) {
  const isShare = "share" in requestClass.traffic;

  // Carrying the number across would read 0.2 as 0.2 rps. A share and a rate
  // are different quantities, so switching restates rather than converts.
  const setRateKind = (value: string) => {
    onChange(index, {
      ...requestClass,
      traffic: value === "share" ? { share: 0.5 } : { rps: 500 },
    });
  };

  const setKind = (value: string) => {
    onChange(index, { ...requestClass, kind: value === "write" ? "write" : "read" });
  };

  const rateAmount = (): number => {
    if ("share" in requestClass.traffic) return sharePercent(requestClass.traffic.share);
    return typeof requestClass.traffic.rps === "number" ? requestClass.traffic.rps : 0;
  };

  const {
    text: rateText,
    setText: setRateText,
    resetText: resetRateText,
  } = useTextBuffer(String(rateAmount()));

  const handleRateAmountChange = (raw: string): void => {
    setRateText(raw);
    const amount = Number(raw);
    if (raw !== "" && !Number.isNaN(amount)) {
      onChange(index, {
        ...requestClass,
        traffic: isShare ? { share: amount / 100 } : { rps: amount },
      });
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-sm border border-border/60 p-2">
      <div className="flex items-center gap-2">
        {/*
          The legend for the board, and it teaches WEAVE rather than colour now.

          It was a coloured chip per request class, which had become a lie twice
          over. Colour on an edge means how the traffic is FARING — green,
          amber, red — so a fixed request class colour named something the board no
          longer draws. And the chip was per REQUEST CLASS while the colour map
          behind it was keyed by KIND, so two read request classes always drew the
          same cyan: the old key implied a granularity the board never had.
          That map is deleted.

          A TAG, not a weave. A swatch used to sample the real dash pattern at
          its real size, which was true while reads and writes drew two
          different weaves; one track carries whatever an edge carries now, so
          every swatch would be identical and say nothing. The R and the W are
          the same tags the edge panel uses.
        */}
        <RequestClassKindTag
          isNamed
          kind={requestClass.kind ?? "read"}
          className="text-muted-foreground"
        />
        <Input
          type="text"
          aria-label="Request class name"
          value={requestClass.label}
          onChange={(event) => {
            onChange(index, { ...requestClass, label: event.target.value });
          }}
        />
        <DestructiveDialog
          trigger={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${requestClass.label}`}
              className="shrink-0"
            >
              <X aria-hidden />
            </Button>
          }
          title="Remove this request class?"
          subject={{ name: requestClass.label || "Unnamed request class" }}
          consequences="Every edge that carries this request class stops carrying it, and the figures it contributed are dropped. The workload is not part of the design, so undo will not bring it back."
          confirmLabel="Remove request class"
          pendingLabel="Removing…"
          onConfirm={() => {
            onRemove(index);
          }}
        />
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Enters at</span>
        <FieldSelect
          value={requestClass.entryNodeId}
          options={sourceOptions.map((option) => ({ value: option.id, label: option.label }))}
          onValueChange={(source) => {
            onChange(index, { ...requestClass, entryNodeId: source });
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
            onBlur={resetRateText}
          />
        </label>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Kind</span>
        <FieldSelect
          value={requestClass.kind ?? "read"}
          options={KIND_OPTIONS}
          onValueChange={setKind}
        />
      </label>
    </div>
  );
}
