import { AccountMenu } from "@/components/auth/account-menu";
import { SessionWatch } from "@/components/auth/session-watch";
import { SignInButton } from "@/components/auth/sign-in-button";
import { currentUser } from "@/shared/infra/auth";
import { toAccountWorkspaceId } from "@/workspace/workspace";

/**
 * The account control in the page header.
 *
 * A Server Component, so it reads the session directly and no session data
 * crosses to the client except what is rendered. It is passed *into* the
 * workspace as a prop rather than imported by it, because the workspace is a
 * Client Component and a client module cannot import a server one.
 */
export async function AccountPanel() {
  const user = await currentUser();

  if (!user) {
    return <SignInButton />;
  }

  // `?? null` at every position rather than passing the values through:
  // Auth.js types all four as optionally absent, and `exactOptionalPropertyTypes`
  // makes "missing" and "null" different things to a required prop.
  const workspaceId = user.id === undefined ? null : toAccountWorkspaceId(user.id);
  return (
    <>
      <AccountMenu
        name={user.name ?? null}
        email={user.email ?? null}
        image={user.image ?? null}
        workspaceId={workspaceId}
      />
      <SessionWatch workspaceId={workspaceId} />
    </>
  );
}
