"use client";

import { toComponentChange } from "kzkt/design/change-component";
import { CATEGORY_LABELS, CATEGORY_ORDER } from "kzkt/registry/component";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectValue,
} from "@/components/ui/select";

import { useDesignStore } from "../design-provider";
import { components } from "../registry";
import { LineSelectTrigger, SettingLine } from "./setting-line";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

interface ComponentFieldProps {
  node: NodeInstance;
  component: ComponentDefinition;
}

const EVERY_COMPONENT = [...components.values()];
const CATEGORIES = CATEGORY_ORDER.filter((category) =>
  EVERY_COMPONENT.some((each) => each.category === category),
);
const NAME_BY_ID = Object.fromEntries(EVERY_COMPONENT.map((each) => [each.id, each.title]));

/**
 * Which component a node is, as the control that changes it. The node stays, and the settings that the
 * new component does not declare go, and one undo puts them back.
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

  const about = [
    {
      name: "Component",
      help: "What this node is. Its figures and its behaviour come from the component.",
      ...(source && { source: { source, offered: ["stated"] as const, onChoose: confirm } }),
    },
  ];

  return (
    <SettingLine label="Component" about={about}>
      <Select items={NAME_BY_ID} value={node.componentId} onValueChange={change}>
        <LineSelectTrigger className="w-full" aria-label="Component">
          <SelectValue />
        </LineSelectTrigger>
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
    </SettingLine>
  );
}
