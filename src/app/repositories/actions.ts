"use server";

import { Design } from "kzkt/design/design";
import { createSeedDesign } from "kzkt/design/new-design";
import { createDefaultWorkload, WorkloadSpec } from "kzkt/simulation/workload";
import { z } from "zod";

import { wipMessage } from "@/git-provider/commit-message";
import { directoryOf } from "@/git-provider/design-path";
import { connectionKey } from "@/git-provider/identity";
import { Repository } from "@/git-provider/repository";
import { connectionByKey } from "@/git-provider/storage/connections";
import { gitProviderFor } from "@/git-provider/storage/port-for";
import { designFiles } from "@/git-provider/storage/write-design";
import { auth } from "@/shared/infra/auth";
import { fail, succeed, unauthorized } from "@/shared/utils/result";

import type { CommitResult } from "@/git-provider/port";
import type { Result } from "@/shared/utils/result";
import type { HistoryEntry } from "kzkt/design/history";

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

const Target = z.object({
  gitProvider: z.string().min(1),
  host: z.string().min(1),
  projectPath: z.string().min(1),
  designPath: z.string().min(1),
  branch: z.string().min(1),
});
type Target = z.infer<typeof Target>;

/** What a commit did, flattened for the client boundary. */
export interface CommitOutcome {
  result: CommitResult;
  /** The new head, when there is one — the parent for the next write. */
  sha: string | undefined;
}

/**
 * The port for a target, or the reason there is not one.
 *
 * Every refusal is 404, including "you have no connection for that host": a
 * repository somebody cannot reach must not answer differently from one that
 * does not exist, which is the rule the rest of this codebase already follows
 * for anything owned by another user.
 */
async function portFor(target: Target) {
  const session = await auth();
  if (!session?.user?.id) return undefined;

  const repository = Repository.safeParse(target);
  if (!repository.success) return undefined;

  const connection = await connectionByKey(
    connectionKey(repository.data.gitProvider, repository.data.host),
  );
  if (!connection) return undefined;

  const port = gitProviderFor(connection);
  return port ? { port, repository: repository.data } : undefined;
}

/**
 * One commit carrying the whole design.
 *
 * **Not a diff.** The three files are rewritten from the in-memory document
 * every time, because the format is deterministic — `canonicalDesignForm` plus
 * `format/text.ts`'s pinned emission — so an unchanged design produces
 * byte-identical files and git stores no change. Computing a minimal edit would
 * be work to produce the same commit.
 */
export async function commitDesign(
  target: unknown,
  design: unknown,
  workload: unknown,
  parentSha: string,
  entries: HistoryEntry[],
  message?: string,
): Promise<Result<CommitOutcome>> {
  const parsed = Target.safeParse(target);
  if (!parsed.success) return fail("That is not a repository path.", 400);

  const found = await portFor(parsed.data);
  if (!found) return unauthorized();

  /*
   * Parsed rather than trusted, even though the client that sent it is ours: a
   * Server Action is a public endpoint, and this one turns its argument into
   * bytes in somebody's repository.
   */
  const checkedDesign = Design.safeParse(design);
  const checkedWorkload = WorkloadSpec.safeParse(workload);
  if (!checkedDesign.success || !checkedWorkload.success) {
    return fail("That design could not be written.", 400);
  }

  const result = await found.port.writeCommit(found.repository, parsed.data.branch, {
    parentSha,
    files: designFiles(
      directoryOf(parsed.data.designPath),
      checkedDesign.data,
      checkedWorkload.data,
    ),
    message: message ?? wipMessage(entries),
  });

  return succeed({
    result,
    sha: result.outcome === "committed" ? result.sha : undefined,
  });
}

/**
 * The first commit of a new design: three files where there were none.
 *
 * `parentSha` is the branch head, read here rather than taken from the client —
 * nothing in the browser knows it yet, and this is the one write with no
 * previous commit of its own to build on.
 */
export async function createDesignInRepository(
  target: unknown,
  title: string,
): Promise<Result<{ designPath: string; sha: string }>> {
  const parsed = Target.safeParse(target);
  if (!parsed.success) return fail("That is not a repository path.", 400);

  const found = await portFor(parsed.data);
  if (!found) return unauthorized();

  /*
   * `undefined` here is not a failure — it is a repository with no commits,
   * which is the most ordinary way to arrive: somebody creates an empty
   * repository for their designs and installs KZKT on it. The write becomes
   * git's own first commit, parentless, creating the branch as it lands.
   */
  const head = await found.port.headOf(found.repository, parsed.data.branch);

  /*
   * The Web Crypto global rather than `node:crypto`.
   *
   * Both work on a server; only one survives a bundler. `"use server"` bodies
   * are stripped from the client build by Next, but Storybook's Vite is not
   * Next — and every canvas story reaches this module through the commit sink,
   * so a `node:*` import at module scope broke twenty-three of them at once.
   * The same shape `.storybook/stubs/prisma.ts` exists for, one import away.
   */
  const design = createSeedDesign(() => crypto.randomUUID(), title.trim() || "Untitled design");
  const workload = createDefaultWorkload(design.nodes[0]?.id ?? "any");

  const directory = directoryOf(parsed.data.designPath);
  const result = await found.port.writeCommit(found.repository, parsed.data.branch, {
    parentSha: head,
    files: designFiles(directory, design, workload),
    // An authored message rather than `wip:`, because this one IS an event
    // somebody will meet in a log: the design started here.
    message: `Add design: ${design.title}`,
  });

  if (result.outcome !== "committed") {
    /*
     * The provider's own words, for the same reason `writeCommit` carries
     * them: "that design could not be created" names nothing a person can act
     * on, and the difference between a missing permission and a moved branch
     * is the difference between a settings page and a retry.
     */
    return fail(reasonFor(result), 409);
  }

  return succeed({ designPath: parsed.data.designPath, sha: result.sha });
}

/**
 * What went wrong, in the provider's words where there are any.
 *
 * The same reason `writeCommit` carries GitHub's message rather than a step
 * name: "that design could not be created" names nothing a person can act on,
 * and the difference between a missing permission and a moved branch is the
 * difference between a settings page and a retry.
 */
const reasonFor = (result: CommitResult): string => {
  if (result.outcome === "stale") {
    return "The branch moved while this was being created. Try again.";
  }
  if (result.outcome === "rate-limited") {
    return `Rate limited by the provider — try again in ${Math.ceil(result.retryAfterMs / 1000)}s.`;
  }
  return result.outcome === "failed" ? result.reason : "That design could not be created.";
};
