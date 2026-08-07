import Link from "next/link";

import { PencilRuler, Target, Upload } from "lucide-react";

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
 * The way in: the two things you can start, and what you have already saved.
 *
 * Both cards go to a canvas that needs no account — a draft and a scenario are
 * local, and the account only ever adds saving across devices. The designs list
 * below is the part that appears when there is one.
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
          href={sceneHref.draft()}
          title="Draft"
          blurb="A blank canvas. Build anything; nothing is graded."
          icon={PencilRuler}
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
          blurb="Start from a Kubernetes manifest set instead of an empty canvas."
          icon={Upload}
        />
      </div>

      {/* Only when there is something to list. A permanent empty "Designs"
          panel over a signed-out canvas would advertise an account as the
          point, which invariant 12 says it is not. */}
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
