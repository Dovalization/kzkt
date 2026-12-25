// Imported for its side effect: evaluating the module validates every registry
// document, so a malformed one fails during prerender rather than lazily at the
// first solve.
import "kzkt/registry/loader";

import { Suspense } from "react";
import { notFound } from "next/navigation";

import { toDesignPath } from "kzkt/design/format/discover";
import { z } from "zod";

import { findReachedRepository, isUnreachable } from "@/app/designs/[...address]/reach";
import { requireAccountStore } from "@/app/designs/session-store";
import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { AccessWindow } from "@/components/git-provider/access-window";
import { HostRepositories } from "@/components/git-provider/host-repositories";
import { NewDesignInRepository } from "@/components/git-provider/new-design-in-repository";
import { TemplateOffer } from "@/components/git-provider/template-offer";
import { HostNotAnswering } from "@/components/git-provider/unreachable";
import { CutText } from "@/components/ui/cut-text";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { BoardSkeleton, HostPageSkeleton, RepositoryPageSkeleton } from "@/components/ui/skeletons";
import { RepositoryDesign } from "@/components/workspace/repository-design";
import { RepositoryDesigns } from "@/components/workspace/repository-designs";
import { UnpushedCommits } from "@/components/workspace/unpushed-commits";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import {
  buildRepositoryUrl,
  decodeAddressSegments,
  type DesignAddress,
  parseDesignAddress,
} from "@/git-provider/repository";
import { findConnectionByHost } from "@/git-provider/storage/connections";

import type { Unreached } from "@/app/designs/[...address]/reach";
import type { LocalStore } from "@/workspace/local-store";
import type { Metadata } from "next";

/**
 * A host, a repository, or a design — three depths of one address.
 *
 * ```
 * /designs/github.com                                              a host
 * /designs/github.com/acme/designs                                 a repository
 * /designs/github.com/acme/designs/-/systems/checkout                  a design
 * ```
 */
const Params = z.object({ address: z.array(z.string().min(1)).min(1) });

interface DesignAddressPageProps {
  params: Promise<z.input<typeof Params>>;
}

const readAddress = async (
  params: DesignAddressPageProps["params"],
): Promise<DesignAddress | undefined> => {
  const parsed = Params.safeParse(await params);
  const segments = parsed.success ? decodeAddressSegments(parsed.data.address) : undefined;
  return segments === undefined ? undefined : parseDesignAddress(segments);
};

export async function generateMetadata({ params }: DesignAddressPageProps): Promise<Metadata> {
  const address = await readAddress(params);
  if (!address) return { title: "Designs" };
  if (address.kind === "design") return { title: address.designName };
  if (address.kind === "repository") return { title: address.projectPath };
  return { title: address.host };
}

