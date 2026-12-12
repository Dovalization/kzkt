import { notFound } from "next/navigation";

import { buildScenarioRegistry } from "kzkt/registry/loader";
import { z } from "zod";

import { requireSessionStore } from "@/app/designs/session-store";
import { AccountPanel } from "@/components/auth/account-panel";
import { NoAddressNotice } from "@/components/designs/no-address-notice";
import { StartDesign } from "@/components/designs/start-design";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { hasOwnAddress } from "@/workspace/local-store";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "New design",
};

const SearchParams = z.object({ starter: z.string().min(1).optional() });

interface NewDesignPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Public. The session says where the design is kept: the account's own store, or the shared store
 * for a visitor (ADR-047).
 */
export default async function NewDesignPage({ searchParams }: NewDesignPageProps) {
  const parsed = SearchParams.safeParse(await searchParams);
  if (!parsed.success) notFound();
  const { starter } = parsed.data;
  if (starter !== undefined && !buildScenarioRegistry().has(starter)) notFound();

  const { store, author } = await requireSessionStore();

  if (!hasOwnAddress(store)) {
    return (
      <PageShell account={<AccountPanel />}>
        <PageHeading title="New design" />
        <NoAddressNotice />
      </PageShell>
    );
  }

  return <StartDesign starterId={starter} store={store} author={author} />;
}
