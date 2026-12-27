"use client";

import { useId } from "react";

import { summariseAssumed } from "kzkt/design/import-result";
import { MIN_TAIL_REQUEST_COUNT } from "kzkt/design/otel-import/timing";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { SlipRow } from "@/components/canvas/file-slips-dialog";
import { isDroppedOnSave } from "@/components/canvas/slip-repair";
import { buildInferredRows, buildSkippedGroups } from "@/components/designs/import-counts";
import { EdgeIcon, InferredIcon, NodeIcon, SkippedIcon } from "@/components/ui/icons";
import { InfoPopover } from "@/components/ui/info-hint";
import {
  PanelCard,
  PanelCardBody,
  PanelCardFooter,
  PanelCardHeader,
  PanelCardRow,
  PanelCardRows,
  PanelCardTitle,
  PanelFigure,
} from "@/components/ui/panel";
import { DesignMiniature } from "@/components/workspace/design-miniature";
import { plural } from "@/shared/lib/format";

import type { ImportRow } from "@/components/designs/import-counts";
import type { FileSlip } from "kzkt/design/format/slips";
import type { ImportResult, Skipped } from "kzkt/design/import-result";
import type { WorkloadInput } from "kzkt/simulation/workload";
import type { ReactElement, ReactNode } from "react";

/**
 * A read, and the workload when the source carried one. A design file does and keeps it; neither
 * importer does, so those get the default workload.
 */
export interface ImportedDesign extends ImportResult {
  workload?: WorkloadInput;
  /** What the file of a design says and nothing reads. */
  slips?: readonly FileSlip[];
}

interface ImportPreviewProps {
  preview: ImportedDesign;
  /** Writes `written` in the place of what a slip says. */
  onSlipRepair: (slip: FileSlip, written: string) => void;
}

interface ImportCountsProps {
  preview: ImportedDesign;
}

interface LeftOutProps {
  heading: string;
  entries: readonly Skipped[];
}

interface CountPopoverProps {
  count: number;
  noun: string;
  title: string;
  icon: ReactElement;
  children: ReactNode;
}

interface CountRowsProps {
  rows: readonly ImportRow[];
}

/** The whole design as it will stand on the board, and what a trace measured below it. */
export function ImportPreview({ preview, onSlipRepair }: ImportPreviewProps) {
  return (
    <>
      {/* The drawing stops at a width where its marks are still marks; its ground goes on. */}
      <div className="flex h-[max(16rem,calc(100dvh-31rem))] justify-center overflow-hidden bg-(--canvas-field)">
        <DesignMiniature design={preview.design} variant="preview" className="max-w-2xl" isFramed />
      </div>
      <PreviewSlips preview={preview} onSlipRepair={onSlipRepair} />
      <TraceReadings preview={preview} />
    </>
  );
}

/** The lines of a design file that the import drops, each with what puts it right. */
function PreviewSlips({ preview, onSlipRepair }: ImportPreviewProps) {
  const { design, slips = [] } = preview;
  if (slips.length === 0) return null;

  const entryNodeId = design.nodes[0]?.id ?? "";
  const board = { design, workload: preview.workload ?? buildDefaultWorkload(entryNodeId) };
  const rows = slips.map((slip) => ({ key: slip.keyPath.join("/"), slip }));
  const hasUnreadKey = slips.some(isDroppedOnSave);
  const handleRepair = (slip: FileSlip) => {
    onSlipRepair(slip, slip.nearestName ?? slip.written);
  };

  return (
    <div
      role="region"
      aria-label="Check the design file"
      tabIndex={0}
      className="focus-ring flex max-h-48 flex-col gap-3 overflow-y-auto border-t border-border p-4"
    >
      <p className="text-sm text-muted-foreground">
        {hasUnreadKey
          ? "These lines have no effect."
          : "Requests enter at a node that is not in the design."}
      </p>
      <ul className="flex flex-col gap-4">
        {rows.map(({ key, slip }) => (
          <SlipRow
            key={key}
            slip={slip}
            board={board}
            onRepair={handleRepair}
            onEntryChange={onSlipRepair}
          />
        ))}
      </ul>
    </div>
  );
}

