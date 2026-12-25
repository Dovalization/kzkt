import { X } from "lucide-react";

import { TYPE_ICON } from "@/components/ui/icons";
import { CATEGORY_BACKGROUND } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

/**
 * What is wrong with the chain. `missing` has a hole in it, `edge` a mark on the way to the next
 * node, and `node` a mark on the node in the middle.
 */
export type ChainFault = "missing" | "edge" | "node";

const DISC = "flex size-10.5 shrink-0 items-center justify-center rounded-full";
const CREST = cn(DISC, "text-background [&>svg]:size-5.5");
const EDGE = "w-12 shrink-0 border-t-2 border-dashed";

const BalancerIcon = TYPE_ICON["graph-hub"];
const ServerIcon = TYPE_ICON.server;
const DatabaseIcon = TYPE_ICON.database;

function Mark({ className }: { className: string }) {
  return (
    <span
      className={cn(
        "absolute flex size-5 items-center justify-center rounded-full bg-status-saturated text-background ring-2 ring-background",
        className,
      )}
    >
      <X strokeWidth={3} className="size-3" />
    </span>
  );
}

const CLIENT_SIDE_EDGE = <span className={cn(EDGE, "border-primary")} />;
const FAR_EDGE = <span className={cn(EDGE, "border-muted-foreground-subtle/50")} />;

const MIDDLE: Record<ChainFault, ReactNode> = {
  missing: (
    <>
      {CLIENT_SIDE_EDGE}
      <span
        className={cn(
          DISC,
          "border-2 border-dashed border-muted-foreground-subtle text-xl font-semibold text-muted-foreground",
        )}
      >
        ?
      </span>
      {FAR_EDGE}
    </>
  ),
  edge: (
    <>
      {CLIENT_SIDE_EDGE}
      <span className={cn(CREST, CATEGORY_BACKGROUND.compute)}>
        <ServerIcon />
      </span>
      <span className="relative flex items-center justify-center">
        {FAR_EDGE}
        <Mark className="" />
      </span>
      <span className={cn(CREST, CATEGORY_BACKGROUND.compute, "opacity-45")}>
        <ServerIcon />
      </span>
      {FAR_EDGE}
    </>
  ),
  node: (
    <>
      {CLIENT_SIDE_EDGE}
      <span className={cn(CREST, CATEGORY_BACKGROUND.compute, "relative")}>
        <ServerIcon />
        <Mark className="-bottom-2" />
      </span>
      {FAR_EDGE}
    </>
  ),
};

/** A small system with the broken part in the middle, as the board would draw it. It is a picture only. */
export function BrokenChain({ fault }: { fault: ChainFault }) {
  return (
    <div aria-hidden data-slot="broken-chain" className="flex items-center justify-center">
      <span className={cn(CREST, CATEGORY_BACKGROUND.networking)}>
        <BalancerIcon />
      </span>
      {MIDDLE[fault]}
      <span className={cn(CREST, CATEGORY_BACKGROUND.storage)}>
        <DatabaseIcon />
      </span>
    </div>
  );
}
