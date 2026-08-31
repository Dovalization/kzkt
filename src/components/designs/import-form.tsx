"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { TAIL_SAMPLE_FLOOR } from "kzkt/design/otel-import/import-traces";
import { createDefaultWorkload } from "kzkt/simulation/workload";

import { sceneHref } from "@/app/scenes";
import { components } from "@/components/canvas/registry";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { roundedLatencyMs } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { createScratchDesignFrom } from "@/workspace/storage/scratch";

import type { ImportResult } from "kzkt/design/import-result";
import type { KeyboardEvent } from "react";

/**
 * The two things this form can turn into a `Design` — `importManifests`
 * (`kubernetes-import/`) and `importTraces` (`otel-import/`) — both return
 * `ImportResult`, so everything past the parse call is source-agnostic:
 * preview, confirm, save. Only the parse call itself and the label around the
 * text box need to know which source is selected.
 */
type ImportSource = "kubernetes" | "otel";

interface SourceConfig {
  /** What the source is called in the picker, as opposed to what its field is called. */
  name: string;
  label: string;
  fileAccept: string;
  placeholder: string;
  parse: (manifestText: string) => Promise<ImportResult>;
}

const SOURCES: Record<ImportSource, SourceConfig> = {
  kubernetes: {
    name: "Kubernetes",
    label: "Manifest set (YAML)",
    fileAccept: ".yaml,.yml",
    placeholder: "apiVersion: apps/v1\nkind: Deployment\n...",
    parse: async (manifestText) => {
      // Dynamic: the ~40KB YAML parser this pulls in has no reason to ship to
      // every page load, only to whoever actually opens this form with this
      // source selected.
      const { importManifests } = await import("kzkt/design/kubernetes-import/import-manifests");
      return importManifests(() => crypto.randomUUID(), manifestText);
    },
  },
  otel: {
    name: "OpenTelemetry trace",
    label: "Trace export (JSON)",
    fileAccept: ".json",
    placeholder: '{ "resourceSpans": [ ... ] }',
    parse: async (traceJsonText) => {
      const { importTraces } = await import("kzkt/design/otel-import/import-traces");
      // With the registry, so the preview can put what the trace MEASURED
      // beside what the component assumed. Without it the import still works
      // and simply says nothing about timing.
      return importTraces(() => crypto.randomUUID(), traceJsonText, components);
    },
  },
};

interface ImportPreviewProps {
  preview: ImportResult;
  isPending: boolean;
  onConfirm: () => void;
  onStartOver: () => void;
}

interface SourceButtonProps {
  current: ImportSource;
  value: ImportSource;
  label: string;
  onSelect: (value: ImportSource) => void;
}

/**
 * The order an arrow key steps through, and the order they are drawn in.
 *
 * One array rather than two hand-written buttons: a roving tabindex needs to
 * know what comes next, and an order written twice is an order that stops
 * agreeing with itself the first time a third source is added.
 */
const SOURCE_ORDER: readonly ImportSource[] = ["kubernetes", "otel"];

/** Both axes, because a radio group does not know which way it is laid out. */
const ARROW_STEP: Record<string, number> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/**
 * Paste a manifest set or a trace export, preview what it becomes, then
 * commit.
 *
 * Two steps rather than one, still: confirming a preview that turned out
 * wrong is one extra click, cheaper than fixing an import already saved.
 * There used to be a second reason — confirming replaced the local draft
 * when signed out, and a wrong paste silently overwriting the one thing a
 * signed-out session had was worse than the click. `/import` requires a
 * session now (`docs/MILESTONE-9.md`), so that branch is gone; the click
 * stayed because the first reason was never about auth.
 */
interface ImportFormProps {
  workspaceId: string;
  /** Who the first commit says wrote it — see `NewDesign`. */
  author: { name: string; email: string };
}

