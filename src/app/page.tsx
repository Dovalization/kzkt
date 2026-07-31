import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";
import { loadComponentRegistry } from "@/lib/registry";

// A malformed component definition fails here, during prerender, rather than
// lazily at the first solve with a NaN three layers from its cause. The build
// script already validates the same files, so this is the second of two gates —
// it catches a generated bundle that stopped matching the schema.
//
// The map is discarded for now; the scene store takes ownership of it in step 2
// and moves the call client-side, where the engine actually needs it.
loadComponentRegistry();

export default function Page() {
  return <Workspace account={<AccountPanel />} />;
}
