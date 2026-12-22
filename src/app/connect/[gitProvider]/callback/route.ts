import { NextResponse } from "next/server";

import {
  buildRedirect,
  buildRepositoryChoiceRedirect,
  callbackUrl,
  connectionsWith,
} from "@/app/connect/redirects";
import { sceneHref } from "@/app/scenes";
import { GRANTED_CAPABILITY } from "@/git-provider/config";
import { GitProvider } from "@/git-provider/identity";
import { buildInstallUrl } from "@/git-provider/install";
import { CONNECT_COOKIE, parseConnectState } from "@/git-provider/storage/connect-state";
import { exchangeCode } from "@/git-provider/storage/credential-exchange";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
import { auth, unstable_update } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { NextRequest } from "next/server";

/**
 * Step two: the provider sends the user back, and this decides whether to believe
 * it.
 *
 * **`state` is checked before anything else happens**, and that ordering is the
 * point rather than an optimisation. A callback accepted without a matching
 * state is an attacker's authorization being written into somebody else's
 * session — they connect their repositories to your account, and everything you
 * write afterwards goes somewhere they can read. `git-provider/storage/connect-state.ts` has the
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

  // Parsed rather than passed through, even though `parseConnectState` only
  // compares it: a segment that is not a provider we know cannot match any
  // cookie we minted, so refusing it here says what happened instead of
  // reporting a state mismatch that did not occur.
  const fromPath = GitProvider.safeParse((await params).gitProvider);
  if (!fromPath.success) return spent(connectionsWith(request, "unknown-provider"));

  const intent = parseConnectState({
    cookie: request.cookies.get(CONNECT_COOKIE)?.value,
    stateNonce: request.nextUrl.searchParams.get("state"),
    gitProvider: fromPath.data,
    secret: env.AUTH_SECRET ?? "",
  });
  if (!intent) return spent(connectionsWith(request, "state"));

  const code = request.nextUrl.searchParams.get("code");
  // The provider's own refusal comes back as `error` with no code — the user
  // pressed cancel on the consent screen, which is not a failure to report as
  // one.
  if (!code) {
    // Nothing changed, so a person who came from another page goes back there with no message.
    return spent(
      intent.returnTo === undefined
        ? connectionsWith(request, "declined")
        : buildRedirect(request, intent.returnTo),
    );
  }

  const credential = await exchangeCode(
    intent,
    code,
    callbackUrl(request, intent.gitProvider),
    Date.now(),
  );
  if (!credential) return spent(connectionsWith(request, "exchange"));

  const { gitProvider, host, returnTo } = intent;
  const connection: GitProviderConnection = {
    gitProvider,
    host,
    capability: GRANTED_CAPABILITY[gitProvider],
    source: "connect",
    credential,
  };
  await unstable_update({ connect: connection });

  if (returnTo === undefined) return spent(buildRedirect(request, sceneHref.connections()));

  const installUrl = await findMissingChoice(connection);
  return spent(
    installUrl === undefined
      ? buildRedirect(request, returnTo)
      : buildRepositoryChoiceRedirect(installUrl, returnTo),
  );
}

/**
 * The page where a person chooses repositories, when they have chosen none. GitHub asks for the two
 * consents apart, and a person who came to use a repository needs both, so they make one trip.
 */
const findMissingChoice = async (
  connection: GitProviderConnection,
): Promise<string | undefined> => {
  if (connection.gitProvider !== "github") return undefined;
  const listing = await createGitProviderPort(connection)?.listRepositories();
  const isNoneChosen = listing?.kind === "listed" && listing.repositories.length === 0;
  return isNoneChosen ? buildInstallUrl(env, connection.host) : undefined;
};

/** A state that has been used is a state that must not be usable again. */
const spent = (answer: NextResponse): NextResponse => {
  // Path-matched: a cookie set at `/connect` is not deleted by a bare name.
  answer.cookies.delete({ name: CONNECT_COOKIE, path: "/connect" });
  return answer;
};
