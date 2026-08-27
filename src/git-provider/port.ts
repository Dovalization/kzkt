import type { Repository } from "@/git-provider/repository";

/**
 * What KZKT asks of a Git provider, and nothing more.
 *
 * **Read-only, because Phase 30 reads.** The write half is named at the bottom
 * of this file and deliberately not declared: `docs/GIT-NATIVE.md` says the port
 * is "the intersection, decorated per-provider", and an interface with members
 * nobody implements is worse than a small one — the second adapter has to
 * satisfy every member, so every speculative member is a bill GitLab pays.
 *
 * **KZKT never runs git.** No clone, no git binary, no hosted repositories.
 * Everything here is an API call, which is what makes the app runnable on a
 * serverless function and what makes the CLI — which DOES have a disk — a
 * different program rather than a subset of this one.
 */
/** A repository the caller may read, as the provider describes it. */
export interface RepositorySnapshot {
  repository: Repository;
  /** What `listTree` and `readFile` mean by "no ref given". */
  defaultBranch: string;
  isPrivate: boolean;
}

export interface TreeEntry {
  /** Relative to the repository root, no leading slash. */
  path: string;
  type: "blob" | "tree";
  sha: string;
}

/**
 * A tree, and whether it is all of it.
 *
 * **`truncated` is not decoration.** GitHub's recursive tree call gives up on
 * large repositories and says so in the response; a caller that ignores the
 * flag silently lists fewer designs than exist, which is the worst failure this
 * port can have — it looks like an answer. Carrying it in the type is what
 * stops the adapter dropping it on the floor.
 */
export interface TreeListing {
  entries: TreeEntry[];
  truncated: boolean;
}

/** A file's content, and the two things needed to read it again cheaply. */
export interface FileContent {
  text: string;
  blobSha: string;
  /**
   * Sent back as `If-None-Match` on the next read.
   *
   * On the port from the first commit rather than added when the budget bites:
   * a GitHub response of `304 Not Modified` **does not count against the rate
   * limit**, so this is the difference between a browser that can be opened
   * repeatedly and one that cannot. Threading it through every call site later
   * is the expensive version — the same argument `docs/MILESTONE-19.md` makes
   * about source positions.
   */
  etag: string | undefined;
}

/** Unchanged since the etag the caller sent. Distinct from absent. */
export const NOT_MODIFIED = "not-modified";
export type NotModified = typeof NOT_MODIFIED;

/**
 * A read, or why there is nothing to read.
 *
 * Three outcomes rather than a nullable, because they need three different
 * things from the caller: use what you have, there is no such file, here is a
 * new one. Collapsing the first two makes a cache hit indistinguishable from a
 * deletion.
 */
export type ReadResult = FileContent | NotModified | null;

/** One file in a commit. Text only — a design is three YAML documents. */
export interface CommitFile {
  path: string;
  text: string;
}

export interface CommitRequest {
  /**
   * The commit this write is built on. **The write is refused if the branch
   * has moved past it**, which is what makes concurrent editing safe without a
   * lock — the same shape as the `expectedTip` the Postgres path already uses.
   *
   * **`undefined` is git's own first commit: parentless.** A repository somebody
   * just created has no commits at all — `default_branch` is declared and the
   * branch does not exist — and that is the ordinary way to arrive here, not an
   * edge. Found the first time this ran against a real repository, where every
   * git-data call answered 409.
   */
  parentSha: string | undefined;
  files: CommitFile[];
  message: string;
}

/**
 * What a write did, and the four things it can do instead.
 *
 * `stale` is separate from `failed` because it is the only one with a recovery:
 * refresh, rebase, replay. The app already has that loop for a stale
 * `expectedTip`, and this gives it a second caller rather than a second
 * implementation.
 */
export type CommitResult =
  | { kind: "committed"; sha: string }
  | { kind: "stale" }
  | { kind: "rate-limited"; retryAfterMs: number }
  | { kind: "failed"; reason: string };

