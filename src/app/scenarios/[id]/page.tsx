import { notFound } from "next/navigation";

import { loadScenarioRegistry } from "kzkt/registry/loader";
import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";

import type { Metadata } from "next";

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
 * Behind `proxy.ts`'s gate like everything else the app does. It was the one
 * route exempt from it — a scenario is registry content, the same for
 * everyone, and a stateless preview needed no account (`docs/MILESTONE-9.md`,
 * step 4) — and Phase 26 reversed that: what is public is the menu describing
 * the product, not the product.
 *
 * Progress persists in Postgres, scoped by `userId` + `scenarioId`
 * (`storage/design/designs.ts`'s `getScenarioDesign`/`saveScenarioDesign`), so
 * leaving and coming back finds the work where it was left. The ATTEMPT does
 * not: it lives for the visit, which is the same phase's other half.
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
