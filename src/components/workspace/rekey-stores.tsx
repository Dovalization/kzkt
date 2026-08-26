"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { rekeyStores } from "@/workspace/storage/rekey";

/**
 * Move this browser's stores onto the new account id, once, on load.
 *
 * **Mounted in the root layout because it has to beat every reader**, and every
 * reader is a page. A surface that read the workspace under the new name before
 * the copy landed would show an empty one — so when anything actually moves,
 * this refreshes the route it is on, which is the only load it ever happens.
 *
 * **Rendered only when the session carries a legacy id**, which `auth.ts` sets
 * only when the two differ. So a browser that has already migrated mounts
 * nothing, and this component goes with `legacyUserId` when the last one has.
 * `docs/MILESTONE-36.md`
 */

interface RekeyStoresProps {
  /** What the stores are named after now. */
  legacyUserId: string;
  /** What they should be named after — the Git provider's account id. */
  accountId: string;
}

export function RekeyStores({ legacyUserId, accountId }: RekeyStoresProps) {
  const router = useRouter();

  useEffect(() => {
    void rekeyStores(legacyUserId, accountId).then((moved) => {
      if (moved) router.refresh();
    });
  }, [legacyUserId, accountId, router]);

  return null;
}
