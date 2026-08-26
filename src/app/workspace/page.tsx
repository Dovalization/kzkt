import { redirect } from "next/navigation";

import { AccountPanel } from "@/components/auth/account-panel";
import { NewLocalDesign } from "@/components/workspace/new-local-design";
import { WorkspaceList } from "@/components/workspace/workspace-list";
import { auth } from "@/shared/infra/auth";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Workspace",
};

/**
 * What this browser is holding.
 *
 * **The server can say almost nothing here**, and that is the point rather than
 * a limitation: a workspace is repositories in IndexedDB, so the only thing
 * this page contributes is who you are and the fact that you are signed in.
 * Everything on it arrives after mount.
 *
 * A separate page from `/repositories`, which asks a provider what exists.
 * `docs/MILESTONE-30.md` declined merging the two lists and the reason stands —
 * a merged one needs an index cache and the webhooks to invalidate it, and both
 * are phases away. These answer different questions anyway: what GitHub has,
 * and what is only here.
 */
export default async function WorkspacePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-2 border-b border-border pb-5">
        <h1 className="text-2xl font-medium">Workspace</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          The repositories this browser is holding a copy of. Work that has not been pushed lives
          here and nowhere else — clearing this browser&rsquo;s storage takes it with it.
        </p>
      </header>

      {/*
        The workspace is per signed-in person, so two accounts on one browser
        never share a disk. `session.user.id` is the same value the canvas
        threads through as `RepositoryHome.workspaceId`.
      */}
      <NewLocalDesign
        workspaceId={session.user.id}
        author={{
          name: session.user.name ?? "KZKT user",
          email: session.user.email ?? "noreply@kzkt.dev",
        }}
      />

      <WorkspaceList workspaceId={session.user.id} />

      <div className="mt-auto border-t border-border pt-5">
        <AccountPanel />
      </div>
    </main>
  );
}
