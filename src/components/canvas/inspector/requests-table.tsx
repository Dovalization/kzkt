"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";

import { formatRps } from "kzkt/simulation/figure-format";
import { withShare } from "kzkt/simulation/workload";
import { Trash } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";
import { Noted } from "@/components/ui/noted";
import { NumberInput } from "@/components/ui/number-input";
import { OptionText } from "@/components/ui/option-text";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { sharePercent } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import type { RequestClass, WorkloadInput } from "kzkt/simulation/workload";
import type { KeyboardEvent, ReactNode, SyntheticEvent } from "react";

interface Option {
  value: string;
  label: string;
  help?: string | undefined;
}

interface RequestsTableProps {
  workload: WorkloadInput;
  entryOptions: readonly Option[];
  /** The request just added, whose name takes the focus. */
  addedId: string | undefined;
  onAddedFocused: () => void;
  onCommit: (next: WorkloadInput) => void;
  onRemove: (id: string) => void;
}

interface RequestRowProps {
  requestClass: RequestClass;
  workload: WorkloadInput;
  /** The share as the table shows it, in percent. */
  shownPercent: number | undefined;
  isOnlyShare: boolean;
  /** Whether this is the row just added, whose name takes the focus, selected. */
  isNameFocusDue: boolean;
  entryOptions: readonly Option[];
  onCommit: (next: WorkloadInput) => void;
  onEditedChange: (id: string | undefined) => void;
  onNameFocused: () => void;
  onRemove: () => void;
}

interface GroupTableProps {
  amountHead: "Share" | "Rate";
  /** The title of the group. None where all requests stand in one table. */
  labelledBy: string | undefined;
  isTitled: boolean;
  children: ReactNode;
}

interface CellSelectProps {
  className?: string;
  value: string;
  options: readonly Option[];
  ariaLabel: string;
  onValueChange: (value: string) => void;
}

const TYPE_OPTIONS = [
  { value: "read", label: "Read", help: "A cache can respond to it." },
  { value: "write", label: "Write", help: "It goes past the cache to the store." },
] as const;

const COLUMN = "px-2.75 pb-1.5 text-left text-xs font-normal text-muted-foreground first:pl-3";

/** The ground of a section's title and of the column names, lighter than the title bar. */
const SECTION = "bg-[color-mix(in_oklab,var(--muted)_45%,transparent)]";

const CELL = "border-l border-border p-0";

/** A field with no frame of its own: the lines of the table are its frame, and its ring is inside. */
const CELL_FIELD =
  "h-9 w-full rounded-none bg-transparent px-2.5 text-sm focus-ring focus-visible:ring-inset";

const GROUP_TITLE = cn(
  SECTION,
  "flex items-baseline justify-between gap-3 border-t border-border px-3 pt-2.5 pb-2.75 text-sm text-muted-foreground",
);

const FIGURE = "font-mono text-foreground";

const getFixedRps = (requestClass: RequestClass): number =>
  "rps" in requestClass.traffic && typeof requestClass.traffic.rps === "number"
    ? requestClass.traffic.rps
    : 0;

const ONLY_SHARE_NOTE = "The only request on a share, so it takes all of the base rate.";

/**
 * The shares in percent with one decimal. Where they fill the base rate, the shown figures add up
 * to 100 too: the largest takes the rest of the rounding, but never the one that a person types.
 */
const getShownPercents = (
  requestClasses: readonly RequestClass[],
  editedId: string | undefined,
): Map<string, number> => {
  const shared = requestClasses.flatMap((each) =>
    "share" in each.traffic
      ? [{ id: each.id, share: each.traffic.share, percent: sharePercent(each.traffic.share) }]
      : [],
  );
  const shown = new Map(shared.map((each) => [each.id, each.percent]));
  const total = shared.reduce((sum, each) => sum + each.share, 0);
  const [largest] = shared
    .filter((each) => each.id !== editedId)
    .sort((first, second) => second.share - first.share);
  if (Math.abs(total - 1) > 1e-6 || !largest) return shown;

  const restTenths = 1000 - shared.reduce((sum, each) => sum + Math.round(each.percent * 10), 0);
  return shown.set(largest.id, (Math.round(largest.percent * 10) + restTenths) / 10);
};

/**
 * Each request of the workload on one line, all of it edited in place. While one is on a fixed
 * rate, which comes on top of the base rate and does not move with the traffic, the shares and
 * the fixed rates are two tables, each under its own title. The order of the requests in the
 * workload does not change. The `id` of a request is not shown and never changes: `carries` and
 * every `byRequestClass` key name it.
 */
