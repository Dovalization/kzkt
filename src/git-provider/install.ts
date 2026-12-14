import type { GitProviderCapability } from "@/git-provider/identity";
import type { RepositoryListing } from "@/git-provider/port";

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

export const toCapability = (
  listing: RepositoryListing,
  heldCapability: GitProviderCapability,
): GitProviderCapability => {
  if (listing.kind !== "listed") return heldCapability;
  return listing.repositories.length > 0 ? "repositories" : "identity";
};
