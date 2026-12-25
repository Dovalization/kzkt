import { formatErrorRate } from "kzkt/simulation/figure-format";

import { formatFactor } from "@/shared/lib/format";

import { isHelped, type LandingStory, STORY_SETTINGS, type StoryBreak } from "./landing-story";

/** What one stop of the board demo says. Every figure in it comes from the story's solves. */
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

const BAD_SHARE = 0.01;

const toTrafficWords = (factor: number): string => formatFactor(factor);

const toFullWords = ({ status }: StoryBreak): string => {
  if (status === "queueing") return "it starts to queue.";
  if (status === "limited") return "it reaches its rate limit.";
  if (status === "down") return "it goes down.";
  return "it is full.";
};

const failWords = (errorRate: number) => ({
  figure: formatErrorRate(errorRate),
  isBad: errorRate >= BAD_SHARE,
});

/** The three stops, or none while the story is not back. */
export const buildStopWords = (story: LandingStory): StopWords[] => {
  const { base, replicas, capacity } = story;
  const broken = base.firstBreak;
  if (!broken) {
    return [
      {
        headline: "Nothing breaks",
        sentences: [`Up to the end of the scale, every part copes.`],
        ...failWords(base.errorRate),
        figureCaption: `of requests fail at ${toTrafficWords(STORY_SETTINGS.trafficFactor)}`,
      },
    ];
  }

  const stops: StopWords[] = [
    {
      headline: `${broken.label} breaks first`,
      sentences: [
        `At ${toTrafficWords(broken.trafficFactor)} today's traffic, ${toFullWords(broken)}`,
      ],
      ...failWords(base.errorRate),
      figureCaption: `of requests fail at ${toTrafficWords(STORY_SETTINGS.trafficFactor)}`,
    },
  ];

  if (replicas) {
    const hasHelped = isHelped(base, replicas);
    stops.push({
      headline: hasHelped ? "More replicas help" : "More replicas won't help",
      sentences: hasHelped
        ? [`${toSentenceStart(toCountWord(STORY_SETTINGS.replicas))} replicas share the load.`]
        : ["Every replica has to do every write.", "Another one fills up just as fast."],
      ...failWords(replicas.errorRate),
      figureCaption: hasHelped
        ? `fail with ${toCountWord(STORY_SETTINGS.replicas)} replicas`
        : `still fail with ${toCountWord(STORY_SETTINGS.replicas)} replicas`,
    });
  }

  if (capacity) {
    const hasHelped = isHelped(base, capacity);
    const next = capacity.firstBreak;
    const holds = next
      ? [
          `It holds up to ${toTrafficWords(next.trafficFactor)}.`,
          next.nodeId === broken.nodeId
            ? `Then ${next.label} gives way again.`
            : `Then ${next.label} is next.`,
        ]
      : ["It holds to the end of the scale."];
    stops.push({
      headline: hasHelped ? "Twice the capacity will" : "Twice the capacity is not enough",
      sentences: holds,
      ...failWords(capacity.errorRate),
      figureCaption: `of requests fail at ${toTrafficWords(STORY_SETTINGS.trafficFactor)}`,
    });
  }

  return stops;
};
