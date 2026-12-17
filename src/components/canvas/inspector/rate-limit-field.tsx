"use client";

import { type ReactNode, useId } from "react";

import {
  getRequestClassValue,
  isByRequestClassWrapped,
  mergeByRequestClass,
} from "kzkt/simulation/solver/by-request-class";

import { InfoHint } from "@/components/ui/info-hint";
import { Input } from "@/components/ui/input";
import { SectionHeading } from "@/components/ui/section-heading";

import { useDesign, useDesignStore } from "../design-provider";
import { useTextBuffer } from "../use-text-buffer";
import { FigureSourceMenu } from "./figure-source";

import type { ChosenSource } from "./figure-source";
import type { NodeInstance } from "kzkt/design/design";

type RateLimit = NonNullable<NodeInstance["rateLimitRps"]>;

const HELP =
  "The most requests a second that this node lets in. It refuses the rest at once with a 429, and they wait for nothing. Empty means no limit.";

const parseLimit = (raw: string): number | undefined | "invalid" => {
  if (raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : "invalid";
};

interface RateLimitFieldProps {
  node: NodeInstance;
}

interface LimitInputProps {
  label: string;
  value: number | undefined;
  onCommit: (value: number | undefined) => void;
  mark?: ReactNode;
}

/**
 * The rate limit a node states, for all of its traffic. A limit per request class, which only a
 * file can write today, gets one field for each class instead.
 */
export function RateLimitField({ node }: RateLimitFieldProps) {
  const store = useDesignStore();
  const requestClasses = useDesign((state) => state.workload.requestClasses);
  const current = node.rateLimitRps;

  const write = (next: RateLimit | undefined, coalesceKey: string): void => {
    const command =
      next === undefined
        ? ({ op: "unsetRateLimit", nodeId: node.id } as const)
        : ({ op: "setRateLimit", nodeId: node.id, rateLimitRps: next } as const);
    const label = next === undefined ? "removed the rate limit" : "changed the rate limit";
    store.getState().dispatch(command, label, { coalesceKey });
  };

  const source =
    node.provenance?.rateLimitRps?.source ?? (current === undefined ? undefined : "stated");
  const chooseSource = (next: ChosenSource): void => {
    const command =
      next === "measured"
        ? ({
            op: "setProvenance",
            nodeId: node.id,
            field: "rateLimitRps",
            source: "measured",
          } as const)
        : ({ op: "unsetProvenance", nodeId: node.id, field: "rateLimitRps" } as const);
    store.getState().dispatch(command, `marked the rate limit ${next}`);
  };

  const requestClassIds = requestClasses.map((each) => each.id);
  const commitRequestClassLimit = (requestClassId: string, value: number | undefined): void => {
    const merged = mergeByRequestClass(current, requestClassId, value, requestClassIds);
    write(merged, `rate-limit:${node.id}:${requestClassId}`);
  };

  const isPerRequestClass = current !== undefined && isByRequestClassWrapped(current);
  const fields = isPerRequestClass ? (
    requestClasses.map((requestClass) => {
      const requestClassLimit = getRequestClassValue(current, requestClass.id);
      return (
        <LimitInput
          key={requestClass.id}
          label={`Rate limit · ${requestClass.label}`}
          value={requestClassLimit}
          onCommit={(value) => {
            commitRequestClassLimit(requestClass.id, value);
          }}
        />
      );
    })
  ) : (
    <LimitInput
      label="Rate limit"
      value={current}
      onCommit={(value) => {
        write(value, `rate-limit:${node.id}`);
      }}
      mark={
        <>
          <InfoHint subject="Rate limit" text={HELP} />
          {source && (
            <FigureSourceMenu
              figure="Rate limit"
              source={source}
              offered={["measured", "stated"]}
              onChoose={chooseSource}
            />
          )}
        </>
      }
    />
  );
  const refusalNote = (
    <span className="text-xs text-muted-foreground-subtle">
      Refused requests fail at once, and a retry spends the same limit.
    </span>
  );

  // One field needs no head above it: "Rate limit" over "Rate limit" said the same thing twice.
  if (!isPerRequestClass) {
    return (
      <div className="flex flex-col gap-2">
        {fields}
        {refusalNote}
      </div>
    );
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <SectionHeading as="legend" className="flex items-baseline gap-1.5">
        Rate limit
        <InfoHint subject="Rate limit" text={HELP} />
      </SectionHeading>
      {fields}
      {refusalNote}
    </fieldset>
  );
}

function LimitInput({ label, value, onCommit, mark }: LimitInputProps) {
  const inputId = useId();
  const { text, setText } = useTextBuffer(value === undefined ? "" : String(value));

  const handleChange = (raw: string): void => {
    setText(raw);
    const parsed = parseLimit(raw);
    if (parsed !== "invalid" && parsed !== value) onCommit(parsed);
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-baseline gap-2 text-sm text-muted-foreground">
        <label htmlFor={inputId}>{label}</label>
        {mark}
      </span>
      <Input
        id={inputId}
        type="number"
        className="font-mono"
        min={0}
        placeholder="none"
        unit="rps"
        value={text}
        onChange={(event) => {
          handleChange(event.target.value);
        }}
      />
    </div>
  );
}
