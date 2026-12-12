import Link from "next/link";

import { sceneHref } from "@/app/scenes";

/**
 * What the git panel says when the git proxy found no live connection for a push. The proxy
 * answers 404 with the word `not-connected`, and the raw HTTP error sends nobody to the fix.
 */
export function PushNotConnected() {
  const connectionsHref = sceneHref.connections();

  return (
    <p className="text-xs">
      The push did not leave: no Git provider connection for this repository is live.{" "}
      <Link href={connectionsHref} className="underline underline-offset-4">
        Reconnect it in Connections
      </Link>
      , then push again.
    </p>
  );
}
