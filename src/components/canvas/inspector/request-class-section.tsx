"use client";

import { useId, useState } from "react";

import { Link, LinkOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatRps } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useDesignStore } from "../design-provider";
import { RequestClassCell, toFieldAbout } from "./edge-fields";
import {
  OWN_TOOLTIP_ATTRIBUTE,
  SettingGroup,
  SettingLine,
  useLineDescription,
} from "./setting-line";

import type { LinkKey, RequestClassFields } from "./edge-fields";
import type { Edge } from "kzkt/design/design";
import type { EdgeState } from "kzkt/simulation/output";
import type { RequestClass } from "kzkt/simulation/workload";
import type { ReactNode } from "react";

type RequestClassField = RequestClassFields[number];

export interface RequestClassLink {
  /** Whether this class uses the shared value of the field. */
  isLinked: (key: LinkKey, requestClassId: string) => boolean;
  /** False where the value that shows cannot be kept as the class's own, as no timeout. */
  canUnlink: (key: LinkKey, requestClassId: string) => boolean;
  onLinkChange: (key: LinkKey, requestClassId: string, isLinked: boolean) => void;
  /** The shared value in words, as "800 ms". */
  describeShared: (key: LinkKey) => string;
}

export interface RequestClassSectionProps {
  edge: Edge;
  state: EdgeState | undefined;
  fields: RequestClassFields;
  requestClasses: readonly RequestClass[];
  /** The classes that reach this edge's source. Another class has no traffic here. */
  arrivingIds: ReadonlySet<string>;
  sourceName: string;
  isCarried: (requestClassId: string) => boolean;
  onCarriedChange: (requestClassId: string, isCarried: boolean) => void;
  /** What unticking a class does, read with each box. */
  carriesHelp: string;
  link: RequestClassLink;
}

interface ClassRowProps {
  requestClass: RequestClass;
  meta: string;
  isSelected: boolean;
  isCarried: boolean;
  hasOwnValues: boolean;
  onSelect: () => void;
  onCarriedChange: (requestClassId: string, isCarried: boolean) => void;
}

interface ClassLinesProps {
  edge: Edge;
  fields: RequestClassFields;
  requestClass: RequestClass;
  isOnlyClass: boolean;
  /** Absent with one class, where there is nothing to share. */
  link?: RequestClassLink | undefined;
  otherClasses: readonly RequestClass[];
}

interface LinkButtonProps {
  /** The field or fields the link is for, as "Fan-out". */
  fieldName: string;
  label: string;
  requestClass: RequestClass;
  isLinked: boolean;
  isDisabled: boolean;
  sharedWith: readonly string[];
  sharedText: string;
  onToggle: () => void;
  className?: string;
}

const NAME_LIST = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

const LINK_SLOT = "flex w-7 shrink-0 justify-center";

/**
 * One row per request class, which is also the picker, and the selected class's settings below
 * it. A tick says whether the edge carries the class; a click on the row selects it.
 */
