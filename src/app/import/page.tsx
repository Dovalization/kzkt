import { AccountPanel } from "@/components/auth/account-panel";
import { ImportForm } from "@/components/designs/import-form";
import { currentUser } from "@/shared/infra/auth";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Import",
};

/**
 * A design from a Kubernetes manifest set, instead of a blank canvas.
 *
 * No account required to build one — `ImportForm` runs `createImportedDesign`
 * entirely client-side. Signing in only changes what "open on the canvas"
 * does once the preview is confirmed: a signed-in reader gets a saved,
 * listed design, the same as `NewDesignButton`; signed out, it becomes the
 * local draft, the only slot a signed-out session has.
 */
export default async function ImportPage() {
  const user = await currentUser();

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-medium">Import from Kubernetes</h1>
        <p className="text-base text-muted-foreground">
          Paste a manifest set — Deployments, StatefulSets, Services, an Ingress — and start from
          what it already describes instead of an empty canvas.
        </p>
      </div>

      <ImportForm isSignedIn={user !== null} />

      <div className="mt-auto border-t border-border pt-5">
        <AccountPanel />
      </div>
    </main>
  );
}
