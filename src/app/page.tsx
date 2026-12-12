import Link from "next/link";

import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { FilePlus, FolderOpen, Target, Upload } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { VersionFooter } from "@/components/ui/version-footer";
import { currentUser } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";
import { SHARED_STORE } from "@/workspace/local-store";

interface StatProps {
  label: string;
  value: string;
}

interface NewDesignCardProps {
  starters: { id: string; title: string }[];
}

interface StartCardProps {
  href: string;
  title: string;
  blurb: string;
  icon: typeof Target;
}

/**
 * The way in. New design, Scenarios and Import are for everyone (ADR-046). Designs is for
 * everyone too: an account's goes to every place it keeps designs, and a visitor's to the one
 * store a visitor opens.
 */
export default async function MenuPage() {
  const scenarios = [...buildScenarioRegistry().values()];
  const starters = scenarios.map(({ id, title }) => ({ id, title }));
  const components = buildComponentRegistry();
  const isSignedIn = (await currentUser()) !== null;
  const sharedStoreHref = sceneHref.localStore(SHARED_STORE.addressSegment);
  const commitSha = env.VERCEL_GIT_COMMIT_SHA;

  return (
    <PageShell account={<AccountPanel />}>
      {/*
        No wordmark here any more. The header carries it on every page including
        this one, and a second `KZKT` forty pixels below the first is the app
        introducing itself twice. What the page has to say is what it is FOR,
        so the sentence that was the subtitle is the heading.
      */}
      <PageHeading
        title="Assemble a system, turn the traffic up, watch what breaks."
        actions={
          <div className="flex gap-6">
            <Stat label="Components" value={String(components.size)} />
            <Stat label="Scenarios" value={String(scenarios.length)} />
          </div>
        }
      />

      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <NewDesignCard starters={starters} />
        {isSignedIn ? (
          <StartCard
            href={sceneHref.designs()}
            title="Designs"
            blurb="Open something you saved."
            icon={FolderOpen}
          />
        ) : (
          <StartCard
            href={sharedStoreHref}
            title="Designs"
            blurb="Shared in this browser. Anybody who uses this browser can open them."
            icon={FolderOpen}
          />
        )}
        <StartCard
          href={sceneHref.scenarios()}
          title="Scenarios"
          blurb="Start from a scenario, and check your design against its objectives as you change it."
          icon={Target}
        />
        <StartCard
          href={sceneHref.designImport()}
          title="Import"
          blurb="Start from a Kubernetes manifest set or a trace export instead of an empty canvas."
          icon={Upload}
        />
      </div>

      <VersionFooter commitSha={commitSha} />
    </PageShell>
  );
}

function Stat({ label, value }: StatProps) {
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="text-sm tracking-wide text-muted-foreground uppercase">{label}</span>
      <span className="font-mono text-lg">{value}</span>
    </div>
  );
}

function StartCard({ href, title, blurb, icon: Icon }: StartCardProps) {
  return (
    <Link
      href={href}
      className="flex items-start gap-4 rounded-lg border border-border p-6 transition-colors duration-150 hover:border-primary hover:bg-accent/40"
    >
      <Icon aria-hidden className="size-10 shrink-0 text-primary" />
      <span className="flex flex-col gap-1.5">
        <span className="text-lg font-medium">{title}</span>
        <span className="text-sm leading-snug text-muted-foreground">{blurb}</span>
      </span>
    </Link>
  );
}

function NewDesignCard({ starters }: NewDesignCardProps) {
  const newDesignHref = sceneHref.newDesign();

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border p-6 transition-colors duration-150 hover:border-primary">
      <Link href={newDesignHref} className="flex items-start gap-4 rounded-md focus-ring">
        <FilePlus aria-hidden className="size-10 shrink-0 text-primary" />
        <span className="flex flex-col gap-1.5">
          <span className="text-lg font-medium">New design</span>
          <span className="text-sm leading-snug text-muted-foreground">
            Start blank. No account is needed to try it.
          </span>
        </span>
      </Link>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs tracking-wide text-muted-foreground uppercase">
          Or use a starter
        </span>
        <ul className="flex flex-col gap-1">
          {starters.map(({ id, title }) => {
            const starterHref = sceneHref.newDesign(id);
            return (
              <li key={id}>
                <Link
                  href={starterHref}
                  className="text-sm text-foreground underline-offset-4 hover:underline focus-ring"
                >
                  {title}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
