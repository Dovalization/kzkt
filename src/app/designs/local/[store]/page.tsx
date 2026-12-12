import { notFound } from "next/navigation";

import { z } from "zod";

import { requireStoreRoute } from "@/app/designs/session-store";
import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { EncryptLocalDesigns } from "@/components/workspace/encrypt-local-designs";
import { LocalStoreDesigns } from "@/components/workspace/local-store-designs";
import { SHARED_STORE } from "@/workspace/local-store";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Designs in this browser",
};

const Params = z.object({ store: z.string().min(1) });

interface LocalStorePageProps {
  params: Promise<z.input<typeof Params>>;
}

/**
 * The designs in one home in this browser. ADR-047
 *
 * **The server knows nothing about them, and cannot.** They are in this browser's IndexedDB, so
 * the server says only which store the address names, and the list arrives after mount.
 */
export default async function LocalStorePage({ params }: LocalStorePageProps) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  const { store } = await requireStoreRoute(parsed.data.store);
  const isShared = store.workspaceId === SHARED_STORE.workspaceId;
  const title = isShared ? "Shared in this browser" : "My local designs";
  const lede = isShared
    ? "Anybody who uses this browser profile can open these designs."
    : "Only your account opens these designs, and only in this browser.";

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        back={{ href: sceneHref.designs(), label: "All designs" }}
        title={title}
        lede={lede}
      />

      {!isShared && <EncryptLocalDesigns store={store} />}
      <LocalStoreDesigns store={store} />
    </PageShell>
  );
}
