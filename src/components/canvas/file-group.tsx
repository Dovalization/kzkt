"use client";

import { useId } from "react";

import { SlipRow } from "./file-slips-dialog";

import type { FileLines } from "./use-file-slips";

type FileGroupProps = FileLines;

/**
 * The problems of the design file, in the Issues panel. They are about the text of the file and not
 * about the design, so they give no node a status.
 */
export function FileGroup({ slips, board, onRepair, onEntryChange }: FileGroupProps) {
  const headingId = useId();
  const rows = slips.map((slip) => ({ key: slip.keyPath.join("/"), slip }));

  return (
    <section aria-labelledby={headingId} className="flex flex-col pt-2 pb-1">
      <h3 id={headingId} className="px-3 text-xs font-medium text-muted-foreground">
        File
      </h3>
      <ul className="flex max-w-lg flex-col gap-3 py-1.5 pr-3 pl-6">
        {rows.map(({ key, slip }) => (
          <SlipRow
            key={key}
            slip={slip}
            board={board}
            onRepair={onRepair}
            onEntryChange={onEntryChange}
          />
        ))}
      </ul>
    </section>
  );
}
