// Imported for its side effect: evaluating the module validates every registry
// document, so a malformed one fails during prerender rather than lazily at the
// first solve. Nothing on this route reads a registry export directly.
import "@/registry/loader";

import { notFound } from "next/navigation";

import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { HistoryPanel } from "@/components/canvas/history-panel";
import { SharePanel } from "@/components/canvas/share-panel";
import { Workspace } from "@/components/canvas/workspace";
import { getDesign, getDesignAccess } from "@/design/storage/designs";
import { historyWindow } from "@/design/storage/history";
import { designRoleFor } from "@/design/storage/permissions";
import { currentUser } from "@/shared/infra/auth";

import type { Metadata } from "next";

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

  // A second query rather than folding these fields into `getDesign`: most
  // callers of a design's content have no reason to also fetch its
  // collaborators, and `getDesignAccess` already exists for exactly this —
  // computing the caller's role is the one thing `getDesign`'s own widened
  // `where` cannot tell you, since a viewer and an editor pass it the same
  // way.
  const access = await getDesignAccess(id);
  const role = access && designRoleFor(userId, access, access.collaborators);
  if (!access || !role) notFound();

  // Authorship is withheld below `editor` in the QUERY, not in the component:
  // a viewer's payload never contains a name, so making a design public cannot
  // publish the list of everyone who edited it (`docs/MILESTONE-16.md`).
  const history = await historyWindow(id, role !== "viewer");

  return (
    <Workspace
      account={<AccountPanel />}
      readOnly={role === "viewer"}
      selfUserId={userId}
      history={
        // Seeded with the same window the store gets, newest first — opening
        // the panel shows the record immediately rather than a spinner over
        // rows the server has already sent. It pages further back on demand.
        <HistoryPanel
          designId={id}
          initialEntries={[...(history?.entries ?? [])].reverse()}
          canRevert={role === "owner"}
          currentUserId={userId}
        />
      }
      share={
        role === "viewer" ? undefined : (
          <SharePanel
            designId={id}
            designTitle={access.title}
            visibility={access.visibility}
            publicRole={access.publicRole}
            owner={access.owner}
            collaborators={access.collaborators}
          />
        )
      }
      scene={{
        name: "design",
        // `?? undefined` rather than passing the null through: the column is
        // nullable because a design predating it has no workload, and "absent"
        // is what the provider already answers with a default.
        design: {
          id: design.id,
          design: design.design,
          workload: design.workload ?? undefined,
          history:
            history === null
              ? undefined
              : {
                  base: history.base,
                  // The window's entries start here, so `base` is the design
                  // one position before the first of them.
                  basePosition: (history.entries[0]?.logPosition ?? 1) - 1,
                  entries: history.entries.map((entry) => ({
                    logPosition: entry.logPosition,
                    createdAt: entry.createdAt.toISOString(),
                    command: entry.command,
                    label: entry.label,
                    ...(entry.undoesLogPosition === null
                      ? {}
                      : { undoesLogPosition: entry.undoesLogPosition }),
                  })),
                },
        },
      }}
    />
  );
}
