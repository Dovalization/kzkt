import "server-only";

import { z } from "zod";

import { endpoints } from "@/git-provider/config";
import { NOT_MODIFIED } from "@/git-provider/port";
import { createGitHubClient } from "@/git-provider/storage/github/client";

import type { GitProviderConnection } from "@/git-provider/identity";
import type {
  BranchDeletion,
  BranchResult,
  CommitRequest,
  CommitResult,
  FileContent,
  GitProviderPort,
  ReadResult,
  RepositorySnapshot,
  TreeListing,
} from "@/git-provider/port";
import type { Repository } from "@/git-provider/repository";
import type { GitHubClient, GitHubResult } from "@/git-provider/storage/github/client";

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

const BranchesResponse = z.array(z.object({ name: z.string() }));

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
    apiBaseUrl: endpoints(connection.gitProvider, connection.host).apiBaseUrl,
    accessToken: connection.credential.accessToken,
  });

  const toRepository = (response: z.infer<typeof RepositoryResponse>): RepositorySnapshot => ({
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
     * This is also the call `toCapability` derives from, which is why the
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

      // **A rejected credential is not an empty account.** This returned `[]`
      // for every failure until 2026-08-25, which the repositories page renders
      // as "you have not chosen repositories yet" — so a dead token sent
      // somebody to GitHub to redo a consent step that was already correct, and
      // redoing it could not help. A GitHub App with expiring user tokens
      // turned OFF issues no refresh token, so there is nothing to renew and
      // reconnecting really is the only remedy: the answer has to say so.
      if (installations.outcome === "failed" && installations.status === 401) {
        return { kind: "unauthorized" };
      }
      if (installations.outcome !== "ok") return { kind: "unavailable" };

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
      // through two organisations should still see the one that answered. That
      // is a PARTIAL failure and stays partial — unlike the total one above,
      // where nothing could be listed at all.
      return { kind: "listed", repositories: perInstallation.flat().map(toRepository) };
    },

    async listTree(repository: Repository, ref: string): Promise<TreeListing | undefined> {
      const answer = await client.get(
        `/repos/${repository.projectPath}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
      );
      // A repository with no commits is READABLE and holds nothing, which is
      // an answer rather than a failure — GitHub says so with a 409 on every
      // git-data endpoint, because `default_branch` is declared before the
      // branch exists. Found the first time this ran against a real repository
      // somebody had just created, which is the ordinary way to arrive here.
      if (isEmptyRepository(answer)) return { entries: [], truncated: false };

      // Every other non-answer collapses to `undefined` — no such repository,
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
     * GitHub's Contents API writes one file per COMMIT, so a commit is the Git
     * Data API's three steps — create a tree, create a commit, move the ref —
     * whether it carries one path or six. That is the whole reason the cadence
     * arithmetic in `docs/MILESTONE-31.md` is per REQUEST: a 30-second commit
     * is 3 of the 500 an hour, not 1, and a design becoming one file did not
     * change that.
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

      /*
       * The first commit of a repository has no parent, and that is a whole
       * branch of this method rather than a null check.
       *
       * A repository somebody just created has no commits: `default_branch`
       * says `main`, the branch does not exist, and every git-data call answers
       * 409. So there is no head to compare, no tree to build on, and the ref
       * has to be CREATED rather than moved.
       *
       * **`undefined` means "I have no parent", not "this repository is
       * empty".** Those were one thing until publishing a local design sent a
       * history the remote had nothing of into a repository that was NOT empty
       * — and every such write took the bootstrap path, which has a message of
       * its own. The design's first commit arrived as "Initialize repository",
       * which is the one promise publishing makes broken on its first line.
       * Asked of the repository now: a branch that exists is a parent to build
       * on, and only its absence is a bootstrap. `docs/MILESTONE-33.md`
       */
      const head = await this.readHead(repository, branch);
      if (request.parentSha !== undefined) {
        if (head === undefined) return { kind: "failed", reason: "no such branch" };
        if (head !== request.parentSha) return { kind: "stale" };
      }

      /* Nothing to build on only when the branch genuinely is not there. */
      const hasNoParent = request.parentSha === undefined && head === undefined;

      /*
       * An empty repository has to be bootstrapped through a different API
       * entirely, and this is the one thing about GitHub that first contact
       * taught rather than the docs.
       *
       * `POST /git/trees` answers 409 "Git Repository is empty" — even with no
       * `base_tree`, where creating a tree from nothing ought to be exactly the
       * supported case. **The Git Data API cannot create a repository's first
       * commit at all.** Only the Contents API can, and that writes one file.
       *
       * A design is one file, so for the case this exists to serve the
       * bootstrap IS the commit and there is no second one. A request carrying
       * several paths into an empty repository still lands as two — the first
       * file alone, the rest atomically on top — and a reader between them sees
       * a partial tree. Nothing writes such a request today; the branch is here
       * because `writeCommit` takes a file set and an empty repository is the
       * one place that set cannot land at once.
       */
      const bootstrapped = hasNoParent ? await bootstrap(client, project, branch, request) : null;
      if (bootstrapped && bootstrapped.kind !== "committed") return bootstrapped;

      // One file was the whole design, so the bootstrap WAS the commit.
      if (bootstrapped && request.files.length === 1) return bootstrapped;

      const parentSha = bootstrapped ? bootstrapped.sha : (request.parentSha ?? head);

      const baseTree = await treeOfParent(client, project, parentSha);
      if (baseTree === null) return { kind: "failed", reason: "parent unreadable" };

      const tree = await client.send("POST", `/repos/${project}/git/trees`, {
        // Omitted for an initial commit: with no base, the tree IS the commit's
        // whole content, which is exactly right when there is nothing to
        // inherit. Omitting it against an existing parent would delete every
        // file the commit does not list.
        ...(baseTree === undefined ? {} : { base_tree: baseTree }),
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
      const written = toCommitFailure(tree, "tree");
      if (written) return written;

      const treeSha = TreeCreated.safeParse(tree.outcome === "ok" ? tree.data : undefined);
      if (!treeSha.success) return { kind: "failed", reason: "tree unreadable" };

      const commit = await client.send("POST", `/repos/${project}/git/commits`, {
        message: request.message,
        tree: treeSha.data.sha,
        parents: parentSha === undefined ? [] : [parentSha],
      });
      const committed = toCommitFailure(commit, "commit");
      if (committed) return committed;

      const commitSha = TreeCreated.safeParse(commit.outcome === "ok" ? commit.data : undefined);
      if (!commitSha.success) return { kind: "failed", reason: "commit unreadable" };

      /*
       * Create the ref, or move it. Two endpoints, and git's own distinction:
       * a branch that does not exist yet is `POST /git/refs` with a full
       * `refs/heads/...` name, and one that does is `PATCH` on it.
       */
      const moved =
        parentSha === undefined
          ? await client.send("POST", `/repos/${project}/git/refs`, {
              ref: `refs/heads/${branch}`,
              sha: commitSha.data.sha,
            })
          : await client.send(
              "PATCH",
              `/repos/${project}/git/refs/heads/${encodeURIComponent(branch)}`,
              // No `force`. A non-fast-forward is somebody else's commit, and
              // the answer is to rebase onto it rather than to overwrite it —
              // which is the whole reason `stale` is a separate outcome.
              { sha: commitSha.data.sha, force: false },
            );

      // The race the head check cannot close: the branch moved between the
      // check and this request. GitHub answers 422; it is the same situation
      // and gets the same answer.
      if (moved.outcome === "failed" && moved.status === 422) return { kind: "stale" };

      const landed = toCommitFailure(moved, "ref");
      if (landed) return landed;

      return { kind: "committed", sha: commitSha.data.sha };
    },

    /**
     * `POST /git/refs` with a full ref name, which is git's own distinction:
     * creating a branch is creating a ref, and moving one is `PATCH`.
     *
     * A 422 here is the one that means it is already there. GitHub uses that
     * status for both "reference already exists" and a malformed request, so
     * the body decides — and getting it wrong in the safe direction (reporting
     * `exists` for a bad name) would send a caller on to a push that then
     * answers `no such branch`, which is a worse message than the real one.
     */
    async createBranch(
      repository: Repository,
      fromSha: string,
      name: string,
    ): Promise<BranchResult> {
      const answer = await client.send("POST", `/repos/${repository.projectPath}/git/refs`, {
        ref: `refs/heads/${name}`,
        sha: fromSha,
      });
      if (answer.outcome === "ok") return { kind: "created" };
      if (answer.outcome === "failed" && answer.status === 422) {
        return /already exists/i.test(answer.message)
          ? { kind: "exists" }
          : { kind: "failed", reason: `branch: ${githubSaid(answer.message)}` };
      }

      const refused = toCommitFailure(answer, "branch");
      return { kind: "failed", reason: refused?.kind === "failed" ? refused.reason : "branch" };
    },

    async listBranches(repository: Repository): Promise<string[] | undefined> {
      const answer = await client.getAll(
        `/repos/${repository.projectPath}/branches?per_page=100`,
        (body) => BranchesResponse.safeParse(body).data ?? [],
      );
      // A repository with no commits answers 409, which is readable and holds
      // nothing — the same case `listTree` names.
      if (answer.outcome === "failed" && answer.status === 409) return [];
      if (answer.outcome !== "ok") return undefined;

      return answer.data.map((each) => each.name);
    },

    async deleteBranch(repository: Repository, name: string): Promise<BranchDeletion> {
      const answer = await client.send(
        "DELETE",
        `/repos/${repository.projectPath}/git/refs/heads/${encodeURIComponent(name)}`,
      );
      if (answer.outcome === "ok") return { kind: "deleted" };
      if (answer.outcome !== "failed") {
        return { kind: "failed", reason: "The repository could not be reached." };
      }

      /*
       * A ref GitHub does not have. It answers 422 `Reference does not exist`
       * as often as 404, and both mean the same thing here — there is nothing
       * to delete, which is what a purely local branch looks like.
       */
      if (answer.status === 404 || /does not exist/i.test(answer.message)) {
        return { kind: "absent" };
      }

      // 422 on a protected or default branch. GitHub's own words, because
      // "could not delete" sends somebody to a server log and "Cannot delete
      // the default branch" sends them to the setting that decides it.
      if (answer.status === 422 || answer.status === 403) {
        return { kind: "refused", reason: githubSaid(answer.message) };
      }

      return { kind: "failed", reason: githubSaid(answer.message) };
    },

    async readHead(repository: Repository, ref: string): Promise<string | undefined> {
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

const ContentWriteResponse = z.object({ commit: z.object({ sha: z.string() }) });

/**
 * The first commit of an empty repository, through the only API that can make
 * one.
 *
 * Writes `files[0]` and nothing else, because that is all the Contents API can
 * do in one commit. Everything about why is on the caller.
 */
const bootstrap = async (
  client: GitHubClient,
  project: string,
  branch: string,
  request: CommitRequest,
): Promise<Extract<CommitResult, { kind: "committed" }> | CommitResult> => {
  const first = request.files[0];
  if (!first) return { kind: "failed", reason: "a commit with no files" };

  const written = await client.send("PUT", `/repos/${project}/contents/${encodePath(first.path)}`, {
    /*
     * The caller's message when this IS the commit, and a message of its own
     * only when another follows.
     *
     * Both commits carrying "Add design: X" makes a log where the same thing
     * appears to have happened twice, which is what it looked like the first
     * time this ran — so the generic one exists for the two-commit case. It was
     * used for BOTH, so a design that started a repository was recorded as
     * "Initialize repository" and the name somebody gave it never reached the
     * log at all.
     */
    message: request.files.length === 1 ? request.message : "Initialize repository",
    content: Buffer.from(first.text, "utf8").toString("base64"),
    branch,
  });

  const refused = toCommitFailure(written, "initial commit");
  if (refused) return refused;

  const parsed = ContentWriteResponse.safeParse(
    written.outcome === "ok" ? written.data : undefined,
  );
  return parsed.success
    ? { kind: "committed", sha: parsed.data.commit.sha }
    : { kind: "failed", reason: "initial commit unreadable" };
};

/**
 * GitHub's answer for "this repository has no commits", on every git-data
 * endpoint: a bare 409.
 *
 * Not documented as such and not distinguishable by body — the message is just
 * "Conflict" — so this is the shape rather than the wording. It was found by
 * running against a repository created two minutes earlier, which is the most
 * ordinary starting point there is.
 */
const isEmptyRepository = (answer: GitHubResult<unknown>): boolean =>
  answer.outcome === "failed" && answer.status === 409;

/**
 * The tree a new one is built on: a sha, or `undefined` for an initial commit,
 * or `null` when the parent could not be read at all.
 *
 * Three outcomes in one return because the caller needs all three and the
 * middle one is not a failure — `undefined` means "there is deliberately no
 * base", which is what an empty repository asks for.
 */
const treeOfParent = async (
  client: GitHubClient,
  project: string,
  parentSha: string | undefined,
): Promise<string | undefined | null> => {
  if (parentSha === undefined) return undefined;

  const parent = await client.get(`/repos/${project}/git/commits/${parentSha}`);
  if (parent.outcome !== "ok") return null;

  const parsed = CommitResponse.safeParse(parent.data);
  return parsed.success ? parsed.data.tree.sha : null;
};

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
const toCommitFailure = (answer: GitHubResult<unknown>, step: string): CommitResult | undefined => {
  if (answer.outcome === "ok") return undefined;
  if (answer.outcome === "rate-limited") {
    return { kind: "rate-limited", retryAfterMs: answer.retryAfterMs };
  }
  // `not-modified` cannot arise on a write — no etag is sent — and is narrowed
  // rather than cast, because the union belongs to the client and this is the
  // caller that has to prove it read it.
  if (answer.outcome !== "failed") return { kind: "failed", reason: `${step}: not found` };

  return { kind: "failed", reason: `${step}: ${githubSaid(answer.message)}` };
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
