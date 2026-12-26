import type { Movement, MovingFigure, StallCause, StallReading } from "./last-iterations";

const formatNameList = (names: readonly string[]): string => {
  const rest = [...names];
  const last = rest.pop() ?? "";
  return rest.length === 0 ? last : `${rest.join(", ")} and ${last}`;
};

/** The most digits a pair of figures takes to tell its two values apart. */
const MOST_DIGITS = 6;

const formatWithSeparators = (value: number, decimals: number): string => {
  const [whole = "", fraction] = value.toFixed(decimals).split(".");
  const separated = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? separated : `${separated}.${fraction}`;
};

const getBaseDecimals = (value: number): number => {
  const size = Math.abs(value);
  if (size >= 10) return 0;
  return size >= 1 ? 1 : 2;
};

const DIGIT_COUNTS = Array.from({ length: MOST_DIGITS + 1 }, (_, index) => index);

/** Two figures, with one more digit each time they would print as the same number. */
const formatDistinctPair = (
  format: (value: number, decimals: number) => string,
  [lowest, highest]: readonly [number, number],
  baseDecimals: number,
): [string, string] => {
  const decimals =
    DIGIT_COUNTS.filter((count) => count >= baseDecimals).find(
      (count) => format(lowest, count) !== format(highest, count),
    ) ?? MOST_DIGITS;
  return [format(lowest, decimals), format(highest, decimals)];
};

const formatPair = (lowest: number, highest: number): [string, string] =>
  formatDistinctPair(formatWithSeparators, [lowest, highest], getBaseDecimals(lowest));

const formatSharePair = (lowest: number, highest: number): [string, string] =>
  formatDistinctPair((share, decimals) => (share * 100).toFixed(decimals), [lowest, highest], 0);

const describeMovingFigure = (
  movement: Movement,
  getNodeName: (nodeId: string) => string,
): string => {
  const name = getNodeName(movement.nodeId);
  switch (movement.kind) {
    case "load-jumps": {
      const [low, high] = formatPair(movement.lowestRps, movement.highestRps);
      return `${name} jumps between ${low} and ${high} requests per second.`;
    }
    case "load-moves": {
      const [low, high] = formatPair(movement.lowestRps, movement.highestRps);
      return `${name} still moved between ${low} and ${high} requests per second at the end.`;
    }
    case "latency": {
      const [low, high] = formatPair(movement.lowestMs, movement.highestMs);
      return `The ${movement.quantile} latency of ${name} still moved between ${low} ms and ${high} ms at the end.`;
    }
    case "errors": {
      const [low, high] = formatSharePair(movement.lowestErrorShare, movement.highestErrorShare);
      return `${name} still failed between ${low}% and ${high}% of its requests at the end.`;
    }
  }
};

/** What moved in the last iterations, and the share of requests served where that moved too. */
export const describeMovement = (
  lastIterations: StallReading | undefined,
  getNodeName: (nodeId: string) => string,
): string => {
  const moved = lastIterations?.movement
    ? describeMovingFigure(lastIterations.movement, getNodeName)
    : "The figures still moved at the end.";
  const answered = lastIterations?.answeredShare;
  if (!answered) return moved;

  const [low, high] = formatSharePair(answered.lowestShare, answered.highestShare);
  return `${moved} Between ${low}% and ${high}% of requests are served.`;
};

const WHAT_MOVES_THE_MOST: Record<MovingFigure, string> = {
  load: "its load moves",
  p50: "its latency moves",
  p99: "its latency moves",
  errors: "its errors move",
};

/** The fix for what keeps the figures moving, with the names of the design. */
export const describeFix = (
  cause: StallCause | undefined,
  getNodeName: (nodeId: string) => string,
): string | undefined => {
  if (cause === undefined) return undefined;

  switch (cause.kind) {
    case "scaler":
      return `${getNodeName(cause.nodeId)} keeps adding and removing replicas. Give it a fixed number of replicas, and see if the figures settle.`;
    case "retried-into-refusing": {
      const caller = getNodeName(cause.callerId);
      const target = getNodeName(cause.targetId);
      return `${caller} calls ${target} again while ${target} refuses calls. Give ${target} more capacity, or let ${caller} try fewer times.`;
    }
    case "loop": {
      const [only] = cause.nodeIds;
      return cause.nodeIds.length === 1 && only !== undefined
        ? `${getNodeName(only)} calls itself. Remove this call, or limit its rate.`
        : `${formatNameList(cause.nodeIds.map(getNodeName))} call each other. Remove one of these calls, or limit the rate of one of them.`;
    }
    case "most-moving":
      return `Start with ${getNodeName(cause.nodeId)}, because ${WHAT_MOVES_THE_MOST[cause.figure]} the most. Give it more capacity, or lower the traffic.`;
  }
};
