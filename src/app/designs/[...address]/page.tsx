// Imported for its side effect: evaluating the module validates every registry
// document, so a malformed one fails during prerender rather than lazily at the
// first solve.
import "kzkt/registry/loader";

import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";

import { toDesignPath } from "kzkt/design/format/discover";
import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { HostRepositories } from "@/components/git-provider/host-repositories";
import { NewDesignInRepository } from "@/components/git-provider/new-design-in-repository";
import { StarterOffer } from "@/components/git-provider/starter-offer";
import { Unreachable, type UnreachableReason } from "@/components/git-provider/unreachable";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { BoardSkeleton, HostPageSkeleton, RepositoryPageSkeleton } from "@/components/ui/skeletons";
import { RepositoryDesign } from "@/components/workspace/repository-design";
import { RepositoryDesigns } from "@/components/workspace/repository-designs";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { buildRepositoryUrl, parseDesignAddress } from "@/git-provider/repository";
import { getConnectionByHost } from "@/git-provider/storage/connections";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
import { auth } from "@/shared/infra/auth";
import { toCommitAuthor } from "@/workspace/commit-author";
import { toRepositoryId } from "@/workspace/repository";
import { toAccountWorkspaceId } from "@/workspace/workspace";

import type { GitProviderPort } from "@/git-provider/port";
import type { Repository } from "@/git-provider/repository";
import type { Metadata } from "next";

/**
 * A host, a repository, or a design — three depths of one address.
 *
 * ```
 * /designs/github.com                                              a host
 * /designs/github.com/acme/designs                                 a repository
 * /designs/github.com/acme/designs/-/systems/checkout                  a design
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
 * nests anywhere. Phase 30 recorded that as the reason the design
 * travelled as `?design=`; this keeps the constraint and answers it with
 * GitLab's own `/-/`, which marks the same boundary for the same reason.
 * Splitting it is `parseDesignAddress`, which has the tests.
 *
 * **The provider is absent from the path** because the host implies it —
 * `github/github.com` was one fact written as two segments. What the address
 * reads as now is the repository's own URL minus the scheme, which
 * `buildRepositoryUrl` already computes.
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
/**
 * Why a reach failed, when the answer is worth showing rather than 404ing.
 *
 * `undefined` used to be all four outcomes at once. Two of them are genuinely
 * "not there" and still answer 404; the other two are the provider telling us
 * something the user can act on, and `Unreachable` says it.
 */
const reach = async (
  host: string,
  projectPath: string,
): Promise<Reached | UnreachableReason | undefined> => {
  /*
   * Scoped by the session's own connections, which is what makes a URL safe to
   * take a host from.
   *
   * A repository is reachable only through a credential this user holds, so a
   * host naming a server they have not connected resolves to nothing and 404s.
   * The provider comes back off the connection rather than out of the path — a
   * host serves one provider, so this is a lookup rather than a choice.
   */
  const connection = await getConnectionByHost(host);
  if (!connection) return undefined;

  const port = createGitProviderPort(connection);
  if (!port) return undefined;

  const listing = await port.listRepositories();
  // Not folded into the `find` below: a credential that was refused and a
  // listing that simply does not contain this repository are different answers,
  // and giving both to `notFound` is what put a bare 404 in front of an expired
  // token.
  if (listing.kind !== "listed") return listing.kind;

  const summary = listing.repositories.find((each) => each.repository.projectPath === projectPath);
  if (!summary) return undefined;

  return {
    port,
    repository: { gitProvider: connection.gitProvider, host: connection.host, projectPath },
    branch: summary.defaultBranch,
  };
};

/** `reach` answered with a reason rather than a repository. */
const isUnreachable = (
  reached: Reached | UnreachableReason | undefined,
): reached is UnreachableReason => typeof reached === "string";

export async function generateMetadata({ params }: DesignAddressPageProps): Promise<Metadata> {
  const parsed = Params.safeParse(await params);
  const address = parsed.success ? parseDesignAddress(parsed.data.address) : undefined;
  if (!address) return { title: "Designs" };
  if (address.kind === "design") return { title: address.designName };
  if (address.kind === "repository") return { title: address.projectPath };
  return { title: address.host };
}