export default async function DesignAddressPage({ params }: DesignAddressPageProps) {
  const { store, author } = await requireAccountStore();
  const { workspaceId } = store;

  const address = await readAddress(params);
  if (!address) notFound();

  if (address.kind === "host") {
    return (
      <PageShell account={<AccountPanel />}>
        <Suspense fallback={<HostPageSkeleton host={address.host} />}>
          <HostView host={address.host} store={store} />
        </Suspense>
      </PageShell>
    );
  }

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
   * here and the fallback can match what will land. `findReachedRepository` is the wait, and it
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
  const reached = await findReachedRepository(host, projectPath);
  if (isUnreachable(reached)) {
    // Its own shell: a board renders without one, so there is nothing to nest
    // this inside the way the host and repository views already are.
    return (
      <PageShell account={<AccountPanel />}>
        <UnreachedView
          unreached={reached}
          design={design}
          host={host}
          projectPath={projectPath}
          workspaceId={workspaceId}
        />
      </PageShell>
    );
  }
  if (!reached) notFound();

  const { repository, branch: defaultBranch } = reached;

  return (
    <RepositoryDesign
      workspaceId={workspaceId}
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

interface UnreachedViewProps {
  unreached: Unreached;
  /** The design that the address names. Without it the address is the one of a repository. */
  design?: string;
  host: string;
  projectPath: string;
  workspaceId: string;
}

/** An address that this person cannot open now, and what they can do about it. */
function UnreachedView({ unreached, design, host, projectPath, workspaceId }: UnreachedViewProps) {
  const { gitProvider } = unreached;
  const providerName = GIT_PROVIDER_NAME[gitProvider];
  const accessSubject =
    design === undefined
      ? { kind: "repository" as const, name: projectPath, detail: host }
      : { kind: "design" as const, name: design, detail: projectPath };

  // Work that was never pushed is still in this browser, whatever the Git provider lets the person see.
  const unpushedCommits = (
    <UnpushedCommits
      workspaceId={workspaceId}
      origin={{ gitProvider, host, projectPath }}
      designPath={design === undefined ? undefined : toDesignPath(design)}
    />
  );

  if (unreached.reason === "no-answer") {
    return (
      <HostNotAnswering gitProvider={gitProvider} host={host}>
        {unpushedCommits}
      </HostNotAnswering>
    );
  }

  if (unreached.reason === "not-connected") {
    return (
      <AccessWindow
        title={`Connect ${providerName}`}
        gitProvider={gitProvider}
        subject={accessSubject}
        step={{ kind: "connect", gitProvider, host, label: "Connect" }}
        note={`${providerName} asks you to allow this. The ${accessSubject.kind} opens here after that.`}
      >
        {unpushedCommits}
      </AccessWindow>
    );
  }

  if (unreached.reason === "not-listed") {
    const choice = { kind: "choose-repositories", gitProvider, host, label: "Add" } as const;
    return unreached.canChooseRepositories ? (
      <AccessWindow
        title="Add repositories"
        gitProvider={gitProvider}
        subject={accessSubject}
        step={choice}
        note={`On ${providerName}, you select the repositories to add. If this one is not there, you have no access to it.`}
      >
        {unpushedCommits}
      </AccessWindow>
    ) : (
      <AccessWindow
        title="No access to this repository"
        gitProvider={gitProvider}
        subject={accessSubject}
        note="Your connection does not list this repository. You may have no access to it."
      >
        {unpushedCommits}
      </AccessWindow>
    );
  }

  return (
    <AccessWindow
      title={`Reconnect ${providerName}`}
      gitProvider={gitProvider}
      subject={accessSubject}
      step={{ kind: "connect", gitProvider, host, label: "Reconnect" }}
      note="The connection has expired. Nothing is lost."
    >
      {unpushedCommits}
    </AccessWindow>
  );
}

/** Every repository KZKT can read on one server. */
interface HostViewProps {
  host: string;
  /** Passed through so each row can say whether this browser holds it. */
  store: LocalStore;
}

async function HostView({ host, store }: HostViewProps) {
  const connection = await findConnectionByHost(host);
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
              className="size-6 shrink-0 text-muted-foreground"
            />
            <CutText text={connection.host} isFocusable className="truncate" />
          </>
        }
        lede={`${gitProviderName} — designs that live in a repository, read from it and committed back to it.`}
      />

      {/* The same component `/designs` renders per connection, so a repository
          reads the same on both pages — including whether this browser has it. */}
      <HostRepositories store={store} connection={connection} />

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
        <TemplateOffer gitProvider={connection.gitProvider} host={connection.host} />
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
  const reached = await findReachedRepository(host, projectPath);
  if (isUnreachable(reached)) {
    return (
      <UnreachedView
        unreached={reached}
        host={host}
        projectPath={projectPath}
        workspaceId={workspaceId}
      />
    );
  }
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
              className="size-6 shrink-0 text-muted-foreground"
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
        its default branch is called. `findReachedRepository` above answers both, and it is the
        one provider call left on this route.
      */}
      <RepositoryDesigns
        workspaceId={workspaceId}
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
