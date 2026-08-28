"use server";

import { createSeedDesign } from "kzkt/design/new-design";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { z } from "zod";

import { connectionKey } from "@/git-provider/identity";
import { describeCommitFailure } from "@/git-provider/port";
import { Repository } from "@/git-provider/repository";
import { connectionByKey } from "@/git-provider/storage/connections";
import { gitProviderPort } from "@/git-provider/storage/provider-port";
import { designFile } from "@/git-provider/storage/write-design";
import { auth } from "@/shared/infra/auth";
import { fail, succeed, unauthorized } from "@/shared/utils/result";

import type { BranchDeletion } from "@/git-provider/port";
import type { Result } from "@/shared/utils/result";

/**
 * Writing a design into a repository.
 *
 * **The installation IS the designation, and that is a refinement of what
 * `docs/MILESTONE-31.md` scoped.** It said writes go to "a home you
 * designated", which implied a preference to store somewhere. Building it
 * showed the designation already exists and is stronger than anything this app
 * could record: a GitHub App is installed **on repositories the user chose**,
 * with `contents: write`, on a consent screen that said so. Inventing a second
 * designation would ask somebody to say the same thing twice — the exact thing
 * Phase 29.5 refused to do about connecting the provider you signed in with.
 *
 * What it leaves is the narrower worry the boundary was for: committing to the
 * default branch of a real project repository. That is Phase 32's, and this
 * phase's honesty about it is that a commit says plainly which branch it went
 * to.
 */

/**
 * A branch of a repository — everything a write needs to find its target.
 *
 * **Without `designPath`, because a push does not have one.** It was on one
 * schema shared by both actions, and pushing sent a target with no design path
 * and was refused with "that is not a repository path" — a message about a
 * field the action never reads. Found in a browser, because the client test
 * mocks the action and so never meets its parser. `docs/MILESTONE-33.md`
 */
const RepositoryTarget = z.object({
  gitProvider: z.string().min(1),
  host: z.string().min(1),
  projectPath: z.string().min(1),
  branch: z.string().min(1),
});
type RepositoryTarget = z.infer<typeof RepositoryTarget>;

/**
 * The exported shape a caller builds, so a missing field is a compile error
 * rather than a refusal at runtime. The parameter stays `unknown` — a client is
 * not a trust boundary, and this type is a convenience for the honest caller.
 */
export type PushTarget = RepositoryTarget;

/** A repository, a branch, and the file within it. */
const DesignTarget = RepositoryTarget.extend({ designPath: z.string().min(1) });

/**
 * The port for a target, or the reason there is not one.
 *
 * Every refusal is 404, including "you have no connection for that host": a
 * repository somebody cannot reach must not answer differently from one that
 * does not exist, which is the rule the rest of this codebase already follows
 * for anything owned by another user.
 */
async function openRepository(target: RepositoryTarget) {
  const session = await auth();
  if (!session?.user?.id) return undefined;

  const repository = Repository.safeParse(target);
  if (!repository.success) return undefined;

  const connection = await connectionByKey(
    connectionKey(repository.data.gitProvider, repository.data.host),
  );
  if (!connection) return undefined;

  const port = gitProviderPort(connection);
  return port ? { port, repository: repository.data } : undefined;
}

/**
 * The first commit of a new design: one file where there was none.
 *
 * `parentSha` is the branch head, read here rather than taken from the client —
 * nothing in the browser knows it yet, and this is the one write with no
 * previous commit of its own to build on.
 */
