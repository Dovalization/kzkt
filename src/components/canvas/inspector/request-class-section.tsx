"use client";

import { useId, useState } from "react";

import { formatRps } from "kzkt/simulation/figure-format";
import { ChevronDown, ChevronRight, Link, LinkOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/shared/utils/cn";

import { useDesignStore } from "../design-provider";
import { RequestClassCell, toFieldAbout, toSourceMark } from "./edge-fields";
import { toFigureSource } from "./figure-source";
import {
  OWN_TOOLTIP_ATTRIBUTE,
  SettingGrid,
  SettingGroup,
  SettingLine,
  toMarkedLabel,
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
  isOpen: boolean;
  isCarried: boolean;
  hasOwnValues: boolean;
  carriesHelp: string;
  onToggleOpen: () => void;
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
  /** What a screen reader hears. It starts with the field or the fields that the link is for. */
  name: string;
  text: string;
  isLinked: boolean;
  isDisabled: boolean;
  onToggle: () => void;
  /** Called when the pointer or the focus comes to the link or leaves it. */
  onActiveChange?: ((isActive: boolean) => void) | undefined;
}

interface LinkWords {
  requestClass: RequestClass;
  isLinked: boolean;
  isDisabled: boolean;
  sharedWith: readonly string[];
  /** The shared value in words, as "800 ms". */
  sharedText: string;
}

interface LinkDescription {
  name: string;
  text: string;
}

interface RetryLinkBetweenProps {
  children: ReactNode;
}

const NAME_LIST = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

/**
 * One row per request class, and the settings of the open class in a box under its row. A tick says
 * whether the edge carries the class; a press on a carried class opens its box, one at a time.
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
  const [openId, setOpenId] = useState(firstCarried?.id);
  const hasOwnValues = (requestClassId: string): boolean =>
    fields.some((field) => !link.isLinked(field.sourceKey, requestClassId));

  return (
    <SettingGroup heading="Requests">
      <div role="group" aria-label="Requests" className="-mx-2 flex min-w-0 flex-col gap-0.5">
        {requestClasses.map((requestClass) => {
          const isClassCarried = isCarried(requestClass.id);
          const isOpen = isClassCarried && requestClass.id === openId;
          const toggleOpen = () => {
            setOpenId(isOpen ? undefined : requestClass.id);
          };
          const meta = toClassMeta(requestClass, state);
          const hasClassOwnValues = hasOwnValues(requestClass.id);
          const row = (
            <ClassRow
              key={requestClass.id}
              requestClass={requestClass}
              meta={meta}
              isOpen={isOpen}
              isCarried={isClassCarried}
              hasOwnValues={hasClassOwnValues}
              carriesHelp={carriesHelp}
              onToggleOpen={toggleOpen}
              onCarriedChange={onCarriedChange}
            />
          );
          if (!isOpen) return row;

          const noFieldsSentence = describeNoFields(requestClass, arrivingIds, sourceName);
          const otherClasses = requestClasses.filter((other) => other !== requestClass);
          return (
            <div
              key={requestClass.id}
              role="region"
              aria-label={requestClass.label}
              className="overflow-hidden rounded-lg border border-border"
            >
              {row}
              <div className="p-3">
                {noFieldsSentence === undefined ? (
                  <ClassLines
                    edge={edge}
                    fields={fields}
                    requestClass={requestClass}
                    isOnlyClass={false}
                    link={link}
                    otherClasses={otherClasses}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">{noFieldsSentence}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </SettingGroup>
  );
}

function ClassRow({
  requestClass,
  meta,
  isOpen,
  isCarried,
  hasOwnValues,
  carriesHelp,
  onToggleOpen,
  onCarriedChange,
}: ClassRowProps) {
  const ownNote = hasOwnValues ? ", has values of its own" : "";
  const name = `${requestClass.label}${ownNote}, ${meta}`;
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  const words = (
    <>
      <span className={cn("min-w-0 truncate text-foreground", isCarried && "font-semibold")}>
        {requestClass.label}
      </span>
      {hasOwnValues && <LinkOff aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
      <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">{meta}</span>
    </>
  );

  return (
    <div
      className={cn(
        "px-2 py-1.5",
        isOpen ? "bg-muted" : "rounded-md",
        isCarried && !isOpen && "hover:bg-accent/50",
      )}
    >
      <SettingLine label="Carries" isWide about={[{ name: "Carries", help: carriesHelp }]}>
        <CarriesBox
          requestClass={requestClass}
          isCarried={isCarried}
          onCarriedChange={onCarriedChange}
        />
        {isCarried ? (
          <button
            type="button"
            aria-label={name}
            aria-expanded={isOpen}
            onClick={onToggleOpen}
            className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {words}
            <Chevron aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">{words}</span>
        )}
      </SettingLine>
    </div>
  );
}

/** The tick of a class, described by the help of the line it stands on. */
function CarriesBox({
  requestClass,
  isCarried,
  onCarriedChange,
}: Pick<ClassRowProps, "requestClass" | "isCarried" | "onCarriedChange">) {
  const carriesHelpId = useLineDescription();
  const handleCarriedChange = (checked: boolean) => {
    onCarriedChange(requestClass.id, checked);
  };
  return (
    <Checkbox
      aria-label={`Carries ${requestClass.label}`}
      aria-describedby={carriesHelpId}
      checked={isCarried}
      onCheckedChange={handleCarriedChange}
    />
  );
}

/** The settings of one class on a grid, with each field's link after its label when classes share. */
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
  const [isRetryLinkActive, setRetryLinkActive] = useState(false);

  const renderField = (field: RequestClassField, labelEnd?: ReactNode) => {
    const fieldId = `${lineId}-${field.sourceKey}-${field.label}`;
    const scopeNote = isOnlyClass ? field.oneClassNote : field.everyClassNote;
    const about = toFieldAbout(store, edge, field, requestClass, scopeNote);
    const isHighlighted = field.sourceKey === "retry" && isRetryLinkActive;
    const source = toFigureSource(
      field.isStated(requestClass.id) ? true : undefined,
      edge.provenance?.[field.sourceKey]?.source,
    );
    const label = toMarkedLabel(field.label, toSourceMark(source));
    return (
      <SettingLine
        key={field.label}
        label={label}
        htmlFor={fieldId}
        about={[about]}
        labelPlacement="above"
        columnSpan={1}
        labelEnd={labelEnd}
      >
        <RequestClassCell
          field={field}
          requestClass={requestClass}
          id={fieldId}
          isHighlighted={isHighlighted}
        />
      </SettingLine>
    );
  };

  if (!link) return <SettingGrid>{fields.map((field) => renderField(field))}</SettingGrid>;

  const buildLinkButton = (field: RequestClassField) => {
    const key = field.sourceKey;
    const isLinked = link.isLinked(key, requestClass.id);
    const isDisabled = isLinked && !link.canUnlink(key, requestClass.id);
    const sharedWith = otherClasses
      .filter((other) => link.isLinked(key, other.id))
      .map((other) => other.label);
    const linkWords = {
      requestClass,
      isLinked,
      isDisabled,
      sharedWith,
      sharedText: link.describeShared(key),
    };
    const isRetry = key === "retry";
    const { name, text } = isRetry
      ? describeRetryLink(linkWords)
      : describeFieldLink(field.label, linkWords);
    const handleActiveChange = isRetry ? setRetryLinkActive : undefined;
    return (
      <LinkButton
        name={name}
        text={text}
        isLinked={isLinked}
        isDisabled={isDisabled}
        onToggle={() => {
          link.onLinkChange(key, requestClass.id, !isLinked);
        }}
        onActiveChange={handleActiveChange}
      />
    );
  };

  // Attempts and the budget are one retry policy in the file, so one link between them covers both.
  const firstRetryField = fields.find((field) => field.sourceKey === "retry");
  const labelEnds = new Map<RequestClassField, ReactNode>();
  fields.forEach((field) => {
    if (field.sourceKey !== "retry") labelEnds.set(field, buildLinkButton(field));
  });
  if (firstRetryField) {
    const retryLink = buildLinkButton(firstRetryField);
    labelEnds.set(firstRetryField, <RetryLinkBetween>{retryLink}</RetryLinkBetween>);
  }

  return (
    <TooltipProvider>
      <SettingGrid>{fields.map((field) => renderField(field, labelEnds.get(field)))}</SettingGrid>
    </TooltipProvider>
  );
}

