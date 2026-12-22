import { NextResponse } from "next/server";

import { buildRepositoryChoiceRedirect, connectionsWith } from "@/app/connect/redirects";
import { findClientHost, findConnectableGitProviders } from "@/git-provider/config";
import { toReturnAddress } from "@/git-provider/connect-return";
import { GitProvider } from "@/git-provider/identity";
import { buildInstallUrl } from "@/git-provider/install";
import { auth } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";

import type { NextRequest } from "next/server";

/**
 * The choice of repositories, which is a page of the Git provider.
 *
 * A link could go there directly. GitHub returns from it to one fixed address, whatever sent the
 * person, so the way back has to be in this browser before they leave.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ gitProvider: string }> },
): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) return NextResponse.redirect(new URL("/sign-in", request.nextUrl.origin));

  const gitProvider = GitProvider.safeParse((await params).gitProvider);
  const isOffered =
    gitProvider.success && findConnectableGitProviders(env).includes(gitProvider.data);
  if (!isOffered) return connectionsWith(request, "unknown-provider");

  // The host of the client and no other, as for a connection: the address decides where a person goes.
  const host = findClientHost(env, gitProvider.data);
  const askedHost = request.nextUrl.searchParams.get("host") ?? host;
  if (askedHost !== host) return connectionsWith(request, "bad-host");

  const installUrl = gitProvider.data === "github" ? buildInstallUrl(env, host) : undefined;
  if (installUrl === undefined) return connectionsWith(request, "unknown-provider");

  return buildRepositoryChoiceRedirect(
    installUrl,
    toReturnAddress(request.nextUrl.searchParams.get("returnTo")),
  );
}
