import { notFound, redirect } from "next/navigation";

import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { LocalRepositoryDesigns } from "@/components/workspace/local-repository-designs";
import { auth } from "@/shared/infra/auth";
import { toAccountWorkspaceId } from "@/workspace/workspace";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Local repository",
};

const Params = z.object({ repositoryId: z.string().min(1) });

interface LocalRepositoryPageProps {
  params: Promise<z.input<typeof Params>>;
}

/**
 * A repository with no remote, and the designs in it.
 *
 * **The local mirror of `/designs/<host>/<projectPath>`**, so both halves of the
 * address chain have a page at the same depth. Before Phase 38 there was none:
 * a local design was addressable only in full, which made it reachable exactly
 * once — at the moment you created one — and lost the moment you navigated
 * away. Phase 38
 *
 * **The server knows nothing about it, and cannot.** The repository is in this
 * browser's IndexedDB, so all this page contributes is who you are. Even
 * whether the repository EXISTS is a question only the client can answer, which
 * is why the absent case is words on the page rather than a 404.
 */
export default async function LocalRepositoryPage({ params }: LocalRepositoryPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const workspaceId = toAccountWorkspaceId(session.user.id);

  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        back={{ href: sceneHref.designs(), label: "All designs" }}
        isAddress
        title={parsed.data.repositoryId}
        lede="In this browser, with no repository behind it."
      />

      <LocalRepositoryDesigns workspaceId={workspaceId} repositoryId={parsed.data.repositoryId} />
    </PageShell>
  );
}
