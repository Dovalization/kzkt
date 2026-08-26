// Imported for its side effect: evaluating the module validates every registry
// document, so a malformed one fails during prerender rather than lazily at the
// first solve.
import "kzkt/registry/loader";

import { notFound, redirect } from "next/navigation";

import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { LocalDesign } from "@/components/workspace/local-design";
import { auth } from "@/shared/infra/auth";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Design",
};

/**
 * The design is path segments now, and needs no separator.
 *
 * The asymmetry with `/designs/repositories/<host>/<path>/-/<design>` is the
 * point rather than an inconsistency: a repository id is exactly ONE segment,
 * so nothing is ambiguous about where it stops and the design begins. The
 * separator exists over there because a project path nests and this one cannot.
 * `docs/MILESTONE-38.md`
 */
const Params = z.object({
  repositoryId: z.string().min(1),
  design: z.array(z.string().min(1)).min(1),
});

interface LocalDesignPageProps {
  params: Promise<z.input<typeof Params>>;
}

/**
 * A design in a repository with no remote.
 *
 * **The server knows nothing about it, and cannot.** The design is a file in
 * this browser's IndexedDB, so all this page contributes is who you are — the
 * author local commits are written as, and the workspace the repository lives
 * in. Everything else arrives after mount.
 *
 * It is still behind the gate. Invariant 12's test is whether the tool works
 * across a reload with NO ACCOUNT, and `proxy.ts` gates every route: reaching a
 * workspace at all means signing in first. What Phase 9 removed was the
 * signed-out canvas, and this is not one.
 */
export default async function LocalDesignPage({ params }: LocalDesignPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  return (
    <LocalDesign
      workspaceId={session.user.id}
      repositoryId={parsed.data.repositoryId}
      design={parsed.data.design.join("/")}
      author={{
        name: session.user.name ?? "KZKT user",
        email: session.user.email ?? "noreply@kzkt.dev",
      }}
      account={<AccountPanel />}
    />
  );
}
