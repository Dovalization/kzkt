import "server-only";

import { toConnectionStanding } from "@/git-provider/connection-standing";
import { buildInstallUrl } from "@/git-provider/install";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
import { env } from "@/shared/infra/env";

import type { ConnectionStanding } from "@/git-provider/connection-standing";
import type { GitProviderConnection } from "@/git-provider/identity";

/** Asks the Git provider how a connection stands. A dead credential is not sent to it. */
export const fetchConnectionStanding = async (
  connection: GitProviderConnection,
): Promise<ConnectionStanding> =>
  toConnectionStanding(
    connection.credential.kind,
    await createGitProviderPort(connection)?.listRepositories(),
  );

/**
 * Whether the Git provider has a page where a person chooses the repositories. GitLab has none, and
 * neither has a deployment that registered an OAuth App.
 */
export const canChooseRepositories = ({
  gitProvider,
  host,
}: Pick<GitProviderConnection, "gitProvider" | "host">): boolean =>
  gitProvider === "github" && buildInstallUrl(env, host) !== undefined;
