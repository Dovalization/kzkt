import { describe, expect, it } from "vitest";

import { buildProposalUrl, canPropose, getProposalNoun, toProposal } from "@/git-provider/propose";

import type { Repository } from "@/workspace/repository";

/**
 * The compare URL, and when a card offers one.
 *
 * **A string is the whole feature**, which is the point rather than a
 * shortcut: opening a pull request through the API needs `pull_requests: write`
 * on the App, granted at INSTALLATION, so every existing installation would
 * have to re-consent before anything worked. Phase 40 issue 3.
 */

const github: Repository = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/designs",
};

const change = { baseBranch: "main", head: "sale-prep-2026" };

describe("buildProposalUrl", () => {
  it("opens GitHub's own form rather than the comparison view", () => {
    const url = new URL(buildProposalUrl("github", github, change));

    expect(url.pathname).toBe("/acme/designs/compare/main...sale-prep-2026");
    // Without `expand`, this lands on a page with a button rather than on the
    // thing the button opens.
    expect(url.searchParams.get("expand")).toBe("1");
  });

  /*
   * **The title is the provider's to write, and passing one made it worse.**
   *
   * `buildDraftCommitMessage` was passed here at first, on the reasoning that the
   * sentence somebody wrote about their work should travel with it. It cannot:
   * that describes UNCOMMITTED work and this button requires everything pushed,
   * so it is empty by construction — the form arrived saying `Update design`
   * every time.
   *
   * Measured on a real two-commit branch: with the parameter, GitHub's form
   * said "Update design"; without it, "Sale prep 2026". We were overriding a
   * correct prefill with a worse one, so the fix was to pass neither.
   */
  it("leaves the title and body to the provider, which reads the commits", () => {
    const url = new URL(buildProposalUrl("github", github, change));

    expect(url.searchParams.get("title")).toBeNull();
    expect(url.searchParams.get("body")).toBeNull();
  });

  it("speaks GitLab's merge request form", () => {
    const url = new URL(
      buildProposalUrl("gitlab", { ...github, gitProvider: "gitlab", host: "gitlab.com" }, change),
    );

    expect(url.pathname).toBe("/acme/designs/-/merge_requests/new");
    expect(url.searchParams.get("merge_request[source_branch]")).toBe(change.head);
    expect(url.searchParams.get("merge_request[target_branch]")).toBe(change.baseBranch);
    // Same reasoning as GitHub's: GitLab prefills from the commits too.
    expect(url.searchParams.get("merge_request[title]")).toBeNull();
  });

  /*
   * The host is a variable everywhere in this module for one reason: a
   * self-hosted Enterprise Server or GitLab instance serves these paths on its
   * own domain, and a link to github.com is not reachable from it.
   */
  it("stays on a self-hosted instance's own domain", () => {
    const url = buildProposalUrl("github", { ...github, host: "git.acme.internal" }, change);

    expect(url.startsWith("https://git.acme.internal/acme/designs/compare/")).toBe(true);
  });

  // Branch names take slashes, and a raw one would end the path segment early.
  it("encodes a branch name that carries a slash", () => {
    const url = buildProposalUrl("github", github, { ...change, head: "feat/read-replica" });

    expect(url).toContain("compare/main...feat%2Fread-replica");
  });
});

describe("canPropose", () => {
  const ready = {
    branch: "sale-prep-2026",
    defaultBranch: "main",
    isOnRemote: true,
    commitsAhead: 0,
  };

  it("offers a pushed branch that is not the default", () => {
    expect(canPropose(ready)).toBe(true);
  });

  it("says no on the default branch, where the work already is", () => {
    expect(canPropose({ ...ready, branch: "main" })).toBe(false);
  });

  // A compare URL against a branch the provider does not have is an error page.
  it("says no before the remote has ever seen the branch", () => {
    expect(canPropose({ ...ready, isOnRemote: false })).toBe(false);
  });

  /*
   * The worst of the three, because it looks like it worked: the form opens
   * against a head that is missing the very work being proposed.
   */
  it("says no while commits sit here and nowhere else", () => {
    expect(canPropose({ ...ready, commitsAhead: 2 })).toBe(false);
  });
});

/**
 * The one place both callers go through.
 *
 * The panel's button and the toast after a push each decide whether there is
 * anything to offer, and each built the URL itself — including a
 * `=== "gitlab" ? …` narrowing that coerced every unrecognised provider to
 * GitHub. A URL built twice is a URL that is right once.
 */
describe("toProposal", () => {
  const remote = {
    gitProvider: "github",
    host: "github.com",
    projectPath: "acme/designs",
    defaultBranch: "main",
  };
  const pushed = { branch: "sale-prep-2026", isOnRemote: true, commitsAhead: 0 };

  it("gives a URL when there is something to propose", () => {
    expect(toProposal({ remote, ...pushed })?.url).toContain("compare/main...sale-prep-2026");
  });

  /*
   * **The noun is the provider's, the verb is ours.** "Propose" is neutral and
   * is what the button says; the noun cannot be, because GitLab has merge
   * requests — and the toast said "pull request" to a GitLab user until this
   * existed, which is wrong in the one place somebody checks our vocabulary
   * against the page we just sent them to.
   */
  it("names a proposal the way the provider does", () => {
    expect(toProposal({ remote, ...pushed })?.noun).toBe("pull request");
    expect(toProposal({ remote: { ...remote, gitProvider: "gitlab" }, ...pushed })?.noun).toBe(
      "merge request",
    );
  });

  it("gives nothing on a branch with no commits behind it", () => {
    expect(toProposal({ remote, ...pushed, branch: undefined })).toBeUndefined();
  });

  it("gives nothing when there is nothing to propose", () => {
    expect(toProposal({ remote, ...pushed, commitsAhead: 3 })).toBeUndefined();
  });

  /*
   * A remote's `gitProvider` is a `string` — it comes off a route segment — and
   * the ternary this replaced would have built a confident GitHub link for it.
   */
  it("offers nothing for a provider it does not recognise", () => {
    expect(
      toProposal({ remote: { ...remote, gitProvider: "bitbucket" }, ...pushed }),
    ).toBeUndefined();
  });
});

describe("getProposalNoun", () => {
  it("has the word of each provider, and none for a design with no remote or an unknown one", () => {
    expect([getProposalNoun("github"), getProposalNoun("gitlab")]).toEqual([
      "pull request",
      "merge request",
    ]);
    expect(getProposalNoun(undefined)).toBeUndefined();
    expect(getProposalNoun("sourcehut")).toBeUndefined();
  });
});
