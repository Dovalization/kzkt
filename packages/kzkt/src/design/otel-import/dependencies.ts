import {
  type DependencyMapping,
  getDependencyMapping,
  getMessagingOperation,
} from "./component-mapping";
import { buildInvocationsByService } from "./edges";

import type { OtelSpan } from "./trace";

/**
 * Datastore and queue nodes, and the edges between them and the services. The
 * structural difference from `edges.ts`: a service-to-service edge is read off
 * TWO spans, where a dependency edge is read off ONE span's own attributes,
 * because the thing on the other end usually emits no span at all.
 */

export interface InferredDependency {
  /** (system, target name), so two Postgres instances stay two nodes. */
  key: string;
  system: string;
  targetName: string | undefined;
  componentId: string;
}

export interface DependencyEdge {
  /** A service name, or an `InferredDependency.key` when a broker delivers. */
  from: string;
  /** An `InferredDependency.key`, or a service name when a broker delivers. */
  to: string;
  /** A call to a store is synchronous. A message through a broker is not. */
  mode: "sync" | "async";
  /**
   * Calls to `to` per invocation of `from`. Absent on a delivery: a consumer
   * can emit a receive span and a process span for one message, so a count of
   * spans is not a count of messages.
   */
  fanout?: number;
  /** No span says which way the message goes. */
  isDirectionAssumed?: true;
}

export interface InferDependenciesResult {
  /** Recognised ones only; the rest are named in `skipped`. */
  dependencies: InferredDependency[];
  edges: DependencyEdge[];
  /** Each unrecognised value once, however many spans claimed it. */
  skipped: string[];
}

const HOST_ATTRIBUTES = ["server.address", "net.peer.name"];
const DESTINATION_ATTRIBUTE = "messaging.destination.name";

/**
 * RabbitMQ has two names for one way: a producer writes `{exchange}:{routing key}`, and a consumer
 * adds `:{queue}`. Two nodes would then have no edge between them, so its broker stays one node.
 * https://opentelemetry.io/docs/specs/semconv/messaging/rabbitmq/
 */
const SYSTEM_WITH_TWO_NAMES = "rabbitmq";

/**
 * Which instance a dependency call names: the host of a store, or the topic of a message, because a
 * broker holds more than one topic and a consumer reads only its own. Absent is common rather than
 * a parse failure: the dependency still gets a node, keyed on `system` alone.
 */
const getSpanTargetName = (
  { kind, system }: DependencyMapping,
  attributes: Readonly<Record<string, string>>,
): string | undefined => {
  const host = HOST_ATTRIBUTES.map((key) => attributes[key]).find((value) => value !== undefined);
  const destination = attributes[DESTINATION_ATTRIBUTE];
  const isNamedByDestination = kind === "messaging" && system !== SYSTEM_WITH_TWO_NAMES;
  return isNamedByDestination ? (destination ?? host) : (host ?? destination);
};

const buildDependencyKey = (system: string, targetName: string | undefined): string =>
  targetName ? `${system}:${targetName}` : system;

type MessageDirection = "publish" | "consume";

const DIRECTION_BY_KIND: Partial<Record<OtelSpan["kind"], MessageDirection>> = {
  producer: "publish",
  consumer: "consume",
};

/** A `receive` span is of kind client in the current conventions, so the kind alone does not decide. */
const DIRECTION_BY_OPERATION: Readonly<Record<string, MessageDirection>> = {
  publish: "publish",
  send: "publish",
  create: "publish",
  receive: "consume",
  process: "consume",
  deliver: "consume",
  settle: "consume",
};

export const getMessageDirection = (span: OtelSpan): MessageDirection | undefined => {
  const operation = getMessagingOperation(span.attributes);

  return (
    DIRECTION_BY_KIND[span.kind] ??
    (operation === undefined ? undefined : DIRECTION_BY_OPERATION[operation])
  );
};

