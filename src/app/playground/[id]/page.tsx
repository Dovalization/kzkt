import { notFound } from "next/navigation";

import { loadScenarioRegistry } from "kzkt/registry/loader";
import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { PlaygroundActions } from "@/components/canvas/playground-actions";
import { Workspace } from "@/components/canvas/workspace";

import type { Metadata } from "next";

interface PlaygroundPageProps {
  params: Promise<{ id: string }>;
}

const Params = z.object({ id: z.string().min(1) });

export async function generateMetadata({ params }: PlaygroundPageProps): Promise<Metadata> {
  const parsed = Params.safeParse(await params);
  const title = parsed.success ? loadScenarioRegistry().get(parsed.data.id)?.title : undefined;
  return { title: title ?? "Playground" };
}

/** A registry starter on the board, with no account and nothing kept (ADR-042). */
export default async function PlaygroundPage({ params }: PlaygroundPageProps) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success || !loadScenarioRegistry().has(parsed.data.id)) notFound();
  const { id } = parsed.data;

  return (
    <Workspace
      account={<AccountPanel />}
      actions={<PlaygroundActions fileName={`${id}.design.yaml`} />}
      scene={{ name: "playground", starterId: id }}
    />
  );
}
