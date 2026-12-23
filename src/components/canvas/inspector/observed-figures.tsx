"use client";

import { useId, useState } from "react";

import { compareObserved, FEWEST_REQUESTS_FOR_INTERVAL } from "kzkt/simulation/observed";
import { ChevronRightIcon } from "lucide-react";

import { Input } from "@/components/ui/input";
import { SectionHeading } from "@/components/ui/section-heading";
import { cn } from "@/shared/utils/cn";

import { useDesignStore } from "../design-provider";
import { useTextBuffer } from "../use-text-buffer";
import { isShownInSeconds, toSecondsScale } from "./node-layout";

import type { NodeInstance, ObservedFigures } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { ObservedComparison } from "kzkt/simulation/observed";
import type { NodeState } from "kzkt/simulation/output";

interface ObservedSectionProps {
  node: NodeInstance;
  component: ComponentDefinition;
  state: NodeState | undefined;
}

interface ObservedRowProps {
  nodeId: string;
  observed: ObservedFigures;
  row: ShownRow;
  boardFigure: number | undefined;
  comparison: ObservedComparison | undefined;
}

const ROWS = [
  { figure: "rps", name: "Rate", field: "Dashboard rate", unit: "rps" },
  { figure: "latencyP50Ms", name: "p50", field: "Dashboard p50", unit: "ms" },
  { figure: "latencyP99Ms", name: "p99", field: "Dashboard p99", unit: "ms" },
] as const;

/** A row in the unit of the setting it compares with: a latency in seconds where that setting is. */
type ShownRow = Omit<(typeof ROWS)[number], "unit"> & { unit: string; scale: number };

/** The unit of a latency, and how many ms one of it holds. */
interface LatencyUnit {
  unit: string;
  scale: number;
}

/** The count and the interval describe the requests behind the import's p50, so a typed p50 removes them. */
const withoutRequestsOfP50 = ({
  requestCount: _requests,
  latencyP50LowMs: _p50LowMs,
  latencyP50HighMs: _p50HighMs,
  ...figures
}: ObservedFigures): ObservedFigures => figures;

/** The digits that an import keeps, so the two columns read the same. */
const toThreeDigits = (value: number): string => Number(value.toPrecision(3)).toString();

const toFactorText = (factor: number): string => `${String(Number(factor.toPrecision(2)))}×`;

const toDifferenceText = (comparison: ObservedComparison | undefined): string => {
  if (comparison === undefined || comparison.kind === "noRate") return "—";
  if (comparison.kind === "otherRate") return `at ${toFactorText(comparison.factor)}`;
  if (comparison.kind === "tooFewRequests") return "too few";
  if (comparison.kind === "insideInterval") return "inside";

  // The size is rounded, and the sign goes on after, so +0.5% and −0.5% round the same way.
  const percent = Math.round(Math.abs(comparison.fraction) * 100);
  if (percent === 0) return "0%";
  return comparison.fraction > 0 ? `+${String(percent)}%` : `−${String(percent)}%`;
};

interface ComparedRow {
  row: ShownRow;
  comparison: ObservedComparison | undefined;
}

/**
 * The folded line: the largest difference, the count of figures where none compares, or the offer to
 * type them.
 */
const toFoldedText = (comparedRows: readonly ComparedRow[], observed: ObservedFigures): string => {
  const differences = comparedRows.flatMap(({ row, comparison }) =>
    comparison?.kind === "difference" ? [{ name: row.name, fraction: comparison.fraction }] : [],
  );
  const largest = differences.reduce<(typeof differences)[number] | undefined>(
    (found, each) =>
      found === undefined || Math.abs(each.fraction) > Math.abs(found.fraction) ? each : found,
    undefined,
  );
  if (largest !== undefined) {
    const percent = Math.round(Math.abs(largest.fraction) * 100);
    if (percent === 0) return `${largest.name} is the same here`;
    const direction = largest.fraction > 0 ? "higher" : "lower";
    return `${largest.name} is ${String(percent)}% ${direction} here`;
  }

  const figureCount = ROWS.filter((row) => observed[row.figure] !== undefined).length;
  if (figureCount === 0) return "Compare with your dashboard";
  return `${String(figureCount)} ${figureCount === 1 ? "figure" : "figures"} from your dashboard`;
};

