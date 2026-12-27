"use client";

import { useId, useRef } from "react";

import { SLIP_TEXTS } from "kzkt/design/format/slips";
import { FlagTriangleRight, Wrench } from "lucide-react";

import { toLinkedSubject } from "@/board/subject-links";
import { Button } from "@/components/ui/button";
import { InfoPopover } from "@/components/ui/info-hint";
import { SEVERITY_COLOUR, TEXT_TONE, WINDOW_RING_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { useDesign } from "./design-provider";
import { EntrySelect } from "./file-slips-dialog";
import { findBottomPanelTab } from "./find-bottom-panel-tab";
import { useInteractionStore } from "./interaction-provider";
import { IssueExplanation } from "./issue-explanation";
import {
  buildRemovedKeyRow,
  buildSlipRow,
  formatSlipLine,
  getSlipPlace,
  isDroppedOnSave,
} from "./slip-repair";
import { buildSubjectSelection, SubjectLink } from "./subject-link";

import type { FileLines } from "./use-file-slips";
import type { LinkedSubject } from "@/board/subject-links";
import type { FileSlip } from "kzkt/design/format/slips";

type FileGroupProps = FileLines;

interface FileRowProps extends Omit<FileLines, "slips"> {
  slip: FileSlip;
}

/**
 * The problems of the design file, in the Issues panel. They are about the text of the file and not
 * about the design, so they give no node a status.
 */
export function FileGroup({ slips, ...lines }: FileGroupProps) {
  const headingId = useId();
  const rows = slips.map((slip) => ({ key: slip.keyPath.join("/"), slip }));

  return (
    <section aria-labelledby={headingId} className="flex flex-col pt-2">
      <h3 id={headingId} className="px-3 pb-0.5 text-xs font-medium text-muted-foreground">
        File
      </h3>
      {rows.map(({ key, slip }) => (
        <FileRow key={key} slip={slip} {...lines} />
      ))}
    </section>
  );
}

/** One line of the file, as a row of Issues: its mark or its fix, the claim, why, and where. */
export function FileRow({ slip, board, isAsRead, onRepair, onEntryChange }: FileRowProps) {
  const interaction = useInteractionStore();
  const subject = useSlipSubject(slip);
  const wrenchRef = useRef<HTMLButtonElement>(null);
  const isKeyRemoved = isDroppedOnSave(slip) && !isAsRead;
  const buildRow = isKeyRemoved ? buildRemovedKeyRow : buildSlipRow;
  const { title, description, repairLabel } = buildRow(slip, board);
  const place = getSlipPlace(slip, board);
  const tone = SEVERITY_COLOUR.info;
  const texts = SLIP_TEXTS[slip.kind];

  const show = () => {
    if (subject) interaction.getState().setSelection(buildSubjectSelection(subject));
  };
  // The row goes with the repair, so the focus goes to the tab that the row was in.
  const applyRepair = () => {
    onRepair(slip);
    findBottomPanelTab()?.focus();
  };
  const handleEntryChange = (changed: FileSlip, nodeId: string) => {
    onEntryChange(changed, nodeId);
    findBottomPanelTab()?.focus();
  };
  const flag = <FlagTriangleRight aria-hidden className={cn("size-3.5", TEXT_TONE[tone])} />;

  return (
    <div className="group/row flex w-full items-center gap-2 py-1 pr-3 pl-3 hover:bg-accent/40">
      <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
        {repairLabel === undefined ? (
          flag
        ) : (
          <>
            <span className="absolute transition-opacity group-hover/row:opacity-0">{flag}</span>
            <button
              ref={wrenchRef}
              type="button"
              aria-label={`${repairLabel} for ${title.toLowerCase()}`}
              onClick={applyRepair}
              className="focus-ring absolute inset-0 inline-flex items-center justify-center rounded-sm text-foreground opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100"
            >
              <Wrench aria-hidden viewBox="2.17 1.08 20.75 20.75" className="size-3.5" />
            </button>
          </>
        )}
      </span>

      <button
        type="button"
        onClick={show}
        className="focus-ring min-w-0 truncate text-left text-sm text-foreground"
      >
        {title}
      </button>

      <InfoPopover
        buttonLabel={`Why ${title.toLowerCase()}`}
        popoverLabel={title}
        popoverClassName={cn(
          "max-h-(--available-height) w-96 gap-0 overflow-y-auto p-0",
          WINDOW_RING_TONE[tone],
        )}
      >
        {(close) => {
          const handleRepair = () => {
            close();
            applyRepair();
          };
          const link = subject && <SubjectLink subject={subject} onSelect={close} />;
          const fix =
            slip.kind === "unknown-entry" ? (
              <EntrySelect
                slip={slip}
                board={board}
                place={place}
                onEntryChange={handleEntryChange}
              />
            ) : (
              repairLabel !== undefined && (
                <Button variant="outline" size="sm" onClick={handleRepair}>
                  {repairLabel}
                </Button>
              )
            );
          return (
            <IssueExplanation
              severity="info"
              title={title}
              message={description}
              place={
                <span className="flex flex-col items-start gap-1">
                  {link}
                  <code className="font-mono wrap-anywhere">{formatSlipLine(slip)}</code>
                </span>
              }
              meaning={texts.meaning}
              howToFix={texts.howToFix}
              fix={fix}
            />
          );
        }}
      </InfoPopover>

      {subject && (
        <span className="ml-2 flex min-w-0 text-sm">
          <SubjectLink subject={subject} className="min-w-0 font-normal text-muted-foreground" />
        </span>
      )}
    </div>
  );
}

/** The node or the call that the line is in, where the design has it. */
const useSlipSubject = ({ keyPath }: FileSlip): LinkedSubject | undefined => {
  const nodes = useDesign((state) => state.design.nodes);
  const edges = useDesign((state) => state.design.edges);
  const [section, id = ""] = keyPath;

  if (section === "nodes" && nodes.some((node) => node.id === id)) {
    return toLinkedSubject("node", id);
  }
  if (section === "edges" && edges.some((edge) => edge.id === id)) {
    return toLinkedSubject("edge", id);
  }
  return undefined;
};
