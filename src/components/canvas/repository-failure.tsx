"use client";

import { Button } from "@/components/ui/button";
import { needsAttention } from "@/workspace/local-repository-state";

import { useRepositoryBinding } from "./design-provider";
import { downloadBackup } from "./download-backup";

/** How the binding begins a failure to write, which a backup answers and a second try does not. */
const STORAGE_FAILURE_START = "Could not write to this browser's storage";

interface ProblemProps {
  text: string;
  /** The provider's own words, under the sentence that a person can act on. */
  detail?: string | undefined;
  actionName: string;
  onAction: () => void;
}

/**
 * What went wrong with the repository, and the button that answers it. A push with no live
 * connection has its own words, and a branch without this design says so where the form would be.
 */
export function RepositoryFailure() {
  const repository = useRepositoryBinding();
  if (!repository) return null;

  const { state, failure } = repository.snapshot;
  const isSaidElsewhere = state === "not-connected" || state === "absent";
  if (isSaidElsewhere) return null;
  if (!needsAttention(state)) return failure ? <p className="text-xs">{failure}</p> : null;

  const sync = (): void => {
    void repository.sync();
  };
  const handleBackup = (): void => {
    downloadBackup(repository);
  };

  if (state === "conflicted") {
    return (
      <Problem
        text={failure ?? "Edits not reapplied"}
        actionName="Choose a version"
        onAction={sync}
      />
    );
  }

  if (failure?.startsWith(STORAGE_FAILURE_START)) {
    return <Problem text={failure} actionName="Download backup" onAction={handleBackup} />;
  }

  return (
    <Problem
      text="Cannot reach the repository. Your changes are safe in this browser."
      detail={failure}
      actionName="Try again"
      onAction={sync}
    />
  );
}

function Problem({ text, detail, actionName, onAction }: ProblemProps) {
  return (
    <div className="flex flex-col gap-2">
      <p>{text}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      <Button variant="outline" size="sm" className="self-end" onClick={onAction}>
        {actionName}
      </Button>
    </div>
  );
}
