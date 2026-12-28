"use client";

import { type ReactNode, useState } from "react";

import { CONFIG_FILE } from "kzkt/cli/config";
import { ChevronRight, TriangleExclamationPoint } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { findBottomPanelTab } from "./find-bottom-panel-tab";
import { SwitchIcon, useIgnoreSwitch } from "./ignore-controls";
import { STOP_IGNORING_ICON } from "./ignore-icons";
import { useIgnoredIssues } from "./issues-provider";
import { ON_THE_ROW } from "./on-the-row";

import type { IssueSubject } from "kzkt/simulation/output";

interface IgnoredGroupProps {
  count: number;
  /** How many of the rows the config file switches off. */
  fromConfigCount: number;
  /** The rows, drawn as those of an issue that counts. */
  children: ReactNode;
}

interface ConfigLinesProps {
  /** Why the config file cannot be used. */
  problem: string | undefined;
  notices: readonly string[];
  /** What to say about an entry of the design's own list. */
  designNotes: readonly string[];
}

interface IgnoredByProps {
  ruleId: string;
  title: string;
  /** The one node or call of the row, where the design switched the rule off there only. */
  place?: IssueSubject | undefined;
}

/**
 * What a row of the group is switched off for, and the press that takes it back where the design
 * switched it off. The app writes no config file, so the project's own have none.
 */
export function IgnoredBy({ ruleId, title, place }: IgnoredByProps) {
  const { ruleIds } = useIgnoredIssues();
  const { canSwitch, describePlace, stopIgnoring } = useIgnoreSwitch();
  const isFromConfig = ruleIds.has(ruleId);
  const inDesign = place === undefined ? "whole design" : `this ${toPlaceWord(place)}`;
  const tag = isFromConfig ? CONFIG_FILE : inDesign;

  // The row goes with the entry, so the focus goes to the tab that it was in.
  const handleStop = () => {
    findBottomPanelTab()?.focus();
    stopIgnoring(ruleId, place?.id);
  };

  return (
    <span className="ml-2 flex shrink-0 items-center gap-2">
      <Badge variant="outline" className="font-normal text-muted-foreground">
        {tag}
      </Badge>
      {!isFromConfig && canSwitch && (
        <SwitchIcon
          icon={STOP_IGNORING_ICON}
          label={`Stop ignoring ${title.toLowerCase()}${place === undefined ? "" : ` at ${describePlace(place)}`}`}
          tip="Stop ignoring"
          onPress={handleStop}
          className={ON_THE_ROW}
        />
      )}
    </span>
  );
}

const toPlaceWord = ({ kind }: IssueSubject): string => (kind === "edge" ? "call" : "node");

/**
 * The issues of the rules that the project switches off. Closed, because they count nowhere. The
 * app writes no config file, so the way back is the last line.
 */
export function IgnoredGroup({ count, fromConfigCount, children }: IgnoredGroupProps) {
  const [isOpen, setIsOpen] = useState(false);
  const toggle = () => {
    setIsOpen((wasOpen) => !wasOpen);
  };

  return (
    <section className="flex flex-col pt-2">
      <h3>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={toggle}
          className="focus-ring mx-2 inline-flex items-center gap-1 rounded-sm px-1 pb-0.5 text-xs font-medium text-muted-foreground"
        >
          Ignored ({count})
          <ChevronRight aria-hidden className={cn("size-3.5", isOpen && "rotate-90")} />
        </button>
      </h3>
      {isOpen && (
        <>
          {children}
          {fromConfigCount > 0 && (
            <p className="px-3 pt-1 pb-1.5 text-xs text-muted-foreground">
              <FileName name={CONFIG_FILE} /> switches{" "}
              {fromConfigCount === count ? "these" : "the ones marked with its name"} off. To switch
              one on again, remove its rule from the <FileName name="ignore" /> list.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** What the config file says that the board cannot take, or that it reads under a new name. */
export function ConfigLines({ problem, notices, designNotes }: ConfigLinesProps) {
  const lines = [
    ...(problem === undefined
      ? []
      : [
          `${problem.replace(/\.?$/, ".")} No rule is switched off on the board until the file is fixed.`,
        ]),
    ...notices.map((notice) => `${CONFIG_FILE}: ${notice}`),
    ...designNotes,
  ];

  return lines.map((line) => (
    <p key={line} className="flex items-start gap-2 px-3 pt-2 text-sm text-foreground">
      <TriangleExclamationPoint
        aria-hidden
        className={cn("mt-0.5 size-3.5 shrink-0", TEXT_TONE.warning)}
      />
      <span className="min-w-0">
        <WithCode text={line} />
      </span>
    </p>
  ));
}

const FileName = ({ name }: { name: string }) => <code className="font-mono">{name}</code>;

/** A sentence of the command line, with what it puts between backticks drawn as code. */
function WithCode({ text }: { text: string }) {
  return text
    .split("`")
    .map((part, index) =>
      index % 2 === 1 ? <FileName key={index} name={part} /> : <span key={index}>{part}</span>,
    );
}
