import { notFound } from "next/navigation";

import { buildScenarioRegistry } from "kzkt/registry/loader";
import { z } from "zod";

import { requireSessionStore } from "@/app/designs/session-store";
import { AccountPanel } from "@/components/auth/account-panel";
import { NoAddressNotice } from "@/components/designs/no-address-notice";
import { StartDesign } from "@/components/designs/start-design";
import { NewDesignOfSession } from "@/components/menu/new-design-of-session";
import { StartPage } from "@/components/menu/start-page";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { hasOwnAddress } from "@/workspace/local-store";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "New design",
};

const SearchParams = z.object({
  starter: z.string().min(1).optional(),
  title: z.string().optional(),
});

interface NewDesignPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function NewDesignPage({ searchParams }: NewDesignPageProps) {
  const parsed = SearchParams.safeParse(await searchParams);
  if (!parsed.success) notFound();
  const { starter, title } = parsed.data;
  if (starter !== undefined && !buildScenarioRegistry().has(starter)) notFound();

  const session = await requireSessionStore();
  const { store, author } = session;

  if (!hasOwnAddress(store)) {
    return (
      <PageShell account={<AccountPanel />}>
        <PageHeading title="New design" />
        <NoAddressNotice />
      </PageShell>
    );
  }

  if (starter !== undefined) {
    return <StartDesign starterId={starter} store={store} author={author} />;
  }
  const newDesign = <NewDesignOfSession session={session} entry="address" initialTitle={title} />;

  return <StartPage session={session} newDesign={newDesign} />;
}