export function ImportForm({ workspaceId, author }: ImportFormProps) {
  const router = useRouter();
  const [source, setSource] = useState<ImportSource>("kubernetes");
  const [manifestText, setManifestText] = useState("");
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const config = SOURCES[source];

  const onSourceChange = (next: ImportSource) => {
    if (next === source) return;
    setSource(next);
    setManifestText("");
    setPreview(null);
    setError(null);
  };

  /**
   * Arrow keys move within the group, and moving selects.
   *
   * Focus is moved by asking the group for its own radios rather than by
   * holding a ref per button: the buttons are drawn from `SOURCE_ORDER`, so
   * their DOM order IS that array, and the alternative is a ref map that
   * exists only to re-derive it.
   */
  const onSourceKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = ARROW_STEP[event.key];
    if (step === undefined) return;

    event.preventDefault();

    const nextIndex =
      (SOURCE_ORDER.indexOf(source) + step + SOURCE_ORDER.length) % SOURCE_ORDER.length;
    const next = SOURCE_ORDER[nextIndex];
    if (!next) return;

    onSourceChange(next);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus();
  };

  const onFileChosen = (file: File | undefined) => {
    if (!file) return;
    void file.text().then((text) => {
      setManifestText(text);
      setPreview(null);
    });
  };

  const onManifestTextChange = (value: string) => {
    setManifestText(value);
    setPreview(null);
  };

  const onPreview = () => {
    setError(null);
    startTransition(async () => {
      setPreview(await config.parse(manifestText));
    });
  };

  const onConfirm = () => {
    if (!preview) return;
    setError(null);

    startTransition(async () => {
      const entryNodeId = preview.design.nodes[0]?.id ?? "";
      const workload = createDefaultWorkload(entryNodeId);

      try {
        const created = await createScratchDesignFrom(workspaceId, {
          design: preview.design,
          workload,
          author,
          id: () => crypto.randomUUID(),
        });
        router.push(sceneHref.localDesign(created.repositoryId, created.design));
      } catch (cause) {
        setError(
          `That design could not be created: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        className="flex gap-2"
        role="radiogroup"
        aria-label="Import source"
        onKeyDown={onSourceKeyDown}
      >
        {SOURCE_ORDER.map((value) => (
          <SourceButton
            key={value}
            current={source}
            value={value}
            label={SOURCES[value].name}
            onSelect={onSourceChange}
          />
        ))}
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">{config.label}</span>
        <Textarea
          className="h-64 font-mono"
          placeholder={config.placeholder}
          value={manifestText}
          onChange={(event) => {
            onManifestTextChange(event.target.value);
          }}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Or upload a file</span>
        <input
          key={source}
          type="file"
          accept={config.fileAccept}
          onChange={(event) => {
            onFileChosen(event.target.files?.[0]);
          }}
        />
      </label>

      {!preview && (
        <Button
          size="sm"
          className="self-start"
          disabled={manifestText.trim().length === 0}
          isPending={isPending}
          pendingLabel="Reading…"
          onClick={onPreview}
        >
          Preview
        </Button>
      )}

      {preview && (
        <ImportPreview
          preview={preview}
          isPending={isPending}
          onConfirm={onConfirm}
          onStartOver={() => {
            setPreview(null);
          }}
        />
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

function SourceButton({ current, value, label, onSelect }: SourceButtonProps) {
  const isSelected = current === value;

  return (
    <button
      type="button"
      role="radio"
      aria-checked={isSelected}
      // Roving: Tab reaches the group once, landing on the chosen option, and
      // the arrow keys move within it. Two stops on the way past a two-option
      // picker is what a radio group exists not to be.
      tabIndex={isSelected ? 0 : -1}
      onClick={() => {
        onSelect(value);
      }}
      className={cn(
        "rounded-lg border px-3 py-1.5 text-sm transition-colors focus-ring",
        isSelected
          ? "border-primary bg-primary/10 text-foreground"
          : "border-border text-muted-foreground hover:border-primary/50",
      )}
    >
      {label}
    </button>
  );
}

function ImportPreview({ preview, isPending, onConfirm, onStartOver }: ImportPreviewProps) {
  // The synthesized client node is never itself something the source
  // described — placed rather than counted, the same node.label ?? component
  // convention the inspector already reads it by.
  const placedNodeCount = preview.design.nodes.length - 1;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <p className="text-sm">
        {placedNodeCount} node{placedNodeCount === 1 ? "" : "s"}, {preview.design.edges.length} edge
        {preview.design.edges.length === 1 ? "" : "s"}.
      </p>

      {preview.observed.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm text-muted-foreground">
            What the trace measured, against what the component assumed — and the measured half is
            what these nodes now carry, marked as measured. A tail taken from fewer than{" "}
            {TAIL_SAMPLE_FLOOR} spans is left to the component instead: below that it is the slowest
            span you happened to catch, which reads faster than the real one.
          </p>
          <ul className="flex flex-col gap-1 font-mono text-xs text-muted-foreground">
            {preview.observed.map((timing) => (
              <li key={timing.nodeId} className="flex flex-wrap gap-x-3">
                <span className="text-foreground">{timing.label}</span>
                <span>
                  measured {roundedLatencyMs(timing.measured.p50Ms)}/
                  {roundedLatencyMs(timing.measured.p99Ms)}ms
                </span>
                <span>
                  assumed {roundedLatencyMs(timing.assumed.p50Ms)}/
                  {roundedLatencyMs(timing.assumed.p99Ms)}ms
                </span>
                <span>
                  from {timing.samples} span{timing.samples === 1 ? "" : "s"}
                </span>
                {timing.samples < TAIL_SAMPLE_FLOOR && (
                  <span className="text-muted-foreground-subtle">tail not applied</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {preview.skipped.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">
            Not mapped to a registry component — placed on nothing, safe to add by hand:
          </p>
          <ul className="list-inside list-disc text-sm text-muted-foreground">
            {preview.skipped.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-2">
        <Button size="sm" isPending={isPending} pendingLabel="Opening…" onClick={onConfirm}>
          Save and open
        </Button>
        <Button size="sm" variant="outline" disabled={isPending} onClick={onStartOver}>
          Start over
        </Button>
      </div>
    </div>
  );
}
