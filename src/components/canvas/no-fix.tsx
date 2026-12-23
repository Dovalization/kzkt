import { getNodeDisplayName } from "kzkt/design/display-name";
import { getEdge } from "kzkt/design/lookup";

import { type LinkedSubject, toLinkedSubject } from "@/board/subject-links";

import { TIMEOUT_FIELD } from "./inspector/edge-fields";
import { SubjectLink } from "./subject-link";

import type { FixResolution } from "./solve-protocol";
import type { Design } from "kzkt/design/design";
import type { FixUnreachableReason } from "kzkt/design/fix";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { ReactNode } from "react";

/** What the preview says where more replicas do not help, and the button to what does. */
export interface NoFix {
  title: string;
  message: ReactNode;
  /** `field` is the selector of the setting to put the cursor in. */
  action: { label: string; subject: LinkedSubject; field?: string };
}

interface NoFixNames {
  /** The node as a link. */
  node: ReactNode;
  /** The edge or the node that the issue names, as a link. */
  subject: ReactNode;
}

const NO_HELP = "More replicas do not help";

/** Why more replicas do not clear the issue, and what does. */
const NO_FIX_WORDS: Record<
  FixUnreachableReason,
  { title: string; write: (names: NoFixNames) => ReactNode }
> = {
  beyondCapacity: {
    title: NO_HELP,
    write: ({ node }) => (
      <>
        Each replica of {node} takes every write, so it stays full at any size. Send it fewer
        writes.
      </>
    ),
  },
  fixedReplicas: {
    title: "You cannot add replicas",
    write: ({ node, subject }) => (
      <>
        A provider runs {node}. Raise the timeout on {subject}.
      </>
    ),
  },
  timeoutTooShort: {
    title: NO_HELP,
    write: ({ node, subject }) => (
      <>
        {node} has room, and its calls still take longer than the timeout. Raise the timeout on{" "}
        {subject}, or find what makes {node} slow.
      </>
    ),
  },
  failsWithCapacity: {
    title: NO_HELP,
    write: ({ node }) => (
      <>{node} has room, and it still fails calls. Look first at the nodes that it calls.</>
    ),
  },
  unsettled: {
    title: "No size found",
    write: ({ node }) => <>With more replicas of {node}, the load never settles.</>,
  },
};

const REASONS_ABOUT_THE_TIMEOUT: ReadonlySet<FixUnreachableReason> = new Set([
  "fixedReplicas",
  "timeoutTooShort",
]);

/**
 * `FixUnreachable`'s own message names its subject by raw id, for a stack trace. This says the
 * same thing with the names on the board, and offers the edge or the node to change.
 */
export const describeNoFix = (
  { reason, subject }: Extract<FixResolution, { kind: "unreachable" }>,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  onSelect: () => void,
): NoFix => {
  const edge = subject.kind === "edge" ? getEdge(design, subject.id) : undefined;
  const nodeId = edge?.to.nodeId ?? subject.id;
  const nodeName = getNodeDisplayName(nodeId, design, components);
  const node = toLinkedSubject("node", nodeId);
  const toLink = (linked: LinkedSubject): ReactNode => (
    <SubjectLink subject={linked} onSelect={onSelect} className="font-[inherit]" />
  );
  const { title, write } = NO_FIX_WORDS[reason];

  return {
    title,
    message: write({
      node: toLink(node),
      subject: toLink(toLinkedSubject(subject.kind, subject.id)),
    }),
    action:
      edge && REASONS_ABOUT_THE_TIMEOUT.has(reason)
        ? {
            label: "Show timeout",
            subject: toLinkedSubject("edge", edge.id),
            field: TIMEOUT_FIELD,
          }
        : { label: `Show ${nodeName}`, subject: node },
  };
};
