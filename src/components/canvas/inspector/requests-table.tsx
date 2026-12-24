"use client";

import { useState } from "react";

import { Trash } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";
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

import { useTextBuffer } from "../use-text-buffer";

import type { RequestClass } from "kzkt/simulation/workload";
import type { SyntheticEvent } from "react";

interface Option {
  value: string;
  label: string;
  help?: string | undefined;
}

interface RequestsTableProps {
  requestClasses: readonly RequestClass[];
  entryOptions: readonly Option[];
  onChange: (index: number, next: RequestClass) => void;
  onRemove: (index: number) => void;
}

interface RequestRowProps {
  requestClass: RequestClass;
  entryOptions: readonly Option[];
  onChange: (next: RequestClass) => void;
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

/**
 * Each request of the workload on one line, all of it edited in place. The `id` of a request is
 * not shown and never changes: `carries` and every `byRequestClass` key name it.
 */
export function RequestsTable({
  requestClasses,
  entryOptions,
  onChange,
  onRemove,
}: RequestsTableProps) {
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
        {requestClasses.map((requestClass, index) => (
          <RequestRow
            key={requestClass.id}
            requestClass={requestClass}
            entryOptions={entryOptions}
            onChange={(next) => {
              onChange(index, next);
            }}
            onRemove={() => {
              onRemove(index);
            }}
          />
        ))}
      </tbody>
    </table>
  );
}

function RequestRow({ requestClass, entryOptions, onChange, onRemove }: RequestRowProps) {
  const isShare = "share" in requestClass.traffic;
  const name = requestClass.label || "Unnamed request";

  // The note with the whole name is for a name that its cell cuts, and for no other.
  const [isNameCut, setNameCut] = useState(false);
  const handleNameSeen = (event: SyntheticEvent<HTMLInputElement>): void => {
    setNameCut(event.currentTarget.scrollWidth > event.currentTarget.clientWidth);
  };

  const getAmount = (): number => {
    if ("share" in requestClass.traffic) return sharePercent(requestClass.traffic.share);
    return typeof requestClass.traffic.rps === "number" ? requestClass.traffic.rps : 0;
  };
  const { text, setText, resetText } = useTextBuffer(String(getAmount()));

  const handleAmountChange = (raw: string): void => {
    setText(raw);
    const amount = Number(raw);
    if (raw === "" || Number.isNaN(amount)) return;
    onChange({ ...requestClass, traffic: isShare ? { share: amount / 100 } : { rps: amount } });
  };

  const setKind = (kind: string): void => {
    onChange({ ...requestClass, kind: kind === "write" ? "write" : "read" });
  };

  // A share and a rate are different quantities, so a change of unit restates the number.
  const setUnit = (unit: string): void => {
    onChange({ ...requestClass, traffic: unit === "share" ? { share: 0.5 } : { rps: 500 } });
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
          <NumberInput
            aria-label={`Share of ${name}`}
            min={0}
            step={isShare ? 5 : 100}
            value={text}
            onChange={(event) => {
              handleAmountChange(event.target.value);
            }}
            onBlur={resetText}
            className={cn(CELL_FIELD, "w-14 shrink-0 pr-1 font-mono")}
          />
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
