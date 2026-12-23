import { useRef, useState } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";

import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip";
import { capitaliseLabel, plural } from "@/shared/lib/format";

import { HoverPanel } from "../hover-panel";
import { components } from "../registry";
import { useSolution, useSolvedDesign } from "../solution-provider";
import { SubjectLink } from "../subject-link";
import { PanelLine } from "./health-panel";

import type { NodeCause } from "@/board/node-cause";
import type { Design } from "kzkt/design/design";

type CauseLineProps = CauseWords;

interface NodeCauseSentenceProps {
  cause: NodeCause;
}

interface CauseLinkProps {
  nodeId: string;
}

interface SilentCallersProps {
  /** The nodes that call this one, each once. */
  callerIds: readonly string[];
}

/** A cause as words, and the node that it names last, when it names one. */
export interface CauseWords {
  words: string;
  nodeId?: string;
}

export const toNodeCauseWords = (cause: NodeCause): CauseWords => {
  if (cause.kind === "waits-on") return { words: "waits on", nodeId: cause.nodeId };
  if (cause.kind === "hot-shard") return { words: "one hot shard is full" };

  const { source } = cause;
  if (source.kind === "call") return { words: "from", nodeId: source.nodeId };
  if (source.kind === "own") return { words: "from its own error rate" };
  const calls = plural(source.callCount, "call", "calls");
  return { words: source.isOwnOneOfThem ? `from here and ${calls}` : `from ${calls}` };
};

/** The whole cause as text, for a name that a screen reader reads. */
export const formatCause = (
  { words, nodeId }: CauseWords,
  design: Pick<Design, "nodes">,
): string =>
  nodeId === undefined ? words : `${words} ${getNodeDisplayName(nodeId, design, components)}`;

/** The cause under a status, on one line, with the node that it names as a link. */
export function CauseLine({ words, nodeId }: CauseLineProps) {
  return (
    <>
      <span className="shrink-0">{words}</span>
      {nodeId !== undefined && <CauseLink nodeId={nodeId} />}
    </>
  );
}

/**
 * Why a node or an edge carries nothing: nothing calls it, or what calls it sends nothing. One
 * caller is named, as a link; more are counted. A caller with traffic of its own sends nothing
 * here, which is its share of this call.
 */
export function SilentCallers({ callerIds }: SilentCallersProps) {
  const [onlyCaller] = callerIds;
  const callerOfferedRps = useSolution().nodes[onlyCaller ?? ""]?.offeredRps ?? 0;
  if (onlyCaller === undefined) return <span className="shrink-0">nothing calls it</span>;
  if (callerIds.length > 1) {
    return <span className="shrink-0">{`${String(callerIds.length)} callers send nothing`}</span>;
  }
  return (
    <>
      <CauseLink nodeId={onlyCaller} />
      <span className="shrink-0">
        {callerOfferedRps > 0 ? "sends nothing here" : "sends nothing"}
      </span>
    </>
  );
}

/** The cause in the panel of the status, as a sentence that names its node inline. */
export function NodeCauseSentence({ cause }: NodeCauseSentenceProps) {
  if (cause.kind === "hot-shard") return <PanelLine>One hot shard is full.</PanelLine>;

  const { words, nodeId } = toNodeCauseWords(cause);
  return (
    <PanelLine>
      {capitaliseLabel(words)}
      {nodeId !== undefined && (
        <>
          {" "}
          <SubjectLink subject={{ kind: "node", nodeId }} />
        </>
      )}
    </PanelLine>
  );
}

/**
 * The name of the node that is the cause.
 *
 * 24 px to press on a line of 16 px: the room is a pseudo-element, so the focus ring stays on the
 * text. A name that does not fit is cut, and a hover or a focus then shows it whole.
 */
function CauseLink({ nodeId }: CauseLinkProps) {
  const design = useSolvedDesign();
  const [isOpen, setOpen] = useState(false);
  const linkRef = useRef<HTMLSpanElement>(null);

  const handleOpenChange = (open: boolean) => {
    const name = linkRef.current?.querySelector("button > span");
    const isCut = name != null && name.scrollWidth > name.clientWidth;
    setOpen(open && isCut);
  };

  return (
    <Tooltip open={isOpen} onOpenChange={handleOpenChange}>
      <TooltipTrigger render={<span ref={linkRef} className="inline-flex min-w-0" />}>
        <SubjectLink
          subject={{ kind: "node", nodeId }}
          className="relative inline-flex min-w-0 items-baseline font-normal text-muted-foreground after:absolute after:inset-x-0 after:-inset-y-1 hover:text-foreground focus-visible:text-foreground [&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0 [&>svg]:self-center"
        />
      </TooltipTrigger>
      <HoverPanel tone="status-idle" width="chip" side="top" className="font-sans text-xs">
        {getNodeDisplayName(nodeId, design, components)}
      </HoverPanel>
    </Tooltip>
  );
}