/**
 * The retry link between the Attempts label and the Retry budget label, with a dim line each side.
 * It reaches across the grid's gap to the next column, where the Retry budget label starts.
 */
function RetryLinkBetween({ children }: RetryLinkBetweenProps) {
  return (
    <span className="-mr-3 flex min-w-0 flex-1 items-center gap-0.5 pr-1">
      <span aria-hidden className="h-px min-w-1.5 flex-1 bg-border" />
      {children}
      <span aria-hidden className="h-px min-w-1.5 flex-1 bg-border" />
    </span>
  );
}

function LinkButton({
  name,
  text,
  isLinked,
  isDisabled,
  onToggle,
  onActiveChange,
}: LinkButtonProps) {
  const activeHandlers = onActiveChange && {
    onPointerEnter: () => {
      onActiveChange(true);
    },
    onPointerLeave: () => {
      onActiveChange(false);
    },
    onFocus: () => {
      onActiveChange(true);
    },
    onBlur: () => {
      onActiveChange(false);
    },
  };

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label={name}
            {...{ [OWN_TOOLTIP_ATTRIBUTE]: "" }}
            {...activeHandlers}
            variant="ghost"
            size="icon-xs"
            disabled={isDisabled}
            onClick={onToggle}
            className={cn("size-5 shrink-0", isLinked ? "text-primary" : "text-foreground")}
          />
        }
      >
        {isLinked ? (
          <Link aria-hidden className="size-3.5" />
        ) : (
          <LinkOff aria-hidden className="size-3.5" />
        )}
      </TooltipTrigger>
      <TooltipContent variant="note">{text}</TooltipContent>
    </Tooltip>
  );
}

