"use client";

import { useEffect, useRef, useState } from "react";

import { CATEGORY_LABELS } from "kzkt/registry/component";
import { formatCostUnits, formatRps, splitLatency } from "kzkt/simulation/figure-format";

import { SOFT_FIGURE_ICON, TYPE_ICON } from "@/components/ui/icons";
import {
  PanelCardBody,
  PanelCardFooter,
  PanelCardHeader,
  PanelCardSection,
  PanelCardTitle,
} from "@/components/ui/panel";
import { Separator } from "@/components/ui/separator";
import { typeIconName } from "@/shared/lib/component-icons";
import { splitFirstSentence } from "@/shared/lib/sentences";
import { cn } from "@/shared/utils/cn";

import { ConfidenceMark, toTermSoftTier } from "./confidence-mark";
import { SettingGroup, toMarkedLabel } from "./setting-line";

import type { ComponentDefinition } from "kzkt/registry/component";
import type { ReactNode } from "react";

/**
 * In the palette an overlay covers the inspector, so nothing in the panel can be hovered or pressed:
 * the whole summary shows, and a line says what the marks mean. Beside a node's header the summary
 * shows its first paragraph, and "More" opens the rest in place.
 */
export type ComponentPanelPlace = "palette" | "header";

interface ComponentPanelProps {
  component: ComponentDefinition;
  place: ComponentPanelPlace;
}

interface DefaultsProps {
  component: ComponentDefinition;
  place: ComponentPanelPlace;
}

interface SectionProps {
  heading: string;
  subtitle?: string | undefined;
  isPanel: boolean;
  children: ReactNode;
}

interface DefaultCell {
  label: string;
  figure: string;
  unit: string;
  /** The field of the registry whose tier marks the label. */
  field?: string;
}

/**
 * What a component IS, before there is a node to ask about: the palette points at it, and the line
 * under a node's name opens it. Every figure is what the registry declares.
 */
export function ComponentPanel({ component, place }: ComponentPanelProps) {
  const [isSummaryOpen, setSummaryOpen] = useState(place === "palette");
  const restRef = useRef<HTMLParagraphElement>(null);
  const isOpenedByPressRef = useRef(false);
  const Icon = TYPE_ICON[typeIconName(component)];
  const { first, rest } = splitFirstSentence(component.summary);
  const hasMore = rest !== "" && !isSummaryOpen;
  const caveats = component.caveats ?? [];
  const productList = component.products?.join(", ");
  const isPanel = place === "header";
  const caveatList = (
    <ul className="flex list-disc flex-col gap-1.5 pl-4 text-sm leading-snug text-muted-foreground marker:text-muted-foreground-subtle">
      {caveats.map((caveat) => (
        <li key={caveat}>{caveat}</li>
      ))}
    </ul>
  );

  const openSummary = (): void => {
    isOpenedByPressRef.current = true;
    setSummaryOpen(true);
  };

  // "More" goes when it is pressed, and a focus with nowhere to go would close the panel around it.
  useEffect(() => {
    if (isSummaryOpen && isOpenedByPressRef.current) restRef.current?.focus();
  }, [isSummaryOpen]);

  return (
    <div className="flex flex-col">
      {place === "header" ? (
        <PanelCardHeader icon={<Icon aria-hidden />}>
          <PanelCardTitle className="flex-1">
            <h2 className="truncate">{component.title}</h2>
          </PanelCardTitle>
          <span className="shrink-0 text-sm text-muted-foreground">
            {CATEGORY_LABELS[component.category]}
          </span>
        </PanelCardHeader>
      ) : (
        <header className="flex items-center gap-2 px-4 pt-4">
          <Icon aria-hidden className="size-5 shrink-0 text-primary" />
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{component.title}</h2>
          <span className="shrink-0 text-sm text-muted-foreground">
            {CATEGORY_LABELS[component.category]}
          </span>
        </header>
      )}

      <div className={cn("flex flex-col gap-2 text-sm leading-relaxed", isPanel ? "p-3" : "p-4")}>
        <p>
          {first}
          {hasMore && (
            <>
              {" "}
              <button
                type="button"
                aria-expanded={false}
                className="text-foreground underline decoration-dotted underline-offset-4 focus-ring"
                onClick={openSummary}
              >
                More
              </button>
            </>
          )}
        </p>
        {isSummaryOpen && rest !== "" && (
          <p ref={restRef} tabIndex={-1} className="text-muted-foreground outline-none">
            {rest}
          </p>
        )}
      </div>

      <Separator />
      <Defaults component={component} place={place} />

      {caveats.length > 0 && (
        <>
          <Separator />
          <Section heading="Caveats" isPanel={isPanel}>
            {caveatList}
          </Section>
        </>
      )}

      {productList !== undefined &&
        (isPanel ? (
          <PanelCardFooter>For example {productList}.</PanelCardFooter>
        ) : (
          <>
            <Separator />
            <p className="p-4 text-xs text-muted-foreground-subtle">For example {productList}.</p>
          </>
        ))}
    </div>
  );
}

