import { notFound } from "next/navigation";

import { loadScenarioRegistry } from "kzkt/registry/loader";
import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { TryBoardActions } from "@/components/canvas/try-board-actions";
import { Workspace } from "@/components/canvas/workspace";

import type { Metadata } from "next";

interface TryPageProps {
  params: Promise<{ id: string }>;
}

const Params = z.object({ id: z.string().min(1) });

export async function generateMetadata({ params }: TryPageProps): Promise<Metadata> {
  const parsed = Params.safeParse(await params);
  const title = parsed.success ? loadScenarioRegistry().get(parsed.data.id)?.title : undefined;
  return { title: title ?? "Try the board" };
}

/** A registry starter on the board, with no account and nothing kept (ADR-042). */
export default async function TryPage({ params }: TryPageProps) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success || !loadScenarioRegistry().has(parsed.data.id)) notFound();
  const { id } = parsed.data;

  return (
    <Workspace
      account={<AccountPanel />}
      actions={<TryBoardActions fileName={`${id}.design.yaml`} />}
      scene={{ name: "try", starterId: id }}
    />
  );
}
