"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { DESIGN_SCHEMA } from "kzkt/design/format/migrate";
import { summariseAssumed } from "kzkt/design/import-result";
import { MIN_TAIL_REQUEST_COUNT } from "kzkt/design/otel-import/timing";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { CircleX } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { buildLayeredLayout } from "@/board/auto-layout";
import { components } from "@/components/canvas/registry";
import { readImportFile } from "@/components/designs/read-import-file";
import { Button, buttonVariants } from "@/components/ui/button";
import { FailureMessage } from "@/components/ui/failure-message";
import { EdgeIcon, NodeIcon } from "@/components/ui/icons";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { FailureAction } from "@/components/workspace/failure-action";
import { readCaughtError, toAppError } from "@/shared/errors/to-app-error";
import { plural } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { createDesignWithoutRemoteFrom } from "@/workspace/storage/design-without-remote";

import { buildImportedDesign } from "./starting-design";
import { readTakenNames } from "./taken-names";

import type { AppError } from "@/shared/errors/app-error";
import type { LocalStore } from "@/workspace/local-store";
import type { Design } from "kzkt/design/design";
import type { AssumedSummary, ImportResult, Skipped } from "kzkt/design/import-result";
import type { WorkloadInput } from "kzkt/simulation/workload";
import type { ChangeEvent, ComponentProps } from "react";

/**
 * The three things this form can turn into a `Design` — `importManifests`
 * (`kubernetes-import/`), `importTraces` (`otel-import/`) and a design file
 * somebody exported — all read into an `ImportResult`, so everything past the
 * parse call is source-agnostic: preview, confirm, save. Only the parse call
 * itself and the label around the text box need to know which source is
 * selected.
 */
type ImportSource = "kubernetes" | "otel" | "design";

/**
 * A read, and the workload when the source carried one. A design file does and
 * keeps it; neither importer does, so those get the default workload.
 */
interface ImportedDesign extends ImportResult {
  workload?: WorkloadInput;
}

interface SourceConfig {
  /** What the source is called in the picker, as opposed to what its field is called. */
  name: string;
  label: string;
  fileAccept: string;
  placeholder: string;
  parse: (sourceText: string) => Promise<ImportedDesign>;
  /**
   * Whether a read found anything. Both importers seed a client whatever they
   * are handed (`isWorthShowing`); a design file seeds nothing, so any node is
   * something it said.
   */
  hasContent: (result: ImportResult) => boolean;
  /**
   * What to say when a settled input read into nothing.
   *
   * Per source because the two shapes fail differently and the useful half of
   * the sentence is what the user should have pasted. Neither says "invalid"
   * — the importers cannot tell malformed input from well-formed input with
   * nothing in it, and a message that guessed would be wrong half the time.
   */
  nothingRead: string;
}

const laidOut = (result: ImportResult): ImportResult => {
  const { layout, routes } = buildLayeredLayout(result.design);
  return {
    ...result,
    design: {
      ...result.design,
      layout,
      ...(Object.keys(routes).length > 0 ? { routes } : {}),
    },
  };
};

/**
 * Whether an importer's read found anything, as against having only been handed a canvas.
 *
 * **Both importers seed one `client` and nothing else**, so a result is
 * never empty and `nodes.length > 0` is always true — which is what an earlier
 * version of this checked, and why unparseable JSON produced a preview offering
 * to open a design with one client in it. The question is whether anything was
 * MAPPED, and one node is the answer "no".
 *
 * Not `edges.length`, which looks equivalent and is not: two unrelated
 * Deployments in a manifest set are two real nodes with nothing between them,
 * and that is an import worth opening.
 *
 * `tests/components/import-form.test.tsx` fixes the seeding both importers do, so
 * this reads a fact rather than assuming one.
 */
const isWorthShowing = (result: ImportResult): boolean => result.design.nodes.length > 1;