/** What the import's count and interval say about the observed p50, or undefined with no count. */
const toRequestsText = (observed: ObservedFigures, latency: LatencyUnit): string | undefined => {
  const {
    requestCount: requests,
    latencyP50LowMs: p50LowMs,
    latencyP50HighMs: p50HighMs,
  } = observed;
  if (requests === undefined) return undefined;

  const countText = `The observed p50 comes from ${String(requests)} ${requests === 1 ? "request" : "requests"}.`;
  if (p50LowMs !== undefined && p50HighMs !== undefined) {
    const low = toThreeDigits(p50LowMs / latency.scale);
    const high = toThreeDigits(p50HighMs / latency.scale);
    return `${countText} Its 90% interval is ${low} to ${high} ${latency.unit}.`;
  }
  return requests < FEWEST_REQUESTS_FOR_INTERVAL
    ? `${countText} That is too few for an interval, so the board shows no difference.`
    : countText;
};

/**
 * What production shows at a node, beside what the board computes for it (A59).
 *
 * The solver never reads these figures. An import writes them from the spans,
 * and a user types them from a dashboard, so each one is a field.
 */
export function ObservedSection({ node, component, state }: ObservedSectionProps) {
  const headingId = useId();
  const contentId = useId();
  const observed = node.observed ?? {};
  const hasFigure = Object.keys(observed).length > 0;
  const [isOpen, setIsOpen] = useState(hasFigure);
  const comparisons = state ? compareObserved(observed, state) : {};
  const boardFigures = state
    ? { rps: state.offeredRps, latencyP50Ms: state.latencyP50Ms, latencyP99Ms: state.latencyP99Ms }
    : undefined;
  const latencySpec = component.params.find((spec) => spec.affects?.includes("serviceTimeP50Ms"));
  const latency: LatencyUnit =
    latencySpec !== undefined && isShownInSeconds(latencySpec)
      ? { unit: "s", scale: toSecondsScale(latencySpec) }
      : { unit: "ms", scale: 1 };
  const shownRows = ROWS.map((row): ShownRow =>
    row.unit === "ms" ? { ...row, ...latency } : { ...row, scale: 1 },
  );
  const rows = shownRows.map((row) => ({
    row,
    boardFigure: boardFigures?.[row.figure],
    comparison: comparisons[row.figure],
  }));

  const otherRate = [comparisons.latencyP50Ms, comparisons.latencyP99Ms].find(
    (comparison) => comparison?.kind === "otherRate",
  );
  const otherRateFactor =
    otherRate?.kind === "otherRate" ? toFactorText(otherRate.factor) : undefined;
  const hasLatencyOnly =
    observed.rps === undefined &&
    (observed.latencyP50Ms !== undefined || observed.latencyP99Ms !== undefined);
  const requestsText = toRequestsText(observed, latency);
  const isInsideInterval = comparisons.latencyP50Ms?.kind === "insideInterval";
  const foldedText = toFoldedText(rows, observed);
  const toggle = (): void => {
    setIsOpen((wasOpen) => !wasOpen);
  };

  return (
    <section className="flex flex-col p-4">
      <SectionHeading>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={contentId}
          onClick={toggle}
          className="-m-1 flex w-[calc(100%+0.5rem)] items-center gap-1.5 rounded-md p-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring"
        >
          <span id={headingId} className="shrink-0 whitespace-nowrap">
            In production
          </span>
          {!isOpen && (
            <span className="ml-auto min-w-0 truncate text-sm font-normal text-muted-foreground">
              {foldedText}
            </span>
          )}
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
              isOpen && "ml-auto rotate-90",
            )}
          />
        </button>
      </SectionHeading>
      <div
        id={contentId}
        inert={!isOpen}
        className={cn(
          "grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none",
          isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="flex min-h-0 flex-col gap-2 overflow-hidden">
          <p className="pt-2 text-xs text-muted-foreground">
            Type the figures from your dashboard to compare them with the board.
          </p>
          <table aria-labelledby={headingId} className="w-full border-separate border-spacing-y-1">
            <thead>
              <tr className="text-xs text-muted-foreground-subtle">
                <th scope="col" className="sr-only">
                  Figure
                </th>
                <th scope="col" className="text-left font-normal">
                  Dashboard
                </th>
                <th scope="col" className="text-right font-normal">
                  Board
                </th>
                <th scope="col" className="text-right font-normal">
                  Diff
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ row, boardFigure, comparison }) => (
                <ObservedRow
                  key={row.figure}
                  nodeId={node.id}
                  observed={observed}
                  row={row}
                  boardFigure={boardFigure}
                  comparison={comparison}
                />
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground-subtle">
            The model does not read these figures.
          </p>
          {requestsText && <p className="text-xs text-muted-foreground-subtle">{requestsText}</p>}
          {isInsideInterval && (
            <p className="text-xs text-muted-foreground-subtle">
              The board’s p50 is inside that interval, so the trace cannot tell the two apart.
            </p>
          )}
          {otherRateFactor && (
            <p className="text-xs text-muted-foreground-subtle">
              The board is at {otherRateFactor} the observed rate, so the latency is not comparable.
            </p>
          )}
          {hasLatencyOnly && (
            <p className="text-xs text-muted-foreground-subtle">
              Type the observed rate to compare the latency.
            </p>
          )}
          {hasFigure && (
            <p className="text-xs text-muted-foreground-subtle">
              Empty a field to remove the figure.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function ObservedRow({ nodeId, observed, row, boardFigure, comparison }: ObservedRowProps) {
  const store = useDesignStore();
  const value = observed[row.figure];
  const displayValue =
    value === undefined ? "" : String(Number((value / row.scale).toPrecision(12)));
  const { text, setText } = useTextBuffer(displayValue);
  const boardText = boardFigure === undefined ? "" : toThreeDigits(boardFigure / row.scale);
  const differenceText = toDifferenceText(comparison);

  const write = (next: number | undefined): void => {
    if (next === value) return;

    const { [row.figure]: _replaced, ...rest } = observed;
    const others = row.figure === "latencyP50Ms" ? withoutRequestsOfP50(rest) : rest;
    store.getState().dispatch(
      {
        op: "setObserved",
        nodeId,
        observed: next === undefined ? others : { ...others, [row.figure]: next },
      },
      next === undefined
        ? `removed the ${row.field.toLowerCase()}`
        : `set the ${row.field.toLowerCase()}`,
      // Typing is one undo step, and an emptied field is part of that typing.
      { coalesceKey: `observed:${nodeId}:${row.figure}` },
    );
  };

  const handleChange = (raw: string): void => {
    setText(raw);

    if (raw === "") {
      write(undefined);
      return;
    }

    // A rate or a latency of zero is not a figure that production shows.
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) write(Number((parsed * row.scale).toPrecision(12)));
  };

  return (
    <tr>
      <th scope="row" className="pr-2 text-left text-sm font-normal text-muted-foreground">
        {row.name}
      </th>
      <td>
        <div className="w-24">
          <Input
            type="number"
            className="font-mono"
            aria-label={row.field}
            min={0}
            step="any"
            unit={row.unit}
            value={text}
            onChange={(event) => {
              handleChange(event.target.value);
            }}
            onBlur={() => {
              setText(displayValue);
            }}
          />
        </div>
      </td>
      <td className="text-right font-mono text-sm">{boardText}</td>
      <td className="pl-2 text-right font-mono text-sm text-muted-foreground">{differenceText}</td>
    </tr>
  );
}
