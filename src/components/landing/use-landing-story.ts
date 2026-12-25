"use client";

import { useEffect, useState } from "react";

import { cancelWorker } from "@/components/canvas/cancel-worker";

import type { LandingStory } from "./landing-story";

/**
 * The story of the board demo, solved in a worker once the page is up. Undefined until it is back,
 * and where there is no worker, so the page says nothing the solver has not said yet.
 */
export const useLandingStory = (): LandingStory | undefined => {
  const [story, setStory] = useState<LandingStory | undefined>(undefined);

  useEffect(() => {
    if (typeof Worker === "undefined") return;
    const worker = new Worker(new URL("./landing-story.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener("message", (event: MessageEvent<LandingStory>) => {
      setStory(event.data);
      cancelWorker(worker);
    });
    worker.addEventListener("error", (event) => {
      console.error("The landing story could not be solved", event.message);
      cancelWorker(worker);
    });
    worker.postMessage("solve");
    return () => cancelWorker(worker);
  }, []);

  return story;
};