/** The key of the dependency that a span names, when the import knows its system. */
export const buildSpanDependencyKey = (span: OtelSpan): string | undefined => {
  const mapping = getDependencyMapping(span.attributes);
  return mapping?.componentId === undefined
    ? undefined
    : buildDependencyKey(mapping.system, getSpanTargetName(mapping, span.attributes));
};

/** What the spans of one service say about one dependency. */
interface DependencyTally {
  serviceName: string;
  key: string;
  isMessaging: boolean;
  /** Calls to a store, and the messaging spans that say no direction. */
  calls: number;
  publishes: number;
  consumes: number;
}

/**
 * Every datastore and queue dependency this batch names, the edges between
 * each one and the services, and what could not be placed.
 *
 * The fanout denominator is never missing: a span naming a dependency belongs to some
 * service, and `buildInvocationsByService` counts either that span or whichever one
 * its same-service parent chain grounds out at — a finite chain ending at a
 * root, unresolvable, or cross-service parent. Each of those is an entry or a
 * call that the service starts on its own, and a service with no entry takes
 * the count of its own calls. So the calling service always has a count before
 * the edge can exist.
 */
export function inferDependencies(spans: readonly OtelSpan[]): InferDependenciesResult {
  const invocationCounts = buildInvocationsByService(spans);

  const dependenciesByKey = new Map<string, InferredDependency>();
  const tallies = new Map<string, DependencyTally>();
  const skipped = new Set<string>();

  spans.forEach((span) => {
    const mapping = getDependencyMapping(span.attributes);
    if (!mapping) return;

    if (mapping.componentId === undefined) {
      skipped.add(mapping.system);
      return;
    }

    const targetName = getSpanTargetName(mapping, span.attributes);
    const key = buildDependencyKey(mapping.system, targetName);

    if (!dependenciesByKey.has(key)) {
      dependenciesByKey.set(key, {
        key,
        system: mapping.system,
        targetName,
        componentId: mapping.componentId,
      });
    }

    const isMessaging = mapping.kind === "messaging";
    const direction = isMessaging ? getMessageDirection(span) : undefined;
    const tallyKey = `${span.serviceName}->${key}`;
    const tally = tallies.get(tallyKey) ?? {
      serviceName: span.serviceName,
      key,
      isMessaging,
      calls: 0,
      publishes: 0,
      consumes: 0,
    };

    tallies.set(tallyKey, {
      ...tally,
      calls: tally.calls + (direction === undefined ? 1 : 0),
      publishes: tally.publishes + (direction === "publish" ? 1 : 0),
      consumes: tally.consumes + (direction === "consume" ? 1 : 0),
    });
  });

  const getFanout = (serviceName: string, count: number): number => {
    const callerInvocations = invocationCounts.get(serviceName);
    if (callerInvocations === undefined) {
      // A missing count means the argument above this function broke, not
      // that this is a reachable case to fall back on silently.
      throw new Error(
        `inferDependencies: "${serviceName}" has a call count but no counted invocation of it`,
      );
    }

    return count / callerInvocations;
  };

  const toEdges = (tally: DependencyTally): DependencyEdge[] => {
    const { serviceName, key, calls, publishes, consumes } = tally;

    if (!tally.isMessaging) {
      return [{ from: serviceName, to: key, mode: "sync", fanout: getFanout(serviceName, calls) }];
    }

    if (publishes === 0 && consumes === 0) {
      return [
        {
          from: serviceName,
          to: key,
          mode: "async",
          fanout: getFanout(serviceName, calls),
          isDirectionAssumed: true,
        },
      ];
    }

    return [
      ...(publishes > 0
        ? [
            {
              from: serviceName,
              to: key,
              mode: "async" as const,
              fanout: getFanout(serviceName, publishes),
            },
          ]
        : []),
      ...(consumes > 0 ? [{ from: key, to: serviceName, mode: "async" as const }] : []),
    ];
  };

  return {
    dependencies: [...dependenciesByKey.values()],
    edges: [...tallies.values()].flatMap(toEdges),
    skipped: [...skipped],
  };
}
