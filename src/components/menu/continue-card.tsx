"use client";

import { useState } from "react";

import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { LinkCard } from "@/components/ui/link-card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDesignHref } from "@/components/workspace/design-href";
import { DesignMiniature } from "@/components/workspace/design-miniature";
import { StoreIcon } from "@/components/workspace/store-icon";
import { formatChangedAt } from "@/shared/lib/dates";
import { toStoreTitle } from "@/workspace/local-store";

import type { ContinueCardContent } from "@/components/menu/use-continue-cards";
import type { OpenedDesign } from "@/components/workspace/use-recent-designs";
import type { FocusEvent } from "react";

interface ContinueCardProps {
  opened: OpenedDesign;
  /** What its file shows, once read. Until then the card says the file's name. */
  content: ContinueCardContent | undefined;
}

/** The height of a card in every state, so the page does not move when the designs arrive. */
export const CARD_HEIGHT = "h-52.5";

/**
 * One design: a small board drawn from it, its title, where it is kept as an icon, and when it
 * last changed. Its description opens under the title on hover and with the focus, and the
 * board gives it the room.
 */
export function ContinueCard({ opened, content }: ContinueCardProps) {
  const href = useDesignHref(opened.repository, opened.design, opened.store);
  const { origin } = opened.repository;
  const keptIn = origin?.projectPath ?? toStoreTitle(opened.store);
  const [isPointed, setPointed] = useState(false);
  const [isFocused, setFocused] = useState(false);
  const isNamed = isPointed || isFocused;
  const changed =
    content?.changedAtMs === undefined
      ? undefined
      : formatChangedAt(content.changedAtMs, content.readAtMs);
  const isUnreadable = content !== undefined && content.design === undefined;

  // The focus of the keyboard, not of a pointer that came down on the card.
  const handleFocus = (event: FocusEvent<HTMLAnchorElement>): void => {
    setFocused(event.target.matches(":focus-visible"));
  };
  const handleBlur = (): void => {
    setFocused(false);
  };

  return (
    <li className="min-w-0">
      <LinkCard href={href} onFocus={handleFocus} onBlur={handleBlur} className={CARD_HEIGHT}>
        <span className="relative min-h-0 flex-1 overflow-hidden border-b border-border bg-(--canvas-field)">
          {content?.design && (
            <DesignMiniature design={content.design} variant="card" className="absolute inset-0" />
          )}
          {isUnreadable && (
            <span className="absolute inset-0 flex items-center justify-center px-3 text-xs text-muted-foreground">
              This design cannot be read
            </span>
          )}
        </span>
        <span className="flex flex-col px-3 pt-2.25 pb-2.75">
          <span className="flex items-center gap-2.5 text-base font-semibold">
            {/* A cut title is read whole where the card opens: under the pointer and with the focus. */}
            <span className="min-w-0 truncate group-hover:whitespace-normal group-focus-visible:whitespace-normal">
              {content?.title ?? opened.design}
            </span>
            <Tooltip open={isNamed} onOpenChange={setPointed}>
              <TooltipTrigger
                render={<span className="ml-auto flex shrink-0 text-muted-foreground" />}
              >
                {origin ? (
                  <GitProviderMark gitProvider={origin.gitProvider} className="size-4.25" />
                ) : (
                  <StoreIcon store={opened.store} className="size-4.25" />
                )}
              </TooltipTrigger>
              <TooltipContent>{keptIn}</TooltipContent>
            </Tooltip>
            <span className="sr-only">{keptIn}</span>
          </span>
          {content?.description !== undefined && (
            <span className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-[cubic-bezier(.22,1,.36,1)] group-hover:grid-rows-[1fr] group-focus-visible:grid-rows-[1fr] motion-reduce:transition-none">
              <span className="min-h-0 overflow-hidden">
                <span className="mt-0.75 mb-1.25 line-clamp-2 translate-y-1.25 text-xs leading-4.25 text-muted-foreground opacity-0 transition-[opacity,translate] duration-100 group-hover:translate-y-0 group-hover:opacity-100 group-hover:duration-[280ms] group-hover:ease-linear group-focus-visible:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:duration-[280ms] group-focus-visible:ease-linear motion-reduce:translate-y-0 motion-reduce:transition-none">
                  {content.description}
                </span>
              </span>
            </span>
          )}
          <span className="mt-0.5 min-h-4.25 text-xs leading-4.25 text-muted-foreground-subtle">
            {changed}
          </span>
        </span>
      </LinkCard>
    </li>
  );
}
