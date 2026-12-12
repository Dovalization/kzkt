"use client";

import { Fragment } from "react";

import { getEdge, getNode } from "kzkt/design/lookup";
import { CircleX, EyeOff, TriangleAlert, Wrench } from "lucide-react";

import { TYPE_ICON } from "@/components/ui/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SEVERITY_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { typeIconName } from "@/shared/lib/component-icons";
import { cn } from "@/shared/utils/cn";

import { useDesign } from "./design-provider";
import { useFindings, useFindingsWithheld } from "./findings-provider";
import { FixPreview } from "./fix-preview";
import { useInteractionStore } from "./interaction-provider";
import { nodeLabel } from "./node-label";
import { components, rules } from "./registry";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Rule, Severity } from "kzkt/registry/rule";
import type { Finding, FindingSubject } from "kzkt/simulation/output";
import type { LucideIcon } from "lucide-react";

/**
 * What the rules noticed, filed under the thing they noticed it about.
 *
 * Grouped by SUBJECT rather than by rule or by severity, because the subject is
 * where you would go to act on it — two findings on one edge are one place to
 * look. A finding that names several subjects is listed once, under a heading
 * that names all of them, so the panel lists as many rows as the tab counts.
 *
 * Phase 18 has the twelve arrangements this replaced, and the reversal of
 * "listed under each".
 */

/**
 * A node as this panel names it: what to call it, and the mark it wears.
 *
 * A subject is one of these for a node and two for an edge, which is why the
 * heading holds parts rather than the joined string `edgeLabel` returns. The
 * type is an icon here the way it is on the card face, and for the same reason
 * a second dim string beside the name would be worse — `nodeLabel` already
 * falls back from a node's own label to the registry's name for it, so the path
 * would be the same data one rung down.
 */
interface SubjectEndpoint {
  nodeId: string;
  label: string;
  icon: LucideIcon | undefined;
}

/** A subject, and everything filed under it. */
interface IssueGroup {
  key: string;
  /** One path per subject: a node, or the two ends of an edge. */
  paths: SubjectEndpoint[][];
  findings: Finding[];
}

/** The board's mark for a node, resolved through the shared decision. */
const nodeEndpoint = (
  nodeId: string,
  design: Pick<Design, "nodes">,
  registry: ReadonlyMap<string, ComponentDefinition>,
): SubjectEndpoint => {
  const component = registry.get(getNode(design, nodeId)?.componentId ?? "");

  return {
    nodeId,
    label: nodeLabel(nodeId, design, registry),
    icon: component && TYPE_ICON[typeIconName(component)],
  };
};

/** One part for a node, two for an edge, and a truncated id for neither. */
const endpoints = (
  subject: FindingSubject,
  design: Pick<Design, "nodes" | "edges">,
  registry: ReadonlyMap<string, ComponentDefinition>,
): SubjectEndpoint[] => {
  if (subject.kind === "node") return [nodeEndpoint(subject.id, design, registry)];

  const edge = getEdge(design, subject.id);
  if (!edge) return [{ nodeId: subject.id, label: subject.id.slice(0, 8), icon: undefined }];

  return [
    nodeEndpoint(edge.from.nodeId, design, registry),
    nodeEndpoint(edge.to.nodeId, design, registry),
  ];
};

/**
 * One group per set of subjects, in the order the sets are first mentioned.
 *
 * Findings arrive ranked, so first-mention order puts the group holding the
 * worst finding at the top without sorting the groups themselves — which would
 * need a second opinion about what makes one subject worse than another.
 */
const buildIssueGroups = (
  findings: readonly Finding[],
  endpoints: (subject: FindingSubject) => SubjectEndpoint[],
): IssueGroup[] => {
  const groups = new Map<string, IssueGroup>();

  findings.forEach((finding) => {
    const key = finding.subjects
      .map((subject) => `${subject.kind}:${subject.id}`)
      .sort()
      .join("|");
    const existing = groups.get(key);

    if (existing) existing.findings.push(finding);
    else groups.set(key, { key, paths: finding.subjects.map(endpoints), findings: [finding] });
  });

  return [...groups.values()];
};

interface SubjectGroupProps {
  group: IssueGroup;
  onShow: (finding: Finding) => void;
}

interface EndpointMarkProps {
  endpoint: SubjectEndpoint;
}

interface IssueRowProps {
  finding: Finding;
  onShow: () => void;
}

