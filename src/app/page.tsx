import Link from "next/link";

import { loadComponentRegistry, loadScenarioRegistry } from "kzkt/registry/loader";
import { FolderOpen, Target, Upload } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";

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
 * `docs/MILESTONE-9.md`). `/designs` replaced it, and Phase 35 deleted that in
 * turn: a design lives in a repository now, so the card leads to the workspace
 * and starting blank is `NewDesignButton` there.
 *
 * **"Your designs" used to be listed below.** It came off a server read, and a
 * workspace is IndexedDB — so the section could only come back as a client
 * island on the one page that is public and server-rendered whole. What this
 * page should be once designs live in repositories is `docs/MILESTONE-37.md`'s
 * question, and it is the one that already owns the three-doors problem.
 */
export default async function MenuPage() {
  const scenarios = [...loadScenarioRegistry().values()];
  const components = loadComponentRegistry();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-wrap items-end justify-between gap-6 border-b border-border pb-5">
        <div className="flex flex-col gap-1">
          <h1 className="font-mono text-2xl font-bold tracking-[-0.1em]">KZKT</h1>
          <p className="text-base text-muted-foreground">
            Assemble a system, turn the traffic up, watch what breaks.
          </p>
        </div>
        <div className="flex gap-6">
          <Stat label="Components" value={String(components.size)} />
          <Stat label="Scenarios" value={String(scenarios.length)} />
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        {/*
          Points at the workspace rather than at `/designs`, which Phase 35
          deleted along with the table behind it. A RETARGET rather than a
          redesign: what this page should say now that a design lives in a
          repository is `docs/MILESTONE-37.md`'s question, and it has the
          three-doors problem scoped already. This is the minimum that keeps
          the card from leading to a 404.
        */}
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

      <div className="mt-auto border-t border-border pt-5">
        <AccountPanel />
      </div>
    </main>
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
      className="flex items-center gap-4 border border-border p-6 transition-colors duration-150 hover:border-primary hover:bg-accent/40"
    >
      <Icon aria-hidden className="size-10 shrink-0 text-primary" />
      <span className="flex flex-col gap-1.5">
        <span className="text-lg font-medium">{title}</span>
        <span className="text-sm leading-snug text-muted-foreground">{blurb}</span>
      </span>
    </Link>
  );
}
