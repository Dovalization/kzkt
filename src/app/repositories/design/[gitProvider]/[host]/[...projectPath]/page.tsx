// Imported for its side effect: evaluating the module validates every registry
// document, so a malformed one fails during prerender rather than lazily at the
// first solve.
import "kzkt/registry/loader";

import { notFound, redirect } from "next/navigation";

import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";
import { ProvenanceNote } from "@/components/git-provider/provenance-note";
import { connectionKey } from "@/git-provider/identity";
import { Repository } from "@/git-provider/repository";
import { connectionByKey } from "@/git-provider/storage/connections";
import { gitProviderFor } from "@/git-provider/storage/port-for";
import { openDesign } from "@/git-provider/storage/read-design";
import { auth } from "@/shared/infra/auth";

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
 * The file within the repository.
 *
 * A query rather than more path segments, and the framework decides that rather
 * than taste: **a catch-all must be the last segment of a route**, so a URL
 * cannot carry two variable-length paths. A repository path nests on GitLab and
 * a design path nests at any depth, so one of them leaves the path — and it is
 * the file, because the repository is what identifies the route.
 *
 * `docs/MILESTONE-30.md` records this as the one place the `[id]/page.tsx`
 * convention ("a design is a resource, not a mode") bends, and why.
 */
const Search = z.object({ path: z.string().min(1) });

interface RepositoryDesignPageProps {
  params: Promise<z.input<typeof Params>>;
  searchParams: Promise<z.input<typeof Search>>;
}

/**
 * A design that lives in somebody's repository, on the canvas.
 *
 * **Read-only, and not as a permission.** `readOnly` on a Postgres design means
 * "you are a viewer of this document". Here it means something simpler and more
 * absolute: nothing in this phase can write to a provider, so an editable
 * canvas would accept edits it could never make durable. `design-provider.tsx`
 * skips autosave entirely on a read-only store, which is exactly right — there
 * is no sink to skip TO yet. Phase 31 builds one.
 *
 * The `id` on the scene is the design's ADDRESS rather than a row id, and
 * nothing reads it: the only consumer is the autosave effect, which returns
 * before touching it. Making it the address rather than a fabricated cuid means
 * that if something ever does read it, it reads something true.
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

  const port = gitProviderFor(connection);
  if (!port) notFound();

  /*
   * The design and the commit it was read at, together.
   *
   * `headOf` earns its place here rather than being a member with no caller:
   * "HEAD" is a moving target, and a git-native tool that cannot say WHICH
   * version is on screen has given up the one thing it claims. It is also the
   * parent Phase 31 will commit against, so the value is the same one the write
   * path needs.
   */
  const [opened, head] = await Promise.all([
    openDesign(port, repository.data, "HEAD", parsedSearch.data.path),
    port.headOf(repository.data, "HEAD"),
  ]);
  if (!opened) notFound();

  return (
    <Workspace
      account={<AccountPanel />}
      readOnly
      scene={{
        name: "design",
        design: {
          id: `${repository.data.gitProvider}:${repository.data.host}:${repository.data.projectPath}:${parsedSearch.data.path}`,
          design: opened.design,
          workload: opened.workload,
        },
      }}
      share={
        <ProvenanceNote
          provenance={opened.provenance}
          path={parsedSearch.data.path}
          commit={head}
        />
      }
    />
  );
}
