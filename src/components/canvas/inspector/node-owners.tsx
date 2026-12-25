"use client";

import { getEffectiveOwners } from "kzkt/design/owners";
import { Group, Plus, UsersRound } from "lucide-react";

import { PanelCardBody, PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/shared/utils/cn";

import { useDesign, useDesignStore } from "../design-provider";
import { OwnerChips, OwnersSource } from "./owners-field";

import type { InheritedOwners } from "./owners-field";
import type { NodeInstance } from "kzkt/design/design";

interface NodeOwnersProps {
  node: NodeInstance;
}

interface OwnersTextProps {
  owners: readonly string[];
  isInherited: boolean;
}

/** The first owner, and how many more: "checkout +2". */
const toOwnersText = (owners: readonly string[]): string =>
  owners.length > 1 ? `${owners[0] ?? ""} +${String(owners.length - 1)}` : (owners[0] ?? "");

/**
 * A node's owners, at the right end of the line under its name. A press opens the chips under it.
 * The line cuts this text first when it is crowded, so the component's name stays whole.
 */
export function NodeOwners({ node }: NodeOwnersProps) {
  const store = useDesignStore();
  const groups = useDesign((state) => state.design.groups);
  const own = node.owners ?? [];
  const effective = getEffectiveOwners(node.id, own, groups ?? []);
  const inherited: InheritedOwners | undefined =
    effective.inheritedFrom === undefined
      ? undefined
      : {
          owners: effective.owners,
          group: { id: effective.inheritedFrom.id, label: effective.inheritedFrom.label },
        };
  const shownInherited = own.length === 0 ? inherited : undefined;
  const shownOwners = shownInherited?.owners ?? own;
  const triggerName =
    shownOwners.length === 0
      ? "Add owner"
      : `Owners: ${shownOwners.join(", ")}${shownInherited ? `, from ${shownInherited.group.label}` : ""}`;

  const writeOwners = (owners: string[], label: string) => {
    const command =
      owners.length === 0
        ? ({ op: "unsetNodeOwners", nodeId: node.id } as const)
        : ({ op: "setNodeOwners", nodeId: node.id, owners } as const);
    store.getState().dispatch(command, label);
  };

  return (
    <Popover>
      <PopoverTrigger
        aria-label={triggerName}
        className="inline-flex max-w-full min-w-0 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground focus-ring"
      >
        <OwnersText owners={shownOwners} isInherited={shownInherited !== undefined} />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Owners"
        className="w-80 gap-0 overflow-hidden p-0 ring-border"
      >
        <PanelCardHeader icon={<UsersRound aria-hidden />}>
          <PanelCardTitle className="flex-1">Owners</PanelCardTitle>
          {shownInherited && <OwnersSource inherited={shownInherited} />}
        </PanelCardHeader>
        <PanelCardBody>
          <OwnerChips
            owners={own}
            {...(inherited === undefined ? {} : { inherited })}
            isAddingAtFirst={shownOwners.length === 0}
            onChange={writeOwners}
          />
        </PanelCardBody>
      </PopoverContent>
    </Popover>
  );
}

/** The owners in short, or a quiet offer to add one. An inherited owner wears the group's icon. */
function OwnersText({ owners, isInherited }: OwnersTextProps) {
  if (owners.length === 0) {
    return (
      <>
        <Plus aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">Add owner</span>
      </>
    );
  }

  const Icon = isInherited ? Group : UsersRound;
  const text = toOwnersText(owners);
  return (
    <>
      <Icon aria-hidden className={cn("size-3.5 shrink-0", isInherited && "text-canvas-edge")} />
      <span
        className={cn(
          "truncate",
          isInherited && "underline decoration-dashed decoration-1 underline-offset-4",
        )}
      >
        {text}
      </span>
    </>
  );
}
