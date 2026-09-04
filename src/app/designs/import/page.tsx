import { redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { ImportForm } from "@/components/designs/import-form";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { currentUser } from "@/shared/infra/auth";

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
 * one (`docs/MILESTONE-9.md`) — so the session is resolved here rather than
 * gated on, because `ImportForm` writes a repository in this browser now and
 * needs to know whose workspace and who authored the commit. There used to be
 * a signed-out branch that replaced the local draft instead; there is no local
 * draft left to replace.
 */
export default async function ImportPage() {
  const user = await currentUser();
  if (!user?.id) redirect("/sign-in");

  /*
   * `PageShell` like every other route, which it was not until 2026-09-04.
   * This page hand-rolled its own `<main>`, its own `<h1>` and an account panel
   * pinned to the bottom under a rule — so the one screen reachable from the
   * home page's third card had no header, no way back, and its account control
   * somewhere no other page puts it. Nothing recorded that as a choice; it is
   * a page that was written beside the shell rather than in it.
   *
   * The narrow measure IS a choice and survives: a form reads badly at the
   * container's full width, so it keeps `max-w-2xl` inside the shell rather
   * than instead of it.
   */
  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        back={{ href: sceneHref.designs(), label: "All designs" }}
        title="Import"
        lede="Start from a Kubernetes manifest set or an OpenTelemetry trace export instead of an empty canvas."
      />

      <div className="max-w-2xl">
        <ImportForm
          workspaceId={user.id}
          author={{ name: user.name ?? "KZKT user", email: user.email ?? "noreply@kzkt.dev" }}
        />
      </div>
    </PageShell>
  );
}