export function RequestClassSection({
  edge,
  state,
  fields,
  requestClasses,
  arrivingIds,
  sourceName,
  isCarried,
  onCarriedChange,
  carriesHelp,
  link,
}: RequestClassSectionProps) {
  const firstCarried = requestClasses.find(
    (requestClass) => arrivingIds.has(requestClass.id) && isCarried(requestClass.id),
  );
  const [selectedId, setSelectedId] = useState(firstCarried?.id ?? requestClasses[0]?.id);
  const selected =
    requestClasses.find((requestClass) => requestClass.id === selectedId) ?? requestClasses[0];
  const hasOwnValues = (requestClassId: string): boolean =>
    fields.some((field) => !link.isLinked(field.sourceKey, requestClassId));

  const selectedSentence =
    selected && describeNoFields(selected, arrivingIds, isCarried, sourceName);
  const otherClasses = requestClasses.filter((requestClass) => requestClass !== selected);

  return (
    <>
      <SettingGroup heading="Request classes">
        <SettingLine
          label="Request classes"
          isWide
          about={[{ name: "Carries", help: carriesHelp }]}
        >
          <div
            role="group"
            aria-label="Request classes"
            className="-mx-2 flex min-w-0 flex-1 flex-col gap-0.5"
          >
            {requestClasses.map((requestClass) => {
              const meta = toClassMeta(requestClass, state);
              const isClassCarried = isCarried(requestClass.id);
              const hasClassOwnValues = hasOwnValues(requestClass.id);
              return (
                <ClassRow
                  key={requestClass.id}
                  requestClass={requestClass}
                  meta={meta}
                  isSelected={requestClass === selected}
                  isCarried={isClassCarried}
                  hasOwnValues={hasClassOwnValues}
                  onSelect={() => {
                    setSelectedId(requestClass.id);
                  }}
                  onCarriedChange={onCarriedChange}
                />
              );
            })}
          </div>
        </SettingLine>
      </SettingGroup>
      {selected && (
        <>
          <Separator />
          <SettingGroup heading={selected.label} isRegion>
            {selectedSentence === undefined ? (
              <ClassLines
                edge={edge}
                fields={fields}
                requestClass={selected}
                isOnlyClass={false}
                link={link}
                otherClasses={otherClasses}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{selectedSentence}</p>
            )}
          </SettingGroup>
        </>
      )}
    </>
  );
}

function ClassRow({
  requestClass,
  meta,
  isSelected,
  isCarried,
  hasOwnValues,
  onSelect,
  onCarriedChange,
}: ClassRowProps) {
  const carriesHelpId = useLineDescription();
  const ownNote = hasOwnValues ? ", has values of its own" : "";
  const name = `${requestClass.label}${ownNote}, ${meta}`;

  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-md px-2 py-1",
        isSelected ? "bg-accent" : "hover:bg-accent/50",
      )}
    >
      <Checkbox
        aria-label={`Carries ${requestClass.label}`}
        aria-describedby={carriesHelpId}
        checked={isCarried}
        onCheckedChange={(checked) => {
          onCarriedChange(requestClass.id, checked);
        }}
      />
      <button
        type="button"
        aria-label={name}
        aria-pressed={isSelected}
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 truncate text-foreground">{requestClass.label}</span>
        {hasOwnValues && (
          <LinkOff aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">{meta}</span>
      </button>
    </div>
  );
}

