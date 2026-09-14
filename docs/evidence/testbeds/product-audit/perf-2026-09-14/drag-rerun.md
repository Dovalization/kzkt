# The traffic drag, measured again

The main run of 2026-09-14 recorded the answer lag of the traffic drag with a fault in the sampler.
React answers an input event immediately. So the solve request came before the sampler recorded the
time of the value on the slider. The sampler then matched the request to the same value one sweep
earlier, 400 ms before. At 25 nodes, the worst lag was 432 ms in each of the five runs: one sweep
and two frames.

The sampler now records the time before it sends the event. Then the five drag tests ran again on
their own, each on a new seed of its tree. In that run, the drag came first after the seed, and not
after the other measures.

`results.jsonl` holds the lines of the second run for the drag. For all other measures, it holds the
lines of the main run.
