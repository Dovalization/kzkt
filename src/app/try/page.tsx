import { loadScenarioRegistry } from "kzkt/registry/loader";
import { Play } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { List, ListRow, RowTitle } from "@/components/ui/list-row";
import { PageHeading, PageShell } from "@/components/ui/page-shell";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Try the board",
};

export default function StartersPage() {
  const starters = [...loadScenarioRegistry().values()];

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        back={{ href: sceneHref.menu(), label: "Home" }}
        title="Try the board"
        lede="Open a system, change it and turn the traffic up. No account is needed. Nothing is saved: a reload starts over, and you can download the design to keep it."
      />

      <List>
        {starters.map((starter) => {
          const nodeCount = starter.starter?.nodes.length ?? 1;
          const size = nodeCount === 1 ? "1 node" : `${nodeCount} nodes`;

          return (
            <ListRow
              key={starter.id}
              href={sceneHref.starter(starter.id)}
              icon={<Play aria-hidden className="size-4" />}
              title={<RowTitle>{starter.title}</RowTitle>}
              badges={<span className="font-mono text-xs text-muted-foreground">{size}</span>}
              secondary={
                <span className="text-sm leading-snug text-muted-foreground">{starter.brief}</span>
              }
            />
          );
        })}
      </List>
    </PageShell>
  );
}
