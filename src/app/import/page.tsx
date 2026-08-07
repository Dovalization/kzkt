import { AccountPanel } from "@/components/auth/account-panel";
import { ImportForm } from "@/components/designs/import-form";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Import",
};

/**
 * A design from something real, instead of a blank canvas — Kubernetes
 * manifests (declared config) or an OpenTelemetry trace export (observed
 * behavior), picked inside `ImportForm` itself rather than by a route each
 * (`docs/MILESTONE-10.md`, Phase 10 step 4). The two answer different
 * questions and this page doesn't pick a favorite: Kubernetes says what's
 * deployed, a trace says what's actually calling what right now.
 *
 * `proxy.ts` requires a session for this route like every other non-exempt
 * one (`docs/MILESTONE-9.md`) — `ImportForm` always saves and opens a new
 * design via `createDesignFrom`. There used to be a signed-out branch that
 * replaced the local draft instead; there is no local draft left to replace.
 */
export default function ImportPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-medium">Import</h1>
        <p className="text-base text-muted-foreground">
          Start from a Kubernetes manifest set or an OpenTelemetry trace export instead of an empty
          canvas.
        </p>
      </div>

      <ImportForm />

      <div className="mt-auto border-t border-border pt-5">
        <AccountPanel />
      </div>
    </main>
  );
}
