"use client";

import { toComponentChange } from "kzkt/design/change-component";
import { CATEGORY_LABELS } from "kzkt/registry/component";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { useDesignStore } from "../design-provider";
import { components } from "../registry";
import { FigureSourceMenu } from "./figure-source";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

interface ComponentFieldProps {
  node: NodeInstance;
  component: ComponentDefinition;
}

const EVERY_COMPONENT = [...components.values()];
const CATEGORIES = [...new Set(EVERY_COMPONENT.map((each) => each.category))];
const NAME_BY_ID = Object.fromEntries(EVERY_COMPONENT.map((each) => [each.id, each.title]));

/**
 * Which component a node is, as the control that changes it.
 *
 * The node stays: its identifier, its name, its replicas and its edges. The
 * settings that the new component does not declare go, and one undo puts them
 * back. Phase 57, decisions 20 and 22.
 */
export function ComponentField({ node, component }: ComponentFieldProps) {
  const store = useDesignStore();
  const source = node.provenance?.componentId?.source;
  const nodeLabel = node.label ?? component.title;

  const change = (next: unknown): void => {
    const chosen = components.get(String(next));
    if (!chosen || chosen.id === node.componentId) return;

    store
      .getState()
      .dispatch(toComponentChange(node, chosen), `changed ${nodeLabel} to ${chosen.title}`);
  };

  const confirm = (): void => {
    store
      .getState()
      .dispatch(
        { op: "unsetProvenance", nodeId: node.id, field: "componentId" },
        `confirmed the component of ${nodeLabel}`,
      );
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline gap-2 text-sm text-muted-foreground">
        Component
        {source && (
          <FigureSourceMenu
            figure="Component"
            source={source}
            offered={["stated"]}
            onChoose={confirm}
          />
        )}
      </div>
      <Select items={NAME_BY_ID} value={node.componentId} onValueChange={change}>
        <SelectTrigger className="w-full" aria-label="Component">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {CATEGORIES.map((category) => (
            <SelectGroup key={category}>
              <SelectLabel>{CATEGORY_LABELS[category]}</SelectLabel>
              {EVERY_COMPONENT.filter((each) => each.category === category).map((each) => (
                <SelectItem key={each.id} value={each.id}>
                  {each.title}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
