import { notFound } from "next/navigation";

import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";
import { getDesign } from "@/design/storage/designs";
import { loadComponentRegistry } from "@/registry/loader";
import { currentUser } from "@/shared/infra/auth";

import type { Metadata } from "next";

loadComponentRegistry();

interface DesignPageProps {
  params: Promise<{ id: string }>;
}

/** A URL is user input. Design ids are cuids minted by Prisma — never trust the path. */
const Params = z.object({ id: z.string().min(1) });

export const metadata: Metadata = {
  title: "Design",
};

/**
 * A saved design, opened by id.
 *
 * A route rather than `?design=<id>`, because a design is a resource and not a
 * mode of the canvas — and because the three canvases differ in what they are,
 * which a search param on one page could only express as an absence.
 *
 * Every way of not opening it collapses to `notFound()`: no session, no row,
 * not yours. Unauthorised is deliberately indistinguishable from missing, the
 * same reasoning `lib/result.ts` gives — an id that behaves differently when it
 * exists is an enumeration oracle. It used to fall back to the draft, which is
 * wrong now that the draft has a URL of its own: silently showing a different
 * document than the one asked for is worse than saying it is not there.
 */
export default async function DesignPage({ params }: DesignPageProps) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();
  const { id } = parsed.data;

  // `currentUser` rather than `auth()`, because an unconfigured clone has no
  // session to read and Auth.js throws MissingSecret rather than saying so.
  const userId = (await currentUser())?.id;
  if (!userId) notFound();

  const design = await getDesign(userId, id);
  if (!design) notFound();

  return (
    <Workspace
      account={<AccountPanel />}
      scene={{
        name: "design",
        // `?? undefined` rather than passing the null through: the column is
        // nullable because a design predating it has no workload, and "absent"
        // is what the provider already answers with a default.
        design: { id: design.id, design: design.design, workload: design.workload ?? undefined },
      }}
    />
  );
}
