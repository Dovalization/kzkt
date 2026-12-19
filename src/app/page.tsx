import Link from "next/link";

import { buildScenarioRegistry } from "kzkt/registry/loader";
import { FilePlus, Target, Upload } from "lucide-react";

import { requireSessionStore } from "@/app/designs/session-store";
import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { ContinuePanel } from "@/components/menu/continue-panel";
import { MenuPanel } from "@/components/menu/menu-panel";
import { ScenarioList } from "@/components/menu/scenario-list";
import { buttonVariants } from "@/components/ui/button";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { VersionFooter } from "@/components/ui/version-footer";
import { env } from "@/shared/infra/env";
import { cn } from "@/shared/utils/cn";
import { SHARED_STORE } from "@/workspace/local-store";

const secondaryButton = cn(buttonVariants({ variant: "outline" }));

export default async function MenuPage() {
  const scenarios = [...buildScenarioRegistry().values()];
  const { kind, store } = await requireSessionStore();
  const isSignedIn = kind === "account";
  const stores = isSignedIn ? [store, SHARED_STORE] : [SHARED_STORE];
  const allDesignsHref = isSignedIn
    ? sceneHref.designs()
    : sceneHref.localStore(SHARED_STORE.addressSegment);
  const newDesignHref = sceneHref.newDesign();
  const importHref = sceneHref.designImport();
  const commitSha = env.VERCEL_GIT_COMMIT_SHA;

  return (
    <PageShell account={<AccountPanel />}>
      <div className="flex max-w-3xl flex-col gap-6">
        {/*
          No wordmark here. The header carries it on every page, and a second `KZKT` forty pixels
          below the first is the app introducing itself twice. What the page has to say is what it
          is FOR, so the sentence is the heading.
        */}
        <PageHeading title="Assemble a system, turn the traffic up, watch what breaks." />

        <ContinuePanel stores={stores} allDesignsHref={allDesignsHref} />

        <MenuPanel
          icon={FilePlus}
          title="Start"
          helper="A blank board, or bring something you already have."
        >
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <Link href={newDesignHref} className={cn(buttonVariants())}>
              <FilePlus aria-hidden data-icon="inline-start" />
              New design
            </Link>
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
        >
          <ScenarioList scenarios={scenarios} />
        </MenuPanel>
      </div>

      <VersionFooter commitSha={commitSha} />
    </PageShell>
  );
}
