"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { DESIGN_SCHEMA } from "kzkt/design/format/migrate";
import { summariseAssumed } from "kzkt/design/import-result";
import { MIN_TAIL_REQUEST_COUNT } from "kzkt/design/otel-import/timing";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { sceneHref } from "@/app/scenes";
import { buildLayeredLayout } from "@/board/auto-layout";
import { components } from "@/components/canvas/registry";
import { readImportFile } from "@/components/designs/read-import-file";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { plural } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { createDesignWithoutRemoteFrom } from "@/workspace/storage/design-without-remote";

import { buildImportedDesign } from "./starting-design";
import { readTakenNames } from "./taken-names";

import type { LocalStore } from "@/workspace/local-store";
import type { Design } from "kzkt/design/design";
import type { AssumedSummary, ImportResult, Skipped } from "kzkt/design/import-result";
import type { WorkloadInput } from "kzkt/simulation/workload";
import type { KeyboardEvent } from "react";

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

/**
 * The imported design, laid out.
 *
 * The importers used to do this and no longer can. A position is a fact about a
 * BOARD — how big a card is, what its name and its status marks add to it — and
 * `buildLayeredLayout` reads that geometry directly rather than being handed numbers
 * the package would have to restate. This is the only place an import is ever
 * opened, so it is the place that knows.
 *
 * Without it every imported design falls to `board/layout.ts`'s one-row safety
 * net, which calls itself "a safety net rather than a layout engine" and is
 * unreadable past about six services.
 */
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
  isPending: boolean;
  onConfirm: () => void;
}

interface LeftOutProps {
  heading: string;
  entries: readonly Skipped[];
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
const SOURCE_ORDER: readonly ImportSource[] = ["kubernetes", "otel", "design"];

/** Both axes, because a radio group does not know which way it is laid out. */
const ARROW_STEP: Record<string, number> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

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

/**
 * Where a confirmed import goes, with who its first commit says wrote it (see `NewDesign`): the
 * shared store for a visitor, or the account's own (ADR-047).
 */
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
   * loud, the second is somebody still pasting. `failure` is why, when the
   * source can say: a design file that does not parse names what is wrong.
   */
  const [read, setRead] = useState<{
    text: string;
    result: ImportedDesign | null;
    failure?: string;
  } | null>(null);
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
   * There was a `Preview` button here. It made the user ask for a thing the
   * form could simply do — nobody pastes a trace export and then wants to NOT
   * see what is in it — and it put the only feedback about whether the input
   * was any good behind a click.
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
          const failure = cause instanceof Error ? cause.message : String(cause);
          setRead({ text: manifestText, result: null, failure });
        },
      );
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
    void readImportFile(file).then(
      (text) => {
        setError(null);
        setManifestText(text);
      },
      () => {
        setError(
          `${file.name} starts like a gzip file and does not decompress. Unzip it, then choose it again.`,
        );
      },
    );
  };

  /** Only ever the read that matches what is in the box now. */
  const current = read?.text === manifestText ? read : null;
  const preview = current?.result ?? null;
  const isEmptyRead = current !== null && current.result === null;
  const emptyReadMessage = current?.failure ?? config.nothingRead;

  const onConfirm = () => {
    if (!preview) return;
    setError(null);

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

      {isEmptyRead && <p className="text-sm text-destructive">{emptyReadMessage}</p>}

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
            <p id={reasonId} className="text-sm text-muted-foreground-subtle">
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

function ImportPreview({ preview, isPending, onConfirm }: ImportPreviewProps) {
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
    <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <p className="text-sm">
        {plural(placedNodeCount, "node", "nodes")},{" "}
        {plural(preview.design.edges.length, "edge", "edges")}.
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
            The import assumed these, because the input does not state them. Each one has the mark
            “assumed” in the inspector, and an edit removes the mark:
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

      <div className="flex gap-2">
        <Button size="sm" isPending={isPending} pendingLabel="Opening…" onClick={onConfirm}>
          Save and open
        </Button>
      </div>
    </div>
  );
}