/**
 * What creating a branch did.
 *
 * `exists` is not a failure and is why this is not a boolean. A branch can
 * arrive between the check and the request — a second tab, the CLI, somebody
 * else — and the caller's next move is the same either way: push onto it, and
 * find out from `writeCommit` whether it is where they thought. Collapsing it
 * into `failed` would turn an ordinary race into an error somebody has to read.
 */
export type BranchResult =
  { kind: "created" } | { kind: "exists" } | { kind: "failed"; reason: string };

/**
 * What deleting a branch on the remote did.
 *
 * **`absent` is a success, not a failure.** A branch that only ever existed in
 * this browser has nothing on the remote to remove, and so does one somebody
 * already deleted there — both leave the caller exactly where it wanted to be.
 * Reporting them as errors would put a red toast on the common case of tidying
 * up a local branch.
 *
 * `refused` is separate from `failed` because the provider protects its default
 * branch and a repository can protect others, and "GitHub will not delete this"
 * is a different thing to tell somebody than "the request did not go through".
 */
export type BranchDeletion =
  | { kind: "deleted" }
  | { kind: "absent" }
  | { kind: "refused"; reason: string }
  | { kind: "failed"; reason: string };

/**
 * What asking a provider for its repositories answered.
 *
 * **Three states because the app had one, and the missing two cost a session.**
 * `listRepositories` returned a bare array and turned every failure into `[]`,
 * so a rejected credential was indistinguishable from an installation that
 * grants nothing — and the page renders the second as "choosing which
 * repositories KZKT may read has not happened yet". A dead token therefore told
 * somebody to redo a consent step they had already completed correctly, and no
 * amount of redoing it could help.
 *
 * `listed` with an empty array is still a real answer and still means what it
 * meant: connected, nothing granted.
 */
export type RepositoryListing =
  | { kind: "listed"; repositories: RepositorySnapshot[] }
  /** The credential was rejected. Reconnecting is the only thing that helps. */
  | { kind: "unauthorized" }
  /** The provider could not answer — rate limit, outage, a bad gateway. */
  | { kind: "unavailable" };

export interface GitProviderPort {
  /** Everything the credential can reach. Paginated by the adapter, not here. */
  listRepositories(): Promise<RepositoryListing>;

  /**
   * The whole tree at a ref, recursively, with truncation reported.
   *
   * **`undefined` is "could not read", never "nothing there."** The first draft
   * returned an empty listing on failure, and a repository that does not exist
   * then rendered exactly like an empty one — which is the same conflation
   * `docs/MILESTONE-29.5.md` refused between an expired connection and an
   * absent one. A caller has to be able to tell them apart, because one needs a
   * different page.
   *
   * A repository with no commits is neither: it is readable and holds nothing,
   * so it answers an EMPTY listing. The adapter is what knows that GitHub says
   * so with a 409.
   */
  listTree(repository: Repository, ref: string): Promise<TreeListing | undefined>;

  /** One file. `etag` makes it conditional; omit it to always fetch. */
  readFile(
    repository: Repository,
    ref: string,
    path: string,
    etag?: string | undefined,
  ): Promise<ReadResult>;

  /**
   * The commit a ref points at — which is what a read was actually taken
   * against, and the only honest answer to "which version am I looking at".
   *
   * `undefined` when the ref could not be resolved, for the same reason
   * `listTree` distinguishes it: an empty string would be a sha nobody has.
   */
  readHead(repository: Repository, ref: string): Promise<string | undefined>;

  /**
   * Start a branch on the remote, at a commit it already has.
   *
   * **Local branching needs no provider and this is not that.** A branch made
   * in the browser is a ref in the browser; it reaches the remote the first
   * time somebody pushes it, and `writeCommit` cannot make it — it answers
   * `no such branch` for a branch it cannot find, which is the right answer for
   * a typo and the wrong one for a branch somebody just started. Widening
   * `writeCommit` to create what it cannot find was the alternative and would
   * make one method mean two things.
   *
   * `fromSha` is a commit the REMOTE has, never a local oid — a replayed
   * history has different shas, so the only commit both sides can name is one
   * the remote gave us. `docs/MILESTONE-33.md`.
   *
   * Both providers can do this, which is what earns it a place on an interface
   * that is the intersection: GitHub `POST /git/refs`, GitLab
   * `POST /projects/:id/repository/branches`.
   */
  createBranch(repository: Repository, fromSha: string, name: string): Promise<BranchResult>;