/** The registry's figures for one replica, on one row, each marked where it rests on judgement. */
function Defaults({ component, place }: DefaultsProps) {
  const cells = toDefaultCells(component);
  if (cells.length === 0) return null;

  const hasSoftFigure = cells.some(
    (cell) => cell.field !== undefined && toTermSoftTier(component, cell.field) !== undefined,
  );

  const isPanel = place === "header";
  const subtitle = component.fixedReplicas === true ? undefined : "per replica";

  return (
    <Section heading="Defaults" subtitle={subtitle} isPanel={isPanel}>
      <dl className="grid grid-cols-4 gap-x-3">
        {cells.map((cell) => {
          const tier = cell.field === undefined ? undefined : toTermSoftTier(component, cell.field);
          const mark = tier && <ConfidenceMark {...tier} />;
          const label = toMarkedLabel(cell.label, mark);
          return (
            <div key={cell.label} className="flex min-w-0 flex-col gap-1">
              <dt className="flex h-5 items-center text-xs text-muted-foreground [&_svg]:size-3">
                {label}
              </dt>
              <dd className="flex items-baseline gap-1">
                <span className="font-mono text-base">{cell.figure}</span>
                <span className="text-xs text-muted-foreground">{cell.unit}</span>
              </dd>
            </div>
          );
        })}
      </dl>
      {place === "palette" && hasSoftFigure && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground-subtle">
          <SOFT_FIGURE_ICON aria-hidden className="size-3" />
          marks a rule of thumb or an estimate, not a measurement.
        </p>
      )}
    </Section>
  );
}

/**
 * A section of the summary. Beside the inspector it is a section of a panel; in the palette it stands
 * in the inspector itself, as the inspector's own sections do.
 */
function Section({ heading, subtitle, isPanel, children }: SectionProps) {
  if (!isPanel) {
    return (
      <SettingGroup heading={heading} subtitle={subtitle}>
        {children}
      </SettingGroup>
    );
  }

  const panelHeading = (
    <>
      {heading}
      {subtitle !== undefined && (
        <span className="ml-1.5 font-normal text-muted-foreground">{subtitle}</span>
      )}
    </>
  );
  return (
    <PanelCardBody>
      <PanelCardSection heading={panelHeading}>{children}</PanelCardSection>
    </PanelCardBody>
  );
}

const toDefaultCells = (component: ComponentDefinition): DefaultCell[] => {
  const { replicaCapacityRps, serviceTimeMs, costUnits } = component.baseline;
  const p50 = serviceTimeMs && splitLatency(serviceTimeMs.p50);
  const p99 = serviceTimeMs && splitLatency(serviceTimeMs.p99);
  const [costFigure, costUnit] =
    costUnits === undefined ? [] : formatCostUnits(costUnits).split(" ");
  const cells: (DefaultCell | undefined)[] = [
    replicaCapacityRps === undefined
      ? undefined
      : {
          label: "Capacity",
          figure: formatRps(replicaCapacityRps),
          unit: "rps",
          field: "replicaCapacityRps",
        },
    p50 && { label: "p50", ...p50, field: "serviceTimeMs" },
    p99 && { label: "p99", ...p99 },
    costFigure === undefined
      ? undefined
      : { label: "Cost", figure: costFigure, unit: costUnit ?? "", field: "costUnits" },
  ];
  return cells.filter((cell) => cell !== undefined);
};
