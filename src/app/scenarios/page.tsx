import Link from "next/link";

import { loadScenarioRegistry } from "kzkt/registry/loader";
import { Target } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { DifficultyBadge } from "@/components/scenarios/difficulty-badge";
import { List, ListRow, RowTitle } from "@/components/ui/list-row";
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

      <List>
        {scenarios.map((scenario) => (
          <ListRow
            key={scenario.id}
            href={sceneHref.scenario(scenario.id)}
            icon={<Target aria-hidden className="size-4" />}
            title={<RowTitle>{scenario.title}</RowTitle>}
            badges={<DifficultyBadge difficulty={scenario.difficulty} />}
            /*
              Prose rather than `RowSecondary`, which sets mono for an ADDRESS.
              A brief is a sentence somebody wrote, and setting it in the face
              the canvas uses for figures would be the slot dictating the
              content instead of holding it.
            */
            secondary={
              <span className="text-sm leading-snug text-muted-foreground">{scenario.brief}</span>
            }
          />
        ))}
      </List>

      <Link
        href={sceneHref.menu()}
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        Back
      </Link>
    </PageShell>
  );
}
