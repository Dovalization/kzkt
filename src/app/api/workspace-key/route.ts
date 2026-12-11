import "server-only";

import { auth } from "@/shared/infra/auth";
import { deriveWorkspaceKey } from "@/shared/infra/workspace-key";
import { toAccountWorkspaceId } from "@/workspace/workspace";

/**
 * The key of the signed-in account's "My local designs", and the workspace it opens.
 *
 * 404 with no session, as for anything that is not the caller's. `no-store`, because a cached copy
 * of the key would outlive the session that got it.
 */
export async function GET(): Promise<Response> {
  const session = await auth();
  const accountId = session?.user?.id;
  if (accountId === undefined) return new Response(null, { status: 404 });

  const key = Buffer.from(deriveWorkspaceKey(accountId)).toString("base64url");
  const body = { workspaceId: toAccountWorkspaceId(accountId), key };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
