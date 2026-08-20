import { NextResponse } from "next/server";

import { randomUUID } from "node:crypto";

import { callbackUrl, connectionsWith } from "@/app/connect/redirects";
import { auth } from "@/shared/infra/auth";
import {
  CONNECT_COOKIE,
  CONNECT_STATE_MAX_AGE_SECONDS,
  mintConnectState,
} from "@/shared/infra/connect-state";
import { env } from "@/shared/infra/env";
import {
  CONNECT_SCOPES,
  endpointsFor,
  gitProviderClientFrom,
} from "@/shared/infra/git-provider-config";
import {
  DEFAULT_GIT_PROVIDER_HOST,
  GitProvider,
  GitProviderHost,
} from "@/shared/infra/git-provider-identity";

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

  const host = GitProviderHost.safeParse(
    request.nextUrl.searchParams.get("host") ?? DEFAULT_GIT_PROVIDER_HOST[gitProvider.data],
  );
  if (!host.success) return connectionsWith(request, "bad-host");

  const client = gitProviderClientFrom(env, gitProvider.data);
  // Not configured on this deployment. The surface offers no button for it, so
  // arriving here means a hand-typed URL rather than a user going wrong.
  if (!client) return connectionsWith(request, "unknown-provider");

  const { nonce, cookie } = mintConnectState(
    { gitProvider: gitProvider.data, host: host.data },
    randomUUID(),
    // Non-null: `auth.config.ts` throws at import when it is missing, and both
    // this module and that one are on the same server.
    env.AUTH_SECRET ?? "",
  );

  const authorize = new URL(endpointsFor(gitProvider.data, host.data).authorizeUrl);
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
