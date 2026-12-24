import { sceneHref } from "@/app/scenes";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { buildRepositoryUrl, type Repository } from "@/git-provider/repository";

import type { AppError, AppErrorAction } from "@/shared/errors/app-error";

/**
 * Where a step goes. `app` is a page of this app, `flow` a Route Handler that redirects to a Git
 * provider and comes back, and `tab` a page of somebody else.
 */
export interface FailureLink {
  label: string;
  href: string;
  opens: "app" | "flow" | "tab";
}

export interface FailurePlace {
  error: AppError;
  /** The repository that the step was for. Nothing where the step was in this browser alone. */
  repository?: Repository | undefined;
  /** The page that the message is on shows that repository already. */
  isOnRepositoryPage?: boolean;
}

export type FailureLinks = Partial<Record<AppErrorAction, FailureLink>>;

const listRepositoryLinks = (
  repository: Repository,
  { error, isOnRepositoryPage }: FailurePlace,
  returnTo: string,
): FailureLinks => {
  const { gitProvider, host, projectPath } = repository;
  const name = GIT_PROVIDER_NAME[gitProvider];
  const connectLabel = error.code === "not-connected" ? "Connect" : "Reconnect";

  return {
    reconnect: {
      label: `${connectLabel} ${name}`,
      href: sceneHref.connect(gitProvider, host, returnTo),
      opens: "flow",
    },
    // GitLab has no list of repositories to add to: a role on the project decides.
    ...(gitProvider === "github" && {
      "add-repositories": {
        label: "Add repositories",
        href: sceneHref.chooseRepositories(gitProvider, host, returnTo),
        opens: "flow",
      },
    }),
    ...(!isOnRepositoryPage && {
      "open-repository": {
        label: "Open repository",
        href: sceneHref.repository(host, projectPath),
        opens: "app",
      },
    }),
    "open-on-git-provider": {
      label: `Open on ${name}`,
      href: buildRepositoryUrl(repository),
      opens: "tab",
    },
  };
};

/** The steps that are an address, for a message in a window and for a toast. */
export const listFailureLinks = (place: FailurePlace, returnTo: string): FailureLinks => ({
  "sign-in": { label: "Sign in", href: sceneHref.signIn(returnTo), opens: "app" },
  ...(place.repository && listRepositoryLinks(place.repository, place, returnTo)),
});
