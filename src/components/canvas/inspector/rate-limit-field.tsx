"use client";

import { useId } from "react";

import {
  getRequestClassValue,
  isByRequestClassWrapped,
  mergeByRequestClass,
} from "kzkt/simulation/solver/by-request-class";

import { useDesign, useDesignStore } from "../design-provider";
import { useTextBuffer } from "../use-text-buffer";
import { LineInput, SettingLine } from "./setting-line";

import type { ChosenSource, FigureSource } from "./figure-source";
import type { NodeInstance } from "kzkt/design/design";

type RateLimit = NonNullable<NodeInstance["rateLimitRps"]>;

const HELP =
  "The most requests a second that this node lets in. It refuses the rest at once with a 429, and they wait for nothing. A retry spends the same limit. Empty means no limit.";

const parseLimit = (raw: string): number | undefined | "invalid" => {
  if (raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : "invalid";
};

interface RateLimitFieldProps {
  node: NodeInstance;
}

interface LimitInputProps {
  id?: string;
  ariaLabel?: string;
  value: number | undefined;
  onCommit: (value: number | undefined) => void;
}

const MAX_COLUMNS = 2;

/**
 * The rate limit a node states, for all of its traffic. A limit per request class, which only a
 * file can write today, gets one field for each class instead.
 */
export function RateLimitField({ node }: RateLimitFieldProps) {
  const store = useDesignStore();
  const inputId = useId();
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

  const source: FigureSource | undefined =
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
  const about = [
    {
      name: "Rate limit",
      help: HELP,
      ...(source &&
        !isPerRequestClass && {
          source: { source, offered: ["measured", "stated"] as const, onChoose: chooseSource },
        }),
    },
  ];

  if (!isPerRequestClass) {
    return (
      <SettingLine label="Rate limit" htmlFor={inputId} about={about}>
        <LimitInput
          id={inputId}
          value={current}
          onCommit={(value) => {
            write(value, `rate-limit:${node.id}`);
          }}
        />
      </SettingLine>
    );
  }

  const classLimits = requestClasses.map((requestClass) => ({
    requestClass,
    value: getRequestClassValue(current, requestClass.id),
  }));

  // One or two classes compare side by side in columns. Three or more take a line each.
  if (requestClasses.length <= MAX_COLUMNS) {
    return (
      <>
        <SettingLine label="" about={[]}>
          {requestClasses.map((requestClass) => (
            <span
              key={requestClass.id}
              title={requestClass.label}
              className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
            >
              {requestClass.label}
            </span>
          ))}
        </SettingLine>
        <SettingLine label="Rate limit" about={about}>
          {classLimits.map(({ requestClass, value }) => (
            <div key={requestClass.id} className="min-w-0 flex-1">
              <LimitInput
                ariaLabel={`Rate limit, ${requestClass.label}`}
                value={value}
                onCommit={(value) => {
                  commitRequestClassLimit(requestClass.id, value);
                }}
              />
            </div>
          ))}
        </SettingLine>
      </>
    );
  }

  return classLimits.map(({ requestClass, value }) => (
    <SettingLine key={requestClass.id} label={`Rate limit · ${requestClass.label}`} about={about}>
      <LimitInput
        ariaLabel={`Rate limit, ${requestClass.label}`}
        value={value}
        onCommit={(value) => {
          commitRequestClassLimit(requestClass.id, value);
        }}
      />
    </SettingLine>
  ));
}

function LimitInput({ id, ariaLabel, value, onCommit }: LimitInputProps) {
  const { text, setText } = useTextBuffer(value === undefined ? "" : String(value));

  const handleChange = (raw: string): void => {
    setText(raw);
    const parsed = parseLimit(raw);
    if (parsed !== "invalid" && parsed !== value) onCommit(parsed);
  };

  return (
    <LineInput
      id={id}
      aria-label={ariaLabel}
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
  );
}
