import Link from "next/link";
import { notFound } from "next/navigation";

import { buildScenarioRegistry } from "kzkt/registry/loader";
import { FilePlus } from "lucide-react";
import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { Canvas } from "@/components/canvas/canvas";
import { buttonVariants } from "@/components/ui/button";
import { ScenarioInTurn } from "@/components/workspace/scenario-in-turn";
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
  const title = parsed.success ? buildScenarioRegistry().get(parsed.data.id)?.title : undefined;
  return { title: title ?? "Scenario" };
}

/**
 * A scenario, opened as a canvas.
 *
 * The SUBMISSION does not persist: the gate closes again on reopen.
 *
 * Only the id crosses to the client — the registry is bundled there too
 * (invariant 12), so `DesignProvider` looks the scenario up rather than having
 * it serialised into the payload on every navigation. The lookup here is the
 * 404, not the seeding.
 */
export default async function ScenarioPage({ params }: ScenarioPageProps) {
  const parsed = Params.safeParse(await params);
  const scenario = parsed.success ? buildScenarioRegistry().get(parsed.data.id) : undefined;
  if (scenario === undefined) notFound();
  const { id } = scenario;

  const accountId = (await currentUser())?.id;
  const attempt: AttemptHome = accountId ? { kind: "account", accountId } : { kind: "visitor" };

  const hasStarter = scenario.starter !== undefined;
  const starterHref = sceneHref.newDesign(id);
  const actions = hasStarter ? (
    <Link href={starterHref} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
      <FilePlus aria-hidden data-icon="inline-start" />
      <span className="max-sm:sr-only">New design from this starter</span>
    </Link>
  ) : undefined;

  return (
    <ScenarioInTurn scenarioId={id} title={scenario.title}>
      <Canvas
        account={<AccountPanel />}
        actions={actions}
        scene={{ name: "scenario", scenarioId: id, attempt }}
      />
    </ScenarioInTurn>
  );
}
