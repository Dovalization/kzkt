"use client";

import { useId } from "react";

import { Check, ChevronDown } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { OptionText } from "@/components/ui/option-text";

import { toSourceMark } from "./edge-fields";
import { SOURCE } from "./figure-source";

import type { FigureSource } from "./figure-source";
import type { Edge } from "kzkt/design/design";

export type EdgeCall = "sync" | "async" | "awaited";

const CALLS = [
  { value: "sync", label: "Synchronous", help: "The caller waits." },
  {
    value: "async",
    label: "Asynchronous",
    help: "The caller does not wait.",
    caveat: "Not counted: a backlog, and data that arrives late.",
  },
  {
    value: "awaited",
    label: "Awaited",
    help: "Asynchronous, and the caller waits for a reply.",
    caveat: "Not counted: a backlog, and the order of messages.",
  },
] as const satisfies readonly { value: EdgeCall; label: string; help: string; caveat?: string }[];

export const toEdgeCall = ({ mode, awaited }: Pick<Edge, "mode" | "awaited">): EdgeCall =>
  mode === "async" && awaited === true ? "awaited" : mode;

/** The name of an edge's call, as the menu writes it. */
export const getCallLabel = (edge: Pick<Edge, "mode" | "awaited">): string => {
  const call = toEdgeCall(edge);
  return CALLS.find((each) => each.value === call)?.label ?? call;
};

const isEdgeCall = (value: unknown): value is EdgeCall =>
  CALLS.some((call) => call.value === value);

interface EdgeCallMenuProps {
  value: EdgeCall;
  onValueChange: (value: EdgeCall) => void;
  /** Where the call came from, when an import set it. */
  source: FigureSource | undefined;
  /** Removes the import's mark and keeps the call. */
  onConfirm: () => void;
}

/** The edge's call as a pill in its header. It opens the list of the three calls. */
export function EdgeCallMenu({ value, onValueChange, source, onConfirm }: EdgeCallMenuProps) {
  const sourceId = useId();
  const listId = useId();
  const current = CALLS.find((call) => call.value === value) ?? CALLS[0];
  const mark = toSourceMark(source);
  const sourceText = mark !== undefined && source !== undefined ? SOURCE[source] : undefined;
  const describedBy = sourceText ? sourceId : undefined;
  const sourceSentence = sourceText && `${sourceText.label}. ${sourceText.explains}`;
  const confirmText = `Confirm ${current.label}`;
  const triggerName = `Call: ${current.label}`;

  const handleCallChange = (next: unknown): void => {
    if (isEdgeCall(next) && next !== value) onValueChange(next);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={triggerName}
        aria-describedby={describedBy}
        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-border pr-1.5 pl-2.5 text-xs font-medium whitespace-nowrap outline-none hover:bg-accent/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-[popup-open]:bg-accent"
      >
        {current.label}
        {mark}
        <ChevronDown aria-hidden className="size-3 text-muted-foreground" />
      </DropdownMenuTrigger>
      {sourceText && (
        <span id={sourceId} hidden>
          Source: {sourceSentence}
        </span>
      )}
      <DropdownMenuContent className="w-72">
        <DropdownMenuRadioGroup value={value} onValueChange={handleCallChange}>
          {CALLS.map((call) => {
            const helpId = `${listId}-${call.value}`;
            return (
              <DropdownMenuRadioItem
                key={call.value}
                value={call.value}
                closeOnClick
                aria-label={call.label}
                aria-describedby={helpId}
                className="py-1.5"
              >
                <OptionText {...call} descriptionId={helpId} />
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        {sourceText && (
          <>
            <DropdownMenuSeparator />
            <p className="flex items-start gap-1.5 px-1.5 py-1 text-xs text-muted-foreground">
              {mark}
              {sourceSentence}
            </p>
            <DropdownMenuItem onClick={onConfirm}>
              <Check aria-hidden />
              {confirmText}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
