import { notFound, redirect } from "next/navigation";

import { loadScenarioRegistry } from "kzkt/registry/loader";
import { z } from "zod";

import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";
import { currentUser } from "@/shared/infra/auth";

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
 * everyone, and a stateless preview needed no account (Phase 9,
 * step 4) — and Phase 26 reversed that: what is public is the menu describing
 * the product, not the product.
 *
 * Progress persists in this browser, keyed by account and scenario
 * (`scenario/storage/attempt.ts`), so leaving and coming back finds the work
 * where it was left. It was a `Design` row until Phase 35; what changed is the
 * store, not whether the work survives. The SUBMISSION does not persist: the
 * gate closes again on reopen, which is Phase 26's other half.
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

  // `proxy.ts` already refused a visitor with no session, so this resolves the
  // id rather than gating on it — the attempt store needs to know whose.
  const accountId = (await currentUser())?.id;
  if (!accountId) redirect("/sign-in");

  return (
    <Workspace
      account={<AccountPanel />}
      scene={{ name: "scenario", scenarioId: id, attempt: { kind: "account", accountId } }}
    />
  );
}
