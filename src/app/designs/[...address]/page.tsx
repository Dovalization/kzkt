// Imported for its side effect: evaluating the module validates every registry
// document, so a malformed one fails during prerender rather than lazily at the
// first solve.
import "kzkt/registry/loader";

import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { toDesignPath } from "kzkt/design/format/discover";
import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { NewDesignInRepository } from "@/components/git-provider/new-design-in-repository";
import { RepositoryList } from "@/components/git-provider/repository-list";
import { buttonVariants } from "@/components/ui/button";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { BoardSkeleton, HostPageSkeleton, RepositoryPageSkeleton } from "@/components/ui/skeletons";
import { RepositoryDesign } from "@/components/workspace/repository-design";
import { RepositoryDesigns } from "@/components/workspace/repository-designs";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";
import { parseDesignAddress, repositoryUrl } from "@/git-provider/repository";
import { newRepositoryUrl } from "@/git-provider/starter";
import { readConnectionRepositories } from "@/git-provider/storage/connection-repositories";
import { connectionByHost } from "@/git-provider/storage/connections";
import { gitProviderPort } from "@/git-provider/storage/provider-port";
import { auth } from "@/shared/infra/auth";
import { cn } from "@/shared/utils/cn";
import { toRepositoryId } from "@/workspace/repository";

import type { GitProviderPort } from "@/git-provider/port";
import type { Repository } from "@/git-provider/repository";
import type { Metadata } from "next";

/**
 * A host, a repository, or a design — three depths of one address.
 *
 * ```
 * /designs/github.com                                              a host
 * /designs/github.com/Dovalization/test-kzkt-repo                  a repository
 * /designs/github.com/Dovalization/test-kzkt-repo/-/systems/checkout   a design
 * ```
 *
 * **One route because every prefix of a design's URL is a page.** Dropping the
 * design gives the repository, dropping the project path gives the host, and
 * dropping the host gives what this browser holds. A `repositories/` segment
 * sat in the middle of that chain until Phase 38 and broke it —
 * `/designs/repositories/github.com` was not a page and never could be.
 *
 * **The separator is a framework constraint before it is a convention.** Next
 * requires a catch-all to be a route's last segment, so a URL cannot hold two
 * variable-length paths, and a project path nests on GitLab while a design name
 * nests anywhere. `docs/MILESTONE-30.md` recorded that as the reason the design
 * travelled as `?design=`; this keeps the constraint and answers it with
 * GitLab's own `/-/`, which marks the same boundary for the same reason.
 * Splitting it is `parseDesignAddress`, which has the tests.
 *
 * **The provider is absent from the path** because the host implies it —
 * `github/github.com` was one fact written as two segments. What the address
 * reads as now is the repository's own URL minus the scheme, which
 * `repositoryUrl` already computes.
 *
 * `local` and `import` are the only reserved words this creates, and Next
 * resolves a static segment ahead of a catch-all, so both win on their own. A
 * Git server literally named `local` would be unreachable; a hostname with a
 * dot in it — which every real one has — cannot collide.
 */
const Params = z.object({ address: z.array(z.string().min(1)).min(1) });

interface DesignAddressPageProps {
  params: Promise<z.input<typeof Params>>;
}

/** The connection a host names, the port it opens, and nothing more. */
interface Reached {
  port: GitProviderPort;
  repository: Repository;
  branch: string;
}

/**
 * A repository this session can actually act on, at its default branch.
 *
 * **The installation's own list is the gate, not just the source of a branch
 * name.** A repository absent from it is one this credential cannot act on — a
 * hand-typed path, or one the App was never installed on — and attempting the
 * read anyway would send a request we know will be refused. Answering
 * `notFound` is what the rest of this codebase does for anything owned by
 * somebody else.
 *
 * It also removes a `?? "HEAD"` fallback that could not work: `git/trees`
 * accepts a ref, but `git/ref/heads/HEAD` is a 404 because there is no branch
 * called HEAD. The fallback would have produced a read-only canvas with no
 * stated reason.
 */
