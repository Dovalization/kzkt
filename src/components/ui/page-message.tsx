import Link from "next/link";

import { X } from "lucide-react";

import { BrokenChain, type ChainFault } from "@/components/ui/broken-chain";
import { buttonVariants } from "@/components/ui/button";
import { CopyDetails } from "@/components/ui/copy-details";
import {
  PanelCard,
  PanelCardBody,
  PanelCardFigure,
  PanelCardHeader,
  PanelCardTitle,
} from "@/components/ui/panel";
import { describeErrorCard } from "@/shared/errors/error-details";
import { cn } from "@/shared/utils/cn";

import type { AppError } from "@/shared/errors/app-error";
import type { ReactNode } from "react";

interface PageMessageProps {
  /** What a person finds here, or does not: "Design not found". */
  title: string;
  fault: ChainFault;
  /** The error, where there is more to say than the two lines. It hangs from the mark, as on the board. */
  error?: AppError;
  /** Two short lines: what this is about, and what to do. Each one is a paragraph. */
  children: ReactNode;
  /** The way out first, and the step that helps last. */
  actions: ReactNode;
}

interface PageLinkProps {
  href: string;
  isMain?: boolean;
  children: ReactNode;
}

/** The grid of the board behind the chain, wider than the words. It fades, so it has no edge. */
const GRID =
  "pointer-events-none absolute inset-y-0 left-1/2 w-160 max-w-full -translate-x-1/2 opacity-70 bg-[linear-gradient(var(--border)_1px,transparent_1px),linear-gradient(90deg,var(--border)_1px,transparent_1px)] bg-size-[24px_24px] bg-center [mask-image:radial-gradient(closest-side,black,transparent)]";

/** A whole page in place of what is not there or cannot be shown. The caller has the landmark round it. */
export function PageMessage({ title, fault, error, children, actions }: PageMessageProps) {
  return (
    <div data-slot="page-message" className="relative flex w-full flex-col items-center px-4 py-12">
      <div aria-hidden className={GRID} />
      <div className="relative flex w-full flex-col items-center">
        <h1 className="text-center text-3xl font-semibold wrap-anywhere">{title}</h1>
        <div className="mt-2 max-w-prose text-center text-sm leading-5 wrap-anywhere text-muted-foreground [&_b]:font-normal [&_b]:text-foreground">
          {children}
        </div>
        <div className="mt-8">
          <BrokenChain fault={fault} />
        </div>
        {error && <ErrorCard title={title} error={error} />}
        <div className="mt-8 flex flex-wrap justify-center gap-2">{actions}</div>
      </div>
    </div>
  );
}

/** A way out under a page message. The main one is the step that helps, and there is one. */
export function PageLink({ href, isMain = false, children }: PageLinkProps) {
  const className = buttonVariants({ variant: isMain ? "default" : "outline" });
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

/** The panel of a mark on the board, with what was really said. */
function ErrorCard({ title, error }: { title: string; error: AppError }) {
  const card = describeErrorCard(error);
  if (card === undefined) return null;

  return (
    <PanelCard width="narrow" className="mt-3.5 text-left">
      <PanelCardHeader tone="status-saturated" icon={<X aria-hidden />}>
        <PanelCardTitle className="wrap-anywhere">{card.title}</PanelCardTitle>
        {card.figure !== undefined && <PanelCardFigure>{card.figure}</PanelCardFigure>}
      </PanelCardHeader>
      <PanelCardBody>
        {card.text !== undefined && (
          <p className="line-clamp-6 wrap-anywhere text-muted-foreground">{card.text}</p>
        )}
        <CopyDetails
          title={title}
          error={error}
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "self-end hover:no-underline",
          )}
        />
      </PanelCardBody>
    </PanelCard>
  );
}