export function IssuesPanel() {
  // The two slices the labels read, rather than the document. Subscribing to
  // the whole design would re-render this list on every command — `node-label`
  // makes the same argument, and it is why it takes `Pick<Design, "nodes">`.
  const nodes = useDesign((state) => state.design.nodes);
  const edges = useDesign((state) => state.design.edges);
  const findings = useFindings();
  const isWithheld = useFindingsWithheld();
  const interaction = useInteractionStore();

  const groups = buildIssueGroups(findings, (subject) =>
    endpoints(subject, { nodes, edges }, components),
  );

  const show = (finding: Finding) => {
    interaction.getState().setSelection({
      nodes: new Set(
        finding.subjects.filter((subject) => subject.kind === "node").map((subject) => subject.id),
      ),
      edges: new Set(
        finding.subjects.filter((subject) => subject.kind === "edge").map((subject) => subject.id),
      ),
      groups: new Set(),
    });
  };

  /*
   * Not `null`, unlike the popover this replaces. A tab that vanishes is a tab
   * you cannot find, and "nothing is wrong" is worth being told once you have
   * asked.
   *
   * **Two empty states, because an empty list has two meanings and only one of
   * them is "nothing is wrong".** A scenario withholds its findings, and the
   * gate hands every surface the same `[]` it hands a clean design — which is
   * right for a mark that simply is not drawn, and wrong here, where the
   * absence becomes a sentence. Saying "no rule fired" to somebody looking at a
   * store at 318% tells them the ruleset is weak, in the one place the exercise
   * is trying to teach the opposite.
   */
  if (groups.length === 0) {
    /*
     * **Framed, where "nothing to report" is not**, and the asymmetry is the
     * signal. One of these is an absence and the other is a STATE somebody put
     * the panel into — so the withheld case gets the border, the icon and a
     * lead at full contrast, and the clean case stays a dim line nobody needs
     * to read twice. Styling them alike is how the previous copy managed to
     * look like an all-clear.
     *
     * `w-fit` because the panel is as wide as the board and this is prose: a
     * sentence stretched to 1500px reads as a banner rather than a message,
     * and the border stops looking like a border. The finding rows below want
     * the full width for the opposite reason — they carry content at both ends.
     */
    if (isWithheld) {
      return (
        <div className="m-3 flex w-fit max-w-prose items-start gap-3 rounded-sm border border-border/60 px-4 py-3">
          <EyeOff aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <div className="flex flex-col gap-1">
            <p className="text-base font-medium text-foreground">Issues are hidden in a scenario</p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Working out what is wrong is the exercise. Submit to reveal them.
            </p>
          </div>
        </div>
      );
    }

    return (
      <p className="px-3 py-6 text-sm leading-relaxed text-muted-foreground">
        Nothing to report. No rule fired against this design at the traffic it is carrying.
      </p>
    );
  }

  return (
    <div className="flex flex-col py-1">
      {groups.map((group) => (
        <SubjectGroup key={group.key} group={group} onShow={show} />
      ))}
    </div>
  );
}

function SubjectGroup({ group, onShow }: SubjectGroupProps) {
  return (
    <div>
      {/*
        The subject names itself, wearing the marks the board draws it with, and
        says how much is filed here.
      */}
      <div className="flex items-center gap-2 px-3 py-1.5">
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-foreground">
          {group.paths.map((path, pathIndex) => (
            <span key={pathIndex} className="flex items-center gap-1.5">
              {path.map((endpoint, index) => (
                <Fragment key={endpoint.nodeId}>
                  {index > 0 && <span className="text-muted-foreground-subtle">→</span>}
                  <EndpointMark endpoint={endpoint} />
                </Fragment>
              ))}
              {pathIndex < group.paths.length - 1 && (
                <span className="-ml-1.5 text-muted-foreground-subtle">,</span>
              )}
            </span>
          ))}
        </span>
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1.5 font-mono text-2xs text-muted-foreground">
          {group.findings.length}
        </span>
      </div>

      {group.findings.map((finding) => (
        <IssueRow
          key={`${group.key}:${finding.ruleId}`}
          finding={finding}
          onShow={() => {
            onShow(finding);
          }}
        />
      ))}
    </div>
  );
}

/**
 * One slot, two meanings.
 *
 * At rest it says how bad this is; with the pointer on the row it says what can
 * be done about it — the editor's lightbulb, in the place the severity was.
 * They are the same 16 pixels, so nothing shifts when the wrench appears and a
 * rule with no `fix` simply keeps showing its severity, with no reserved gutter
 * and no second row shape.
 *
 * The wrench is cropped to its ink. Lucide's fills `x 3.62..21.47, y 2.53..20.38`
 * of a 24-unit box, so a stated size otherwise buys about 14% dead margin on
 * every side — which is why it read small at 13, 15 and 18 during Phase 18's
 * exploration and reads right at 14 once the viewBox is tight. Anything that
 * has to match another icon optically wants the same treatment.
 */
