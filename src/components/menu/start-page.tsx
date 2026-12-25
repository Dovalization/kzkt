import Link from "next/link";

import { FilePlus, Target, Upload } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { scenarios } from "@/components/canvas/registry";
import { ContinuePanel } from "@/components/menu/continue-panel";
import { MenuPanel } from "@/components/menu/menu-panel";
import { PanelLink } from "@/components/menu/panel-link";
import { ScenarioList } from "@/components/menu/scenario-list";
import { StartHeading } from "@/components/menu/start-heading";
import { buttonVariants } from "@/components/ui/button";
import { PageFooter } from "@/components/ui/page-footer";
import { PageShell } from "@/components/ui/page-shell";
import { env } from "@/shared/infra/env";
import { cn } from "@/shared/utils/cn";
import { SHARED_STORE } from "@/workspace/local-store";

import type { SessionStore } from "@/app/designs/session-store";
import type { ReactNode } from "react";

const secondaryButton = cn(buttonVariants({ variant: "outline" }));
const SHOWN_SCENARIO_COUNT = 3;

interface StartPageProps {
  session: SessionStore;
  /** "New design": the button and its window. */
  newDesign: ReactNode;
}

/** The start page, which `/designs/new` also shows behind its window. */
export function StartPage({ session, newDesign }: StartPageProps) {
  // The start page shows the first three, and /scenarios all of them.
  const shownScenarios = [...scenarios.values()].slice(0, SHOWN_SCENARIO_COUNT);
  const scenariosHref = sceneHref.scenarios();
  const allScenarios = <PanelLink href={scenariosHref} label="All scenarios" />;
  const { kind, store } = session;
  const isSignedIn = kind === "account";
  const stores = isSignedIn ? [store, SHARED_STORE] : [SHARED_STORE];
  const allDesignsHref = isSignedIn
    ? sceneHref.designs()
    : sceneHref.localStore(SHARED_STORE.addressSegment);
  const importHref = sceneHref.designImport();
  const commitSha = env.VERCEL_GIT_COMMIT_SHA;

  return (
    <PageShell account={<AccountPanel />}>
      <div className="flex flex-col gap-6">
        {/* No wordmark here: the header carries it on every page. */}
        <StartHeading stores={stores} />

        {/* The same mark that chooses the title: no panel for a person with nothing to continue. */}
        <div className="hidden in-data-[has-designs]:block">
          <ContinuePanel stores={stores} allDesignsHref={allDesignsHref} />
        </div>

        <MenuPanel
          icon={FilePlus}
          title="Start"
          helper="A blank board, or bring something you already have."
        >
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            {newDesign}
            <Link href={importHref} className={secondaryButton}>
              <Upload aria-hidden data-icon="inline-start" />
              Import
            </Link>
            <span className="text-xs text-muted-foreground-subtle">
              A Kubernetes manifest set, a trace export or a design file.
            </span>
          </div>
        </MenuPanel>

        <MenuPanel
          icon={Target}
          title="Scenarios"
          helper="Systems that break in a known way. Open one as your own design, or try to meet its objectives."
          actions={allScenarios}
        >
          <ScenarioList scenarios={shownScenarios} />
        </MenuPanel>
      </div>

      <PageFooter commitSha={commitSha} />
    </PageShell>
  );
}
