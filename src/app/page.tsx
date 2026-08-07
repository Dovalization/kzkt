import Link from "next/link";

import { FolderOpen, Target, Upload } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { DesignList } from "@/components/designs/design-list";
import { listDesigns } from "@/design/storage/designs";
import { loadComponentRegistry, loadScenarioRegistry } from "@/registry/loader";
import { currentUser } from "@/shared/infra/auth";

// A malformed component definition fails here, during prerender, rather than
// lazily at the first solve with a NaN three layers from its cause. The build
// script already validates the same files, so this is the second of two gates.
loadComponentRegistry();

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
 * `docs/MILESTONE-9.md`). `/designs` is what replaced it: everyone reaching
 * this page already has a session, by way of `proxy.ts`, so starting blank is
 * `NewDesignButton` there rather than a route of its own here.
 */
export default async function MenuPage() {
  const scenarios = [...loadScenarioRegistry().values()];
  const components = loadComponentRegistry();
  const userId = (await currentUser())?.id;
  const designs = userId ? await listDesigns(userId) : [];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-wrap items-end justify-between gap-6 border-b border-border pb-5">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-medium">System Design Canvas</h1>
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
          href="/import"
          title="Import"
          blurb="Start from a Kubernetes manifest set or a trace export instead of an empty canvas."
          icon={Upload}
        />
      </div>

      {/* Only when there is something to list — an empty panel on a brand
          new account is noise the "Designs" card above already covers. */}
      {designs.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm tracking-wide text-muted-foreground uppercase">Your designs</h2>
          <DesignList designs={designs} />
        </section>
      )}

      <div className="mt-auto border-t border-border pt-5">
        <AccountPanel />
      </div>
    </main>
  );
}

function Stat({ label, value }: StatProps) {
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="font-mono text-[10.5px] tracking-[0.14em] text-muted-foreground uppercase">
        {label}
      </span>
      <span className="font-mono text-lg tabular-nums">{value}</span>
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
