"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { createDesignFrom } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import { cn } from "@/shared/utils/cn";
import { createDefaultWorkload } from "@/simulation/workload";

import type { ImportedDesign } from "@/design/kubernetes-import/create-imported-design";

/**
 * The two things this form can turn into a `Design` — `createImportedDesign`
 * (`kubernetes-import/`) and `createOtelImportedDesign` (`otel-import/`)
 * return the identical `{ design, skipped }` shape (`ImportedDesign` is
 * reused as the state type for both, rather than a second identical
 * interface), so everything past the parse call — preview, confirm, save —
 * is source-agnostic already. Only the parse call itself, and the label
 * around the text box, need to know which source is selected.
 */
type ImportSource = "kubernetes" | "otel";

interface SourceConfig {
  label: string;
  fileAccept: string;
  placeholder: string;
  parse: (manifestText: string) => Promise<ImportedDesign>;
}

const SOURCES: Record<ImportSource, SourceConfig> = {
  kubernetes: {
    label: "Manifest set (YAML)",
    fileAccept: ".yaml,.yml",
    placeholder: "apiVersion: apps/v1\nkind: Deployment\n...",
    parse: async (manifestText) => {
      // Dynamic: the ~40KB YAML parser this pulls in has no reason to ship to
      // every page load, only to whoever actually opens this form with this
      // source selected.
      const { createImportedDesign } =
        await import("@/design/kubernetes-import/create-imported-design");
      return createImportedDesign(
        () => crypto.randomUUID(),
        () => new Date().toISOString(),
        manifestText,
      );
    },
  },
  otel: {
    label: "Trace export (JSON)",
    fileAccept: ".json",
    placeholder: '{ "resourceSpans": [ ... ] }',
    parse: async (traceJsonText) => {
      const { createOtelImportedDesign } =
        await import("@/design/otel-import/create-imported-design");
      return createOtelImportedDesign(
        () => crypto.randomUUID(),
        () => new Date().toISOString(),
        traceJsonText,
      );
    },
  },
};

interface ImportPreviewProps {
  preview: ImportedDesign;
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
export function ImportForm() {
  const router = useRouter();
  const [source, setSource] = useState<ImportSource>("kubernetes");
  const [manifestText, setManifestText] = useState("");
  const [preview, setPreview] = useState<ImportedDesign | null>(null);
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

      const created = await createDesignFrom(preview.design, workload);
      if (!created.success) {
        setError(created.message);
        return;
      }
      router.push(sceneHref.design(created.data.id));
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2" role="radiogroup" aria-label="Import source">
        <SourceButton
          current={source}
          value="kubernetes"
          label="Kubernetes"
          onSelect={onSourceChange}
        />
        <SourceButton
          current={source}
          value="otel"
          label="OpenTelemetry trace"
          onSelect={onSourceChange}
        />
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">{config.label}</span>
        <textarea
          className="h-64 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 font-mono text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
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
          disabled={isPending || manifestText.trim().length === 0}
          onClick={onPreview}
        >
          {isPending ? "Reading…" : "Preview"}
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
      onClick={() => {
        onSelect(value);
      }}
      className={cn(
        "rounded-lg border px-3 py-1.5 text-sm transition-colors",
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
        <Button size="sm" disabled={isPending} onClick={onConfirm}>
          {isPending ? "Opening…" : "Save and open"}
        </Button>
        <Button size="sm" variant="outline" disabled={isPending} onClick={onStartOver}>
          Start over
        </Button>
      </div>
    </div>
  );
}
