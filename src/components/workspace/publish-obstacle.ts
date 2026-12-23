import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { AppFailure } from "@/shared/errors/app-failure";
import { toAppError } from "@/shared/errors/to-app-error";

import type { ConnectionPlace, PublishTargets } from "@/app/designs/actions";
import type { ConnectionAction } from "@/components/git-provider/connection-link";
import type { AppError } from "@/shared/errors/app-error";

/** What the picker has, or has not yet, or could not get. */
export type Targets =
  | { kind: "unopened" }
  | { kind: "loading" }
  | { kind: "loaded"; listing: PublishTargets }
  /** Nobody is signed in, so there is no connection to ask. */
  | { kind: "signed-out" }
  | { kind: "failed"; error: AppError };

export type PublishStep = { label: string } & ({ kind: "sign-in" } | ConnectionAction);

/** What a person who has to act first is told, and the steps that clear it. */
export interface PublishObstacle {
  sentence: string;
  /** In order: the first is the one to take. Empty where only time or nothing helps. */
  steps: PublishStep[];
}

/** One provider's name, or your Git provider where there is none to name or more than one. */
const toProviderNames = (places: readonly ConnectionPlace[]): string => {
  const names = [...new Set(places.map(({ gitProvider }) => GIT_PROVIDER_NAME[gitProvider]))];
  return names.length === 1 && names[0] !== undefined ? names[0] : "your Git provider";
};

const toListingObstacle = (listing: PublishTargets): PublishObstacle | undefined => {
  if (listing.kind === "unconnected") {
    if (listing.connectable.length === 0) {
      return {
        sentence: "This deployment has no Git provider. Designs stay in this browser.",
        steps: [],
      };
    }
    return {
      sentence:
        "Connect a Git provider to publish this design. It stays in this browser until then.",
      steps: listing.connectable.map((place) => ({
        ...place,
        kind: "connect",
        label: `Connect ${GIT_PROVIDER_NAME[place.gitProvider]}`,
      })),
    };
  }

  if (listing.kind === "unauthorized") {
    const providerNames = toProviderNames(listing.refused);
    return {
      sentence: `${providerNames} refused this connection, so KZKT cannot list your repositories. Reconnect to use it again. Your design stays in this browser.`,
      steps: listing.refused.map((place) => ({
        ...place,
        kind: "connect",
        label: `Reconnect ${GIT_PROVIDER_NAME[place.gitProvider]}`,
      })),
    };
  }

  if (listing.kind === "unavailable" || listing.targets.length > 0) return undefined;
  const providerNames = toProviderNames(listing.choosable);
  return {
    sentence: `There is no repository to publish to yet. Add one on ${providerNames}.`,
    steps: listing.choosable.map((place) => ({
      ...place,
      kind: "choose-repositories",
      label: "Add repositories",
    })),
  };
};

/** Why there is no list of repositories, where the question itself failed. A second try can help. */
export const findListingError = (targets: Targets): AppError | undefined => {
  if (targets.kind === "failed") return targets.error;
  const isUnavailable = targets.kind === "loaded" && targets.listing.kind === "unavailable";
  return isUnavailable ? toAppError(new AppFailure("repository-unavailable")) : undefined;
};

/** Nothing while the answer is on its way, and nothing where there is a repository to pick. */
export const toPublishObstacle = (targets: Targets): PublishObstacle | undefined => {
  if (targets.kind === "loaded") return toListingObstacle(targets.listing);
  if (targets.kind === "signed-out") {
    return {
      sentence: "Sign in to publish this design. It stays in this browser.",
      steps: [{ kind: "sign-in", label: "Sign in" }],
    };
  }
  return undefined;
};