/** A link's name, which a screen reader hears, and the text of its tooltip. */
const describeFieldLink = (
  fieldName: string,
  { requestClass, isLinked, isDisabled, sharedWith, sharedText }: LinkWords,
): LinkDescription => {
  const action = isDisabled
    ? `Set a ${fieldName.toLowerCase()} to give ${requestClass.label} its own.`
    : `Click to give ${requestClass.label} its own value.`;
  const text = isLinked
    ? `${describeSharing(sharedWith)} ${action}`
    : `Only for ${requestClass.label}. Click to use the shared ${sharedText}.`;
  return { name: `${fieldName}. ${text}`, text };
};

const describeRetryLink = ({
  requestClass,
  isLinked,
  isDisabled,
  sharedWith,
}: LinkWords): LinkDescription => {
  const action = isDisabled
    ? `Set a retry to give ${requestClass.label} its own.`
    : `Click to give ${requestClass.label} its own values.`;
  const sharing =
    sharedWith.length > 0
      ? `Attempts and retry budget are shared with ${NAME_LIST.format(sharedWith)}.`
      : "Attempts and retry budget are shared. No other class uses these values.";
  const text = isLinked
    ? `${sharing} ${action}`
    : `Attempts and retry budget are only for ${requestClass.label}. Click to use the shared values.`;
  return { name: text, text };
};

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
  sourceName: string,
): string | undefined =>
  arrivingIds.has(requestClass.id)
    ? undefined
    : `${requestClass.label} does not reach ${sourceName}, so this edge has none of it.`;
