"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

import { disconnectGitProvider } from "@/app/actions";
import { sceneHref } from "@/app/scenes";
import { Button, buttonVariants } from "@/components/ui/button";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { List, ListRow } from "@/components/ui/list-row";
import { toast } from "@/components/ui/toast";
import { GIT_PROVIDER_NAME, isGitProviderOffered } from "@/git-provider/config";
import { cn } from "@/shared/utils/cn";
import { announceIfUnauthorized } from "@/workspace/storage/unauthorized";

import type { PublicConnection } from "@/git-provider/identity";

interface ConnectionListProps {
  connections: PublicConnection[];
  /**
   * Where each connection's SECOND consent lives, by key.
   *
   * Absent for a provider that has none — GitLab's OAuth grant is account-wide
   * and arrives usable — and for a deployment that registered an OAuth App,
   * where there is nothing to install.
   */
  installUrls?: Record<string, string> | undefined;
}

interface ConnectionRowProps {
  connection: PublicConnection;
  installUrl: string | undefined;
}

export function ConnectionList({ connections, installUrls }: ConnectionListProps) {
  if (connections.length === 0) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        No Git provider is connected. Your designs are kept in this browser until you push one to a
        repository.
      </p>
    );
  }

  return (
    <List>
      {connections.map((connection) => (
        <ConnectionRow
          key={connection.connectionKey}
          connection={connection}
          installUrl={installUrls?.[connection.connectionKey]}
        />
      ))}
    </List>
  );
}

function ConnectionRow({ connection, installUrl }: ConnectionRowProps) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  const gitProviderName = GIT_PROVIDER_NAME[connection.gitProvider];
  const isSignInConnection = connection.source === "sign-in";
  const isCredentialDead =
    connection.credentialStatus === "expired" || connection.credentialStatus === "revoked";
  // A provider on hold refuses a reconnect, so its row offers to disconnect whatever its state.
  const isReconnectable = isCredentialDead && isGitProviderOffered(connection.gitProvider);
  const isRepositoryChoiceOffered =
    connection.credentialStatus === "active" &&
    connection.capability === "identity" &&
    installUrl !== undefined;

  const handleDisconnect = () => {
    startTransition(async () => {
      const result = await disconnectGitProvider(connection.connectionKey);
      if (!result.success) {
        announceIfUnauthorized(result.statusCode);
        toast.add({
          title: `Could not disconnect ${gitProviderName}`,
          description: result.message,
        });
        return;
      }

      // After the response, never inside the action. The connection set lives
      // on the session cookie, and `unstable_update` writes the new one ONTO
      // that response — so a `revalidatePath` server-side re-renders against
      // the cookie the browser already sent, and the row comes back looking
      // like the click missed. This is the first moment the new cookie exists.
      router.refresh();
    });
  };

  return (
    <ListRow
      icon={<GitProviderMark gitProvider={connection.gitProvider} className="size-4" />}
      /*
        The mark carries the provider, so the NAME beside it went — a row that
        read `GitHub github.com` under a GitHub logo said it three times. The
        name survives as the row's accessible label, because an icon is not one.
      */
      title={<span className="truncate font-mono text-sm">{connection.host}</span>}
      secondary={
        <span className="text-sm leading-snug text-muted-foreground">
          {describe(connection, isSignInConnection)}
        </span>
      }
      action={
        isReconnectable ? (
          /*
           * An anchor wearing `buttonVariants`, rather than a `Button` rendering
           * as one. Both look identical and only one is honest: `Button` with
           * `nativeButton={false}` announces itself as a button, and this
           * NAVIGATES — a screen reader that says "button" about a link has told
           * somebody the wrong thing about what pressing it does.
           *
           * A plain `<a>` rather than `Link`, because the target is a Route
           * Handler and a client navigation to one lands in the router instead of
           * following the redirect to a consent screen.
           */
          <a
            href={connectHref(connection)}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Reconnect
          </a>
        ) : (
          <span className="flex items-center gap-1">
            {/*
            The second consent, offered exactly where the first one is listed.
            Only when it would change something: a connection already at `repos`
            has installed, and a button that repeats a completed step reads as
            the product not paying attention.
          */}
            {isRepositoryChoiceOffered && (
              <a
                href={installUrl}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                Choose repositories
              </a>
            )}
            {!isSignInConnection && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleDisconnect}
                isPending={isPending}
                pendingLabel="Disconnecting…"
              >
                Disconnect
              </Button>
            )}
          </span>
        )
      }
    />
  );
}

const connectHref = (connection: PublicConnection): string =>
  sceneHref.connect(connection.gitProvider, connection.host);

/**
 * One sentence per state, and the sign-in connection says what disconnecting it
 * would mean rather than offering a button that half-works.
 */
const describe = (connection: PublicConnection, isSignInConnection: boolean): string => {
  if (!isGitProviderOffered(connection.gitProvider)) {
    return `KZKT does not offer ${GIT_PROVIDER_NAME[connection.gitProvider]} now. You can disconnect it.`;
  }
  if (connection.credentialStatus === "expired") {
    return "The credential expired. Reconnect to use it again.";
  }
  if (connection.credentialStatus === "revoked") {
    return "The Git provider refused the credential. Reconnect to use it again.";
  }
  if (connection.credentialStatus === "unavailable") {
    return "This Git provider is not available on this deployment now.";
  }

  const capability =
    connection.capability === "repositories"
      ? "Connected, with repository access."
      : "Connected. No repositories yet.";

  return isSignInConnection
    ? `${capability} You signed in with this — sign out to remove it.`
    : capability;
};
