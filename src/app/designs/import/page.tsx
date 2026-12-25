import { requireSessionStore } from "@/app/designs/session-store";
import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { ImportForm, type ImportHome } from "@/components/designs/import-form";
import { NoAddressNotice } from "@/components/designs/no-address-notice";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { hasOwnAddress } from "@/workspace/local-store";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Import",
};

export default async function ImportPage() {
  const sessionStore = await requireSessionStore();
  const home: ImportHome = { store: sessionStore.store, author: sessionStore.author };
  const back =
    sessionStore.kind === "account"
      ? { href: sceneHref.designs(), label: "All designs" }
      : { href: sceneHref.menu(), label: "Home" };

  return (
    <PageShell account={<AccountPanel />}>
      {/* The heading steps back while a file is over the page. */}
      <div className="flex flex-col gap-6 [&:has([data-file-over])>:first-child]:opacity-45">
        <PageHeading back={back} title="Import" lede="Turn a file into a design on a new board." />
        {hasOwnAddress(home.store) ? <ImportForm home={home} /> : <NoAddressNotice />}
      </div>
    </PageShell>
  );
}
