"use client";

import { useState } from "react";

import { SUGGESTED_GROUP_TAGS } from "kzkt/design/design";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";

import { useDesign, useDesignStore } from "../design-provider";
import { nodeLabel } from "../node-label";
import { components } from "../registry";
import { FieldSelect } from "./field-select";
import { OwnersField } from "./owners-field";

import type { Group } from "kzkt/design/design";
import type { KeyboardEvent } from "react";

interface GroupPanelProps {
  group: Group;
}

const SUGGESTED_TAG_SET: readonly string[] = SUGGESTED_GROUP_TAGS;

const GROUP_OWNERS_EMPTY_TEXT =
  "No owners. A node in this group with none of its own takes the owners of the nearest group that names some.";

/**
 * A group's own panel: rename, tag, and its member nodes — add or remove.
 *
 * Scoped to NODE children only, even though `Group.childIds` can also name
 * another group and `setGroup` accepts it. Nothing else in this phase
 * authors a nested group either — Phase 6 defers nesting's
 * semantics to the matcher, not just to this panel — so a picker for it here
 * would be UI for an authoring path that exists nowhere else yet. A nested
 * group already present in `childIds` (hand-authored, or a corpus fixture)
 * still shows, read-only apart from removing it outright.
 *
 * Deletion has no button here, the same as a node's and an edge's panels —
 * Backspace/Delete on the selection is the one way to remove any of the
 * three, and `keyboard-controls.ts`'s `planRemoveSelection` already reads "dissolve
 * a group" as the group case of that one gesture.
 */
export function GroupPanel({ group }: GroupPanelProps) {
  const store = useDesignStore();
  const nodes = useDesign((state) => state.design.nodes);
  const [tagDraft, setTagDraft] = useState("");
  const [childDraft, setChildDraft] = useState("");

  const commit = (next: Group, label: string, coalesceKey?: string) => {
    store
      .getState()
      .dispatch(
        { op: "setGroup", group: next },
        label,
        coalesceKey === undefined ? {} : { coalesceKey },
      );
  };

  const toggleTag = (tag: string) => {
    const isTagged = group.tags.includes(tag);
    const tags = isTagged ? group.tags.filter((each) => each !== tag) : [...group.tags, tag];
    commit({ ...group, tags }, isTagged ? `removed ${tag} tag` : `added ${tag} tag`);
  };

  const addCustomTag = () => {
    const tag = tagDraft.trim();
    if (!tag || group.tags.includes(tag)) return;
    commit({ ...group, tags: [...group.tags, tag] }, `added ${tag} tag`);
    setTagDraft("");
  };

  const onTagDraftKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    addCustomTag();
  };

  const writeOwners = (owners: string[], label: string) => {
    const { owners: _previous, ...withoutOwners } = group;
    commit(owners.length === 0 ? withoutOwners : { ...withoutOwners, owners }, label);
  };

  const removeChild = (childId: string) => {
    commit(
      { ...group, childIds: group.childIds.filter((each) => each !== childId) },
      "removed a node from the group",
    );
  };

  const memberNodeIds = group.childIds.filter((childId) =>
    nodes.some((node) => node.id === childId),
  );
  const nestedGroupIds = group.childIds.filter((childId) => !memberNodeIds.includes(childId));
  const customTags = group.tags.filter((tag) => !SUGGESTED_TAG_SET.includes(tag));

  const candidates = nodes.filter((node) => !group.childIds.includes(node.id));
  const chosenChild = candidates.some((node) => node.id === childDraft)
    ? childDraft
    : (candidates[0]?.id ?? "");

  const addChild = () => {
    if (!chosenChild) return;
    commit({ ...group, childIds: [...group.childIds, chosenChild] }, "added a node to the group");
  };

  return (
    <div className="flex flex-col">
      {/* Title over subtitle, as `node-panel` and `edge-panel` render the same
          slot. The title is a field here because renaming a group is inline,
          and `aria-label` carries the name so the caption below is free to be
          what the other two put there. */}
      <header className="flex flex-col gap-1 p-4">
        <Input
          aria-label="Group label"
          className="text-base"
          value={group.label}
          onChange={(event) => {
            commit(
              { ...group, label: event.target.value },
              "renamed group",
              `group-label:${group.id}`,
            );
          }}
        />
        <p className="text-sm text-muted-foreground">Group</p>
      </header>

      <Separator />
      <section className="flex flex-col gap-2 p-4">
        <h3 className="text-sm tracking-wide text-muted-foreground uppercase">Tags</h3>
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_GROUP_TAGS.map((tag) => (
            <Button
              key={tag}
              size="xs"
              variant={group.tags.includes(tag) ? "default" : "outline"}
              className="rounded-full"
              aria-pressed={group.tags.includes(tag)}
              onClick={() => {
                toggleTag(tag);
              }}
            >
              {tag}
            </Button>
          ))}
          {customTags.map((tag) => (
            <Button
              key={tag}
              size="xs"
              variant="secondary"
              className="rounded-full"
              aria-label={`Remove ${tag} tag`}
              onClick={() => {
                toggleTag(tag);
              }}
            >
              {tag}
              <X aria-hidden data-icon="inline-end" />
            </Button>
          ))}
        </div>
        <div className="flex gap-2">
          <Input
            aria-label="Add a tag"
            placeholder="Add a tag"
            value={tagDraft}
            onChange={(event) => {
              setTagDraft(event.target.value);
            }}
            onKeyDown={onTagDraftKeyDown}
          />
          <Button variant="outline" onClick={addCustomTag} className="shrink-0">
            Add
          </Button>
        </div>
      </section>

      <Separator />
      <OwnersField
        owners={group.owners ?? []}
        emptyText={GROUP_OWNERS_EMPTY_TEXT}
        onChange={writeOwners}
      />

      <Separator />
      <section className="flex flex-col gap-2 p-4">
        <h3 className="text-sm tracking-wide text-muted-foreground uppercase">Children</h3>
        {memberNodeIds.length === 0 && nestedGroupIds.length === 0 && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            Nothing in this group yet.
          </p>
        )}
        {memberNodeIds.map((nodeId) => {
          const label = nodeLabel(nodeId, { nodes }, components);
          return (
            <div key={nodeId} className="flex items-center justify-between gap-2">
              <span className="text-sm">{label}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${label}`}
                onClick={() => {
                  removeChild(nodeId);
                }}
              >
                <X aria-hidden />
              </Button>
            </div>
          );
        })}
        {nestedGroupIds.map((groupId) => (
          <div key={groupId} className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">Nested group · {groupId}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Remove nested group"
              onClick={() => {
                removeChild(groupId);
              }}
            >
              <X aria-hidden />
            </Button>
          </div>
        ))}

        {candidates.length === 0 ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            Every node is already in this group.
          </p>
        ) : (
          <div className="flex gap-2 pt-1">
            <FieldSelect
              ariaLabel="Add a node"
              value={chosenChild}
              options={candidates.map((node) => ({
                value: node.id,
                label: nodeLabel(node.id, { nodes }, components),
              }))}
              onValueChange={setChildDraft}
            />
            <Button variant="outline" onClick={addChild} className="shrink-0">
              Add
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
