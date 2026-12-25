"use client";

import { Button } from "@/components/ui/button";
import { FailureDetail } from "@/components/ui/failure-detail";
import { FailureAction } from "@/components/workspace/failure-action";
import { needsAttention } from "@/workspace/local-repository-state";

import { useDesignStore, useRepositoryBinding } from "./design-provider";
import { downloadBackup } from "./download-backup";
import { buildVersionsDiffer } from "./push-failure";
import { readRepository } from "./repository-origin";
import { syncAndSend } from "./sync-repository";

import type { BoundRepository } from "./design-provider";
import type { RepositoryProblem } from "./repository-snapshot";

const TITLE: Record<RepositoryProblem["step"], string> = {
  save: "Could not save the design in this browser",
  push: "Could not push the commits",
  sync: "Could not ask the repository",
};

interface ProblemProps {
  repository: BoundRepository;
  problem: RepositoryProblem;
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
  if (state === "behind") {
    const choice = buildVersionsDiffer();
    return <Problem repository={repository} problem={choice} />;
  }
  if (failure === undefined) return null;
  if (needsAttention(state)) return <Problem repository={repository} problem={failure} />;

  return (
    <p className="text-xs">
      {failure.error.reason} {failure.error.nextStep}
    </p>
  );
}

function Problem({ repository, problem: { step, error } }: ProblemProps) {
  const designStore = useDesignStore();
  const handleChoose = (): void => {
    // The conflict window opens on the answer. Where there is none, this panel says why.
    void repository.sync().catch(() => undefined);
  };
  const handleTryAgain = (): void => {
    void syncAndSend(repository);
  };
  const handleBackup = (): void => {
    downloadBackup(repository, designStore);
  };

  const origin = readRepository(repository.home.remote);
  const isUnsaved = step === "save";
  const isChoice = error.code === "versions-differ";
  const secondLine =
    isUnsaved || isChoice ? error.nextStep : "Your changes are safe in this browser.";
  const tryAgain = (
    <Button variant="outline" size="sm" onClick={handleTryAgain}>
      Try again
    </Button>
  );
  const choose = (
    <Button variant="outline" size="sm" onClick={handleChoose}>
      Choose a version
    </Button>
  );

  return (
    <div className="flex flex-col gap-2">
      <p>
        {error.reason} {secondLine}
      </p>
      <FailureDetail title={TITLE[step]} error={error} />
      <div className="self-end">
        {isUnsaved ? (
          <Button variant="outline" size="sm" onClick={handleBackup}>
            Download backup
          </Button>
        ) : (
          <FailureAction
            error={error}
            repository={origin}
            controls={{ retry: tryAgain, "choose-version": choose }}
          />
        )}
      </div>
    </div>
  );
}
