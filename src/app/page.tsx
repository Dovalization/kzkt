import Link from "next/link";

import { loadComponentRegistry, loadScenarioRegistry } from "kzkt/registry/loader";
import { FolderOpen, Play, Target, Upload } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { PageHeading, PageShell } from "@/components/ui/page-shell";

interface StatProps {
  label: string;
  value: string;
}

interface StartCardProps {
  href: string;
  title: string;
  blurb: string;
  icon: typeof Target;
}

/**
 * The way in: what you can start, and what you have already saved.
 *
 * There used to be a "Draft" card here — a blank canvas needing no account,
 * back when one was optional (invariant 12, reversed 2026-08-07,
 * Phase 9). `/designs` replaced it, and Phase 35 deleted that in
 * turn: a design lives in a repository now, so the card leads to the workspace
 * and starting blank is `NewDesignButton` there.
 *
 * **"Your designs" used to be listed below.** It came off a server read, and a
 * workspace is IndexedDB — so the section could only come back as a client
 * island on the one page that is public and server-rendered whole. What this
 * page should be once designs live in repositories is Phase 37's
 * question, and it is the one that already owns the three-doors problem.
 */
export default async function MenuPage() {
  const scenarios = [...loadScenarioRegistry().values()];
  const components = loadComponentRegistry();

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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/*
          Points at the workspace rather than at `/designs`, which Phase 35
          deleted along with the table behind it. A RETARGET rather than a
          redesign: what this page should say now that a design lives in a
          repository is Phase 37's question, and it has the
          three-doors problem scoped already. This is the minimum that keeps
          the card from leading to a 404.
        */}
        <StartCard
          href={sceneHref.starters()}
          title="Try the board"
          blurb="Open a system with no account. Nothing is saved."
          icon={Play}
        />
        <StartCard
          href={sceneHref.designs()}
          title="Designs"
          blurb="Start a new one, or open something you saved."
          icon={FolderOpen}
        />
        <StartCard
          href={sceneHref.scenarios()}
          title="Scenarios"
          blurb="Start from a real problem, with objectives that grade live."
          icon={Target}
        />
        <StartCard
          href={sceneHref.designImport()}
          title="Import"
          blurb="Start from a Kubernetes manifest set or a trace export instead of an empty canvas."
          icon={Upload}
        />
      </div>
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
