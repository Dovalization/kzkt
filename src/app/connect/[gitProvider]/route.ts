import { NextResponse } from "next/server";

import { randomUUID } from "node:crypto";

import { callbackUrl, connectionsWith } from "@/app/connect/redirects";
import {
  buildEndpoints,
  CONNECT_SCOPES,
  findClientHost,
  findConnectableGitProviders,
  toGitProviderClient,
} from "@/git-provider/config";
import { toReturnAddress } from "@/git-provider/connect-return";
import { GitProvider, GitProviderHost } from "@/git-provider/identity";
import {
  buildConnectState,
  CONNECT_COOKIE,
  CONNECT_STATE_MAX_AGE_SECONDS,
} from "@/git-provider/storage/connect-state";
import { auth } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";

import type { NextRequest } from "next/server";

/**
 * Step one of an OAuth round trip that is ours rather than Auth.js's.
 *
 * `signIn(provider)` cannot do this: it would REPLACE the identity rather than
 * add a connection, which is exactly the conflation this phase exists to undo.
 * And Auth.js's own account-linking goes through the adapter's `Account` table,
 * which this arc deletes.
 *
 * A GET rather than a Server Action because it ends in a cross-origin redirect
 * to a consent screen, which is not something an action can return.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ gitProvider: string }> },
): Promise<NextResponse> {
  // `proxy.ts` has already refused an unauthenticated request, and this asks
  // again for the reason every Server Action does: a gate one layer up is a
  // configuration away from not being there.
  const session = await auth();
  if (!session?.user) return NextResponse.redirect(new URL("/sign-in", request.url));

  const gitProvider = GitProvider.safeParse((await params).gitProvider);
  if (!gitProvider.success) return connectionsWith(request, "unknown-provider");

  // Not configured on this deployment. The surface offers no button for it, so
  // arriving here means a hand-typed URL rather than a user going wrong.
  if (!findConnectableGitProviders(env).includes(gitProvider.data)) {
    return connectionsWith(request, "unknown-provider");
  }

  // A client is registered at one host, so a host other than its own is refused before anything
  // leaves for it.
  const host = GitProviderHost.safeParse(
    request.nextUrl.searchParams.get("host") ?? findClientHost(env, gitProvider.data),
  );
  const client = host.success ? toGitProviderClient(env, gitProvider.data, host.data) : undefined;
  if (!host.success || !client) return connectionsWith(request, "bad-host");

  const returnTo = toReturnAddress(request.nextUrl.searchParams.get("returnTo"));
  const { nonce, cookie } = buildConnectState(
    { gitProvider: gitProvider.data, host: host.data, ...(returnTo !== undefined && { returnTo }) },
    randomUUID(),
    // Non-null: `auth.config.ts` throws at import when it is missing, and both
    // this module and that one are on the same server.
    env.AUTH_SECRET ?? "",
  );

  const authorize = new URL(buildEndpoints(gitProvider.data, host.data).authorizeUrl);
  authorize.searchParams.set("client_id", client.clientId);
  authorize.searchParams.set("redirect_uri", callbackUrl(request, gitProvider.data));
  authorize.searchParams.set("scope", CONNECT_SCOPES[gitProvider.data]);
  authorize.searchParams.set("state", nonce);
  // GitLab requires it; GitHub ignores it. Sending it always is one branch
  // fewer than sending it per provider.
  authorize.searchParams.set("response_type", "code");

  const answer = NextResponse.redirect(authorize);
  answer.cookies.set(CONNECT_COOKIE, cookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/connect",
    maxAge: CONNECT_STATE_MAX_AGE_SECONDS,
  });
  return answer;
}
