import { ConnectionLink } from "@/components/git-provider/connection-link";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { GitProvider } from "@/git-provider/identity";

import type { RemoteHome } from "@/app/scenes";

interface PushNotConnectedProps {
  remote: Pick<RemoteHome, "gitProvider" | "host">;
}

/**
 * What the git panel says when the git proxy found no live connection for a push. The proxy
 * answers 404 with the word `not-connected`, and the raw HTTP error sends nobody to the fix.
 */
export function PushNotConnected({ remote }: PushNotConnectedProps) {
  const gitProvider = GitProvider.safeParse(remote.gitProvider).data;
  const gitProviderName =
    gitProvider === undefined ? "your Git provider" : GIT_PROVIDER_NAME[gitProvider];

  return (
    <p className="text-xs">
      Push failed.{" "}
      <ConnectionLink
        action={{ kind: "connect", gitProvider: remote.gitProvider, host: remote.host }}
        className="underline underline-offset-4"
      >
        Reconnect to {gitProviderName}
      </ConnectionLink>
      , then try again.
    </p>
  );
}