/** The settings of one class, one line each, with a link before each field when classes share. */
export function ClassLines({
  edge,
  fields,
  requestClass,
  isOnlyClass,
  link,
  otherClasses,
}: ClassLinesProps) {
  const store = useDesignStore();
  const lineId = useId();

  const renderLine = (field: RequestClassField, linkSlot: ReactNode) => {
    const fieldId = `${lineId}-${field.sourceKey}-${field.label}`;
    const scopeNote = isOnlyClass ? field.oneClassNote : field.everyClassNote;
    const about = toFieldAbout(store, edge, field, requestClass, scopeNote);
    return (
      <SettingLine key={field.label} label={field.label} htmlFor={fieldId} about={[about]}>
        {linkSlot}
        <RequestClassCell edge={edge} field={field} requestClass={requestClass} id={fieldId} />
      </SettingLine>
    );
  };

  if (!link) return fields.map((field) => renderLine(field, undefined));

  const buildLinkButton = (
    field: RequestClassField,
    fieldName: string,
    label: string,
    className?: string,
  ) => {
    const key = field.sourceKey;
    const isLinked = link.isLinked(key, requestClass.id);
    const sharedWith = otherClasses
      .filter((other) => link.isLinked(key, other.id))
      .map((other) => other.label);
    const sharedText = link.describeShared(key);
    return (
      <LinkButton
        fieldName={fieldName}
        label={label}
        requestClass={requestClass}
        isLinked={isLinked}
        isDisabled={isLinked && !link.canUnlink(key, requestClass.id)}
        sharedWith={sharedWith}
        sharedText={sharedText}
        onToggle={() => {
          link.onLinkChange(key, requestClass.id, !isLinked);
        }}
        {...(className === undefined ? {} : { className })}
      />
    );
  };

  const retryFields = fields.filter((field) => field.sourceKey === "retry");
  const [firstRetry] = retryFields;

  return (
    <TooltipProvider>
      {fields.map((field) => {
        if (field.sourceKey !== "retry") {
          const button = buildLinkButton(field, field.label, field.label.toLowerCase());
          return renderLine(field, <span className={LINK_SLOT}>{button}</span>);
        }
        if (field !== firstRetry) return undefined;

        // Attempts and the budget are one retry policy in the file, so they link together.
        return (
          <div key="retry" className="relative flex flex-col gap-2">
            {retryFields.map((retryField, index) =>
              renderLine(
                retryField,
                <span aria-hidden className="flex w-7 shrink-0 flex-col items-center self-stretch">
                  <span
                    className={cn(
                      "h-[calc(50%-0.25rem)] w-2 translate-x-1 border-l border-current text-muted-foreground",
                      index === 0
                        ? "mt-auto mb-1 rounded-tl-sm border-t"
                        : "mt-1 mb-auto rounded-bl-sm border-b",
                    )}
                  />
                </span>,
              ),
            )}
            {buildLinkButton(
              field,
              "Attempts and retry budget",
              "retry",
              "absolute top-1/2 left-[calc(9.25rem+0.75rem)] -translate-y-1/2",
            )}
          </div>
        );
      })}
    </TooltipProvider>
  );
}

function LinkButton({
  fieldName,
  label,
  requestClass,
  isLinked,
  isDisabled,
  sharedWith,
  sharedText,
  onToggle,
  className,
}: LinkButtonProps) {
  const action = isDisabled
    ? `Set a ${label} to give ${requestClass.label} its own.`
    : `Click to give ${requestClass.label} its own value.`;
  const text = isLinked
    ? `${describeSharing(sharedWith)} ${action}`
    : `Only for ${requestClass.label}. Click to use the shared ${sharedText}.`;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label={`${fieldName}. ${text}`}
            {...{ [OWN_TOOLTIP_ATTRIBUTE]: "" }}
            variant="ghost"
            size="icon-sm"
            disabled={isDisabled}
            onClick={onToggle}
            className={cn(isLinked ? "text-primary" : "text-muted-foreground", className)}
          />
        }
      >
        {isLinked ? (
          <Link aria-hidden className="size-4" />
        ) : (
          <LinkOff aria-hidden className="size-4" />
        )}
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

const describeSharing = (sharedWith: readonly string[]): string =>
  sharedWith.length > 0
    ? `Shared with ${NAME_LIST.format(sharedWith)}.`
    : "No other class uses this value.";

/** "read · 1.8k rps": the class's kind, and what this edge carries of it. */
const toClassMeta = (requestClass: RequestClass, state: EdgeState | undefined): string => {
  const baseRps = state?.byRequestClass?.[requestClass.id]?.baseRps;
  const kind = requestClass.kind ?? "read";
  return baseRps === undefined ? kind : `${kind} · ${formatRps(baseRps)} rps`;
};

const describeNoFields = (
  requestClass: RequestClass,
  arrivingIds: ReadonlySet<string>,
  isCarried: (requestClassId: string) => boolean,
  sourceName: string,
): string | undefined => {
  if (!arrivingIds.has(requestClass.id)) {
    return `${requestClass.label} does not reach ${sourceName}, so this edge has none of it.`;
  }
  if (!isCarried(requestClass.id)) {
    return `This edge does not carry ${requestClass.label}. Tick it to set its figures.`;
  }
  return undefined;
};
