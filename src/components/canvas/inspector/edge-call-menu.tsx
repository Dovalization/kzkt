"use client";

import { useId } from "react";

import { ChevronDown } from "lucide-react";

import { ChooseMenu, ChooseTrigger } from "@/components/ui/choose-menu";

import { toSourceMark } from "./edge-fields";
import { SOURCE } from "./figure-source";

import type { FigureSource } from "./figure-source";
import type { ChooseEntry } from "@/components/ui/choose-menu";
import type { Edge } from "kzkt/design/design";

export type EdgeCall = "sync" | "async" | "awaited";

const CALLS = [
  { value: "sync", label: "Synchronous", help: "The caller waits." },
  { value: "async", label: "Asynchronous", help: "The caller does not wait." },
  {
    value: "awaited",
    label: "Awaited",
    help: "Asynchronous, and the caller waits for a reply.",
  },
] as const satisfies readonly { value: EdgeCall; label: string; help: string }[];

const CALL_NOTE =
  "Not counted for asynchronous and awaited calls: a backlog, data that arrives late, and the order of messages.";

const CALL_ENTRIES = CALLS.map((call): ChooseEntry<EdgeCall> => ({
  value: call.value,
  name: call.label,
  line: call.help,
}));

export const toEdgeCall = ({ mode, awaited }: Pick<Edge, "mode" | "awaited">): EdgeCall =>
  mode === "async" && awaited === true ? "awaited" : mode;

/** The name of an edge's call, as the menu writes it. */
export const getCallLabel = (edge: Pick<Edge, "mode" | "awaited">): string => {
  const call = toEdgeCall(edge);
  return CALLS.find((each) => each.value === call)?.label ?? call;
};

interface EdgeCallMenuProps {
  value: EdgeCall;
  onValueChange: (value: EdgeCall) => void;
  /** Where the call came from, when an import set it. The edge's "Call" line confirms it. */
  source: FigureSource | undefined;
}

/** The edge's call as a pill in its header. It opens the list of the three calls. */
export function EdgeCallMenu({ value, onValueChange, source }: EdgeCallMenuProps) {
  const sourceId = useId();
  const current = CALLS.find((call) => call.value === value) ?? CALLS[0];
  const mark = toSourceMark(source);
  const sourceText = mark !== undefined && source !== undefined ? SOURCE[source] : undefined;
  const describedBy = sourceText ? sourceId : undefined;
  const sourceSentence = sourceText && `${sourceText.label}. ${sourceText.explains}`;
  const triggerName = `Call: ${current.label}`;

  return (
    <>
      <ChooseMenu
        value={value}
        entries={CALL_ENTRIES}
        onValueChange={onValueChange}
        note={CALL_NOTE}
      >
        <ChooseTrigger
          aria-label={triggerName}
          aria-describedby={describedBy}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-border pr-1.5 pl-2.5 text-xs font-medium whitespace-nowrap outline-none hover:bg-accent/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-[popup-open]:bg-accent"
        >
          {current.label}
          {mark}
          <ChevronDown aria-hidden className="size-3 text-muted-foreground" />
        </ChooseTrigger>
      </ChooseMenu>
      {sourceText && (
        <span id={sourceId} hidden>
          Source: {sourceSentence}
        </span>
      )}
    </>
  );
}
