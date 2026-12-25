import { GitBranch, HardDrive } from "lucide-react";

import { RowMeta } from "@/components/ui/list-row";

import type { DesignStanding } from "@/workspace/storage/listed-designs";

interface DesignMarksProps {
  standing: DesignStanding;
}

const WORK = { uncommitted: "Uncommitted", "not-pushed": "Not pushed" } as const;

/** What of a design is not as the provider has it. Nothing for one that is. */
export function DesignMarks({ standing: { work, place, branch } }: DesignMarksProps) {
  return (
    <>
      {branch !== undefined && (
        <RowMeta>
          <GitBranch aria-hidden className="size-3.5" />
          {branch}
        </RowMeta>
      )}
      {place === "only-here" && (
        <RowMeta>
          <HardDrive aria-hidden className="size-3.5" />
          Only in this browser
        </RowMeta>
      )}
      {place === "deleted-at-provider" && <RowMeta>Deleted in the repository</RowMeta>}
      {/* A design that is only here is in no push, so a second mark would say it twice. */}
      {work !== undefined && place !== "only-here" && <RowMeta>{WORK[work]}</RowMeta>}
    </>
  );
}
