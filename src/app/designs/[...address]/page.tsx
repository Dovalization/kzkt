// Imported for its side effect: evaluating the module validates every registry
// document, so a malformed one fails during prerender rather than lazily at the
// first solve.
import "kzkt/registry/loader";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { toDesignPath } from "kzkt/design/format/discover";
import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";
import { DesignsInRepository } from "@/components/git-provider/designs-in-repository";
import { NewDesignInRepository } from "@/components/git-provider/new-design-in-repository";
import { ProvenanceNote } from "@/components/git-provider/provenance-note";
import { RepositoryList } from "@/components/git-provider/repository-list";
import { buttonVariants } from "@/components/ui/button";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";
import { parseDesignAddress, repositoryUrl } from "@/git-provider/repository";
import { newRepositoryUrl } from "@/git-provider/starter";
import { readConnectionRepositories } from "@/git-provider/storage/connection-repositories";
import { connectionByHost } from "@/git-provider/storage/connections";
import { gitProviderPort } from "@/git-provider/storage/provider-port";
import { openDesign, scanRepository } from "@/git-provider/storage/read-design";
import { auth } from "@/shared/infra/auth";
import { cn } from "@/shared/utils/cn";
import { toRepositoryId } from "@/workspace/repository";

import type { GitProviderPort } from "@/git-provider/port";
import type { Repository } from "@/git-provider/repository";
import type { OpenedDesign } from "@/git-provider/storage/read-design";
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

/**
 * `?branch=` names which version of the design is on screen.
 *
 * Parsed rather than read, the way every other route input here is — a query
 * string is user input and reaches a provider API. Absent means the
 * repository's default branch, so `?branch=main` is never written: one view,
 * one address.
 */
const Query = z.object({ branch: z.string().min(1).optional() });