  /**
   * Remove a branch from the remote.
   *
   * **The one method here that destroys something**, which is why it answers
   * with four states rather than a boolean: a caller has to be able to say
   * whether anything went, and to tell a protected branch apart from a failed
   * request.
   *
   * Deleting a ref does not delete its commits — anything merged elsewhere, or
   * reachable from another ref, stays. What goes is the name, and with it the
   * only handle on any commit nothing else points at.
   *
   * Both providers can do this, which is what earns it a place on an interface
   * that is the intersection: GitHub `DELETE /git/refs/heads/:name`, GitLab
   * `DELETE /projects/:id/repository/branches/:name`.
   */
  deleteBranch(repository: Repository, name: string): Promise<BranchDeletion>;

  /**
   * Every branch the remote has, by name.
   *
   * **This exists so the app can say which branches are local-only**, which it
   * cannot work out on its own: a working copy's branch list is its own refs,
   * and the tracking ref a local branch inherits from its parent records "based
   * on a commit the remote has", not "the remote has this branch". Without
   * asking, a branch nobody has pushed is indistinguishable from one everybody
   * has — and the delete dialog was warning that it would remove a branch from
   * the server that the server had never heard of.
   *
   * `undefined` is "could not read", never "none" — the same distinction
   * `listTree` makes and for the same reason: a repository with no branches is
   * one with no commits, and that is a different page from an expired token.
   */
  listBranches(repository: Repository): Promise<string[] | undefined>;

  /**
   * One commit, containing every file given, or no commit at all.
   *
   * **A file SET rather than a file, because a commit carries a tree.** It was
   * once justified by a design needing three files that had to land together;
   * a design is one file now (`docs/FORMAT.md` §1), and the set survives
   * unchanged because it was never really about the design — a rename, a
   * delete and a design plus a `.gitattributes` are all one commit touching
   * several paths.
   *
   * It is also why the port must never expose blobs, then trees, then refs.
   * GitHub can write git objects individually and **GitLab has no object-write
   * API at all**, so plumbing above this line would mean the second adapter
   * cannot implement the first one's interface. What each adapter does BELOW
   * the line is its own business: GitHub's takes three requests, GitLab's will
   * take one.
   */
  writeCommit(
    repository: Repository,
    branch: string,
    request: CommitRequest,
  ): Promise<CommitResult>;
}

/**
 * Where this grows, written down so the shape does not foreclose it.
 *
 * - **`openPullRequest(...)`** — Phase 38.
 * - **`createCheckRun(...)` / `verifyWebhook(...)` / `parseEvent(...)`** — the CI
 *   and webhook slices.
 *
 * `resolveIdentity()` was on the scoping note's list and is NOT here. Nothing in
 * this phase reads who the token belongs to, and a member added for a caller
 * that does not exist yet is the decoration the rule above is about. It arrives
 * in Phase 31, with the commit author that needs it.
 */

/**
 * Why a commit did not land, in the provider's own words.
 *
 * **One function where there were two.** `actions.ts` had `reasonFor` and
 * `repository-binding.ts` had `toFailure`, both turning this union into a
 * sentence, differing only in what they said when nothing was wrong. The
 * decision table is the provider's and belongs beside the provider's answer;
 * the fallback is the caller's, because "that design could not be created" and
 * an indicator showing nothing are different right answers.
 *
 * `undefined` for a commit that landed, and for `stale` — which is not a
 * failure but a race, and the caller that cares says so in its own words.
 */
export const describeCommitFailure = (outcome: CommitResult): string | undefined => {
  if (outcome.kind === "failed") return outcome.reason;
  if (outcome.kind === "rate-limited") {
    return `Rate limited by the provider — try again in ${Math.ceil(outcome.retryAfterMs / 1000)}s.`;
  }
  return undefined;
};
