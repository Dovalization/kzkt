import { notFound } from "next/navigation";

import { z } from "zod";

import { requireStoreRoute } from "@/app/designs/session-store";
import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { DesignsTable } from "@/components/workspace/designs-table";
import { EncryptLocalDesigns } from "@/components/workspace/encrypt-local-designs";
import { StoreName } from "@/components/workspace/store-icon";
import { currentUser } from "@/shared/infra/auth";
import { SHARED_STORE, toStoreTitle } from "@/workspace/local-store";

import type { Metadata } from "next";

const Params = z.object({ store: z.string().min(1) });

interface LocalStorePageProps {
  params: Promise<z.input<typeof Params>>;
}

export async function generateMetadata({ params }: LocalStorePageProps): Promise<Metadata> {
  const parsed = Params.safeParse(await params);
  if (!parsed.success) return { title: "Designs" };

  const { store } = await requireStoreRoute(parsed.data.store);
  return { title: toStoreTitle(store) };
}

export default async function LocalStorePage({ params }: LocalStorePageProps) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  const { store } = await requireStoreRoute(parsed.data.store);
  const isShared = store.workspaceId === SHARED_STORE.workspaceId;
  // A visitor has no designs page: it asks for a session, so the way back is the menu.
  const isSignedIn = (await currentUser()) !== null;
  const back = isSignedIn
    ? { href: sceneHref.designs(), label: "All designs" }
    : { href: sceneHref.menu(), label: "Home" };
  const title = <StoreName store={store} iconClassName="size-5" />;
  const lede = isShared
    ? "Anybody who uses this browser profile can open these designs."
    : "Only your account opens these designs, and only in this browser.";

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading back={back} title={title} lede={lede} />

      {!isShared && <EncryptLocalDesigns store={store} />}
      <DesignsTable stores={[store]} showsStoreHeadings={false} />
    </PageShell>
  );
}