function SeverityOrFix({ finding, rule }: { finding: Finding; rule: Rule | undefined }) {
  const Icon = SEVERITY_ICON[finding.severity];
  const severity = (
    <Icon
      aria-hidden
      className={cn("size-3.5 shrink-0", TEXT_TONE[SEVERITY_COLOUR[finding.severity]])}
    />
  );

  if (!rule?.fix) return severity;

  return (
    <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
      <span className="absolute transition-opacity group-hover/row:opacity-0">{severity}</span>

      <FixPreview
        finding={finding}
        rule={rule}
        trigger={
          <button
            type="button"
            aria-label={`Preview fix for ${finding.title.toLowerCase()}`}
            className="focus-ring absolute inset-0 inline-flex items-center justify-center rounded-sm text-foreground opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100"
          >
            <Wrench aria-hidden viewBox="2.17 1.08 20.75 20.75" className="size-3.5" />
          </button>
        }
      />
    </span>
  );
}

/** The two shapes a severity takes, matching the ramp every other surface reads. */
const SEVERITY_ICON: Record<Severity, typeof CircleX> = {
  error: CircleX,
  warn: TriangleAlert,
  info: TriangleAlert,
};

/**
 * One line, and it stays one line.
 *
 * The claim, then the rule that made it in parentheses — real provenance, since
 * `sync.without-timeout-into-saturated` is a file in `registry/rules` with an
 * `explain` in it. Nothing is right-aligned: the panel is as wide as the board,
 * and `margin-left: auto` reads as alignment at 384px and as abandonment at
 * 1400.
 *
 * The row is a `div` rather than a button, because it contains one: pressing
 * the claim selects the subjects, pressing the rule id opens the reasoning, and
 * a button inside a button is neither valid nor operable by keyboard.
 */
function IssueRow({ finding, onShow }: IssueRowProps) {
  const rule = rules.find((candidate) => candidate.id === finding.ruleId);

  return (
    <div className="group/row flex w-full items-center gap-2 py-1 pr-3 pl-6 hover:bg-accent/40">
      <SeverityOrFix finding={finding} rule={rule} />

      <button
        type="button"
        onClick={onShow}
        className="focus-ring min-w-0 truncate text-left text-sm text-foreground"
      >
        {finding.title}
      </button>

      <RuleReference finding={finding} />
    </div>
  );
}

/**
 * The rule id, and the way in to what it means.
 *
 * A `Popover` rather than the `Tooltip` the board's hover panels use, and the
 * difference is the whole point: `openOnHover` gives the quick look, pressing
 * it PINS the panel so the pointer is free to travel into it and scroll, and
 * Escape or a click outside dismiss — all of which a tooltip refuses by
 * design, because a tooltip is not a place you are meant to go.
 *
 * That is what makes this reachable at all. The four hover panels over the
 * board are decorative in the sense that nothing is lost by missing them; this
 * one carries the teaching, so hover alone would have put `explain` out of
 * reach of every keyboard and every touchscreen. The trigger is a button, so
 * Tab and Enter do what the pointer does.
 */
function RuleReference({ finding }: { finding: Finding }) {
  const paragraphs = finding.explain.split("\n").filter((paragraph) => paragraph.trim() !== "");

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={400}
        closeDelay={100}
        render={
          <button
            type="button"
            aria-label={`Why ${finding.title.toLowerCase()}`}
            className="focus-ring shrink-0 rounded-sm font-mono text-2xs text-muted-foreground-subtle transition-colors hover:text-foreground data-[popup-open]:text-foreground"
          />
        }
      >
        ({finding.ruleId})
      </PopoverTrigger>

      {/*
        Wider than the `w-72` default, because there is finally room: `explain`
        runs to four short paragraphs and this is the surface built to hold it.
        Capped and scrollable rather than growing — a panel taller than the
        board is a panel that covers what it is talking about.
      */}
      <PopoverContent
        side="top"
        align="start"
        className="w-[min(56ch,90vw)] gap-2"
        aria-label={finding.title}
      >
        <span className="font-mono text-2xs text-muted-foreground-subtle">{finding.ruleId}</span>
        <span className="text-sm leading-snug text-foreground">{finding.message}</span>
        {/*
          `tabIndex` because it scrolls: axe's `scrollable-region-focusable`
          caught the version without it, and the catch is the point of this
          whole surface — a user who opened the panel from the keyboard could
          not have reached past the fold of the one thing it exists to show.
        */}
        <div
          tabIndex={0}
          className="focus-ring flex max-h-56 flex-col gap-2 overflow-y-auto rounded-sm text-sm leading-relaxed text-muted-foreground"
        >
          {paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A node's mark and its name.
 *
 * The icon is `size-3.5` to sit with the severity icons a row below rather than
 * with the text it labels — the heading and the rows read as one column of
 * marks down the left, which is what makes a long list scannable without being
 * read.
 */
function EndpointMark({ endpoint }: EndpointMarkProps) {
  const Icon = endpoint.icon;

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {Icon && <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
      <span className="truncate">{endpoint.label}</span>
    </span>
  );
}