const reach = async (host: string, projectPath: string): Promise<Reached | undefined> => {
  /*
   * Scoped by the session's own connections, which is what makes a URL safe to
   * take a host from.
   *
   * A repository is reachable only through a credential this user holds, so a
   * host naming a server they have not connected resolves to nothing and 404s.
   * The provider comes back off the connection rather than out of the path — a
   * host serves one provider, so this is a lookup rather than a choice.
   */
  const connection = await connectionByHost(host);
  if (!connection) return undefined;

  const port = gitProviderPort(connection);
  if (!port) return undefined;

  const listing = await port.listRepositories();
  const summary =
    listing.kind === "listed"
      ? listing.repositories.find((each) => each.repository.projectPath === projectPath)
      : undefined;
  if (!summary) return undefined;

  return {
    port,
    repository: { gitProvider: connection.gitProvider, host: connection.host, projectPath },
    branch: summary.defaultBranch,
  };
};

export async function generateMetadata({ params }: DesignAddressPageProps): Promise<Metadata> {
  const parsed = Params.safeParse(await params);
  const address = parsed.success ? parseDesignAddress(parsed.data.address) : undefined;
  if (!address) return { title: "Designs" };
  if (address.kind === "design") return { title: address.design };
  if (address.kind === "repository") return { title: address.projectPath };
  return { title: address.host };
}

export default async function DesignAddressPage({ params }: DesignAddressPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  const address = parseDesignAddress(parsed.data.address);
  if (!address) notFound();

  if (address.kind === "host") {
    return (
      <Suspense fallback={<HostPageSkeleton host={address.host} />}>
        <HostView host={address.host} />
      </Suspense>
    );
  }

  const author = {
    name: session.user.name ?? "KZKT user",
    email: session.user.email ?? "noreply@kzkt.dev",
  };

  /*
   * **A boundary per depth, rather than one route-level loading file.**
   *
   * This is a catch-all serving three shapes — a host, a repository, a design —
   * and Next's route-level loading UI cannot see which one it is standing in
   * for, so its one fallback would be wrong for two of them. Worse for the design: it would
   * paint a page skeleton, then `RepositoryDesign` mounts and paints a BOARD
   * skeleton, and the reader watches the layout change twice before any content
   * arrives.
   *
   * The address is parsed from the URL with no await, so the depth is known
   * here and the fallback can match what will land. `reach` is the wait, and it
   * happens inside the boundary.
   */
  if (address.kind === "repository") {
    return (
      <Suspense fallback={<RepositoryPageSkeleton projectPath={address.projectPath} />}>
        <RepositoryView
          host={address.host}
          projectPath={address.projectPath}
          workspaceId={session.user.id}
          author={author}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<BoardSkeleton label={address.design} />}>
      <DesignView
        host={address.host}
        projectPath={address.projectPath}
        design={address.design}
        workspaceId={session.user.id}
        author={author}
      />
    </Suspense>
  );
}

interface DesignViewProps {
  host: string;
  projectPath: string;
  design: string;
  workspaceId: string;
  author: { name: string; email: string };
}

/**
 * A design in a repository.
 *
 * **This page contributes only what the browser cannot know**: who you are,
 * where the repository is, and what its default branch is called — the three
 * facts that need a credential or a session. The design itself comes out of the
 * clone, because a design's bytes having two sources is the sync problem the
 * git-native arc exists to remove.
 */
async function DesignView({ host, projectPath, design, workspaceId, author }: DesignViewProps) {
  const reached = await reach(host, projectPath);
  if (!reached) notFound();

  const { repository, branch: defaultBranch } = reached;

  return (
    <RepositoryDesign
      workspaceId={workspaceId}
      repositoryId={toRepositoryId(repository)}
      origin={{
        gitProvider: repository.gitProvider,
        host: repository.host,
        projectPath: repository.projectPath,
      }}
      designPath={toDesignPath(design)}
      design={design}
      defaultBranch={defaultBranch}
      author={author}
      account={<AccountPanel />}
    />
  );
}

