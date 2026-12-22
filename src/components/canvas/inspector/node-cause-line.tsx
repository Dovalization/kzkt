import { useRef, useState } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";

import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip";
import { plural } from "@/shared/lib/format";

import { HoverPanel } from "../hover-panel";
import { components } from "../registry";
import { useSolvedDesign } from "../solution-provider";
import { SubjectLink } from "../subject-link";
import { PanelLine, PanelRow } from "./health-panel";

import type { NodeCause } from "@/board/node-cause";
import type { Design } from "kzkt/design/design";

interface NodeCauseLineProps {
  cause: NodeCause;
}

interface NodeCausePanelRowProps {
  cause: NodeCause;
}

interface CauseLinkProps {
  nodeId: string;
}

/** A cause as words, and the node that it names last, when it names one. */
interface CauseWords {
  words: string;
  nodeId?: string;
}

const toCauseWords = (cause: NodeCause): CauseWords => {
  if (cause.kind === "waits-on") return { words: "waits on", nodeId: cause.nodeId };
  if (cause.kind === "hot-shard") return { words: "one hot shard is full" };

  const { source } = cause;
  if (source.kind === "call") return { words: "from", nodeId: source.nodeId };
  if (source.kind === "own") return { words: "from its own error rate" };
  const calls = plural(source.callCount, "call", "calls");
  return { words: source.isOwnOneOfThem ? `from here and ${calls}` : `from ${calls}` };
};

/** The whole cause as text, for a name that a screen reader reads. */
export const formatNodeCause = (cause: NodeCause, design: Pick<Design, "nodes">): string => {
  const { words, nodeId } = toCauseWords(cause);
  return nodeId === undefined
    ? words
    : `${words} ${getNodeDisplayName(nodeId, design, components)}`;
};

/** The cause under a node's status, on one line, with the node that it names as a link. */
export function NodeCauseLine({ cause }: NodeCauseLineProps) {
  const { words, nodeId } = toCauseWords(cause);
  return (
    <>
      <span className="shrink-0">{words}</span>
      {nodeId !== undefined && <CauseLink nodeId={nodeId} />}
    </>
  );
}

/** The cause in the panel of the status, where a long name has the whole width. */
export function NodeCausePanelRow({ cause }: NodeCausePanelRowProps) {
  const design = useSolvedDesign();
  if (cause.kind === "hot-shard") return <PanelLine>One hot shard is full.</PanelLine>;

  const { words, nodeId } = toCauseWords(cause);
  const label = cause.kind === "waits-on" ? "Waits on" : "Errors from";
  const value =
    nodeId === undefined
      ? words.replace(/^from /, "")
      : getNodeDisplayName(nodeId, design, components);
  return <PanelRow label={label} value={value} isWords />;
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
