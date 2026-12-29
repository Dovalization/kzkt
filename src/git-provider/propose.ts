import { GitProvider } from "./identity";

import type { Repository } from "@/workspace/repository";

/**
 * Which branch is being proposed into which. Two names, and deliberately not a
 * title or a body: the provider prefills both from the commits, and a title of
 * ours overrode that. Phase 40 records it.
 */
export interface ProposedChange {
  baseBranch: string;
  head: string;
}

export const buildProposalUrl = (
  gitProvider: GitProvider,
  origin: Repository,
  change: ProposedChange,
): string => {
  const baseBranch = encodeURIComponent(change.baseBranch);
  const head = encodeURIComponent(change.head);

  if (gitProvider === "gitlab") {
    const parameters = new URLSearchParams({
      "merge_request[source_branch]": change.head,
      "merge_request[target_branch]": change.baseBranch,
    });

    return `https://${origin.host}/${origin.projectPath}/-/merge_requests/new?${parameters.toString()}`;
  }

  /*
   * `expand=1` opens the form itself rather than the comparison view, which is
   * the difference between landing on a page with a button and landing on the
   * thing the button opens.
   */
  return `https://${origin.host}/${origin.projectPath}/compare/${baseBranch}...${head}?expand=1`;
};

/**
 * - **On the default branch.** There is no branch to propose; the work is
 *   already where a proposal would land.
 * - **The remote has never seen it.** A compare URL against a branch the
 *   provider does not have renders an error page, so the honest order is push
 *   first, and the panel already offers that.
 * - **Commits sit here and nowhere else.** The form would open against a head
 *   that is missing the very work being proposed — the worst of the three,
 *   because it looks like it worked.
 */
export const canPropose = (state: {
  branch: string;
  defaultBranch: string | undefined;
  isOnRemote: boolean;
  commitsAhead: number;
}): boolean => state.branch !== state.defaultBranch && state.isOnRemote && state.commitsAhead === 0;

const PROPOSAL_NOUN: Record<GitProvider, string> = {
  github: "pull request",
  gitlab: "merge request",
};

/** What a provider calls a proposed change, where the name of the provider is one of ours. */
export const getProposalNoun = (gitProvider: string | undefined): string | undefined => {
  const known = GitProvider.safeParse(gitProvider);
  return known.success ? PROPOSAL_NOUN[known.data] : undefined;
};

/** A branch that can be proposed: where to go, and what that provider calls it. */
export interface Proposal {
  url: string;
  noun: string;
}

/**
 * The proposal for a branch, or `undefined` when there is nothing to propose.
 *
 * `GitProvider.safeParse` rather than a `=== "gitlab"` ternary. A remote's
 * `gitProvider` is a `string` — it comes off a route segment — and coercing an
 * unrecognised one to GitHub would build a confident link to the wrong host.
 * An unknown provider correctly yields no offer at all.
 */
export const toProposal = (input: {
  remote: { gitProvider: string; host: string; projectPath: string; defaultBranch: string };
  branch: string | undefined;
  isOnRemote: boolean;
  commitsAhead: number;
}): Proposal | undefined => {
  const gitProvider = GitProvider.safeParse(input.remote.gitProvider);
  if (!gitProvider.success || input.branch === undefined) return undefined;

  const isProposable = canPropose({
    branch: input.branch,
    defaultBranch: input.remote.defaultBranch,
    isOnRemote: input.isOnRemote,
    commitsAhead: input.commitsAhead,
  });
  const change = { baseBranch: input.remote.defaultBranch, head: input.branch };

  return isProposable
    ? {
        url: buildProposalUrl(gitProvider.data, input.remote, change),
        noun: PROPOSAL_NOUN[gitProvider.data],
      }
    : undefined;
};