/** Every repository KZKT can read on one server. */
async function HostView({ host }: { host: string }) {
  const connection = await connectionByHost(host);
  if (!connection) notFound();

  const entry = await readConnectionRepositories(connection);
  const providerName = GIT_PROVIDER_NAME[connection.gitProvider];

  /*
   * Offered for the hosted service only. A self-hosted Enterprise Server cannot
   * see a template that lives on github.com, so the link would open a form that
   * silently drops the template and hands back an empty repository — worse than
   * no link, because it looks like it worked.
   */
  const starter =
    connection.gitProvider === "github" && connection.host === DEFAULT_GIT_PROVIDER_HOST.github
      ? newRepositoryUrl(connection.host, true)
      : undefined;

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      {/* Above the list, for the reason the repository page's is: a way out
          that sits below a list of unknown length moves whenever that length is
          not what the skeleton guessed. */}
      <div className="flex flex-col gap-3">
        <Link
          href={sceneHref.designs()}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          All designs
        </Link>

        <div className="flex flex-col gap-1">
          {/*
            No provider mark here, unlike the repository page. There it carries
            the host, which was removed as a redundant line under the name; here
            the host IS the name, and the provider is spelled out in the sentence
            directly below it. A mark would be the third statement of one fact.
          */}
          <h1 className="font-mono text-xl font-medium">{connection.host}</h1>
          <p className="text-base text-muted-foreground">
            {providerName} — designs that live in a repository, read from it and committed back to
            it.
          </p>
        </div>
      </div>

      <RepositoryList
        repositories={entry.repositories}
        capability={entry.capability}
        listing={entry.listing}
        installUrl={entry.installUrl}
        isReadable={entry.isReadable}
        providerName={providerName}
      />

      {/*
        **Pinned to the bottom so the list above can resize under it.** The main
        is `min-h-dvh flex-col`, so `mt-auto` puts this tail against the bottom
        edge and a repository list that turns out to be shorter or longer than
        its skeleton moves nothing here.

        The whole tail rather than the link alone, because the starter block
        sits between the list and the link. Grouped, the tail grows UPWARD from
        a fixed bottom — the link stays put and the starter appears in space
        that was already empty, which moves no existing content.

        With more content than fits the viewport there is no free space, so
        `mt-auto` does nothing and the layout is what it always was.
      */}
      {/*
        Still pinned, because the starter block is what sits below the list now
        and the list's length is not known until the provider answers. With more
        content than fits the viewport there is no free space, so this does
        nothing and the layout is what it always was.
      */}
      <div className="mt-auto">
        {starter && (
          <div className="flex flex-col gap-2 border-t border-border pt-6">
            <h2 className="text-base">No designs repository yet?</h2>
            <p className="text-sm leading-snug text-muted-foreground">
              Create one from the KZKT starter — it arrives with a <code>kzkt check</code> workflow
              already wired, so the first pull request against it is gated. Then install KZKT on it
              to open it here.
            </p>
            <div>
              {/* A plain anchor: this leaves the app, and prefetching somebody's
                provider is not a thing to do quietly. */}
              <a href={starter} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                Create a designs repository
              </a>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

/** Every design in one repository, at its default branch. */
interface RepositoryViewProps {
  host: string;
  projectPath: string;
  workspaceId: string;
  author: { name: string; email: string };
}

async function RepositoryView({ host, projectPath, workspaceId, author }: RepositoryViewProps) {
  const reached = await reach(host, projectPath);
  if (!reached) notFound();

  const { repository, branch } = reached;

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      {/*
        **The way out sits above the name rather than below the list.** It was
        the last thing on the page, which put it downstream of a list whose
        length is not known until the clone arrives — so it moved every time the
        skeleton's guessed row count was wrong. Above the title it cannot be
        moved by anything below it, and a way back belongs at the top of a page
        regardless.
      */}
      <div className="flex flex-col gap-3">
        <Link
          href={sceneHref.host(repository.host)}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          All repositories on {repository.host}
        </Link>

        <div className="flex items-center justify-between gap-4">
          {/*
            The provider's mark carries the host, the way the canvas popover
            does it — a line that read `github.com` under a name already spelling
            `Dovalization/test-kzkt-repo` said the same thing twice.
          */}
          <h1 className="flex min-w-0 items-center gap-2 font-mono text-xl font-medium">
            <GitProviderMark
              gitProvider={repository.gitProvider}
              className="size-5 shrink-0 text-muted-foreground"
            />
            <a
              href={repositoryUrl(repository)}
              className="truncate underline-offset-4 hover:underline"
            >
              {repository.projectPath}
            </a>
          </h1>

          <NewDesignInRepository
            workspaceId={workspaceId}
            repositoryId={toRepositoryId(repository)}
            author={author}
            repository={repository}
            branch={branch}
          />
        </div>
      </div>

      {/*
        The designs come out of a clone, so this page contributes only what a
        browser cannot know: that the repository is reachable at all, and what
        its default branch is called. `reach` above answers both, and it is the
        one provider call left on this route.
      */}
      <RepositoryDesigns
        workspaceId={workspaceId}
        repositoryId={toRepositoryId(repository)}
        origin={{
          gitProvider: repository.gitProvider,
          host: repository.host,
          projectPath: repository.projectPath,
        }}
        defaultBranch={branch}
        repository={repository}
      />
    </main>
  );
}