export default async function DesignAddressPage({ params }: DesignAddressPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const workspaceId = toAccountWorkspaceId(session.user.id);

  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  const address = parseDesignAddress(parsed.data.address);
  if (!address) notFound();

  if (address.kind === "host") {
    return (
      <PageShell account={<AccountPanel />}>
        <Suspense fallback={<HostPageSkeleton host={address.host} />}>
          <HostView host={address.host} workspaceId={workspaceId} />
        </Suspense>
      </PageShell>
    );
  }

  const author = toCommitAuthor(session.user);

  /*
   * **A boundary per depth, rather than one route-level loading file.**
   *
   * This is a catch-all serving three shapes — a host, a repository, a design —
   * and Next's route-level loading UI cannot see which one it is standing in
   * for, so its one fallback would be wrong for two of them. Worse for the design: it would
   * paint a page skeleton, then `RepositoryDesign` mounts and paints a BOARD
   * skeleton, and the user watches the layout change twice before any content
   * arrives.
   *
   * The address is parsed from the URL with no await, so the depth is known
   * here and the fallback can match what will land. `reach` is the wait, and it
   * happens inside the boundary.
   */
  if (address.kind === "repository") {
    return (
      <PageShell account={<AccountPanel />}>
        <Suspense fallback={<RepositoryPageSkeleton projectPath={address.projectPath} />}>
          <RepositoryView
            host={address.host}
            projectPath={address.projectPath}
            workspaceId={workspaceId}
            author={author}
          />
        </Suspense>
      </PageShell>
    );
  }

  return (
    <Suspense fallback={<BoardSkeleton label={address.designName} />}>
      <DesignView
        host={address.host}
        projectPath={address.projectPath}
        design={address.designName}
        workspaceId={workspaceId}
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
  if (isUnreachable(reached)) {
    // Its own shell: a board renders without one, so there is nothing to nest
    // this inside the way the host and repository views already are.
    return (
      <PageShell account={<AccountPanel />}>
        <Unreachable reason={reached} host={host} />
      </PageShell>
    );
  }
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
interface HostViewProps {
  host: string;
  /** Passed through so each row can say whether this browser holds it. */
  workspaceId: string;
}

async function HostView({ host, workspaceId }: HostViewProps) {
  const connection = await getConnectionByHost(host);
  if (!connection) notFound();

  const gitProviderName = GIT_PROVIDER_NAME[connection.gitProvider];

  return (
    <>
      <PageHeading
        back={{ href: sceneHref.designs(), label: "All designs" }}
        isAddress
        title={
          <>
            <GitProviderMark
              gitProvider={connection.gitProvider}
              className="size-5 shrink-0 text-muted-foreground"
            />
            {connection.host}
          </>
        }
        lede={`${gitProviderName} — designs that live in a repository, read from it and committed back to it.`}
      />

      {/* The same component `/designs` renders per connection, so a repository
          reads the same on both pages — including whether this browser has it. */}
      <HostRepositories workspaceId={workspaceId} connection={connection} />

      {/*
        **Fixed to the bottom so the list above can resize under it.** The main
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
        Still fixed, because this is what sits below the list now and the
        list's length is not known until the provider answers. With more content
        than fits the viewport there is no free space, so this does nothing and
        the layout is what it always was.
      */}
      {/* No rule of its own: the list above closes itself, and a second line
          under it doubles up the moment the list is long enough that `mt-auto`
          has no free space to give. Only a `List` draws one. */}
      <div className="mt-auto pt-6 empty:hidden">
        <StarterOffer gitProvider={connection.gitProvider} host={connection.host} />
      </div>
    </>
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
  if (isUnreachable(reached)) return <Unreachable reason={reached} host={host} />;
  if (!reached) notFound();

  const { repository, branch } = reached;

  return (
    <>
      {/*
        The mark carries the host, the way the canvas popover does it — a line
        reading `github.com` under a name already spelling
        `acme/designs` said the same thing twice.
      */}
      <PageHeading
        back={{
          href: sceneHref.host(repository.host),
          label: `All repositories on ${repository.host}`,
        }}
        isAddress
        title={
          <>
            <GitProviderMark
              gitProvider={repository.gitProvider}
              className="size-5 shrink-0 text-muted-foreground"
            />
            <a
              href={buildRepositoryUrl(repository)}
              className="truncate underline-offset-4 hover:underline"
            >
              {repository.projectPath}
            </a>
          </>
        }
        actions={
          <NewDesignInRepository
            workspaceId={workspaceId}
            author={author}
            repository={repository}
            branch={branch}
          />
        }
      />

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
    </>
  );
}
