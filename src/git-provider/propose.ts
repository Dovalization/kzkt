import { GitProvider } from "./identity";

import type { GitProvider as GitProviderId } from "./identity";
import type { RepositoryOrigin } from "@/workspace/repository";

/**
 * Where to send somebody to propose the branch they are on.
 *
 * **KZKT does not open the pull request through the API, and that is the
 * decision rather than a limitation** — the same one `starter.ts` already made
 * about creating a repository, for the same reason. `POST /repos/{o}/{r}/pulls`
 * needs `pull_requests: write`, which on a GitHub App is declared on the App and
 * granted at INSTALLATION: adding it means every existing installation has to
 * approve a new permission before it takes effect, including everyone who
 * installed this to store a file. GitLab is the same shape in different
 * clothes — merge requests are the `api` scope, and `CONNECT_SCOPES.gitlab` is
 * `read_user write_repository`, so it is a fresh consent there too.
 *
 * A prefilled compare URL costs no permission at all and hands the person the
 * provider's own review UI, which is where they were going anyway. It works on
 * a self-hosted Enterprise Server or GitLab instance because the host is
 * already a variable here.
 *
 * **What it costs is the pull request's identity.** This app never learns the
 * number, so nothing here can key on it — no "your proposal is open" on the
 * board, no checks state, no merge button. That is the whole of the trade, and
 * `docs/MILESTONE-40.md` Step 3 declines to pay it: the person is one click
 * from the provider's own page, which shows all of it, updates without a poll
 * and needs no permission. Re-ask when something in the app actually needs the
 * number.
 */

/**
 * Which branch is being proposed into which. Two names, and deliberately not a
 * title or a body — see below.
 */
export interface ProposedChange {
  base: string;
  head: string;
}

/**
 * The provider's own "open a pull request" form, prefilled.
 *
 * **Here rather than on `GitProviderPort`.** The port's test is "can git answer
 * it?" — if yes it belongs in `workspace/storage/remote.ts` — and this fails a
 * different test: **nothing is asked of anybody.** It is a string built from a
 * host, a path and two branch names, with no credential and no network, so it
 * sits beside `install.ts` and `starter.ts` rather than behind an interface
 * with an adapter per provider.
 *
 * **No title and no body, which is a deletion rather than an omission.** Both
 * were passed at first, from `draftCommitMessage` — the sentence the commit form
 * shows — on the reasoning that what somebody wrote about their work should
 * travel with it. It cannot: that helper describes UNCOMMITTED work, and
 * `canPropose` requires everything committed and pushed, so the two are opposite
 * ends of one cycle. The prefill had two shapes and both were wrong. A clean
 * tree gave the fallback `Update design` — structurally, every time. A dirty one
 * gave a sentence about work that is NOT in the proposal, which is worse.
 *
 * The fix is to pass neither, because **the providers already do this and do it
 * better**. Verified on a two-commit branch: with `title=Update design` GitHub's
 * form said "Update design", and with the parameter absent it said "Sale prep
 * 2026" — the humanised branch name, which is its rule for several commits, and
 * the single commit's own subject when there is one. GitLab prefills the same
 * way. We were not adding a prefill; we were OVERRIDING a correct one.
 *
 * So the sentence does travel with the work. It travels in the commit, and the
 * provider reads it there — passing our own is what stopped it arriving. It also
 * kills the alternative fix before it starts: reading commits between the branch
 * and the base to build a better title would have reimplemented, worse, what the
 * page we are already sending people to does for free.
 *
 * Branch names are encoded because they may contain slashes, and both providers
 * accept `%2F` where a branch name goes.
 */
export const proposalUrl = (
  gitProvider: GitProvider,
  origin: RepositoryOrigin,
  change: ProposedChange,
): string => {
  const base = encodeURIComponent(change.base);
  const head = encodeURIComponent(change.head);

  if (gitProvider === "gitlab") {
    const parameters = new URLSearchParams({
      "merge_request[source_branch]": change.head,
      "merge_request[target_branch]": change.base,
    });

    return `https://${origin.host}/${origin.projectPath}/-/merge_requests/new?${parameters.toString()}`;
  }

  /*
   * `expand=1` opens the form itself rather than the comparison view, which is
   * the difference between landing on a page with a button and landing on the
   * thing the button opens.
   */
  return `https://${origin.host}/${origin.projectPath}/compare/${base}...${head}?expand=1`;
};

/**
 * Whether there is anything to propose.
 *
 * Three facts, all of them already on `LocalRepositorySnapshot`, and each one
 * is a different reason the answer is no:
 *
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
  unpushed: number;
}): boolean => state.branch !== state.defaultBranch && state.isOnRemote && state.unpushed === 0;

/**
 * What each provider calls one.
 *
 * **Segmenting once means segmenting everywhere.** The button said "Propose"
 * at first — neutral, a verb, and the word `docs/GIT-NATIVE.md`'s spine table
 * uses for this phase. That was defensible only while nothing else branched on
 * the provider. The moment the toast needed a noun it could not fake, the
 * argument for a neutral label collapsed: the map already exists, so using it
 * in the label costs nothing, and a label is what somebody reads BEFORE
 * clicking. "Propose this branch" was a euphemism for what actually happens,
 * and the page it opens says "Open a pull request" in GitHub's own words.
 *
 * The one place this cannot be neutral is the only place it matters: GitLab has
 * merge requests, and a tool that called them pull requests would be wrong
 * exactly where somebody checks its vocabulary against the page it just sent
 * them to.
 *
 * A NOUN rather than a whole phrase, because the two surfaces compose it
 * differently — `Open a pull request` on a control that is only an icon, and
 * `Open a pull request into main?` where there is room to name the target.
 *
 * The shape `GIT_PROVIDER_NAME` already set, kept here rather than in
 * `config.ts` because that file is about connecting — client ids, scopes,
 * hosts — and this is this feature's own vocabulary.
 */
const PROPOSAL_NOUN: Record<GitProviderId, string> = {
  github: "pull request",
  gitlab: "merge request",
};

/** A branch that can be proposed: where to go, and what that provider calls it. */
export interface Proposal {
  url: string;
  noun: string;
}

/**
 * The proposal for a branch, or `undefined` when there is nothing to propose.
 *
 * **One place, because there are two callers and they must not drift**: the
 * panel's button decides whether to render from this, and the toast after a
 * push decides whether to offer it. A URL built twice is a URL that is right
 * once.
 *
 * `GitProvider.safeParse` rather than a `=== "gitlab"` ternary, which is what
 * both call sites had. A remote's `gitProvider` is a `string` — it comes off a
 * route segment — and coercing an unrecognised one to GitHub would build a
 * confident link to the wrong host. This is the narrowing the rest of the app
 * already uses (`identity.ts`, the three `connect/` routes), and an unknown
 * provider correctly yields no offer at all.
 */
export const toProposal = (input: {
  remote: { gitProvider: string; host: string; projectPath: string; defaultBranch: string };
  branch: string | undefined;
  isOnRemote: boolean;
  unpushed: number;
}): Proposal | undefined => {
  const gitProvider = GitProvider.safeParse(input.remote.gitProvider);
  if (!gitProvider.success || input.branch === undefined) return undefined;

  const isProposable = canPropose({
    branch: input.branch,
    defaultBranch: input.remote.defaultBranch,
    isOnRemote: input.isOnRemote,
    unpushed: input.unpushed,
  });
  const change = { base: input.remote.defaultBranch, head: input.branch };

  return isProposable
    ? {
        url: proposalUrl(gitProvider.data, input.remote, change),
        noun: PROPOSAL_NOUN[gitProvider.data],
      }
    : undefined;
};
