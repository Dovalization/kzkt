import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { LocalRepositoryDesigns } from "@/components/workspace/local-repository-designs";
import { auth } from "@/shared/infra/auth";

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
 * away. `docs/MILESTONE-38.md`
 *
 * **The server knows nothing about it, and cannot.** The repository is in this
 * browser's IndexedDB, so all this page contributes is who you are. Even
 * whether the repository EXISTS is a question only the client can answer, which
 * is why the absent case is words on the page rather than a 404.
 */
export default async function LocalRepositoryPage({ params }: LocalRepositoryPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="font-mono text-xl font-medium">{parsed.data.repositoryId}</h1>
        <p className="text-base text-muted-foreground">
          In this browser, with no repository behind it.
        </p>
      </div>

      <LocalRepositoryDesigns
        workspaceId={session.user.id}
        repositoryId={parsed.data.repositoryId}
      />

      <Link
        href={sceneHref.designs()}
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        All designs
      </Link>

      <div className="mt-auto border-t border-border pt-5">
        <AccountPanel />
      </div>
    </main>
  );
}