const SOURCES: Record<ImportSource, SourceConfig> = {
  kubernetes: {
    name: "Kubernetes",
    label: "Manifest set (YAML)",
    fileAccept: ".yaml,.yml",
    placeholder: "apiVersion: apps/v1\nkind: Deployment\n...",
    nothingRead:
      "Nothing in here mapped to a component. A manifest set is one or more YAML documents — Deployments and StatefulSets, and the Services in front of them.",
    hasContent: isWorthShowing,
    parse: async (manifestText) => {
      // Dynamic: the ~40KB YAML parser this pulls in has no reason to ship to
      // every page load, only to whoever actually opens this form with this
      // source selected.
      const { importManifests } = await import("kzkt/design/kubernetes-import/import-manifests");
      // With the registry, so the import can assume a rate that the design holds.
      return laidOut(importManifests(() => crypto.randomUUID(), manifestText, components));
    },
  },
  otel: {
    name: "OpenTelemetry trace",
    label: "Trace export (JSON)",
    fileAccept: ".json,.jsonl,.gz",
    placeholder: '{ "resourceSpans": [ ... ] }',
    nothingRead:
      "Nothing in here mapped to a component. A trace export is the JSON an OTLP exporter writes: a resourceSpans array, each entry naming a service and carrying spans.",
    hasContent: isWorthShowing,
    parse: async (traceJsonText) => {
      const { importTraces } = await import("kzkt/design/otel-import/import-traces");
      // With the registry, so the preview can put what the trace MEASURED
      // beside what the component assumed. Without it the import still works
      // and simply says nothing about timing.
      return laidOut(importTraces(() => crypto.randomUUID(), traceJsonText, components));
    },
  },
  design: {
    name: "Design file",
    label: "Design file (YAML)",
    fileAccept: ".yaml,.yml",
    placeholder: `schema: kzkt/design@${DESIGN_SCHEMA.latestSchemaVersion.toString()}\ntitle: Checkout\nnodes:\n  ...`,
    nothingRead: "This design file has no nodes.",
    hasContent: (result) => result.design.nodes.length > 0,
    parse: async (designText) => {
      const [{ parseDesignText }, { fromDesignDocument, toWorkload }] = await Promise.all([
        import("kzkt/design/format/text"),
        import("kzkt/design/format/document"),
      ]);
      const { document } = parseDesignText(designText);
      const design = fromDesignDocument(document);
      const workload = toWorkload(document);
      const imported: ImportResult = { design, skipped: [], serviceTimes: [], untimed: [] };
      // A file that says where its cards sit keeps that; one that does not is
      // laid out the way an import is, rather than opening as one row.
      const placed = Object.keys(design.layout ?? {}).length > 0 ? imported : laidOut(imported);

      return workload === undefined ? placed : { ...placed, workload };
    },
  },
};

interface ImportPreviewProps {
  preview: ImportResult;
}

interface LeftOutProps {
  heading: string;
  entries: readonly Skipped[];
}

interface FileFieldProps {
  accept: string;
  onFileChosen: (file: File | undefined) => void;
}

/** The order the source tabs are drawn in. */
const SOURCE_ORDER: readonly ImportSource[] = ["kubernetes", "otel", "design"];

interface ImportProblemProps {
  message: string;
}

type SourceTabChangeHandler = NonNullable<ComponentProps<typeof Tabs>["onValueChange"]>;

const isImportSource = (value: unknown): value is ImportSource =>
  SOURCE_ORDER.some((each) => each === value);

/**
 * Paste a manifest set, a trace export or a design file, preview what it
 * becomes, then commit.
 *
 * Two steps rather than one, still: confirming a preview that turned out
 * wrong is one extra click, cheaper than fixing an import already saved.
 */
interface ImportFormProps {
  home: ImportHome;
}

export interface ImportHome {
  store: LocalStore;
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

export function ImportForm({ home }: ImportFormProps) {
  const router = useRouter();
  const [source, setSource] = useState<ImportSource>("kubernetes");
  const noPreviewReasonId = useId();
  const [manifestText, setManifestText] = useState("");
  /**
   * A read, tied to the text it was taken from.
   *
   * Keyed rather than bare, because `Save and open` acts on `preview.design`:
   * a result that outlived its input would save a design the box no longer
   * shows.
   *
   * A `null` result is a read that happened and found nothing, which is a
   * different state from not having read yet.
   */
  const [read, setRead] = useState<{
    text: string;
    result: ImportedDesign | null;
    error?: AppError;
  } | null>(null);
  const [fileFault, setFileFault] = useState<string>();
  const [createError, setCreateError] = useState<AppError>();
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
   * **A read that finds nothing says so, and only once the input has settled.**
   * The debounce is what makes that safe: an error on every keystroke while
   * somebody pastes is the nagging ADR-033 rules out, and 300ms after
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
      void config.parse(manifestText).then(
        (result) => {
          if (readGeneration.current !== generation) return;
          setRead({ text: manifestText, result: config.hasContent(result) ? result : null });
        },
        (cause: unknown) => {
          if (readGeneration.current !== generation) return;
          setRead({ text: manifestText, result: null, error: toAppError(cause) });
        },
      );
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [manifestText, config]);

  const clearFaults = () => {
    setFileFault(undefined);
    setCreateError(undefined);
  };

  const onSourceChange = (next: ImportSource) => {
    if (next === source) return;
    setSource(next);
    setManifestText("");
    clearFaults();
  };

  const handleSourceTabChange: SourceTabChangeHandler = (value, details) => {
    if (details.reason === "none" && isImportSource(value)) onSourceChange(value);
  };

