import { z } from "zod";

import { auth } from "@/auth";
import { AccountPanel } from "@/components/auth/account-panel";
import { type OpenDesign, Workspace } from "@/components/canvas/workspace";
import { getDesign } from "@/lib/designs";
import { isAuthConfigured } from "@/lib/env";
import { loadComponentRegistry } from "@/lib/registry";

// A malformed component definition fails here, during prerender, rather than
// lazily at the first solve with a NaN three layers from its cause. The build
// script already validates the same files, so this is the second of two gates —
// it catches a generated bundle that stopped matching the schema. The client
// loads the map again in `scene-provider.tsx`, where the engine actually uses
// it; this call is here for the failure, not the value.
loadComponentRegistry();

interface PageProps {
  /** Next's own type: a repeated key arrives as an array, an absent one as undefined. */
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * A URL is user input, so it is parsed rather than destructured.
 *
 * `.catch(undefined)` on the field rather than a `safeParse` at the call site,
 * because every way this can be wrong has the same answer: no design, show the
 * local draft. `?design=` gives an empty string, `?design=a&design=b` gives an
 * array, and a hand-typed URL gives anything — none of it worth an error page,
 * and all of it the body below would otherwise have to handle.
 *
 * The payoff is downstream: `design` is a non-empty string or absent, with no
 * third case anywhere after this line.
 */
const SearchParams = z.object({
  design: z.string().min(1).optional().catch(undefined),
});

/**
 * Every way of not opening a design, answered once.
 *
 * The alternative spreads the same question across the page body — no id, no
 * session, no row, not yours — and each of those reads as a separate condition
 * when they are one: the canvas either has a saved design behind it or it is a
 * local draft.
 *
 * The lookup is scoped by the session, so a guessed id returns nothing and
 * falls back to the draft. Same reasoning as `notFound()` in `lib/result.ts`:
 * an id that behaves differently when it exists is an enumeration oracle.
 */
async function openDesign(designId: string | undefined): Promise<OpenDesign | undefined> {
  // `isAuthConfigured` before `auth()`, because Auth.js throws MissingSecret
  // rather than returning an empty session when no OAuth app is set up. Without
  // this, `?design=…` on a fresh clone logs a stack trace on a path invariant 12
  // promises works — it renders the draft either way, which is exactly why it
  // survived a green build and a browser check that never opened that URL
  // unconfigured.
  if (!designId || !isAuthConfigured) return undefined;

  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return undefined;

  const design = await getDesign(userId, designId);
  if (!design) return undefined;

  // `?? undefined` rather than passing the null through: the column is nullable
  // because a design predating it has no workload, and "absent" is what the
  // provider already answers with a default.
  return { id: design.id, scene: design.scene, workload: design.workload ?? undefined };
}

/**
 * `?design=<id>` opens a saved design. Without it the canvas is a local draft
 * that autosaves to this browser and needs no account at all.
 */
export default async function Page({ searchParams }: PageProps) {
  const { design } = SearchParams.parse(await searchParams);

  return <Workspace account={<AccountPanel />} design={await openDesign(design)} />;
}
