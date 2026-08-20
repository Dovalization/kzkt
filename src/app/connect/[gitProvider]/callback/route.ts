import { NextResponse } from "next/server";

import { callbackUrl, connectionsWith } from "@/app/connect/redirects";
import { sceneHref } from "@/app/scenes";
import { auth, unstable_update } from "@/shared/infra/auth";
import { CONNECT_COOKIE, verifyConnectState } from "@/shared/infra/connect-state";
import { env } from "@/shared/infra/env";
import { GRANTED_CAPABILITY } from "@/shared/infra/git-provider-config";
import { GitProvider } from "@/shared/infra/git-provider-identity";
import { exchangeCode } from "@/shared/infra/git-provider-session";

import type { NextRequest } from "next/server";

/**
 * Step two: the provider sends the user back, and this decides whether to believe
 * it.
 *
 * **`state` is checked before anything else happens**, and that ordering is the
 * point rather than an optimisation. A callback accepted without a matching
 * state is an attacker's authorization being written into somebody else's
 * session — they connect their repositories to your account, and everything you
 * write afterwards goes somewhere they can read. `connect-state.ts` has the
 * mechanism; this has the one call that uses it.
 *
 * The cookie is cleared on every path, success and failure alike. A state that
 * has been used is a state that must not be usable again.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ gitProvider: string }> },
): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) return NextResponse.redirect(new URL("/sign-in", request.nextUrl.origin));

  // Parsed rather than passed through, even though `verifyConnectState` only
  // compares it: a segment that is not a provider we know cannot match any
  // cookie we minted, so refusing it here says what happened instead of
  // reporting a state mismatch that did not occur.
  const fromPath = GitProvider.safeParse((await params).gitProvider);
  if (!fromPath.success) return spent(connectionsWith(request, "unknown-provider"));

  const intent = verifyConnectState(
    request.cookies.get(CONNECT_COOKIE)?.value,
    request.nextUrl.searchParams.get("state"),
    fromPath.data,
    env.AUTH_SECRET ?? "",
  );
  if (!intent) return spent(connectionsWith(request, "state"));

  const code = request.nextUrl.searchParams.get("code");
  // The provider's own refusal comes back as `error` with no code — the user
  // pressed cancel on the consent screen, which is not a failure to report as
  // one.
  if (!code) return spent(connectionsWith(request, "declined"));

  const credential = await exchangeCode(
    intent,
    code,
    callbackUrl(request, intent.gitProvider),
    Date.now(),
  );
  if (!credential) return spent(connectionsWith(request, "exchange"));

  await unstable_update({
    connect: {
      ...intent,
      capability: GRANTED_CAPABILITY[intent.gitProvider],
      origin: "connected",
      credential,
    },
  });

  return spent(NextResponse.redirect(new URL(sceneHref.connections(), request.nextUrl.origin)));
}

/** A state that has been used is a state that must not be usable again. */
const spent = (answer: NextResponse): NextResponse => {
  // Path-matched: a cookie set at `/connect` is not deleted by a bare name.
  answer.cookies.delete({ name: CONNECT_COOKIE, path: "/connect" });
  return answer;
};
