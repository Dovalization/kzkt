import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { Repository } from "@/git-provider/repository";
import { readCaughtError } from "@/shared/errors/to-app-error";

import type { BoundRepository } from "./design-provider";
import type { RemoteHome } from "@/app/scenes";
import type { AppError } from "@/shared/errors/app-error";
import type { AppErrorFacts } from "@/shared/errors/catalogue";

type RemoteAddress = Pick<RemoteHome, "gitProvider" | "host" | "projectPath">;

/** The repository at the Git provider, for the words and the steps of an error. */
export const readRepository = (remote: RemoteAddress | undefined): Repository | undefined =>
  Repository.safeParse(remote).data;

/** What the words of an error can name. */
export const readErrorFacts = (
  remote: RemoteAddress | undefined,
  branch: string,
): AppErrorFacts => {
  const repository = readRepository(remote);
  return { gitProviderName: repository && GIT_PROVIDER_NAME[repository.gitProvider], branch };
};

/** What a repository-backed design was asked to do and could not, for `showFailure`. */
export const readRepositoryError = (
  thrown: unknown,
  { home, snapshot }: BoundRepository,
): { error: AppError; repository: Repository | undefined } => ({
  error: readCaughtError(thrown, readErrorFacts(home.remote, snapshot.branch)),
  repository: readRepository(home.remote),
});