export function RequestsTable({
  workload,
  entryOptions,
  addedId,
  onAddedFocused,
  onCommit,
  onRemove,
}: RequestsTableProps) {
  const [editedId, setEditedId] = useState<string>();
  const sharedTitleId = useId();
  const fixedTitleId = useId();
  const { requestClasses } = workload;
  const shownPercents = getShownPercents(requestClasses, editedId);
  const shared = requestClasses.filter((each) => "share" in each.traffic);
  const fixed = requestClasses.filter((each) => !("share" in each.traffic));
  const hasFixed = fixed.length > 0;
  const sharedPercent = sharePercent(
    shared.reduce((sum, each) => sum + ("share" in each.traffic ? each.traffic.share : 0), 0),
  );
  const baseRate = formatRps(typeof workload.rps === "number" ? workload.rps : 0);
  const fixedRate = formatRps(fixed.reduce((sum, each) => sum + getFixedRps(each), 0));

  const toRow = (requestClass: RequestClass) => {
    const shownPercent = shownPercents.get(requestClass.id);
    const isNameFocusDue = addedId === requestClass.id;
    const handleRemove = (): void => {
      onRemove(requestClass.id);
    };

    return (
      <RequestRow
        key={requestClass.id}
        requestClass={requestClass}
        workload={workload}
        shownPercent={shownPercent}
        isOnlyShare={shared.length === 1}
        isNameFocusDue={isNameFocusDue}
        entryOptions={entryOptions}
        onCommit={onCommit}
        onEditedChange={setEditedId}
        onNameFocused={onAddedFocused}
        onRemove={handleRemove}
      />
    );
  };

  const sharedLabelledBy = hasFixed ? sharedTitleId : undefined;

  return (
    <>
      {shared.length > 0 && (
        <section key="shared">
          {hasFixed && (
            <p className={GROUP_TITLE}>
              <span id={sharedTitleId} className="font-semibold text-foreground">
                Share of the base rate
              </span>
              <span>
                <span className={FIGURE}>{sharedPercent}%</span> of{" "}
                <span className={FIGURE}>{baseRate} rps</span>
              </span>
            </p>
          )}
          <GroupTable amountHead="Share" labelledBy={sharedLabelledBy} isTitled={hasFixed}>
            {shared.map(toRow)}
          </GroupTable>
        </section>
      )}
      {hasFixed && (
        <section key="fixed">
          <p className={GROUP_TITLE}>
            <span id={fixedTitleId} className="font-semibold text-foreground">
              Fixed rate
            </span>
            <span>
              <span className={FIGURE}>+{fixedRate} rps</span>, at any traffic
            </span>
          </p>
          <GroupTable amountHead="Rate" labelledBy={fixedTitleId} isTitled>
            {fixed.map(toRow)}
          </GroupTable>
        </section>
      )}
    </>
  );
}

