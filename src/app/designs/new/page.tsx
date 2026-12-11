import { notFound } from "next/navigation";

import { loadScenarioRegistry } from "kzkt/registry/loader";
import { z } from "zod";

import { requireSessionHome } from "@/app/designs/session-home";
import { StartDesign } from "@/components/designs/start-design";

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
  if (starter !== undefined && !loadScenarioRegistry().has(starter)) notFound();

  const { store, author } = await requireSessionHome();

  return <StartDesign starterId={starter} store={store} author={author} />;
}
