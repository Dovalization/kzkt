"use client";

import { useEffect, useRef, useState } from "react";

import { Group, Pencil, Plus, X } from "lucide-react";

import { buildGroupSelection } from "@/board/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { useInteractionStore } from "../interaction-provider";
import { SettingGroup } from "./setting-line";

import type { KeyboardEvent } from "react";

interface OwnersGroup {
  id: string;
  label: string;
}

interface OwnersFieldProps {
  owners: readonly string[];
  /** The owners that apply while there are none here, and the group that names them. */
  inherited?: { owners: readonly string[]; group: OwnersGroup };
  /** The next list, and the label of its undo entry. */
  onChange: (owners: string[], label: string) => void;
}

interface InheritedOwnerProps {
  owner: string;
  group: OwnersGroup;
}

interface GroupLinkProps {
  group: OwnersGroup;
}

interface OwnerDraftProps {
  onAdd: (owner: string) => void;
  /** `isCancelled` is true for Escape, which gives the focus back to the button that opened it. */
  onClose: (isCancelled: boolean) => void;
}

const PILL_CLASS_NAME = "rounded-full bg-muted/60 text-muted-foreground hover:text-foreground";

/**
 * A node's or a group's owners, as chips. A chip of its own has a ✕. An inherited one is dashed,
 * and its hover and focus panel names the group, as a link. The field to type a name shows only
 * while one is typed.
 */
export function OwnersField({ owners, inherited, onChange }: OwnersFieldProps) {
  const [isAdding, setAdding] = useState(false);
  const pillRef = useRef<HTMLButtonElement>(null);
  const isReturningFocusRef = useRef(false);
  const shownInherited = owners.length === 0 ? inherited : undefined;

  useEffect(() => {
    if (isAdding || !isReturningFocusRef.current) return;

    isReturningFocusRef.current = false;
    pillRef.current?.focus();
  }, [isAdding]);

  const addOwner = (owner: string) => {
    if (owners.includes(owner)) return;
    onChange([...owners, owner], `added ${owner} as owner`);
  };

  const removeOwner = (owner: string) => {
    const remaining = owners.filter((each) => each !== owner);
    onChange(remaining, `removed ${owner} as owner`);
  };

  const openDraft = () => {
    setAdding(true);
  };

  const handleDraftClose = (isCancelled: boolean) => {
    isReturningFocusRef.current = isCancelled;
    setAdding(false);
  };

  const fromGroup = shownInherited && (
    <span className="text-xs text-muted-foreground">
      from <GroupLink group={shownInherited.group} />
    </span>
  );
  const pill = shownInherited ? (
    <Button
      ref={pillRef}
      variant="ghost"
      size="xs"
      className={PILL_CLASS_NAME}
      aria-label="Replace the inherited owners"
      onClick={openDraft}
    >
      <Pencil aria-hidden data-icon="inline-start" />
      Replace
    </Button>
  ) : (
    <Button
      ref={pillRef}
      variant="ghost"
      size="xs"
      className={PILL_CLASS_NAME}
      aria-label="Add an owner"
      onClick={openDraft}
    >
      <Plus aria-hidden data-icon="inline-start" />
      Add
    </Button>
  );

  return (
    <SettingGroup heading="Owners" action={fromGroup}>
      <div className="flex flex-wrap items-center gap-2">
        {owners.length === 0 && shownInherited === undefined && (
          <span className="text-sm text-muted-foreground">None</span>
        )}
        {shownInherited?.owners.map((owner) => (
          <InheritedOwner key={owner} owner={owner} group={shownInherited.group} />
        ))}
        {owners.map((owner) => (
          <Button
            key={owner}
            size="xs"
            variant="outline"
            className="rounded-full font-normal [&_svg]:text-muted-foreground"
            aria-label={`Remove ${owner} as owner`}
            onClick={() => {
              removeOwner(owner);
            }}
          >
            {owner}
            <X aria-hidden data-icon="inline-end" />
          </Button>
        ))}
        {isAdding ? <OwnerDraft onAdd={addOwner} onClose={handleDraftClose} /> : pill}
      </div>
    </SettingGroup>
  );
}

/** A dashed chip with no ✕: the owner belongs to the group, and is changed there. */
function InheritedOwner({ owner, group }: InheritedOwnerProps) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={`${owner}, inherited from ${group.label}`}
              className="inline-flex h-6 cursor-default items-center rounded-full border border-dashed border-border px-2.5 text-xs focus-ring"
            />
          }
        >
          {owner}
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <span>
            Inherited from <GroupLink group={group} />
          </span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Selects the group, so the inspector shows it. */
function GroupLink({ group }: GroupLinkProps) {
  const interaction = useInteractionStore();
  const select = () => {
    interaction.getState().setSelection(buildGroupSelection(group.id));
  };

  return (
    <button
      type="button"
      onClick={select}
      className="inline rounded-sm text-left font-medium text-foreground underline decoration-canvas-node-selected/50 decoration-dotted decoration-1 underline-offset-3 outline-none hover:decoration-canvas-node-selected hover:decoration-solid focus-visible:decoration-canvas-node-selected focus-visible:decoration-solid focus-ring"
    >
      <Group aria-hidden className="mr-1 inline size-[0.95em] align-[-0.12em] text-canvas-edge" />
      {group.label}
    </button>
  );
}

/**
 * The field for one more owner. Enter adds the name and keeps the field open for the next. Escape
 * closes it. Leaving it adds what was typed, so a name is not lost.
 */
function OwnerDraft({ onAdd, onClose }: OwnerDraftProps) {
  const [draft, setDraft] = useState("");
  const isCancelledRef = useRef(false);

  const commit = () => {
    const owner = draft.trim();
    if (owner === "") return;

    onAdd(owner);
    setDraft("");
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
      return;
    }
    if (event.key !== "Escape") return;

    event.preventDefault();
    event.stopPropagation();
    isCancelledRef.current = true;
    onClose(true);
  };

  const handleBlur = () => {
    if (isCancelledRef.current) return;

    commit();
    onClose(false);
  };

  return (
    <Input
      autoFocus
      aria-label="New owner"
      value={draft}
      className="h-6 w-36 rounded-full px-2.5 text-xs"
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
    />
  );
}
