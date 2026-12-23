"use client";

import { Button } from "@/components/ui/button";
import { needsAttention } from "@/workspace/local-repository-state";

import { useRepositoryBinding } from "./design-provider";
import { downloadBackup } from "./download-backup";
import { STORAGE_FAILURE_START } from "./repository-snapshot";
import { syncAndSend } from "./sync-repository";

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
  // A push that the remote refused: it holds work this copy does not, and the user chooses.
  const isChoiceOpen = state === "behind";
  if (!needsAttention(state) && !isChoiceOpen) {
    return failure ? <p className="text-xs">{failure}</p> : null;
  }

  const sync = (): void => {
    void repository.sync();
  };
  const handleTryAgain = (): void => {
    void syncAndSend(repository);
  };
  const handleBackup = (): void => {
    downloadBackup(repository);
  };

  if (isChoiceOpen) {
    return (
      <Problem
        text={failure ?? "The repository has work that this browser does not."}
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
      onAction={handleTryAgain}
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