  const onFileChosen = (file: File | undefined) => {
    if (!file) return;
    void readImportFile(file).then(
      (text) => {
        clearFaults();
        setManifestText(text);
      },
      () => {
        setFileFault(
          `${file.name} starts like a gzip file and does not decompress. Unzip it, then choose it again.`,
        );
      },
    );
  };

  /** Only ever the read that matches what is in the box now. */
  const current = read?.text === manifestText ? read : null;
  const preview = current?.result ?? null;
  // The reader's own words about the file stand under it. Anything else failed, and is no fault of it.
  const isFileRefused = current?.error?.code === "file-unreadable";
  const readError = isFileRefused ? undefined : current?.error;
  const isEmptyRead = current !== null && current.result === null && readError === undefined;
  const emptyReadMessage = current?.error?.response ?? config.nothingRead;

  const onConfirm = () => {
    if (!preview) return;
    clearFaults();

    startTransition(async () => {
      const entryNodeId = preview.design.nodes[0]?.id ?? "";
      const workload = preview.workload ?? buildDefaultWorkload(entryNodeId);

      try {
        const taken = await readTakenNames(home.store.workspaceId);
        const { design } = buildImportedDesign({
          design: preview.design,
          hasOwnTitle: source === "design",
          isTaken: (candidate) => taken.has(candidate),
          drawRandom: Math.random,
        });

        const created = await createDesignWithoutRemoteFrom(home.store.workspaceId, {
          design,
          workload,
          author: home.author,
          createId: () => crypto.randomUUID(),
        });
        router.push(sceneHref.localDesign(home.store.addressSegment, created.design));
      } catch (cause) {
        setCreateError(readCaughtError(cause));
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <Tabs className="gap-4" value={source} onValueChange={handleSourceTabChange}>
        <TabsList aria-label="Import source" className="border-b border-border">
          {SOURCE_ORDER.map((value) => (
            <TabsTab key={value} value={value}>
              {SOURCES[value].name}
            </TabsTab>
          ))}
        </TabsList>

        <TabsPanel value={source} className="flex flex-col gap-4">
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

          <FileField key={source} accept={config.fileAccept} onFileChosen={onFileChosen} />

          {isEmptyRead && <ImportProblem message={emptyReadMessage} />}

          {fileFault && <ImportProblem message={fileFault} />}
          {readError && (
            <FailureMessage
              title="Could not read the import"
              error={readError}
              action={<FailureAction error={readError} />}
            />
          )}
        </TabsPanel>
      </Tabs>

      {preview && <ImportPreview preview={preview} />}

      {createError && (
        <FailureMessage
          title="Could not create the design"
          error={createError}
          action={<FailureAction error={createError} />}
        />
      )}

      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!preview}
          aria-describedby={preview ? undefined : noPreviewReasonId}
          isPending={isPending}
          pendingLabel="Opening…"
          onClick={onConfirm}
        >
          Save and open
        </Button>
        {!preview && (
          <span id={noPreviewReasonId} className="sr-only">
            Paste or choose something to import first.
          </span>
        )}
      </div>
    </div>
  );
}

/** A reason that the import did not happen, under the two ways to give it a file. */
function ImportProblem({ message }: ImportProblemProps) {
  return (
    <p className="flex items-start gap-1.5 text-sm text-destructive">
      <CircleX aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      {message}
    </p>
  );
}

/** The labels that share a reason, in the order that the import gave the reasons. */
const namesByReason = (entries: readonly Skipped[]): { reason: string; labels: string[] }[] =>
  [...new Set(entries.map((each) => each.reason))].map((reason) => ({
    reason,
    labels: entries.filter((each) => each.reason === reason).map((each) => each.label),
  }));

/** What an import left out, as one list of labels below each reason. Nothing for an empty list. */
function LeftOut({ heading, entries }: LeftOutProps) {
  const listId = useId();
  const groups = namesByReason(entries);
  if (groups.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">{heading}</p>
      {groups.map(({ reason, labels }, index) => {
        const reasonId = `${listId}-${String(index)}`;

        return (
          <div key={reason} className="flex flex-col gap-1">
            <p id={reasonId} className="text-xs text-muted-foreground-subtle">
              {reason}
            </p>
            <ul
              aria-labelledby={reasonId}
              className="list-inside list-disc font-mono text-sm text-muted-foreground"
            >
              {labels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** One line for each kind of guess that the design holds, and none for a count of zero. */
const assumedLines = (summary: AssumedSummary, design: Design): string[] => {
  const entryNames = summary.entryNodeIds.map(
    (nodeId) => design.nodes.find((node) => node.id === nodeId)?.label ?? nodeId,
  );

  return [
    ...(summary.componentCount > 0
      ? [`the component of ${plural(summary.componentCount, "node", "nodes")}`]
      : []),
    ...(summary.modeCount > 0 ? [`the mode of ${plural(summary.modeCount, "edge", "edges")}`] : []),
    ...(summary.directionCount > 0
      ? [`the direction of ${plural(summary.directionCount, "edge", "edges")}`]
      : []),
    ...(entryNames.length > 0 ? [`the front door of the client: ${entryNames.join(", ")}`] : []),
    ...(summary.rps === undefined
      ? []
      : [`the rate: ${summary.rps.toString()} rps, the highest at which each node keeps up`]),
  ];
};

function ImportPreview({ preview }: ImportPreviewProps) {
  // Clients are counted out: an importer seeds one that the source never
  // described, and a design file's clients are its traffic, not its services.
  const placedNodeCount = preview.design.nodes.filter(
    (node) => node.componentId !== "client",
  ).length;
  const assumed = assumedLines(summariseAssumed(preview.design, preview.workload), preview.design);
  const rate = preview.measuredRate;
  // A rate from 30 seconds of spans is a different claim from a rate from a day, so the basis is stated.
  const windowSeconds = rate && rate.windowMs / 1000;
  const rateSentence =
    rate &&
    `The rate is ${rate.rps.toString()} rps: ${plural(rate.requestCount, "request", "requests")} entered ${rate.entryLabel} in ${String(windowSeconds)} s.`;

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-4">
      <p className="flex items-center gap-4 text-sm">
        <span className="flex items-center gap-1.5">
          <NodeIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          {plural(placedNodeCount, "node", "nodes")}
        </span>
        <span className="flex items-center gap-1.5">
          <EdgeIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          {plural(preview.design.edges.length, "edge", "edges")}
        </span>
      </p>

      {rateSentence && (
        <p className="text-sm text-muted-foreground">
          {rateSentence} If the export holds only a sample of the traffic, the real rate is higher.
        </p>
      )}

      {preview.serviceTimes.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm text-muted-foreground">
            What the trace measured, against what the component assumed — and the measured half is
            what these nodes now carry, marked as measured. A tail taken from fewer than{" "}
            {MIN_TAIL_REQUEST_COUNT} requests is left to the component instead: below that it is the
            slowest request you happened to catch, which reads faster than the real one.
          </p>
          <ul className="flex flex-col gap-1 font-mono text-xs text-muted-foreground">
            {preview.serviceTimes.map((timing) => (
              <li key={timing.nodeId} className="flex flex-wrap gap-x-3">
                <span className="text-foreground">{timing.label}</span>
                <span>
                  measured {timing.measured.serviceTimeP50Ms}/{timing.measured.serviceTimeP99Ms}ms
                </span>
                <span>
                  assumed {timing.assumed.serviceTimeP50Ms}/{timing.assumed.serviceTimeP99Ms}ms
                </span>
                <span>from {plural(timing.requestCount, "request", "requests")}</span>
                {timing.p99Operation !== "" && <span>p99 from {timing.p99Operation}</span>}
                {timing.requestCount < MIN_TAIL_REQUEST_COUNT && (
                  <span className="text-muted-foreground-subtle">tail not applied</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {assumed.length > 0 && (
        <div className="flex flex-col gap-1">
          <p id="import-assumed" className="text-sm text-muted-foreground">
            The import filled these in, because the input does not state them. Each one has the mark
            “Filled in” in the inspector, and an edit removes the mark:
          </p>
          <ul
            aria-labelledby="import-assumed"
            className="list-inside list-disc text-sm text-muted-foreground"
          >
            {assumed.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      <LeftOut heading="The import took no service time from these:" entries={preview.untimed} />
      <LeftOut heading="The import did not place these on the board:" entries={preview.skipped} />
    </div>
  );
}

/**
 * A file picker that looks like the frame's other controls. The native input stays, hidden, so the
 * browser still owns the picker and the keyboard reaches it. The label is the button.
 */
function FileField({ accept, onFileChosen }: FileFieldProps) {
  const inputId = useId();
  const headingId = useId();
  const [fileName, setFileName] = useState<string>();

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    setFileName(file?.name);
    onFileChosen(file);
  };

  return (
    <div className="flex flex-col gap-1">
      <span id={headingId} className="text-sm text-muted-foreground">
        Or upload a file
      </span>
      <div className="flex items-center gap-3">
        <input
          id={inputId}
          type="file"
          accept={accept}
          aria-labelledby={headingId}
          className="peer sr-only"
          onChange={handleChange}
        />
        <label
          htmlFor={inputId}
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "cursor-pointer peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-focus-visible:ring-ring",
          )}
        >
          Choose a file
        </label>
        <span className="truncate text-sm text-muted-foreground">
          {fileName ?? "No file chosen"}
        </span>
      </div>
    </div>
  );
}
