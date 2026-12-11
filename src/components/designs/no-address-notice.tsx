import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { SHARED_STORE } from "@/workspace/local-store";

/** For the account whose login is `public`, whose own store has no address. ADR-047 */
export function NoAddressNotice() {
  const sharedHref = sceneHref.localStore(SHARED_STORE.addressSegment);

  return (
    <p className="py-6 text-sm leading-relaxed text-muted-foreground">
      Your login is <span className="font-mono">public</span>, which is also the address of the
      designs shared in this browser. Your own local designs cannot open at that address.{" "}
      <Link href={sharedHref} className="underline underline-offset-4">
        Shared in this browser
      </Link>
    </p>
  );
}
