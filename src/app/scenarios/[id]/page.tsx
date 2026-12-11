import Link from "next/link";
import { notFound } from "next/navigation";

import { loadScenarioRegistry } from "kzkt/registry/loader";
import { FilePlus } from "lucide-react";
import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { Workspace } from "@/components/canvas/workspace";
import { buttonVariants } from "@/components/ui/button";
import { currentUser } from "@/shared/infra/auth";
import { cn } from "@/shared/utils/cn";

import type { AttemptHome } from "@/app/scenes";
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
 * A scenario, opened as a canvas, for an account or a visitor (ADR-046).
 *
 * Every attempt is kept in the store this browser shares (ADR-047). The session decides only
 * whether an account's attempt from before then is copied there first
 * (`scenario/storage/attempt.ts`). The SUBMISSION does not persist: the gate closes again on reopen.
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

  const accountId = (await currentUser())?.id;
  const attempt: AttemptHome = accountId ? { kind: "account", accountId } : { kind: "visitor" };

  const exampleHref = sceneHref.newDesign(id);
  const actions = (
    <Link href={exampleHref} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
      <FilePlus aria-hidden data-icon="inline-start" />
      New design from this example
    </Link>
  );

  return (
    <Workspace
      account={<AccountPanel />}
      actions={actions}
      scene={{ name: "scenario", scenarioId: id, attempt }}
    />
  );
}
