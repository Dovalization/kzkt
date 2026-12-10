import { notFound } from "next/navigation";

import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { UnsavedDesign } from "@/components/designs/unsaved-design";
import { UNSAVED_NAME } from "@/proxy-exemptions";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Design",
};

const Params = z.object({ name: z.string().regex(UNSAVED_NAME) });

interface UnsavedDesignPageProps {
  params: Promise<{ name: string }>;
}

/** Public (ADR-046). The design is in the tab, which only the client can read. */
export default async function UnsavedDesignPage({ params }: UnsavedDesignPageProps) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  return <UnsavedDesign name={parsed.data.name} account={<AccountPanel />} />;
}
