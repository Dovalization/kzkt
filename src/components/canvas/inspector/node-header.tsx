"use client";

import { Separator } from "@/components/ui/separator";

import { CompactHeader, InspectorHeader } from "./inspector-header";

import type { HeaderReading } from "./node-readings";
import type { ReactNode } from "react";

interface NodeHeaderProps {
  title: string;
  /** The name as a control, in place of the title. */
  name?: ReactNode;
  /** The same, in the compact header. */
  compactName?: ReactNode;
  /** A control at the right end of the name's line, as the node's ⋯ menu. */
  actions?: ReactNode;
  /** A tag after the subtitle, as the mark of a guessed component. */
  subtitleTag?: ReactNode;
  /** The line under the name, as the component a node is. */
  subtitle: ReactNode;
  /** The status, the bar and the figures, under the name. */
  status?: ReactNode;
  /** The health card: the headroom and what a stop takes with it. */
  card?: ReactNode;
  /** The card in the compact header. */
  compactCard?: ReactNode;
  /** The three readings that stay when the header is compact. */
  compactReadings: readonly HeaderReading[];
}

/**
 * The top of a node's inspector: the name, then the status. When it is compact, the kind and all
 * but three readings fold away, and the card becomes its compact form under the name.
 */
export function NodeHeader({
  title,
  name,
  compactName,
  actions,
  subtitle,
  subtitleTag,
  status,
  card,
  compactCard,
  compactReadings,
}: NodeHeaderProps) {
  const hasStatus = Boolean(status);
  const whole = (
    <>
      <div className="flex flex-col gap-1 p-4">
        <div className="flex items-center gap-2">
          <h2 data-flip="name" className="min-w-0 flex-1 text-xl font-semibold">
            {name ?? title}
          </h2>
          {actions}
        </div>
        <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          {subtitle}
          {subtitleTag}
        </div>
      </div>
      {hasStatus && <Separator />}
      {status}
      {card && <div className="px-4 pb-4">{card}</div>}
    </>
  );
  const compact = (
    <CompactHeader
      name={compactName ?? title}
      actions={actions}
      card={compactCard}
      readings={compactReadings}
    />
  );

  return <InspectorHeader title={title} canCompact={hasStatus} whole={whole} compact={compact} />;
}
