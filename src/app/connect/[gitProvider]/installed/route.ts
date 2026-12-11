import { NextResponse } from "next/server";

import { connectionsWith } from "@/app/connect/redirects";
import { sceneHref } from "@/app/scenes";
import { buildConnectionKey, GitProvider } from "@/git-provider/identity";
import { toCapability } from "@/git-provider/install";
import { getConnectionByKey } from "@/git-provider/storage/connections";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
import { auth, unstable_update } from "@/shared/infra/auth";

import type { NextRequest } from "next/server";

/**
 * Where a GitHub App installation lands — the App's Setup URL.
 *
 * **Nothing in the query string is believed.** GitHub sends `installation_id`
 * and `setup_action` here, and acting on them would be acting on values a
 * browser can type: a forged `setup_action=install` would mark a connection
 * usable when it can read nothing, and the user meets that later as a
 * repository list that is empty for no stated reason.
 *
 * So this route ignores its own query entirely and asks the API what is true.
 * The same call answers the repository list, so the derivation costs nothing
 * the next page was not already spending.
 *
 * Idempotent on purpose: somebody who bookmarks this, or who lands here after
 * revoking rather than granting, gets the capability that matches reality —
 * including back down to `identity`.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ gitProvider: string }> },
): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) return NextResponse.redirect(new URL("/sign-in", request.nextUrl.origin));

  const gitProvider = GitProvider.safeParse((await params).gitProvider);
  if (!gitProvider.success) return connectionsWith(request, "unknown-provider");

  // The host is not in the path, and it does not need to be: an installation
  // belongs to the connection on that provider, and there is at most one per
  // host. The hosted service is the only host a GitHub App install can land
  // back from today — an Enterprise Server App is registered on that server and
  // sets its own Setup URL, which is a Phase 43 concern rather than a guess to
  // encode here.
  const key = buildConnectionKey(gitProvider.data, "github.com");
  const connection = await getConnectionByKey(key);
  if (!connection) return connectionsWith(request, "unknown-provider");

  const port = createGitProviderPort(connection);
  if (!port) return connectionsWith(request, "unknown-provider");

  const listing = await port.listRepositories();
  // Landing here from GitHub's install screen and being unable to list is not
  // evidence the install failed — it is evidence the credential cannot ask.
  const capability =
    listing.kind === "listed" ? toCapability(listing.repositories) : connection.capability;

  // Through the same channel a connect goes through, so there is one way a
  // connection changes rather than two that can drift. `withConnection` keeps
  // the origin, so upgrading the one you signed in with does not make it
  // disconnectable.
  await unstable_update({ connect: { ...connection, capability } });

  // The host that was just installed on, rather than a cross-host list: the
  // repositories the user picked on GitHub's consent screen are the ones this
  // page is about, and since Phase 38 there is a page that is exactly them.
  return NextResponse.redirect(new URL(sceneHref.host(connection.host), request.nextUrl.origin));
}
