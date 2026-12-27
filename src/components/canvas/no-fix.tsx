import { getNodeDisplayName } from "kzkt/design/display-name";
import { getEdge, getNode } from "kzkt/design/lookup";
import { listDeclaredValues } from "kzkt/simulation/solver/by-request-class";

import { type LinkedSubject, toLinkedSubject } from "@/board/subject-links";
import { sharePercent } from "@/shared/lib/format";

import { TIMEOUT_FIELD } from "./inspector/edge-fields";
import { RATE_LIMIT_FIELD } from "./inspector/rate-limit-field";
import { SubjectLink } from "./subject-link";

import type { FixResolution } from "./solve-protocol";
import type { Design } from "kzkt/design/design";
import type { FixUnreachableReason } from "kzkt/design/fix";
import type { RemainingFailure } from "kzkt/design/fix-proof";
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
  /** The issue names the node, and not a call into it. */
  isNodeSubject: boolean;
  /** The rate limit that the design states for the node, where it is one figure. */
  limit?: string;
  /** A call into the node retries, so that a retry budget sends it fewer calls. */
  isAnyCallRetried: boolean;
  /** What still fails with the size that clears the issue, and the node or the call where. */
  remaining?: { where: ReactNode; isTimeout: boolean; share: string; of: RemainingFailure["of"] };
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
    write: ({ node, subject, isNodeSubject, limit, isAnyCallRetried }) =>
      isNodeSubject ? (
        <>
          A provider runs {node}
          {limit === undefined ? "" : `, and it takes at most ${limit} requests a second`}. Send it
          fewer calls, for example with a cache{isAnyCallRetried ? " or a retry budget" : ""}, or
          ask the provider for a higher limit.
        </>
      ) : (
        <>
          A provider runs {node}. Raise the timeout on {subject}.
        </>
      ),
  },
  rateLimited: {
    title: NO_HELP,
    write: ({ node, limit }) => (
      <>
        {node} refuses each request over its Rate limit
        {limit === undefined ? "" : ` of ${limit} a second`}. Raise Rate limit.
      </>
    ),
  },
  timeoutTooShort: {
    title: NO_HELP,
    write: ({ node, subject }) => (
      <>
        {node} is not full, but its calls take longer than the timeout. Raise the timeout on{" "}
        {subject}, or find what makes {node} slow.
      </>
    ),
  },
  failsWithCapacity: {
    title: NO_HELP,
    write: ({ node }) => (
      <>{node} is not full, but it still fails calls. Look first at the nodes that it calls.</>
    ),
  },
  unsettled: {
    title: "No size found",
    write: ({ node }) => <>With more replicas of {node}, the load never settles.</>,
  },
  stillFails: {
    title: NO_HELP,
    write: ({ node, remaining }) => {
      if (!remaining) return <>With more replicas of {node}, as many requests still fail.</>;
      const what =
        remaining.of === "messages"
          ? `${remaining.share} of the messages are lost`
          : `${remaining.share} of the requests still fail`;
      return remaining.isTimeout ? (
        <>
          With more replicas of {node}, {what}, most of them where {remaining.where} reaches its
          timeout.
        </>
      ) : (
        <>
          With more replicas of {node}, {what}, most of them at {remaining.where}.
        </>
      );
    },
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
  { reason, subject, remaining }: Extract<FixResolution, { kind: "unreachable" }>,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  onSelect: () => void,
): NoFix => {
  const edge = subject.kind === "edge" ? getEdge(design, subject.id) : undefined;
  const nodeId = edge?.to.nodeId ?? subject.id;
  const node = toLinkedSubject("node", nodeId);
  const toLink = (linked: LinkedSubject): ReactNode => (
    <SubjectLink subject={linked} onSelect={onSelect} className="font-[inherit]" />
  );
  const { title, write } = NO_FIX_WORDS[reason];
  const failure = remaining?.subject;
  const failureLink = failure && toLinkedSubject(failure.kind, failure.id);
  const statedLimitRps = getNode(design, nodeId)?.rateLimitRps;
  const callsIn = design.edges.filter((each) => each.to.nodeId === nodeId);
  const [onlyCall] = callsIn.length === 1 ? callsIn : [];
  const names: NoFixNames = {
    node: toLink(node),
    subject: toLink(toLinkedSubject(subject.kind, subject.id)),
    isNodeSubject: subject.kind === "node",
    ...(typeof statedLimitRps === "number" && { limit: statedLimitRps.toLocaleString("en-US") }),
    isAnyCallRetried: callsIn.some((call) =>
      listDeclaredValues(call.retry).some((policy) => policy.attempts > 1),
    ),
    ...(remaining &&
      failureLink && {
        remaining: {
          where: toLink(failureLink),
          isTimeout: failureLink.kind === "edge",
          share: `${String(sharePercent(remaining.share))}%`,
          of: remaining.of,
        },
      }),
  };
  const timeoutEdgeId =
    failure?.kind === "edge"
      ? failure.id
      : REASONS_ABOUT_THE_TIMEOUT.has(reason)
        ? edge?.id
        : undefined;
  const nodeToShow = failure?.kind === "node" ? failure.id : nodeId;
  const isProviderNode = reason === "fixedReplicas" && subject.kind === "node";
  const callAction =
    isProviderNode && onlyCall
      ? { label: "Show call", subject: toLinkedSubject("edge", onlyCall.id) }
      : undefined;
  const rateLimitAction =
    reason === "rateLimited"
      ? { label: "Show Rate limit", subject: node, field: RATE_LIMIT_FIELD }
      : undefined;
  const action =
    callAction ??
    rateLimitAction ??
    (timeoutEdgeId === undefined
      ? {
          label: `Show ${getNodeDisplayName(nodeToShow, design, components)}`,
          subject: toLinkedSubject("node", nodeToShow),
        }
      : {
          label: "Show timeout",
          subject: toLinkedSubject("edge", timeoutEdgeId),
          field: TIMEOUT_FIELD,
        });

  return {
    title,
    message: write(names),
    action,
  };
};
