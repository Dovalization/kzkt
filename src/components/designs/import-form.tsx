"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { TAIL_SAMPLE_FLOOR } from "kzkt/design/otel-import/import-traces";
import { createDefaultWorkload } from "kzkt/simulation/workload";

import { sceneHref } from "@/app/scenes";
import { layeredLayout } from "@/board/auto-layout";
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
  /**
   * What to say when a settled input read into nothing.
   *
   * Per source because the two shapes fail differently and the useful half of
   * the sentence is what the reader should have pasted. Neither says "invalid"
   * — the importers cannot tell malformed input from well-formed input with
   * nothing in it, and a message that guessed would be wrong half the time.
   */
  nothingRead: string;
}

/**
 * The imported design, laid out.
 *
 * The importers used to do this and no longer can. A position is a fact about a
 * BOARD — how big a card is, what its name and its status marks add to it — and
 * `layeredLayout` reads that geometry directly rather than being handed numbers
 * the package would have to restate. This is the only place an import is ever
 * opened, so it is the place that knows.
 *
 * Without it every imported design falls to `board/layout.ts`'s one-row safety
 * net, which calls itself "a safety net rather than a layout engine" and is
 * unreadable past about six services.
 */
const laidOut = (result: ImportResult): ImportResult => {
  const { layout, routes } = layeredLayout(result.design);
  return {
    ...result,
    design: {
      ...result.design,
      layout,
      ...(Object.keys(routes).length > 0 ? { routes } : {}),
    },
  };
};

const SOURCES: Record<ImportSource, SourceConfig> = {
  kubernetes: {
    name: "Kubernetes",
    label: "Manifest set (YAML)",
    fileAccept: ".yaml,.yml",
    placeholder: "apiVersion: apps/v1\nkind: Deployment\n...",
    nothingRead:
      "Nothing in here mapped to a component. A manifest set is one or more YAML documents — Deployments and StatefulSets, and the Services in front of them.",
    parse: async (manifestText) => {
      // Dynamic: the ~40KB YAML parser this pulls in has no reason to ship to
      // every page load, only to whoever actually opens this form with this
      // source selected.
      const { importManifests } = await import("kzkt/design/kubernetes-import/import-manifests");
      return laidOut(importManifests(() => crypto.randomUUID(), manifestText));
    },
  },
  otel: {
    name: "OpenTelemetry trace",
    label: "Trace export (JSON)",
    fileAccept: ".json",
    placeholder: '{ "resourceSpans": [ ... ] }',
    nothingRead:
      "Nothing in here mapped to a component. A trace export is the JSON an OTLP exporter writes: a resourceSpans array, each entry naming a service and carrying spans.",
    parse: async (traceJsonText) => {
      const { importTraces } = await import("kzkt/design/otel-import/import-traces");
      // With the registry, so the preview can put what the trace MEASURED
      // beside what the component assumed. Without it the import still works
      // and simply says nothing about timing.
      return laidOut(importTraces(() => crypto.randomUUID(), traceJsonText, components));
    },
  },
};

interface ImportPreviewProps {
  preview: ImportResult;
  isPending: boolean;
  onConfirm: () => void;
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

/**
 * How long the input has to settle before it is read.
 *
 * Long enough that typing a manifest by hand does not parse on every keystroke,
 * short enough that a paste — which is how anybody actually supplies one of
 * these — feels immediate. A paste is a single change event, so it waits this
 * once and no more.
 */
const PREVIEW_DEBOUNCE_MS = 300;

/**
 * Whether a read found anything, as against having only been handed a canvas.
 *
 * **Both importers seed one `traffic.client` and nothing else**, so a result is
 * never empty and `nodes.length > 0` is always true — which is what an earlier
 * version of this checked, and why unparseable JSON produced a preview offering
 * to open a design with one client in it. The question is whether anything was
 * MAPPED, and one node is the answer "no".
 *
 * Not `edges.length`, which looks equivalent and is not: two unrelated
 * Deployments in a manifest set are two real nodes with nothing between them,
 * and that is an import worth opening.
 *
 * `tests/components/import-form.test.tsx` pins the seeding both importers do, so
 * this reads a fact rather than assuming one.
 */
const isWorthShowing = (result: ImportResult): boolean => result.design.nodes.length > 1;

export function ImportForm({ workspaceId, author }: ImportFormProps) {
  const router = useRouter();
  const [source, setSource] = useState<ImportSource>("kubernetes");
  const [manifestText, setManifestText] = useState("");
  /**
   * A read, tied to the text it was taken from.
   *
   * Keyed rather than bare, because `Save and open` acts on `preview.design`:
   * a result that outlived its input would save a design the box no longer
   * shows. Comparing at render also means nothing has to CLEAR this — an edit
   * stops it matching, which is the same fact and needs no effect.
   *
   * A `null` result is a read that happened and found nothing, which is a
   * different state from not having read yet: the first is worth saying out
   * loud, the second is somebody still pasting.
   */
  const [read, setRead] = useState<{ text: string; result: ImportResult | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  /**
   * Which read the newest input asked for. `parse` is async — it dynamically
   * imports a parser — so two edits in flight can resolve out of order, and
   * the older one landing last would show a preview of text nobody has.
   */
  const readGeneration = useRef(0);
  const config = SOURCES[source];

  /**
   * Read the input as it settles, and show a preview only once it parses into
   * something.
   *
   * There was a `Preview` button here. It made the reader ask for a thing the
   * form could simply do — nobody pastes a trace export and then wants to NOT
   * see what is in it — and it put the only feedback about whether the input
   * was any good behind a click.
   *
   * **A read that finds nothing says so, and only once the input has settled.**
   * The debounce is what makes that safe: an error on every keystroke while
   * somebody pastes is the nagging `docs/DESIGN.md` rules out, and 300ms after
   * the last change there is no half-typed state left to complain about.
   *
   * It does not claim the input was INVALID. Neither importer can tell
   * malformed text from well-formed text carrying nothing it recognises — both
   * come back with the seeded canvas and no more — so the message says what was
   * found and what the source should look like, which is true either way.
   */
  useEffect(() => {
    if (manifestText.trim().length === 0) return undefined;

    const generation = ++readGeneration.current;
    const timer = setTimeout(() => {
      void config.parse(manifestText).then((result) => {
        if (readGeneration.current !== generation) return;
        setRead({ text: manifestText, result: isWorthShowing(result) ? result : null });
      });
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [manifestText, config]);

  const onSourceChange = (next: ImportSource) => {
    if (next === source) return;
    setSource(next);
    setManifestText("");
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
    void file.text().then(setManifestText);
  };

  /** Only ever the read that matches what is in the box now. */
  const current = read?.text === manifestText ? read : null;
  const preview = current?.result ?? null;
  const isEmptyRead = current !== null && current.result === null;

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
            setManifestText(event.target.value);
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

      {preview && <ImportPreview preview={preview} isPending={isPending} onConfirm={onConfirm} />}

      {isEmptyRead && <p className="text-sm text-destructive">{config.nothingRead}</p>}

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

function ImportPreview({ preview, isPending, onConfirm }: ImportPreviewProps) {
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
      </div>
    </div>
  );
}