/** What a trace states that the board does not show: its rate, its times and the spans it lacks. */
function TraceReadings({ preview }: Pick<ImportPreviewProps, "preview">) {
  const rate = preview.measuredRate;
  const hasReadings =
    rate !== undefined || preview.serviceTimes.length > 0 || preview.untimed.length > 0;
  if (!hasReadings) return null;

  // A rate from 30 seconds of spans is a different claim from a rate from a day, so the basis is stated.
  const rateSentence =
    rate &&
    `The rate is ${rate.rps.toString()} rps: ${plural(rate.requestCount, "request", "requests")} entered ${rate.entryLabel} in ${String(rate.windowMs / 1000)} s.`;

  return (
    <div
      role="region"
      aria-label="What the trace measured"
      tabIndex={0}
      className="focus-ring flex max-h-48 flex-col gap-3 overflow-y-auto border-t border-border p-4"
    >
      {rateSentence && (
        <p className="text-sm text-muted-foreground">
          {rateSentence} If the export holds only a sample of the traffic, the real rate is higher.
        </p>
      )}
      {preview.serviceTimes.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm text-muted-foreground">
            What the trace measured, against what the component assumed — and the measured half is
            what these nodes now carry, marked as measured. A tail taken from fewer than{" "}
            {MIN_TAIL_REQUEST_COUNT} requests is left to the component instead: below that it is the
            slowest request you happened to catch, which reads faster than the real one.
          </p>
          <ul className="flex flex-col gap-1 font-mono text-xs text-muted-foreground">
            {preview.serviceTimes.map((timing) => (
              <li key={timing.nodeId} className="flex flex-wrap gap-x-3">
                <span className="text-foreground">{timing.label}</span>
                <span>
                  measured {timing.measured.serviceTimeP50Ms}/{timing.measured.serviceTimeP99Ms}ms
                </span>
                <span>
                  assumed {timing.assumed.serviceTimeP50Ms}/{timing.assumed.serviceTimeP99Ms}ms
                </span>
                <span>from {plural(timing.requestCount, "request", "requests")}</span>
                {timing.p99Operation !== "" && <span>p99 from {timing.p99Operation}</span>}
                {timing.requestCount < MIN_TAIL_REQUEST_COUNT && (
                  <span className="text-muted-foreground-subtle">tail not applied</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <LeftOut heading="The import took no service time from these:" entries={preview.untimed} />
    </div>
  );
}

/** The labels that share a reason, in the order that the import gave the reasons. */
const buildNamesByReason = (entries: readonly Skipped[]): { reason: string; labels: string[] }[] =>
  [...new Set(entries.map((each) => each.reason))].map((reason) => ({
    reason,
    labels: entries.filter((each) => each.reason === reason).map((each) => each.label),
  }));

/** What an import left out, as one list of labels below each reason. Nothing for an empty list. */
function LeftOut({ heading, entries }: LeftOutProps) {
  const listId = useId();
  const groups = buildNamesByReason(entries);
  if (groups.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">{heading}</p>
      {groups.map(({ reason, labels }, index) => {
        const reasonId = `${listId}-${String(index)}`;

        return (
          <div key={reason} className="flex flex-col gap-1">
            <p id={reasonId} className="text-xs text-muted-foreground-subtle">
              {reason}
            </p>
            <ul
              aria-labelledby={reasonId}
              className="list-inside list-disc font-mono text-sm text-muted-foreground"
            >
              {labels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** How much the import read, and the two things to check: what it worked out and what it left. */
export function ImportCounts({ preview }: ImportCountsProps) {
  const inferred = buildInferredRows(
    summariseAssumed(preview.design, preview.workload),
    preview.design,
  );
  const hasChecks = inferred.count > 0 || preview.skipped.length > 0;

  return (
    <div className="mr-auto flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <span className="flex items-center gap-1.5">
        <NodeIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        {plural(preview.design.nodes.length, "node", "nodes")}
      </span>
      <span className="flex items-center gap-1.5">
        <EdgeIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        {plural(preview.design.edges.length, "edge", "edges")}
      </span>
      {hasChecks && <span aria-hidden className="h-4 w-px bg-border" />}
      {inferred.count > 0 && (
        <CountPopover
          count={inferred.count}
          noun="inferred"
          title="Inferred"
          icon={<InferredIcon aria-hidden />}
        >
          <PanelCardBody>
            <CountRows rows={inferred.rows} />
          </PanelCardBody>
          <PanelCardFooter>
            Not in your file. Check these, because the results depend on them.
          </PanelCardFooter>
        </CountPopover>
      )}
      {preview.skipped.length > 0 && (
        <CountPopover
          count={preview.skipped.length}
          noun="skipped"
          title="Skipped"
          icon={<SkippedIcon aria-hidden />}
        >
          {buildSkippedGroups(preview.skipped).map((group) => (
            <div key={group.reason}>
              <PanelCardBody>
                <CountRows rows={group.rows} />
              </PanelCardBody>
              <PanelCardFooter>{group.reason}</PanelCardFooter>
            </div>
          ))}
        </CountPopover>
      )}
    </div>
  );
}

function CountPopover({ count, noun, title, icon, children }: CountPopoverProps) {
  return (
    <span className="flex items-center gap-1.5 [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
      {icon}
      <InfoPopover
        label={
          <>
            <b className="font-semibold">{count}</b> {noun}
          </>
        }
        buttonLabel={`${String(count)} ${noun}`}
        popoverLabel={title}
        popoverClassName="w-auto max-w-[90vw] gap-0 bg-transparent p-0 shadow-none ring-0"
      >
        <PanelCard>
          <PanelCardHeader icon={icon}>
            <PanelCardTitle>{title}</PanelCardTitle>
          </PanelCardHeader>
          <div className="max-h-72 overflow-y-auto">{children}</div>
        </PanelCard>
      </InfoPopover>
    </span>
  );
}

function CountRows({ rows }: CountRowsProps) {
  return (
    <PanelCardRows>
      {rows.map((row) => (
        <PanelCardRow key={`${row.label} ${row.value}`} label={row.label}>
          <PanelFigure>{row.value}</PanelFigure>
        </PanelCardRow>
      ))}
    </PanelCardRows>
  );
}