interface DesignAddressPageProps {
  params: Promise<z.input<typeof Params>>;
  searchParams: Promise<z.input<typeof Query>>;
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

/**
 * Open the design at the branch the address named, or at the default.
 *
 * **A branch that has nothing falls back rather than 404s.** A link outliving
 * the branch it named is ordinary — merged, deleted, or the design moved off it
 * — and "this page could not be found" sends somebody looking for a page rather
 * than for a branch.
 *
 * **`missing` is a report, not a verdict.** The server can only ask the
 * provider, and a branch made in this browser and never pushed is invisible to
 * it while being a perfectly real place to be. So this reads the default's
 * bytes so there is something to seed with, hands the name over, and lets the
 * working copy decide — it is the only thing that can tell a local branch from
 * a link that outlived its branch.
 *
 * The two provider-side failures are one case on purpose. "No such branch" and
 * "that branch does not hold this design" have the same answer and the same
 * fix, and asking which costs a round trip to word a message differently.
 *
 * `undefined` means the DEFAULT branch had nothing either, which IS a 404.
 */
const openAtBranch = async (
  where: {
    port: GitProviderPort;
    repository: Repository;
    designPath: string;
    defaultBranch: string;
  },
  requested: string | undefined,
): Promise<
  { opened: OpenedDesign; head: string | undefined; branch: string; missing?: string } | undefined
> => {
  const { port, repository, designPath, defaultBranch } = where;

  const read = async (branch: string) =>
    await Promise.all([
      openDesign(port, repository, branch, designPath),
      // `readHead` earns its place rather than being a member with no caller:
      // "HEAD" is a moving target, and a git-native tool that cannot say WHICH
      // version is on screen has given up the one thing it claims. It is also
      // the parent Phase 31 commits against.
      port.readHead(repository, branch),
    ]);

  const branch = requested ?? defaultBranch;
  const [opened, head] = await read(branch);
  if (opened) return { opened, head, branch };

  if (branch === defaultBranch) return undefined;

  const [fallback, fallbackHead] = await read(defaultBranch);
  if (!fallback) return undefined;

  return { opened: fallback, head: fallbackHead, branch: defaultBranch, missing: branch };
};

export async function generateMetadata({ params }: DesignAddressPageProps): Promise<Metadata> {
  const parsed = Params.safeParse(await params);
  const address = parsed.success ? parseDesignAddress(parsed.data.address) : undefined;
  if (!address) return { title: "Designs" };
  if (address.kind === "design") return { title: address.design };
  if (address.kind === "repository") return { title: address.projectPath };
  return { title: address.host };
}

export default async function DesignAddressPage({ params, searchParams }: DesignAddressPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  const address = parseDesignAddress(parsed.data.address);
  if (!address) notFound();

  if (address.kind === "host") return <HostView host={address.host} />;

  const reached = await reach(address.host, address.projectPath);
  if (!reached) notFound();

  if (address.kind === "repository") return <RepositoryView reached={reached} />;

  const { port, repository, branch: defaultBranch } = reached;
  const query = Query.safeParse(await searchParams);
  const designPath = toDesignPath(address.design);

  const at = await openAtBranch(
    { port, repository, designPath, defaultBranch },
    query.success ? query.data.branch : undefined,
  );
  if (!at) notFound();

  const { opened, head, branch, missing } = at;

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
          id: `${repository.gitProvider}:${repository.host}:${repository.projectPath}:${designPath}`,
          design: opened.design,
          workload: opened.workload,
          ...(head === undefined
            ? {}
            : {
                repository: {
                  // Computed here, because only a design WITH a remote has an
                  // address to compute one from — a repository with no remote
                  // was given its id when it was created.
                  repositoryId: toRepositoryId(repository),
                  workspaceId: session.user.id,
                  designPath,
                  author: {
                    name: session.user.name ?? "KZKT user",
                    email: session.user.email ?? "noreply@kzkt.dev",
                  },
                  remote: {
                    gitProvider: repository.gitProvider,
                    host: repository.host,
                    projectPath: repository.projectPath,
                    branch,
                    defaultBranch,
                    ...(missing === undefined ? {} : { unresolvedBranch: missing }),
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
      <div className="flex flex-col gap-1">
        <h1 className="font-mono text-xl font-medium">{connection.host}</h1>
        <p className="text-base text-muted-foreground">
          {providerName} — designs that live in a repository, read from it and committed back to it.
        </p>
      </div>

      <RepositoryList
        repositories={entry.repositories}
        capability={entry.capability}
        listing={entry.listing}
        installUrl={entry.installUrl}
        isReadable={entry.isReadable}
        providerName={providerName}
      />

      {starter && (
        <div className="flex flex-col gap-2 border-t border-border pt-6">
          <h2 className="text-base">No designs repository yet?</h2>
          <p className="text-sm leading-snug text-muted-foreground">
            Create one from the KZKT starter — it arrives with a <code>kzkt check</code> workflow
            already wired, so the first pull request against it is gated. Then install KZKT on it to
            open it here.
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

      <Link
        href={sceneHref.designs()}
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        All designs
      </Link>
    </main>
  );
}

/** Every design in one repository, at its default branch. */
async function RepositoryView({ reached }: { reached: Reached }) {
  const { port, repository, branch } = reached;

  const scan = await scanRepository(port, repository, branch);
  // No listing is not an empty listing. A repository that does not exist, or
  // that this credential cannot see, is `notFound` — a page that behaved
  // differently when the repository existed would be an enumeration oracle.
  if (!scan) notFound();

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-mono text-xl font-medium">{repository.projectPath}</h1>
          <a
            href={repositoryUrl(repository)}
            className="text-base text-muted-foreground underline-offset-4 hover:underline"
          >
            {repository.host}
          </a>
        </div>

        <NewDesignInRepository repository={repository} branch={branch} />
      </div>

      <DesignsInRepository scan={scan} repository={repository} />

      <Link
        href={sceneHref.host(repository.host)}
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        All repositories on {repository.host}
      </Link>
    </main>
  );
}
