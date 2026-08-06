import { signInWithGitHub } from "@/app/actions";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Button } from "@/components/ui/button";
import { sessionStatus } from "@/shared/infra/auth";

/**
 * The account strip at the top of the sidebar.
 *
 * A Server Component, so it reads the session directly and no session data
 * crosses to the client except what is rendered. It is passed *into* the
 * workspace as a prop rather than imported by it, because the workspace is a
 * Client Component and a client module cannot import a server one.
 *
 * Renders nothing at all when auth is unconfigured. That is the local-first
 * contract made visible: no dead sign-in button promising an account that
 * cannot exist.
 */
export async function AccountPanel() {
  const session = await sessionStatus();
  if (session.status === "unconfigured") return null;

  if (session.status === "unauthenticated") {
    return (
      <form action={signInWithGitHub} className="flex flex-col gap-2">
        <p className="text-sm leading-snug text-muted-foreground">
          Designs are saved in this browser. Sign in to keep them across devices.
        </p>
        <Button type="submit" size="sm" variant="outline">
          Sign in with GitHub
        </Button>
      </form>
    );
  }

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-sm text-muted-foreground">
        {session.user.name ?? session.user.email}
      </span>
      <SignOutButton />
    </div>
  );
}
