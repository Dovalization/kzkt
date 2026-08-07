"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { createDesignFrom } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import { createDefaultWorkload } from "@/simulation/workload";

import type { ImportedDesign } from "@/design/kubernetes-import/create-imported-design";

interface ImportPreviewProps {
  preview: ImportedDesign;
  isPending: boolean;
  onConfirm: () => void;
  onStartOver: () => void;
}

/**
 * Paste a Kubernetes manifest set, preview what it becomes, then commit.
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
  const [manifestText, setManifestText] = useState("");
  const [preview, setPreview] = useState<ImportedDesign | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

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
      // Dynamic: the ~40KB YAML parser this pulls in has no reason to ship to
      // every page load, only to whoever actually opens this form.
      const { createImportedDesign } =
        await import("@/design/kubernetes-import/create-imported-design");
      setPreview(
        createImportedDesign(
          () => crypto.randomUUID(),
          () => new Date().toISOString(),
          manifestText,
        ),
      );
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
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Manifest set (YAML)</span>
        <textarea
          className="h-64 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 font-mono text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          placeholder="apiVersion: apps/v1&#10;kind: Deployment&#10;..."
          value={manifestText}
          onChange={(event) => {
            onManifestTextChange(event.target.value);
          }}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Or upload a file</span>
        <input
          type="file"
          accept=".yaml,.yml"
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

function ImportPreview({ preview, isPending, onConfirm, onStartOver }: ImportPreviewProps) {
  // The synthesized client node is never itself something a manifest set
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
