"use client";

import { useRef, useState } from "react";

import { withShare, withTrafficUnit } from "kzkt/simulation/workload";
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
import type { KeyboardEvent, SyntheticEvent } from "react";

interface Option {
  value: string;
  label: string;
  help?: string | undefined;
}

interface RequestsTableProps {
  workload: WorkloadInput;
  entryOptions: readonly Option[];
  onCommit: (next: WorkloadInput) => void;
  onRemove: (id: string) => void;
}

interface RequestRowProps {
  requestClass: RequestClass;
  workload: WorkloadInput;
  /** The share as the table shows it, in percent. */
  shownPercent: number | undefined;
  isOnlyShare: boolean;
  entryOptions: readonly Option[];
  onCommit: (next: WorkloadInput) => void;
  onEditedChange: (id: string | undefined) => void;
  onRemove: () => void;
}

interface CellSelectProps {
  className?: string;
  value: string;
  options: readonly Option[];
  ariaLabel: string;
  onValueChange: (value: string) => void;
}

const TYPE_OPTIONS = [
  { value: "read", label: "Read", help: "A cache can answer it." },
  { value: "write", label: "Write", help: "It goes past the cache to the store." },
] as const;

const SHARE_UNITS = [
  { value: "share", label: "%" },
  { value: "fixed", label: "rps" },
] as const;

const COLUMN = "px-3 py-1.5 text-left text-xs font-normal text-muted-foreground";

const CELL = "border-l border-border p-0";

/** A field with no frame of its own: the lines of the table are its frame. */
const CELL_FIELD = "h-9 w-full bg-transparent px-3 text-sm focus-ring rounded-none";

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
 * Each request of the workload on one line, all of it edited in place. The `id` of a request is
 * not shown and never changes: `carries` and every `byRequestClass` key name it.
 */
export function RequestsTable({ workload, entryOptions, onCommit, onRemove }: RequestsTableProps) {
  const [editedId, setEditedId] = useState<string>();
  const { requestClasses } = workload;
  const shownPercents = getShownPercents(requestClasses, editedId);
  const sharedCount = shownPercents.size;

  return (
    <table className="w-full table-fixed border-collapse">
      <thead>
        <tr>
          <th scope="col" className={COLUMN}>
            Request
          </th>
          <th scope="col" className={`w-20 ${COLUMN}`}>
            Type
          </th>
          <th scope="col" className={`w-28 ${COLUMN}`}>
            Share
          </th>
          <th scope="col" className={cn("w-34", COLUMN, "px-2")}>
            Entry point
          </th>
          <th scope="col" className="w-8">
            <span className="sr-only">Remove</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {requestClasses.map((requestClass) => {
          const shownPercent = shownPercents.get(requestClass.id);
          const handleRemove = (): void => {
            onRemove(requestClass.id);
          };

          return (
            <RequestRow
              key={requestClass.id}
              requestClass={requestClass}
              workload={workload}
              shownPercent={shownPercent}
              isOnlyShare={sharedCount === 1}
              entryOptions={entryOptions}
              onCommit={onCommit}
              onEditedChange={setEditedId}
              onRemove={handleRemove}
            />
          );
        })}
      </tbody>
    </table>
  );
}

function RequestRow({
  requestClass,
  workload,
  shownPercent,
  isOnlyShare,
  entryOptions,
  onCommit,
  onEditedChange,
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
  const fixedRps =
    "rps" in requestClass.traffic && typeof requestClass.traffic.rps === "number"
      ? requestClass.traffic.rps
      : 0;
  const amount = shownPercent ?? fixedRps;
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

  const setUnit = (unit: string): void => {
    onCommit(withTrafficUnit(workload, requestClass.id, unit === "share" ? "share" : "fixed"));
  };

  return (
    <tr className="group/request border-t border-border">
      <td className="p-0">
        <Tooltip disabled={!isNameCut}>
          <TooltipTrigger
            render={
              <input
                type="text"
                aria-label="Request name"
                value={requestClass.label}
                onChange={(event) => {
                  onChange({ ...requestClass, label: event.target.value });
                }}
                onPointerEnter={handleNameSeen}
                onFocus={handleNameSeen}
                className={`${CELL_FIELD} text-ellipsis`}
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
                aria-label={`Share of ${name}`}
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
                className={cn(CELL_FIELD, "w-14 shrink-0 pr-1 font-mono")}
              />
            }
          >
            {null}
          </Noted>
          <CellSelect
            value={isShare ? "share" : "fixed"}
            options={SHARE_UNITS}
            ariaLabel={`Unit of the share of ${name}`}
            className="min-w-0 flex-1 pr-2 pl-1 text-muted-foreground"
            onValueChange={setUnit}
          />
        </span>
      </td>
      <td className={CELL}>
        <CellSelect
          value={requestClass.entryNodeId}
          options={entryOptions}
          ariaLabel={`Entry point of ${name}`}
          className="px-2 *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate *:data-[slot=select-value]:text-left"
          onValueChange={(entryNodeId) => {
            onChange({ ...requestClass, entryNodeId });
          }}
        />
      </td>
      <td className="p-0 text-center">
        <DestructiveDialog
          trigger={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${name}`}
              className="opacity-0 group-focus-within/request:opacity-100 group-hover/request:opacity-100"
            >
              <Trash aria-hidden />
            </Button>
          }
          title="Remove this request?"
          subject={{ name }}
          consequences="Every edge that carries this request stops carrying it, and the figures it contributed are dropped. Undo brings it back."
          confirmLabel="Remove request"
          pendingLabel="Removing…"
          onConfirm={onRemove}
        />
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
          "w-full rounded-none border-0 bg-transparent px-3 data-[size=default]:h-9 dark:bg-transparent",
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
