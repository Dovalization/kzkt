import { buildScenarioRegistry } from "kzkt/registry/loader";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { ScenarioList } from "@/components/menu/scenario-list";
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
  const scenarios = [...buildScenarioRegistry().values()];

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        back={{ href: sceneHref.menu(), label: "Home" }}
        title="Scenarios"
        lede="A starting design, a workload and the objectives it has to meet. Build something that meets them."
      />

      {scenarios.length === 0 && (
        <p className="py-6 text-sm leading-relaxed text-muted-foreground">
          No scenarios are loaded. They come from <code>registry/scenarios</code>, compiled at build
          time.
        </p>
      )}

      <div className="border-y border-border">
        <ScenarioList scenarios={scenarios} />
      </div>
    </PageShell>
  );
}
