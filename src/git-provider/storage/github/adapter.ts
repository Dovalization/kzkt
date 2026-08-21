import "server-only";

import { z } from "zod";

import { endpointsFor } from "@/git-provider/config";
import { NOT_MODIFIED } from "@/git-provider/port";
import { createGitHubClient } from "@/git-provider/storage/github/client";

import type { GitProviderConnection } from "@/git-provider/identity";
import type {
  CommitRequest,
  CommitResult,
  FileContent,
  GitProviderPort,
  ReadResult,
  RepositorySummary,
  TreeListing,
} from "@/git-provider/port";
import type { Repository } from "@/git-provider/repository";
import type { GitHubResult } from "@/git-provider/storage/github/client";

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

const CommitResponse = z.object({ sha: z.string(), tree: z.object({ sha: z.string() }) });
const TreeCreated = z.object({ sha: z.string() });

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
      // Paginated like everything else. Rare to matter — thirty installations
      // is a lot — and it is one line here versus a bug that only appears for
      // somebody in many organisations, which is exactly the person whose
      // repositories are hardest to debug remotely.
      const installations = await client.getAll(
        "/user/installations?per_page=100",
        (body) => InstallationsResponse.safeParse(body).data?.installations ?? [],
      );
      if (installations.outcome !== "ok") return [];

      const perInstallation = await Promise.all(
        installations.data.map(async (installation) => {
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

    /**
     * Three content-generating requests, and two reads in front of them.
     *
     * GitHub's Contents API writes one file per commit, so three files that
     * must land together need the Git Data API: create a tree, create a commit,
     * move the ref. That is the whole reason the cadence arithmetic in
     * `docs/MILESTONE-31.md` is per REQUEST — a 30-second commit is 3 of the
     * 500 an hour, not 1.
     *
     * The two reads in front are cheap (they are on the primary limit, which is
     * ten times larger) and one of them is load-bearing: **checking the head
     * BEFORE writing turns a stale commit into one read instead of three
     * wasted writes.** The ref update still refuses on its own, because the
     * branch can move between the check and the write.
     */
    async writeCommit(
      repository: Repository,
      branch: string,
      request: CommitRequest,
    ): Promise<CommitResult> {
      const project = repository.projectPath;

      const head = await this.headOf(repository, branch);
      if (head === undefined) return { outcome: "failed", reason: "no such branch" };
      if (head !== request.parentSha) return { outcome: "stale" };

      const parent = await client.get(`/repos/${project}/git/commits/${request.parentSha}`);
      if (parent.outcome !== "ok") return { outcome: "failed", reason: "parent unreadable" };

      const parsedParent = CommitResponse.safeParse(parent.data);
      if (!parsedParent.success) return { outcome: "failed", reason: "parent unreadable" };

      const tree = await client.send("POST", `/repos/${project}/git/trees`, {
        base_tree: parsedParent.data.tree.sha,
        tree: request.files.map((file) => ({
          path: file.path,
          // `100644` is a non-executable file. Spelled rather than named,
          // because it is git's own constant and every other value here would
          // be a different KIND of entry rather than a different permission.
          mode: "100644",
          type: "blob",
          // Inline rather than a blob per file, which is what keeps this at
          // three requests instead of three-plus-one-per-file.
          content: file.text,
        })),
      });
      const written = failureOf(tree, "tree");
      if (written) return written;

      const treeSha = TreeCreated.safeParse(tree.outcome === "ok" ? tree.data : undefined);
      if (!treeSha.success) return { outcome: "failed", reason: "tree unreadable" };

      const commit = await client.send("POST", `/repos/${project}/git/commits`, {
        message: request.message,
        tree: treeSha.data.sha,
        parents: [request.parentSha],
      });
      const committed = failureOf(commit, "commit");
      if (committed) return committed;

      const commitSha = TreeCreated.safeParse(commit.outcome === "ok" ? commit.data : undefined);
      if (!commitSha.success) return { outcome: "failed", reason: "commit unreadable" };

      const moved = await client.send(
        "PATCH",
        `/repos/${project}/git/refs/heads/${encodeURIComponent(branch)}`,
        // No `force`. A non-fast-forward is somebody else's commit, and the
        // answer is to rebase onto it rather than to overwrite it — which is
        // the whole reason `stale` is a separate outcome.
        { sha: commitSha.data.sha, force: false },
      );

      // The race the head check cannot close: the branch moved between the
      // check and this request. GitHub answers 422; it is the same situation
      // and gets the same answer.
      if (moved.outcome === "failed" && moved.status === 422) return { outcome: "stale" };

      const landed = failureOf(moved, "ref");
      if (landed) return landed;

      return { outcome: "committed", sha: commitSha.data.sha };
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

/**
 * The two non-answers a write shares with every other call, converted once.
 *
 * `undefined` means the call succeeded and the caller should carry on — a
 * shape that reads oddly in isolation and keeps three near-identical blocks
 * out of `writeCommit`, where they would bury the sequence they interrupt.
 *
 * **The provider's own message is carried through, not replaced.** "tree
 * refused" says which of three requests failed and nothing about why; GitHub's
 * body says "Resource not accessible by integration" when the App lacks
 * `contents: write`, which is the difference between a five-minute fix and an
 * afternoon. It reaches the user, so it is trimmed rather than dumped.
 */
const failureOf = (answer: GitHubResult<unknown>, step: string): CommitResult | undefined => {
  if (answer.outcome === "ok") return undefined;
  if (answer.outcome === "rate-limited") {
    return { outcome: "rate-limited", retryAfterMs: answer.retryAfterMs };
  }
  // `not-modified` cannot arise on a write — no etag is sent — and is narrowed
  // rather than cast, because the union belongs to the client and this is the
  // caller that has to prove it read it.
  if (answer.outcome !== "failed") return { outcome: "failed", reason: `${step}: not found` };

  return { outcome: "failed", reason: `${step}: ${githubSaid(answer.message)}` };
};

/**
 * What GitHub said, as one line.
 *
 * The body is JSON with a `message`, or an HTML error page when something has
 * gone properly wrong. Parsed leniently and capped, because this is rendered in
 * a panel rather than logged.
 */
const githubSaid = (body: string): string => {
  const parsed = z.object({ message: z.string() }).safeParse(
    ((): unknown => {
      try {
        return JSON.parse(body);
      } catch {
        return undefined;
      }
    })(),
  );

  return (parsed.success ? parsed.data.message : body).slice(0, 200);
};
