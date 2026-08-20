"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

import { disconnectGitProvider } from "@/app/actions";
import { sceneHref } from "@/app/scenes";
import { Button, buttonVariants } from "@/components/ui/button";
import { GitProviderIcon } from "@/components/ui/git-provider-icons";
import { toast } from "@/components/ui/toast";
import { GIT_PROVIDER_NAME } from "@/shared/infra/git-provider-config";
import { cn } from "@/shared/utils/cn";

import type { GitProviderConnectionSummary } from "@/shared/infra/git-provider-identity";

/**
 * What you have connected, and what each connection can actually do.
 *
 * Takes summaries rather than reading a session: the credential itself never
 * leaves the server, and `summariseConnections` is what draws that line — so
 * this component could not leak a token if it tried, because it was never
 * handed one.
 *
 * **Three states, and they are three because they need three different
 * actions.** Connected-with-repositories is done. Connected-without is a real,
 * ordinary state that a new user starts in and must not be told is "not
 * connected" — that is false, and it sends them to the wrong button. Expired is
 * neither: the connection exists, its credential is dead, and the fix is
 * reconnecting rather than connecting.
 */

interface ConnectionListProps {
  connections: GitProviderConnectionSummary[];
}

interface ConnectionRowProps {
  connection: GitProviderConnectionSummary;
}

export function ConnectionList({ connections }: ConnectionListProps) {
  if (connections.length === 0) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        Nothing connected. Your designs stay in this account until you give one somewhere to go.
      </p>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border border-y border-border">
      {connections.map((connection) => (
        <ConnectionRow key={connection.key} connection={connection} />
      ))}
    </ul>
  );
}

function ConnectionRow({ connection }: ConnectionRowProps) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  const providerName = GIT_PROVIDER_NAME[connection.gitProvider];
  const isSignInConnection = connection.origin === "sign-in";

  const handleDisconnect = () => {
    startTransition(async () => {
      const result = await disconnectGitProvider(connection.key);
      if (!result.success) {
        toast.add({ title: `Could not disconnect ${providerName}`, description: result.message });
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
    <li className="flex items-center justify-between gap-4 px-3 py-3">
      <div className="flex flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <GitProviderIcon
            gitProvider={connection.gitProvider}
            className="size-4 shrink-0 text-muted-foreground"
          />
          <span className="text-base">{providerName}</span>
          <span className="font-mono text-sm text-muted-foreground">{connection.host}</span>
        </span>
        <span className="text-sm leading-snug text-muted-foreground">
          {describe(connection, isSignInConnection)}
        </span>
      </div>

      {connection.status === "expired" ? (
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
        !isSignInConnection && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleDisconnect}
            isPending={isPending}
            pendingLabel="Disconnecting…"
          >
            Disconnect
          </Button>
        )
      )}
    </li>
  );
}

const connectHref = (connection: GitProviderConnectionSummary): string =>
  sceneHref.connect(connection.gitProvider, connection.host);

/**
 * One sentence per state, and the sign-in connection says what disconnecting it
 * would mean rather than offering a button that half-works.
 */
const describe = (
  connection: GitProviderConnectionSummary,
  isSignInConnection: boolean,
): string => {
  if (connection.status === "expired") {
    return "The credential expired or was revoked. Reconnect to use it again.";
  }

  const capability =
    connection.capability === "repos"
      ? "Connected, with repository access."
      : "Connected. No repositories yet.";

  return isSignInConnection
    ? `${capability} You signed in with this — sign out to remove it.`
    : capability;
};
