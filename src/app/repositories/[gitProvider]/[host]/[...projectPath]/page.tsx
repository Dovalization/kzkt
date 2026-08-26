import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { DesignsInRepository } from "@/components/git-provider/designs-in-repository";
import { NewDesignInRepository } from "@/components/git-provider/new-design-in-repository";
import { connectionKey } from "@/git-provider/identity";
import { Repository, repositoryUrl } from "@/git-provider/repository";
import { connectionByKey } from "@/git-provider/storage/connections";
import { gitProviderPort } from "@/git-provider/storage/provider-port";
import { scanRepository } from "@/git-provider/storage/read-design";
import { auth } from "@/shared/infra/auth";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Repository",
};

/**
 * The three parts of a repository, spelled out in the path rather than packed
 * into one encoded segment.
 *
 * `repositoryKey` uses colons and is for a map key; a URL that carried it would
 * be `github%3Agithub.com%3Aowner%2Frepo`, which is unreadable and unlinkable.
 * Here the shape reads as what it is — `/repositories/github/github.com/owner/repo`
 * — and `projectPath` is a catch-all because GitLab projects nest arbitrarily
 * deep.
 */
const Params = z.object({
  gitProvider: z.string().min(1),
  host: z.string().min(1),
  projectPath: z.array(z.string().min(1)).min(2),
});

interface RepositoryPageProps {
  params: Promise<z.input<typeof Params>>;
}

/**
 * Every design in one repository.
 *
 * Read at the default branch, which is what "the repository" means to somebody
 * who has not picked a ref. Choosing one is a Phase 32 concern — a session
 * edits on a branch — and offering a ref picker over a read-only canvas would
 * be a control with nothing behind it.
 */
export default async function RepositoryPage({ params }: RepositoryPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  const repository = Repository.safeParse({
    gitProvider: parsed.data.gitProvider,
    host: parsed.data.host,
    projectPath: parsed.data.projectPath.join("/"),
  });
  if (!repository.success) notFound();

  // Scoped by the session's own connections: a repository is reachable only
  // through a credential this user holds, so a path naming somebody else's
  // repository resolves to no connection and 404s. Nothing here takes an
  // identifier from the URL and looks it up globally.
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
  const branch = summary.defaultBranch;

  const scan = await scanRepository(port, repository.data, branch);
  // No listing is not an empty listing. A repository that does not exist, or
  // that this credential cannot see, is `notFound` — the same answer the rest
  // of this codebase gives for anything owned by somebody else, because a page
  // that behaved differently when the repository existed would be an
  // enumeration oracle.
  if (!scan) notFound();

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-mono text-xl font-medium">{repository.data.projectPath}</h1>
          <a
            href={repositoryUrl(repository.data)}
            className="text-base text-muted-foreground underline-offset-4 hover:underline"
          >
            {repository.data.host}
          </a>
        </div>

        <NewDesignInRepository repository={repository.data} branch={branch} />
      </div>

      <DesignsInRepository scan={scan} repository={repository.data} />

      <Link
        href={sceneHref.repositories()}
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        All repositories
      </Link>
    </main>
  );
}
