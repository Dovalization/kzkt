import { formatErrorRate } from "kzkt/simulation/figure-format";

import { formatFactor } from "@/shared/lib/format";

import { BAD_SHARE, isHelped, type LandingStory, type StoryBreak } from "./landing-story";

const COUNT_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];
/** A small count in words, as a sentence says it; a larger one stays a numeral. */
const toCountWord = (count: number) => COUNT_WORDS[count] ?? count.toString();
const toSentenceStart = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** What one stop of the board demo says. Every figure in it comes from the story's solves. */
export interface StopWords {
  headline: string;
  sentences: string[];
  figure: string;
  figureCaption: string;
  isBad: boolean;
}

/**
 * The words of a stop before the solves are back, and with no script: the stop's subject, with no
 * figure and no claim, so that nothing on the page says what the solver has not said yet.
 */
export const QUIET_HEADLINES = ["Turn up the traffic", "See why it breaks", "Fix it"] as const;

const toFullWords = ({ status }: StoryBreak): string => {
  if (status === "queueing") return "it starts to queue.";
  if (status === "limited") return "it reaches its rate limit.";
  if (status === "down") return "it goes down.";
  return "it is full.";
};

/** Why more replicas did not help: a store's replicas each take every write; of any other part, only what the figures say. */
const toNoHelpWords = ({ archetype }: StoryBreak): string[] =>
  archetype === "datastore"
    ? ["Every replica has to do every write.", "Another one fills up just as fast."]
    : ["Its failures fall by less than half."];

/** The "1 in N" that a share of failed requests is said as, where it is near one. */
const ONE_IN_COUNTS = [2, 3, 4, 5, 10, 20, 50] as const;

/** A share is near 1 in N where it is within a twentieth of it. */
const NEAR_SHARE_RATIO = 0.05;

/** One significant digit, or two where the first digit is 1: 27 is 30, 14 stays 14. */
const toSpokenDigits = (value: number): number =>
  Number(value.toPrecision(value.toExponential().startsWith("1") ? 2 : 1));

/** The share as a person says it, from its smaller side: 73% is about 70%, 95% stays 95%. */
const toSpokenPercent = (share: number): number => {
  const smallerShare = share <= 0.5 ? share : 1 - share;
  const spokenShare = toSpokenDigits(smallerShare);
  return Number(((share <= 0.5 ? spokenShare : 1 - spokenShare) * 100).toPrecision(12));
};

/**
 * The share of requests that fail, as the page says it. A design past its break gives an estimate,
 * so a bad share is in words: "About 1 in 5" near a 1 in N, and "About 30%" otherwise. A share
 * below the bad one is a design that copes, and stays exact: "0.1%".
 */
export const describeFailingShare = (errorRate: number): { figure: string; isOneIn: boolean } => {
  if (errorRate < BAD_SHARE || errorRate >= 1) {
    return { figure: formatErrorRate(errorRate), isOneIn: false };
  }

  const oneIn = ONE_IN_COUNTS.find(
    (count) => Math.abs(errorRate - 1 / count) <= NEAR_SHARE_RATIO / count,
  );
  return oneIn === undefined
    ? { figure: `About ${String(toSpokenPercent(errorRate))}%`, isOneIn: false }
    : { figure: `About 1 in ${String(oneIn)}`, isOneIn: true };
};

const failWords = (errorRate: number) => ({
  figure: describeFailingShare(errorRate).figure,
  isBad: errorRate >= BAD_SHARE,
});

/** "1 in 5" names requests itself, and "30%" needs them: "requests fail", "of requests fail". */
const describeRequestsFail = (errorRate: number, trafficFactor: number): string =>
  `${describeFailingShare(errorRate).isOneIn ? "requests" : "of requests"} fail at ${formatFactor(trafficFactor)}`;

/**
 * The three stops, or fewer: a fix is judged only where requests fail at the story's traffic, so a
 * stop that would have to claim more than the solves say keeps its quiet headline.
 */
export const buildStopWords = (story: LandingStory): StopWords[] => {
  const { base, replicas, replicaCount, capacity } = story;
  const broken = base.firstBreak;
  if (!broken) {
    return [
      {
        headline: "Nothing breaks",
        sentences: ["Up to the end of the scale, every part copes."],
        ...failWords(base.errorRate),
        figureCaption: describeRequestsFail(base.errorRate, story.trafficFactor),
      },
    ];
  }

  const stops: StopWords[] = [
    {
      headline: `${broken.label} breaks first`,
      sentences: [
        `At ${formatFactor(broken.trafficFactor)} today's traffic, ${toFullWords(broken)}`,
      ],
      ...failWords(base.errorRate),
      figureCaption: describeRequestsFail(base.errorRate, story.trafficFactor),
    },
  ];
  if (base.errorRate < BAD_SHARE) return stops;

  if (replicas && replicaCount !== undefined) {
    const hasHelped = isHelped(base, replicas);
    const count = toCountWord(replicaCount);
    stops.push({
      headline: hasHelped ? "More replicas help" : "More replicas won't help",
      sentences: hasHelped
        ? [`${toSentenceStart(count)} replicas share the load.`]
        : toNoHelpWords(broken),
      ...failWords(replicas.errorRate),
      figureCaption: hasHelped
        ? `fail with ${count} replicas`
        : `still fail with ${count} replicas`,
    });
  }

  if (capacity) {
    const hasHelped = isHelped(base, capacity);
    const next = capacity.firstBreak;
    const holds = next
      ? [
          `It holds up to ${formatFactor(next.trafficFactor)}.`,
          next.nodeId === broken.nodeId
            ? `Then ${next.label} gives way again.`
            : `Then ${next.label} is next.`,
        ]
      : ["It holds to the end of the scale."];
    stops.push({
      headline: hasHelped ? "Twice the capacity will" : "Twice the capacity is not enough",
      sentences: holds,
      ...failWords(capacity.errorRate),
      figureCaption: describeRequestsFail(capacity.errorRate, story.trafficFactor),
    });
  }

  return stops;
};
