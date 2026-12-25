import { toast, toNamedMessage } from "@/components/ui/toast";
import { showFailure } from "@/components/workspace/show-failure";
import { toProposal } from "@/git-provider/propose";

import { COMMIT_ACTION } from "./git-panel-request";
import { readRepositoryError } from "./repository-origin";

import type { BoundRepository } from "./design-provider";

/**
 * The one exchange with the remote, for the Sync control and for the button of a problem. It takes
 * first and sends second, which is git's own order: pushing onto a branch that has moved is rejected,
 * and taking first is what makes the push a fast-forward. A `refused` sync stops there rather than
 * pushing anyway, because the send would fail for the same reason the take did.
 */

/**
 * What a sync did, in the words somebody needs.
 *
 * A refusal is the one that matters and the one a bare "nothing happened" would
 * hide: the remote HAS moved and this copy has work of its own. `buildRefusal`
 * says which work, since the two kinds need different next steps.
 */
const SYNC_SAID: Record<"current" | "updated", Parameters<typeof toast.add>[0]> = {
  current: { title: "Already up to date", type: "success" },
  updated: { title: "Took the repository's newer version", type: "success" },
};

/**
 * Why the sync refused, from what the copy holds. Neither kind is fixed by a push: the remote is ahead,
 * so the conflict dialog is where both go next.
 */
const buildRefusal = (snapshot: BoundRepository["snapshot"]): Parameters<typeof toast.add>[0] => ({
  title: "Could not sync",
  type: "error",
  // With nothing to commit there is no next step here: a divergence with two versions to choose
  // from opens its own dialog, and never comes to this message.
  ...(snapshot.changes.length > 0
    ? {
        description: "Commit your changes first.",
        actionProps: COMMIT_ACTION,
      }
    : { description: "Both sides have commits." }),
});

/**
 * The moment a branch becomes proposable, said out loud.
 *
 * Called from the COMMIT path as well as the sync one: `BoundRepository.commit` pushes, so by the time
 * anybody presses sync there is usually nothing left to send. Sync keeps its call for a push that
 * failed and is being retried.
 *
 * **Guarded on `reached`, never on the snapshot.** The snapshot in scope was captured before the push,
 * so it still says work is outstanding, and a failed push must not be followed by an offer to propose
 * what did not arrive.
 */
export const offerToPropose = (repository: BoundRepository | null, reached: boolean) => {
  const remote = repository?.home.remote;
  if (!reached || remote === undefined) return;

  const branch = repository?.snapshot.branch;
  const proposal = toProposal({
    remote,
    branch,
    // The push is the evidence: it landed, so the remote has this branch and
    // nothing is left behind.
    isOnRemote: true,
    commitsAhead: 0,
  });
  if (proposal === undefined) return;

  toast.add({
    ...(branch === undefined
      ? { title: "Pushed the branch" }
      : toNamedMessage({ action: "Pushed", name: branch, thing: "the branch" })),
    type: "success",
    actionProps: {
      // The provider's own noun, because the page this opens uses it — and on
      // GitLab a "pull request" is simply the wrong word.
      children: `Open a ${proposal.noun}`,
      onClick: () => {
        window.open(proposal.url, "_blank", "noopener,noreferrer");
      },
    },
  });
};

export const syncAndSend = async (repository: BoundRepository): Promise<void> => {
  try {
    const taken = await repository.sync();
    // A refusal is not a reason to try the other direction: it means the branch moved under work
    // that is still here, which is what a push would be rejected for as well. The conflict dialog
    // opens on a divergence and says why, so no toast over it. A refusal with no dialog needs one.
    if (taken === "diverged" || taken === "stopped") return;
    if (taken === "refused") {
      toast.add(buildRefusal(repository.snapshot));
      return;
    }

    if (repository.snapshot.commitsAhead === 0) {
      toast.add(SYNC_SAID[taken]);
      return;
    }

    offerToPropose(repository, await repository.push());
  } catch (error) {
    const tryAgain = { children: "Try again", onClick: () => void syncAndSend(repository) };
    showFailure({
      title: "Could not sync",
      ...readRepositoryError(error, repository),
      steps: { retry: tryAgain },
    });
  }
};
