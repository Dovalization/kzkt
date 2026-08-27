"use server";

import { createSeedDesign } from "kzkt/design/new-design";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { z } from "zod";

import { connectionKey } from "@/git-provider/identity";
import { describeCommitFailure } from "@/git-provider/port";
import { replayCommits } from "@/git-provider/push";
import { Repository } from "@/git-provider/repository";
import { connectionByKey } from "@/git-provider/storage/connections";
import { gitProviderPort } from "@/git-provider/storage/provider-port";
import { openDesign } from "@/git-provider/storage/read-design";
import { canonicalDesignFile, designFile } from "@/git-provider/storage/write-design";
import { auth } from "@/shared/infra/auth";
import { fail, succeed, unauthorized } from "@/shared/utils/result";

import type { BranchDeletion, GitProviderPort } from "@/git-provider/port";
import type { PushResult, ReplayCommit } from "@/git-provider/push";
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
 * One commit, as a client may describe it.
 *
 * **Parsed rather than trusted, and the design is parsed rather than the
 * bytes.** A Server Action is a public endpoint and this one turns its argument
 * into content in somebody's repository, so the text is read as a design and
 * written back out canonically — which is what stops anything that is not a
 * design reaching a repository through here, and costs nothing, because the
 * client produced those bytes with the same emitter.
 */
const ReplayRequest = z.object({
  localOid: z.string().min(1),
  message: z.string().min(1),
  files: z.array(z.object({ path: z.string().min(1), text: z.string() })).min(1),
  deletions: z.array(z.string().min(1)),
});

/**
 * Every local commit the remote has not seen, in order.
 *
 * **Replaces `commitDesign`, which pushed the current document as one commit.**
 * That was indistinguishable from replay only while every push succeeded: the
 * moment one failed, two local commits shared one push and the first one's
 * message was gone. `docs/MILESTONE-33.md`.
 *
 * The whole replay runs here rather than one round trip per commit. The loop is
 * the same either way; doing it on the server keeps N network hops off the
 * client and puts the rate-limit answer next to the thing that provoked it.
 */
export async function pushCommits(
  target: unknown,
  commits: unknown,
  /**
   * The remote commit to build on, or `undefined` for a line the remote has
   * nothing of — a repository being published for the first time. The client
   * knows which because it is the one holding the tracking refs.
   */
  parentSha: string | undefined,
): Promise<Result<PushResult>> {
  const parsed = RepositoryTarget.safeParse(target);
  if (!parsed.success) return fail("That is not a repository path.", 400);

  const found = await openRepository(parsed.data);
  if (!found) return unauthorized();

  const replay = z.array(ReplayRequest).min(1).safeParse(commits);
  if (!replay.success) return fail("Those commits could not be read.", 400);

  /*
   * Every file re-emitted from what it parses as, and the whole push refused if
   * any of them is not a design. Partly refusing would push a history with a
   * hole in it.
   */
  const canonical = replay.data.map((each): ReplayCommit | undefined => {
    const files = each.files.map((file) => canonicalDesignFile(file.path, file.text));
    const written = files.filter((file) => file !== undefined);
    return written.length === files.length ? { ...each, files: written } : undefined;
  });
  const sendable = canonical.filter((each) => each !== undefined);
  if (sendable.length !== canonical.length) return fail("That design could not be written.", 400);

  return succeed(
    await replayCommits(
      found.port,
      found.repository,
      parsed.data.branch,
      sendable,
      parentSha ?? (await forkPoint(found, parsed.data.branch)),
    ),
  );
}

/**
 * Where a branch the remote has never seen should start.
 *
 * **`undefined` from the client means two different things, and only one of
 * them is a bootstrap.** It means "the remote has nothing of this line" — which
 * is a repository being published for the first time when the repository is
 * empty, and a BRANCH nobody has pushed when it is not. Those took the same
 * path until this existed, and the second one 404s: the bootstrap writes
 * through the Contents API onto a branch that is not there.
 *
 * So a non-empty repository answers with its default branch's head, which is a
 * commit the remote definitely has and the only fork point available when the
 * client kept no record of one. The history then shows the branch forking from
 * the default rather than from wherever it truly did — accepted, because every
 * replayed commit carries whole files rather than a diff, so the CONTENT is
 * right either way and only the shape of the graph is approximate.
 *
 * `undefined` still, for a genuinely empty repository: there is no commit to
 * fork from, and the bootstrap is correct there.
 */
const forkPoint = async (
  found: { port: GitProviderPort; repository: Repository },
  branch: string,
): Promise<string | undefined> => {
  if ((await found.port.readHead(found.repository, branch)) !== undefined) return undefined;

  const summary = await found.port.listRepositories();
  const known =
    summary.kind === "listed"
      ? summary.repositories.find(
          (each) => each.repository.projectPath === found.repository.projectPath,
        )
      : undefined;
  if (!known) return undefined;

  return await found.port.readHead(found.repository, known.defaultBranch);
};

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

/**
 * What the remote holds for one design right now.
 *
 * **The fetch a pull needs, which nothing had.** `pull` on the binding takes
 * the remote's bytes and reconciles against them, and until this existed the
 * only caller was `design-provider.tsx` handing over what the PAGE had already
 * read — so pulling happened on load and could not be asked for. A button needs
 * a fetch, and this is it.
 *
 * `undefined` for a design the branch does not hold, which is not an error: the
 * design was deleted there, or was never on that branch, and a caller reconciles
 * against nothing rather than being told the repository is unreachable.
 */
export async function readRemoteDesign(
  target: unknown,
): Promise<Result<{ sha: string; text: string } | undefined>> {
  const parsed = DesignTarget.safeParse(target);
  if (!parsed.success) return fail("That is not a design path.", 400);

  const found = await openRepository(parsed.data);
  if (!found) return unauthorized();

  const [opened, head] = await Promise.all([
    openDesign(found.port, found.repository, parsed.data.branch, parsed.data.designPath),
    found.port.readHead(found.repository, parsed.data.branch),
  ]);

  if (!opened || head === undefined) return succeed(undefined);
  return succeed({ sha: head, text: opened.text });
}
