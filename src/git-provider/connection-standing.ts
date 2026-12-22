import type { GitProviderConnection } from "@/git-provider/identity";
import type { ProviderRepository, RepositoryListing } from "@/git-provider/port";

/**
 * How a connection stands, for every screen that uses one. Each kind but `ready` has one thing that
 * helps, and a screen that worked it out again would sooner or later offer another one.
 */
export type ConnectionStanding =
  | { kind: "ready"; repositories: ProviderRepository[] }
  /** It works, and the person has chosen no repository for KZKT. */
  | { kind: "nothing-chosen" }
  /** The credential expired, or the Git provider refuses it. Only a reconnect helps. */
  | { kind: "refused" }
  /** A rate limit, an outage or a bad gateway. Only time helps. */
  | { kind: "no-answer" }
  /** This deployment has no client for it, so a reconnect is refused too. */
  | { kind: "not-served" };

/** Reads the credential, and then the list of repositories. No list is no answer to ask for one. */
export const toConnectionStanding = (
  credentialKind: GitProviderConnection["credential"]["kind"],
  listing: RepositoryListing | undefined,
): ConnectionStanding => {
  if (credentialKind === "unavailable") return { kind: "not-served" };
  if (credentialKind === "expired" || credentialKind === "revoked") return { kind: "refused" };
  if (listing === undefined || listing.kind === "unavailable") return { kind: "no-answer" };
  if (listing.kind === "unauthorized") return { kind: "refused" };

  const { repositories } = listing;
  return repositories.length === 0 ? { kind: "nothing-chosen" } : { kind: "ready", repositories };
};
