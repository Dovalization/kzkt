import { signInWithGitHub } from "@/app/actions";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Button } from "@/components/ui/button";
import { currentUser } from "@/shared/infra/auth";

/**
 * The account strip at the top of the sidebar.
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
      <form action={signInWithGitHub.bind(null, "/")} className="flex flex-col gap-2">
        <p className="text-sm leading-snug text-muted-foreground">Sign in to save your work.</p>
        <Button type="submit" size="sm" variant="outline">
          Sign in with GitHub
        </Button>
      </form>
    );
  }

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-sm text-muted-foreground">{user.name ?? user.email}</span>
      <SignOutButton />
    </div>
  );
}
