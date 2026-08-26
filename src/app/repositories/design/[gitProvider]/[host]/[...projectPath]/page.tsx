// Imported for its side effect: evaluating the module validates every registry
// document, so a malformed one fails during prerender rather than lazily at the
// first solve.
import "kzkt/registry/loader";

import { notFound, redirect } from "next/navigation";

import { toDesignPath } from "kzkt/design/format/discover";
import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";
import { ProvenanceNote } from "@/components/git-provider/provenance-note";
import { connectionKey } from "@/git-provider/identity";
import { Repository } from "@/git-provider/repository";
import { connectionByKey } from "@/git-provider/storage/connections";
import { gitProviderPort } from "@/git-provider/storage/provider-port";
import { openDesign } from "@/git-provider/storage/read-design";
import { auth } from "@/shared/infra/auth";
import { toRepositoryId } from "@/workspace/repository";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Design",
};

const Params = z.object({
  gitProvider: z.string().min(1),
  host: z.string().min(1),
  projectPath: z.array(z.string().min(1)).min(2),
});

/**
 * The design within the repository, by name.
 *
 * A query rather than more path segments, and the framework decides that rather
 * than taste: **a catch-all must be the last segment of a route**, so a URL
 * cannot carry two variable-length paths. A repository path nests on GitLab and
 * a design path nests at any depth, so one of them leaves the path — and it is
 * the design, because the repository is what identifies the route.
 *
 * The NAME rather than the file path, which `toDesignPath` turns back into
 * one. `docs/FORMAT.md` §3 makes the path-without-extension a design's
 * identity, so this is the identity travelling rather than a shortening of
 * something else.
 *
 * `docs/MILESTONE-30.md` records this as the one place the `[id]/page.tsx`
 * convention ("a design is a resource, not a mode") bends, and why.
 */
const Search = z.object({ design: z.string().min(1) });

interface RepositoryDesignPageProps {
  params: Promise<z.input<typeof Params>>;
  searchParams: Promise<z.input<typeof Search>>;
}

/**
 * A design that lives in somebody's repository, on the canvas.
 *
 * **Editable since Phase 31, and the permission behind that is the
 * installation.** A GitHub App is installed on repositories the user chose,
 * with `contents: write`, on a consent screen that said so — which is a
 * stronger designation than anything this app could record, and the reason
 * there is no second "designate a home" step. `repositories/actions.ts` has the
 * argument.
 *
 * The `id` on the scene is the design's ADDRESS rather than a row id, and it
 * stays that way now that the sink no longer reads it at all: a repo-backed
 * design commits, and `commitDesign` is told where by `scene.design.repository`.
 * An address is still the honest value for a field something might one day read.
 *
 * `headSha` is a STARTING point rather than live state — every commit moves it,
 * and the committer carries it forward. What this page supplies is the parent
 * for the first write of the session.
 */
export default async function RepositoryDesignPage({
  params,
  searchParams,
}: RepositoryDesignPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const parsedParams = Params.safeParse(await params);
  const parsedSearch = Search.safeParse(await searchParams);
  if (!parsedParams.success || !parsedSearch.success) notFound();

  const repository = Repository.safeParse({
    gitProvider: parsedParams.data.gitProvider,
    host: parsedParams.data.host,
    projectPath: parsedParams.data.projectPath.join("/"),
  });
  if (!repository.success) notFound();

  const connection = await connectionByKey(
    connectionKey(repository.data.gitProvider, repository.data.host),
  );
  if (!connection) notFound();

  const port = gitProviderPort(connection);
  if (!port) notFound();

  /*
   * The installation's own list is the gate, not just the source of a branch
   * name.
   *
   * A repository absent from it is one this credential cannot act on — a
   * hand-typed path, or one the App was never installed on — and attempting the
   * read anyway would send a request we know will be refused. `notFound` is the
   * same answer the rest of this codebase gives for anything owned by somebody
   * else.
   *
   * It also removes a `?? "HEAD"` fallback that could not work: `git/trees`
   * accepts a ref, but `git/ref/heads/HEAD` is a 404 because there is no branch
   * called HEAD. The fallback would have produced a read-only canvas with no
   * stated reason.
   */
  const listing = await port.listRepositories();
  const summary =
    listing.kind === "listed"
      ? listing.repositories.find(
          (each) => each.repository.projectPath === repository.data.projectPath,
        )
      : undefined;
  if (!summary) notFound();

  /*
   * The design and the commit it was read at, together.
   *
   * `readHead` earns its place here rather than being a member with no caller:
   * "HEAD" is a moving target, and a git-native tool that cannot say WHICH
   * version is on screen has given up the one thing it claims. It is also the
   * parent Phase 31 will commit against, so the value is the same one the write
   * path needs.
   */
  const branch = summary.defaultBranch;
  const designPath = toDesignPath(parsedSearch.data.design);
  const [opened, head] = await Promise.all([
    openDesign(port, repository.data, branch, designPath),
    port.readHead(repository.data, branch),
  ]);
  if (!opened) notFound();

  // A design whose head could not be resolved cannot be committed against, so
  // it opens read-only rather than accepting edits with nowhere to put them.
  const canCommit = head !== undefined;

  return (
    <Workspace
      account={<AccountPanel />}
      readOnly={!canCommit}
      scene={{
        name: "design",
        design: {
          id: `${repository.data.gitProvider}:${repository.data.host}:${repository.data.projectPath}:${designPath}`,
          design: opened.design,
          workload: opened.workload,
          ...(head === undefined
            ? {}
            : {
                repository: {
                  // Computed here, because only a design WITH a remote has an
                  // address to compute one from — a repository with no remote
                  // was given its id when it was created.
                  repositoryId: toRepositoryId(repository.data),
                  workspaceId: session.user.id,
                  designPath,
                  author: {
                    name: session.user.name ?? "KZKT user",
                    email: session.user.email ?? "noreply@kzkt.dev",
                  },
                  remote: {
                    gitProvider: repository.data.gitProvider,
                    host: repository.data.host,
                    projectPath: repository.data.projectPath,
                    branch,
                    headSha: head,
                    text: opened.text,
                  },
                },
              }),
        },
      }}
      // The status bar's right-hand end, not the share slot it used to borrow:
      // a repo-backed design has no share panel, and putting one node in
      // another's prop made the header's layout the reason it worked.
      provenance={<ProvenanceNote provenance={opened.provenance} />}
    />
  );
}
