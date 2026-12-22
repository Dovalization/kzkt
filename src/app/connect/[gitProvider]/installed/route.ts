import { NextResponse } from "next/server";

import { buildRedirect, connectionsWith, forgetReturn } from "@/app/connect/redirects";
import { sceneHref } from "@/app/scenes";
import { findClientHost } from "@/git-provider/config";
import { buildConnectionKey, GitProvider } from "@/git-provider/identity";
import { toCapability } from "@/git-provider/install";
import { CONNECT_RETURN_COOKIE, parseReturnCookie } from "@/git-provider/storage/connect-state";
import { findConnectionByKey } from "@/git-provider/storage/connections";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
import { auth, unstable_update } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";

import type { NextRequest } from "next/server";

/**
 * Where a GitHub App installation lands — the App's Setup URL.
 *
 * Nothing in the query string is believed: this route ignores it and asks the
 * API what is true.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ gitProvider: string }> },
): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) return NextResponse.redirect(new URL("/sign-in", request.nextUrl.origin));

  const gitProvider = GitProvider.safeParse((await params).gitProvider);
  if (!gitProvider.success) return connectionsWith(request, "unknown-provider");

  // The host is not in the path. A deployment has one client for each provider, at one host.
  const connectionKey = buildConnectionKey(gitProvider.data, findClientHost(env, gitProvider.data));
  const connection = await findConnectionByKey(connectionKey);
  if (!connection) return connectionsWith(request, "unknown-provider");

  const port = createGitProviderPort(connection);
  if (!port) return connectionsWith(request, "unknown-provider");

  const listing = await port.listRepositories();
  // Landing here from GitHub's install screen and being unable to list is not
  // evidence the install failed — it is evidence the credential cannot ask.
  const capability = toCapability(listing, connection.capability);

  // Through the same channel a connect goes through, so there is one way a
  // connection changes rather than two that can drift. `withConnection` keeps
  // the origin, so upgrading the one you signed in with does not make it
  // disconnectable.
  await unstable_update({ connect: { ...connection, capability } });

  const returnTo = parseReturnCookie(
    request.cookies.get(CONNECT_RETURN_COOKIE)?.value,
    env.AUTH_SECRET ?? "",
  );
  return forgetReturn(buildRedirect(request, returnTo ?? sceneHref.host(connection.host)));
}
