import "server-only";

import { z } from "zod";

import { endpointsFor } from "@/git-provider/config";
import { NOT_MODIFIED } from "@/git-provider/port";
import { createGitHubClient } from "@/git-provider/storage/github/client";

import type { GitProviderConnection } from "@/git-provider/identity";
import type {
  FileContent,
  GitProviderPort,
  ReadResult,
  RepositorySummary,
  TreeListing,
} from "@/git-provider/port";
import type { Repository } from "@/git-provider/repository";

/**
 * GitHub, as the port sees it.
 *
 * Every response is parsed rather than asserted, for the reason `CLAUDE.md`
 * gives about anything from outside the process: this is the network, and a
 * shape that changed is a runtime failure either way — parsed, it fails saying
 * which field.
 *
 * The parsing is deliberately narrow. GitHub's repository object has eighty
 * fields and this reads four; taking more would be inventing a coupling to a
 * schema that is not ours, and every field taken is a field GitLab's adapter
 * has to find an equivalent for.
 */

const RepositoryResponse = z.object({
  full_name: z.string(),
  default_branch: z.string(),
  private: z.boolean(),
});

const InstallationsResponse = z.object({
  installations: z.array(z.object({ id: z.number() })),
});

const InstallationRepositories = z.object({ repositories: z.array(RepositoryResponse) });

const TreeResponse = z.object({
  truncated: z.boolean().optional(),
  tree: z.array(
    z.object({
      path: z.string(),
      // `commit` appears for a submodule, which is neither a file nor a folder
      // to anything here — kept out of the union rather than mapped to one of
      // them, so `scanForDesigns` cannot mistake one for a candidate.
      type: z.enum(["blob", "tree", "commit"]),
      sha: z.string(),
    }),
  ),
});

const ContentResponse = z.object({
  content: z.string(),
  encoding: z.literal("base64"),
  sha: z.string(),
});

const RefResponse = z.object({ object: z.object({ sha: z.string() }) });

/**
 * A port bound to one credential on one host.
 *
 * A factory rather than a class, and taking the CONNECTION rather than a token,
 * so exactly one place knows how a connection becomes a client — including that
 * the host decides the base URL. A caller holding a connection never has to
 * think about `api.github.com`.
 */
export function githubPort(connection: GitProviderConnection): GitProviderPort {
  if (connection.credential.status !== "active") {
    throw new Error("a port cannot be built on an expired credential");
  }

  const client = createGitHubClient({
    apiBaseUrl: endpointsFor(connection.gitProvider, connection.host).apiBaseUrl,
    accessToken: connection.credential.accessToken,
  });

  const repositoryOf = (response: z.infer<typeof RepositoryResponse>): RepositorySummary => ({
    repository: {
      gitProvider: connection.gitProvider,
      host: connection.host,
      projectPath: response.full_name,
    },
    defaultBranch: response.default_branch,
    isPrivate: response.private,
  });

  return {
    /**
     * Installations first, then each one's repositories.
     *
     * `GET /user/repos` would be simpler and would be wrong: it answers what
     * the USER can reach, and a GitHub App may only touch what it was installed
     * on. Listing repositories the app cannot read would put rows in front of
     * somebody that fail when clicked.
     *
     * This is also the call `capabilityFrom` derives from, which is why the
     * derivation costs nothing extra — the surface was already making it.
     */
    async listRepositories() {
      const installations = await client.get("/user/installations");
      if (installations.outcome !== "ok") return [];

      const parsed = InstallationsResponse.safeParse(installations.data);
      if (!parsed.success) return [];

      const perInstallation = await Promise.all(
        parsed.data.installations.map(async (installation) => {
          const answer = await client.getAll(
            `/user/installations/${installation.id}/repositories?per_page=100`,
            (body) => InstallationRepositories.safeParse(body).data?.repositories ?? [],
          );
          return answer.outcome === "ok" ? answer.data : [];
        }),
      );

      // One installation failing must not empty the list: a user with access
      // through two organisations should still see the one that answered.
      return perInstallation.flat().map(repositoryOf);
    },

    async listTree(repository: Repository, ref: string): Promise<TreeListing | undefined> {
      const answer = await client.get(
        `/repos/${repository.projectPath}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
      );
      // Every non-answer collapses to `undefined` here — no such repository,
      // no permission, budget exhausted — and that is deliberate: they are one
      // thing to the caller, which is "there is no listing", and telling a
      // 404 from a 403 for somebody else's repository is an enumeration
      // oracle the rest of this codebase already refuses to be.
      if (answer.outcome !== "ok") return undefined;

      const parsed = TreeResponse.safeParse(answer.data);
      if (!parsed.success) return undefined;

      return {
        entries: parsed.data.tree
          .filter((entry) => entry.type !== "commit")
          .map((entry) => ({
            path: entry.path,
            type: entry.type === "tree" ? ("tree" as const) : ("blob" as const),
            sha: entry.sha,
          })),
        // GitHub omits the field when it did not truncate.
        truncated: parsed.data.truncated ?? false,
      };
    },

    async readFile(
      repository: Repository,
      ref: string,
      path: string,
      etag?: string | undefined,
    ): Promise<ReadResult> {
      const answer = await client.get(
        `/repos/${repository.projectPath}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`,
        { etag },
      );

      if (answer.outcome === "not-modified") return NOT_MODIFIED;
      if (answer.outcome !== "ok") return null;

      const parsed = ContentResponse.safeParse(answer.data);
      // A directory answers 200 with an ARRAY, which fails this parse — which
      // is the right outcome and worth naming, because "not a file" and "no
      // such path" are the same thing to a caller asking for a file.
      if (!parsed.success) return null;

      const content: FileContent = {
        text: Buffer.from(parsed.data.content, "base64").toString("utf8"),
        blobSha: parsed.data.sha,
        etag: answer.etag,
      };
      return content;
    },

    async headOf(repository: Repository, ref: string): Promise<string | undefined> {
      const answer = await client.get(
        `/repos/${repository.projectPath}/git/ref/heads/${encodeURIComponent(ref)}`,
      );
      if (answer.outcome !== "ok") return undefined;

      const parsed = RefResponse.safeParse(answer.data);
      return parsed.success ? parsed.data.object.sha : undefined;
    },
  };
}

/**
 * Slashes survive; everything else in a segment is escaped.
 *
 * `encodeURIComponent` on the whole path would escape the separators and ask
 * GitHub for one file with slashes in its name. Per-segment is the only correct
 * version, and a file called `a b.yaml` is why it cannot simply be left alone.
 */
const encodePath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");
