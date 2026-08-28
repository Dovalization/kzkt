import Link from "next/link";

import { loadScenarioRegistry } from "kzkt/registry/loader";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { DifficultyBadge } from "@/components/scenarios/difficulty-badge";
import { PageHeading, PageShell } from "@/components/ui/page-shell";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Scenarios",
};

/**
 * The problems, listed. Public: a scenario is bundled registry content, so
 * browsing one needs no account and no network.
 */
export default function ScenariosPage() {
  const scenarios = [...loadScenarioRegistry().values()];

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        back={{ href: sceneHref.menu(), label: "Home" }}
        title="Scenarios"
        lede="A problem, a workload and the objectives it has to meet. Build something that meets them."
      />

      {scenarios.length === 0 && (
        <p className="py-6 text-sm leading-relaxed text-muted-foreground">
          No scenarios are loaded. They come from <code>registry/scenarios</code>, compiled at build
          time.
        </p>
      )}

      <ul className="flex flex-col divide-y divide-border border-y border-border">
        {scenarios.map((scenario) => (
          <li key={scenario.id}>
            <Link
              href={sceneHref.scenario(scenario.id)}
              className="flex flex-col gap-1 px-3 py-3 transition-colors hover:bg-accent/40"
            >
              <span className="flex items-center gap-2">
                <span className="text-base underline-offset-4 hover:underline">
                  {scenario.title}
                </span>
                <DifficultyBadge difficulty={scenario.difficulty} />
              </span>
              <span className="text-sm leading-snug text-muted-foreground">{scenario.brief}</span>
            </Link>
          </li>
        ))}
      </ul>

      <Link
        href={sceneHref.menu()}
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        Back
      </Link>
    </PageShell>
  );
}