/** One table of requests with its own column names. The widths are the same in each. */
function GroupTable({ amountHead, labelledBy, isTitled, children }: GroupTableProps) {
  // Under a title the names share its ground. With none they are the head of the list.
  const headClassName = cn(SECTION, !isTitled && "border-t border-border [&_th]:pt-2.5");

  return (
    <table aria-labelledby={labelledBy} className="w-full table-fixed border-collapse">
      <thead className={headClassName}>
        <tr>
          <th scope="col" className={cn("w-35", COLUMN)}>
            Request
          </th>
          <th scope="col" className={cn("w-22", COLUMN)}>
            Type
          </th>
          <th scope="col" className={cn("w-23", COLUMN)}>
            {amountHead}
          </th>
          <th scope="col" className={COLUMN}>
            Entry point
          </th>
          <th scope="col" className="w-10">
            <span className="sr-only">Remove</span>
          </th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function RequestRow({
  requestClass,
  workload,
  shownPercent,
  isOnlyShare,
  isNameFocusDue,
  entryOptions,
  onCommit,
  onEditedChange,
  onNameFocused,
  onRemove,
}: RequestRowProps) {
  const isShare = "share" in requestClass.traffic;
  const name = requestClass.label || "Unnamed request";

  // The note with the whole name is for a name that its cell cuts, and for no other.
  const [isNameCut, setNameCut] = useState(false);
  const handleNameSeen = (event: SyntheticEvent<HTMLInputElement>): void => {
    setNameCut(event.currentTarget.scrollWidth > event.currentTarget.clientWidth);
  };

  const onChange = (next: RequestClass): void => {
    onCommit({
      ...workload,
      requestClasses: workload.requestClasses.map((each) => (each.id === next.id ? next : each)),
    });
  };

  // What the person types, and the workload from before the first key of it. A share is worked out
  // from that workload at each key, so a figure on the way to another takes no ratio away.
  const [draft, setDraft] = useState<string>();
  const editStartRef = useRef<WorkloadInput>(undefined);
  const amount = shownPercent ?? getFixedRps(requestClass);
  const unit = isShare ? "%" : "rps";
  const unitId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const isLocked = isShare && isOnlyShare && amount === 100;
  const lockNote = isLocked ? ONLY_SHARE_NOTE : undefined;

  const resetEdit = (): void => {
    editStartRef.current = undefined;
    setDraft(undefined);
    onEditedChange(undefined);
  };

  const handleAmountChange = (raw: string): void => {
    if (isLocked) return;
    const start = (editStartRef.current ??= workload);
    setDraft(raw);
    onEditedChange(requestClass.id);
    if (raw === "") {
      onCommit(start);
      return;
    }
    const typed = Number(raw);
    if (Number.isNaN(typed)) return;
    if (isShare) onCommit(withShare(start, requestClass.id, typed / 100));
    else onChange({ ...requestClass, traffic: { rps: typed } });
  };

  // Escape gives the edit up and leaves the popup open. A second one closes it.
  const handleAmountKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Escape" || !editStartRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    onCommit(editStartRef.current);
    resetEdit();
  };

  const setKind = (kind: string): void => {
    onChange({ ...requestClass, kind: kind === "write" ? "write" : "read" });
  };

  // In the commit that shows the row, never later: a focus that came after a person had gone on
  // to another field took the cursor from them. The menu that added the row moves no focus.
  useLayoutEffect(() => {
    if (!isNameFocusDue) return;
    nameRef.current?.focus();
    nameRef.current?.select();
    onNameFocused();
  }, [isNameFocusDue, onNameFocused]);

  return (
    <tr className="border-t border-border hover:bg-accent/40">
      <td className="p-0">
        <Tooltip disabled={!isNameCut}>
          <TooltipTrigger
            render={
              <input
                ref={nameRef}
                type="text"
                aria-label="Request name"
                value={requestClass.label}
                onChange={(event) => {
                  onChange({ ...requestClass, label: event.target.value });
                }}
                onPointerEnter={handleNameSeen}
                onFocus={handleNameSeen}
                className={cn(CELL_FIELD, "pl-3 text-ellipsis")}
              />
            }
          />
          <TooltipContent>{requestClass.label}</TooltipContent>
        </Tooltip>
      </td>
      <td className={CELL}>
        <CellSelect
          value={requestClass.kind ?? "read"}
          options={TYPE_OPTIONS}
          ariaLabel={`Type of ${name}`}
          onValueChange={setKind}
        />
      </td>
      <td className={CELL}>
        <span className="flex items-center">
          <Noted
            note={lockNote}
            render={
              <NumberInput
                aria-label={isShare ? `Share of ${name}` : `Rate of ${name}`}
                // The note of a locked share describes the field in place of the unit.
                {...(!isLocked && { "aria-describedby": unitId })}
                min={0}
                max={isShare ? 100 : undefined}
                step={isShare ? 5 : 100}
                readOnly={isLocked}
                value={draft ?? String(amount)}
                onChange={(event) => {
                  handleAmountChange(event.target.value);
                }}
                onKeyDown={handleAmountKeyDown}
                onBlur={resetEdit}
                className={cn(CELL_FIELD, "min-w-0 flex-1 pr-1 font-mono")}
              />
            }
          >
            {null}
          </Noted>
          <span id={unitId} className="pr-2.5 text-sm text-muted-foreground">
            {unit}
          </span>
        </span>
      </td>
      <td className={CELL}>
        <CellSelect
          value={requestClass.entryNodeId}
          options={entryOptions}
          ariaLabel={`Entry point of ${name}`}
          className="*:data-[slot=select-value]:block *:data-[slot=select-value]:truncate *:data-[slot=select-value]:text-left"
          onValueChange={(entryNodeId) => {
            onChange({ ...requestClass, entryNodeId });
          }}
        />
      </td>
      <td className={cn(CELL, "text-center")}>
        <Tooltip>
          <DestructiveDialog
            trigger={
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${name}`}
                    className="text-muted-foreground"
                  />
                }
              >
                <Trash aria-hidden />
              </TooltipTrigger>
            }
            title="Remove this request?"
            subject={{ name }}
            consequences="Every edge that carries this request stops carrying it, and the figures it contributed are dropped. Undo brings it back."
            confirmLabel="Remove request"
            pendingLabel="Removing…"
            onConfirm={onRemove}
          />
          <TooltipContent>Remove</TooltipContent>
        </Tooltip>
      </td>
    </tr>
  );
}

/** The one list of the app, in a cell of the table. */
function CellSelect({ className, value, options, ariaLabel, onValueChange }: CellSelectProps) {
  const items = Object.fromEntries(options.map((option) => [option.value, option.label]));

  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next: unknown) => {
        onValueChange(String(next));
      }}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn(
          "w-full justify-between rounded-none border-0 bg-transparent px-2.5 focus-visible:ring-inset data-[size=default]:h-9 dark:bg-transparent",
          className,
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="min-w-fit">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} label={option.label}>
            <OptionText label={option.label} help={option.help} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
