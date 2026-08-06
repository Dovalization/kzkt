import { notFound } from "next/navigation";

import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";
import { loadComponentRegistry, loadScenarioRegistry } from "@/registry/loader";

import type { Metadata } from "next";

loadComponentRegistry();

interface ScenarioPageProps {
  params: Promise<{ id: string }>;
}

/** A URL is user input, even when the only ids that resolve are the registry's own. */
const Params = z.object({ id: z.string().min(1) });

export async function generateMetadata({ params }: ScenarioPageProps): Promise<Metadata> {
  const parsed = Params.safeParse(await params);
  const title = parsed.success ? loadScenarioRegistry().get(parsed.data.id)?.title : undefined;
  return { title: title ?? "Scenario" };
}

/**
 * A scenario, opened as a canvas.
 *
 * Local, and deliberately so: a scenario is registry content, the same for
 * everyone, and working through one needs no account and no row. It autosaves
 * to a slot of its own, so leaving and coming back finds the work where you
 * left it without that work being what `/draft` shows.
 *
 * Only the id crosses to the client — the registry is bundled there too
 * (invariant 12), so `DesignProvider` looks the scenario up rather than having
 * it serialised into the payload on every navigation. The lookup here is the
 * 404, not the seeding.
 */
export default async function ScenarioPage({ params }: ScenarioPageProps) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success || !loadScenarioRegistry().has(parsed.data.id)) notFound();
  const { id } = parsed.data;

  return <Workspace account={<AccountPanel />} scene={{ name: "scenario", scenarioId: id }} />;
}
