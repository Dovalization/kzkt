import { SectionHeading } from "@/components/ui/section-heading";

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface MenuPanelProps {
  icon: LucideIcon;
  title: string;
  /** One sentence under the title that says what the panel is for. */
  helper: string;
  /** A control that belongs to the panel as a whole, right of its title. */
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * One block of the menu: a mark, a title, a sentence and a body under a rule.
 *
 * A panel is the same shape each time so the three blocks read as three things of one kind. The
 * body brings its own padding, because a list wants the rules to reach the edge and a row of
 * buttons does not.
 */
export function MenuPanel({ icon: Icon, title, helper, actions, children }: MenuPanelProps) {
  return (
    <section className="flex flex-col rounded-lg border border-border">
      <header className="flex items-start gap-3 px-4 py-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/14 text-primary">
          <Icon aria-hidden className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <SectionHeading as="h2">{title}</SectionHeading>
          <p className="text-xs text-muted-foreground-subtle">{helper}</p>
        </div>
        {actions && <div className="flex h-9 items-center">{actions}</div>}
      </header>
      <div className="border-t border-border">{children}</div>
    </section>
  );
}
