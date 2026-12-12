"use client";

import { useState } from "react";

import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import type { KeyboardEvent } from "react";

interface OwnersFieldProps {
  owners: readonly string[];
  /** What the panel says when there are none. */
  emptyText: string;
  /** The next list, and the label of its undo entry. */
  onChange: (owners: string[], label: string) => void;
}

/** Who owns a node or a group (ADR-048): a list of names, one change per command. */
export function OwnersField({ owners, emptyText, onChange }: OwnersFieldProps) {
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
      <h3 className="text-sm tracking-wide text-muted-foreground uppercase">Owners</h3>
      {owners.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {owners.map((owner) => (
            <Button
              key={owner}
              size="xs"
              variant="secondary"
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