export async function createDesignInRepository(
  target: unknown,
  title: string,
): Promise<Result<{ designPath: string; sha: string }>> {
  const parsed = DesignTarget.safeParse(target);
  if (!parsed.success) return fail("That is not a repository path.", 400);

  const found = await openRepository(parsed.data);
  if (!found) return unauthorized();

  /*
   * `undefined` here is not a failure — it is a repository with no commits,
   * which is the most ordinary way to arrive: somebody creates an empty
   * repository for their designs and installs KZKT on it. The write becomes
   * git's own first commit, parentless, creating the branch as it lands.
   */
  const head = await found.port.readHead(found.repository, parsed.data.branch);

  /*
   * The Web Crypto global rather than `node:crypto`.
   *
   * Both work on a server; only one survives a bundler. `"use server"` bodies
   * are stripped from the client build by Next, but Storybook's Vite is not
   * Next — and every canvas story reaches this module through the commit sink,
   * so a `node:*` import at module scope broke twenty-three of them at once.
   * The same shape `.storybook/preview.tsx`'s `Buffer` global exists for.
   */
  const design = createSeedDesign(() => crypto.randomUUID(), title.trim() || "Untitled design");
  const workload = createDefaultWorkload(design.nodes[0]?.id ?? "any");

  const result = await found.port.writeCommit(found.repository, parsed.data.branch, {
    parentSha: head,
    files: [designFile(parsed.data.designPath, design, workload)],
    // An authored message rather than `wip:`, because this one IS an event
    // somebody will meet in a log: the design started here.
    message: `Add design: ${design.title}`,
  });

  if (result.kind !== "committed") {
    /*
     * The provider's own words, for the same reason `writeCommit` carries
     * them: "that design could not be created" names nothing a person can act
     * on, and the difference between a missing permission and a moved branch
     * is the difference between a settings page and a retry.
     */
    return fail(
      describeCommitFailure(result) ??
        (result.kind === "stale"
          ? "The branch moved while this was being created. Try again."
          : "That design could not be created."),
      409,
    );
  }

  return succeed({ designPath: parsed.data.designPath, sha: result.sha });
}

/**
 * Every branch the remote has, so the panel can say which ones are local-only.
 *
 * **A read, and the only one here that exists purely to make a WARNING
 * accurate.** The delete dialog says it will remove a branch from the server;
 * that was a claim nobody had checked, and it was false for every branch
 * created here and never pushed.
 *
 * Re-run after anything that changes the remote's branches — a delete, a push
 * that creates one — because a stale list marks a branch local that is not, or
 * offers to delete one that is already gone.
 */
export async function listRemoteBranches(target: unknown): Promise<Result<string[]>> {
  const parsed = RepositoryTarget.safeParse(target);
  if (!parsed.success) return fail("That is not a repository path.", 400);

  const found = await openRepository(parsed.data);
  if (!found) return unauthorized();

  const branches = await found.port.listBranches(found.repository);
  return branches === undefined
    ? fail("The repository's branches could not be read.", 502)
    : succeed(branches);
}

/**
 * Remove a branch from the remote.
 *
 * **The only Server Action here that destroys something on somebody else's
 * server**, and the guard is the same as every other one: the target is
 * re-parsed, and `openRepository` scopes it to a connection this session
 * actually holds. A client is not a trust boundary.
 *
 * The DEFAULT branch is refused here as well as in the panel, and the
 * duplication is deliberate: the panel's refusal is an affordance and this one
 * is a rule. A client could call this directly, and "the branch a bare address
 * resolves to" is not a fact the browser should be the only keeper of. GitHub
 * refuses it too, third and last.
 */
export async function deleteRemoteBranch(target: unknown): Promise<Result<BranchDeletion>> {
  const parsed = RepositoryTarget.safeParse(target);
  if (!parsed.success) return fail("That is not a repository path.", 400);

  const found = await openRepository(parsed.data);
  if (!found) return unauthorized();

  const summary = await found.port.listRepositories();
  const known =
    summary.kind === "listed"
      ? summary.repositories.find((each) => each.repository.projectPath === parsed.data.projectPath)
      : undefined;
  if (known?.defaultBranch === parsed.data.branch) {
    return fail(`${parsed.data.branch} is the default branch.`, 400);
  }

  return succeed(await found.port.deleteBranch(found.repository, parsed.data.branch));
}
