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
 * Public (ADR-046). The session says where the design is kept: the workspace for a signed-in user,
 * the tab for a visitor.
 */
export default async function NewDesignPage({ searchParams }: NewDesignPageProps) {
  const parsed = SearchParams.safeParse(await searchParams);
  if (!parsed.success) notFound();
  const { starter } = parsed.data;
  if (starter !== undefined && !loadScenarioRegistry().has(starter)) notFound();

  const home = await requireSessionHome();
  const workspace =
    home.kind === "account" ? { store: home.store, author: home.author } : undefined;

  return <StartDesign starterId={starter} workspace={workspace} />;
}
