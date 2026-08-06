import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";
import { loadComponentRegistry } from "@/registry/loader";

import type { Metadata } from "next";

// A malformed component definition fails here, during prerender, rather than
// lazily at the first solve with a NaN three layers from its cause. The build
// script already validates the same files, so this is the second of two gates —
// it catches a generated bundle that stopped matching the schema. The client
// loads the map again in `design-provider.tsx`, where the engine actually uses
// it; this call is here for the failure, not the value.
loadComponentRegistry();

export const metadata: Metadata = {
  title: "Draft",
};

/**
 * The free canvas: build anything, graded against nothing.
 *
 * No account, no network, no row — it autosaves to this browser and that is the
 * whole of its persistence. Invariant 12 in one route.
 */
export default function DraftPage() {
  return <Workspace account={<AccountPanel />} scene={{ name: "draft" }} />;
}
