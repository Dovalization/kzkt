"use client";

import { useState } from "react";

import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionHeading } from "@/components/ui/section-heading";

import type { KeyboardEvent } from "react";

interface OwnersFieldProps {
  owners: readonly string[];
  /** What the panel says when there are none. */
  emptyText: string;
  /** The owners that apply while there are none here, and the group that names them. */
  inherited?: { owners: readonly string[]; groupLabel: string };
  /** The next list, and the label of its undo entry. */
  onChange: (owners: string[], label: string) => void;
}

const INHERITED_OWNERS_TEXT = "Inherited. Type an owner here to replace it.";

export function OwnersField({ owners, emptyText, inherited, onChange }: OwnersFieldProps) {
  const [ownerDraft, setOwnerDraft] = useState("");

  const addOwner = () => {
    const owner = ownerDraft.trim();
    if (!owner || owners.includes(owner)) return;
    onChange([...owners, owner], `added ${owner} as owner`);
    setOwnerDraft("");
  };

  const removeOwner = (owner: string) => {
    const remaining = owners.filter((each) => each !== owner);
    onChange(remaining, `removed ${owner} as owner`);
  };

  const onOwnerDraftKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    addOwner();
  };

  return (
    <section className="flex flex-col gap-2 p-4">
      <SectionHeading>Owners</SectionHeading>
      {owners.length === 0 && inherited !== undefined && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {inherited.owners.map((owner) => (
              <span
                key={owner}
                className="rounded-full border border-dashed border-border px-2 py-0.5 text-xs"
              >
                {owner}
              </span>
            ))}
            <span className="text-xs text-muted-foreground">from {inherited.groupLabel}</span>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">{INHERITED_OWNERS_TEXT}</p>
        </>
      )}
      {owners.length === 0 && inherited === undefined && (
        <p className="text-sm leading-relaxed text-muted-foreground">{emptyText}</p>
      )}
      {owners.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {owners.map((owner) => (
            <Button
              key={owner}
              size="xs"
              variant="outline"
              className="rounded-full"
              aria-label={`Remove ${owner} as owner`}
              onClick={() => {
                removeOwner(owner);
              }}
            >
              {owner}
              <X aria-hidden data-icon="inline-end" />
            </Button>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Input
          aria-label="Add an owner"
          placeholder="Add an owner"
          value={ownerDraft}
          onChange={(event) => {
            setOwnerDraft(event.target.value);
          }}
          onKeyDown={onOwnerDraftKeyDown}
        />
        <Button variant="outline" onClick={addOwner} className="shrink-0" aria-label="Add owner">
          Add
        </Button>
      </div>
    </section>
  );
}
