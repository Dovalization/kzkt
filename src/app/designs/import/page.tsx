import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { ImportForm, type ImportHome } from "@/components/designs/import-form";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { currentUser } from "@/shared/infra/auth";
import { toCommitAuthor } from "@/workspace/commit-author";
import { toAccountWorkspaceId } from "@/workspace/workspace";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Import",
};

/**
 * A design from something real, instead of a blank canvas — Kubernetes
 * manifests (declared config) or an OpenTelemetry trace export (observed
 * behavior), picked inside `ImportForm` itself rather than by a route each
 * (Phase 10, Phase 10 step 4). The two answer different
 * questions and this page doesn't pick a favorite: Kubernetes says what's
 * deployed, a trace says what's actually calling what right now.
 *
 * Open with no account (ADR-046). The session decides only where the import goes: an account's
 * workspace, with its author for the first commit, or a visitor's tab.
 */
export default async function ImportPage() {
  const user = await currentUser();
  const home: ImportHome = user?.id
    ? {
        kind: "workspace",
        workspaceId: toAccountWorkspaceId(user.id),
        author: toCommitAuthor(user),
      }
    : { kind: "unsaved" };
  const back = user?.id
    ? { href: sceneHref.designs(), label: "All designs" }
    : { href: sceneHref.menu(), label: "Home" };

  /*
   * `PageShell` like every other route, which it was not until 2026-09-04.
   * This page hand-rolled its own `<main>`, its own `<h1>` and an account panel
   * fixed to the bottom under a rule — so the one screen reachable from the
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
        back={back}
        title="Import"
        lede="Start from a Kubernetes manifest set, an OpenTelemetry trace export or a design file instead of an empty canvas."
      />

      <div className="max-w-2xl">
        <ImportForm home={home} />
      </div>
    </PageShell>
  );
}
