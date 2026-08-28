import { signInWithGitHub } from "@/app/actions";
import { AccountMenu } from "@/components/auth/account-menu";
import { Button } from "@/components/ui/button";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { currentUser } from "@/shared/infra/auth";

/**
 * The account control in the page header.
 *
 * A Server Component, so it reads the session directly and no session data
 * crosses to the client except what is rendered. It is passed *into* the
 * workspace as a prop rather than imported by it, because the workspace is a
 * Client Component and a client module cannot import a server one.
 *
 * Only reachable from an exempt route now (`/scenarios*`) — everywhere else,
 * `proxy.ts` has already redirected an unauthenticated visitor to `/sign-in`
 * before this could render its signed-out branch at all.
 */
export async function AccountPanel() {
  const user = await currentUser();

  if (!user) {
    return (
      <form action={signInWithGitHub.bind(null, "/")}>
        <Button type="submit" size="sm" variant="outline">
          <GitProviderMark gitProvider="github" data-icon="inline-start" />
          Sign in with GitHub
        </Button>
      </form>
    );
  }

  // `?? null` at every position rather than passing the values through:
  // Auth.js types all three as optionally absent, and `exactOptionalPropertyTypes`
  // makes "missing" and "null" different things to a required prop.
  return (
    <AccountMenu name={user.name ?? null} email={user.email ?? null} image={user.image ?? null} />
  );
}
