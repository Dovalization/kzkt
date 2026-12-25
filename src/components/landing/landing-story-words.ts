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

const failWords = (errorRate: number) => ({
  figure: formatErrorRate(errorRate),
  isBad: errorRate >= BAD_SHARE,
});

/**
 * The three stops, or fewer: a fix is judged only where requests fail at the story's traffic, so a
 * stop that would have to claim more than the solves say keeps its quiet headline.
 */
export const buildStopWords = (story: LandingStory): StopWords[] => {
  const { base, replicas, replicaCount, capacity } = story;
  const atTraffic = `of requests fail at ${formatFactor(story.trafficFactor)}`;
  const broken = base.firstBreak;
  if (!broken) {
    return [
      {
        headline: "Nothing breaks",
        sentences: ["Up to the end of the scale, every part copes."],
        ...failWords(base.errorRate),
        figureCaption: atTraffic,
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
      figureCaption: atTraffic,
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
      figureCaption: atTraffic,
    });
  }

  return stops;
};
