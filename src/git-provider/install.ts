import type { GitProviderCapability } from "@/git-provider/identity";
import type { RepositoryListing } from "@/git-provider/port";

/**
 * The second consent, and the fact that decides whether it happened.
 *
 * Phase 29.5 leaves a GitHub connection at `identity`, and that is not a gap in
 * the flow — it is how a GitHub App works. **OAuth authorises and INSTALLATION
 * grants**, on two separate screens, and only the first happens at sign-in. So
 * a signed-in user has a credential that can prove who they are and can list no
 * repositories at all, which is a coherent state and the one everybody starts
 * in.
 *
 * GitLab has no equivalent: its OAuth grant is account-wide and arrives as
 * `repos` immediately (`config.ts`, `GRANTED_CAPABILITY`). That asymmetry is a
 * real difference between the products rather than a wrinkle here, so this
 * module is about GitHub and says so.
 */

/** What a deployment must register for the install step to be offerable. */
export interface InstallEnvironment {
  /**
   * The App's slug, which is the last segment of its public URL and is NOT its
   * client id. Absent on a deployment that registered an OAuth App rather than
   * an App, where there is nothing to install and the step is not offered.
   */
  AUTH_GITHUB_APP_SLUG?: string | undefined;
}

/**
 * Where to send somebody to grant repository access, or nothing.
 *
 * Built from the CONNECTION's host rather than a constant, because a
 * self-hosted Enterprise Server serves this path on its own domain — the same
 * reason `buildEndpoints` takes a host. `github.com/apps/<slug>/installations/new`
 * is a default, not a fact about GitHub Apps.
 */
export const buildInstallUrl = (
  environment: InstallEnvironment,
  host: string,
): string | undefined => {
  const slug = environment.AUTH_GITHUB_APP_SLUG;
  if (!slug) return undefined;

  return `https://${host}/apps/${encodeURIComponent(slug)}/installations/new`;
};

/**
 * The capability, DERIVED — never the one GitHub put in a query string.
 *
 * The install redirect comes back to a Setup URL carrying `installation_id` and
 * `setup_action`, and believing those would be believing a query string. It is
 * the same mistake the connect flow's `state` exists to prevent, and it fails
 * in a worse direction here: a forged `setup_action=install` would mark a
 * connection usable when it can read nothing, and the user meets that as a
 * repository list that is empty for no stated reason.
 *
 * So the answer is the one call that cannot lie: **a connection is `repos`
 * exactly when it can actually see a repository.** No flag to keep in step with
 * a fact, and the same call answers both this and the repository list, so the
 * derivation costs nothing the surface was not already spending.
 *
 * Zero repositories is `identity` on purpose. Somebody who completes the
 * install and grants access to nothing has authorised an App that can read
 * nothing, and telling them they are done would be telling them the wrong
 * thing.
 *
 * A listing that failed says nothing about what the credential may reach, so
 * the capability that the connection already holds stands.
 */
export const toCapability = (
  listing: RepositoryListing,
  heldCapability: GitProviderCapability,
): GitProviderCapability => {
  if (listing.kind !== "listed") return heldCapability;
  return listing.repositories.length > 0 ? "repositories" : "identity";
};
