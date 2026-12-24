import {
  buildRestoredRequestClasses,
  withRequestClassAdded,
  withRequestClassRemoved,
  withShare,
  withSharesFilled,
  withTrafficUnit,
} from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { RequestClass, WorkloadInput } from "kzkt/simulation/workload";

const onShare = (id: string, share: number): RequestClass => ({
  id,
  label: id,
  entryNodeId: "client",
  traffic: { share },
});

const onRate = (id: string, rps: number): RequestClass => ({
  id,
  label: id,
  entryNodeId: "client",
  traffic: { rps },
});

const workloadOf = (...requestClasses: RequestClass[]): WorkloadInput => ({
  rps: 1000,
  requestClasses,
});

/** The share of each class on a share, and the rps of each other one. */
const read = (workload: WorkloadInput): (number | string)[] =>
  workload.requestClasses.map((each) =>
    "share" in each.traffic ? each.traffic.share : `${String(each.traffic.rps)} rps`,
  );

const expectShares = (workload: WorkloadInput, expected: (number | string)[]): void => {
  const found = read(workload);
  expect(found).toHaveLength(expected.length);
  expected.forEach((value, index) => {
    if (typeof value === "string") expect(found[index]).toBe(value);
    else expect(found[index]).toBeCloseTo(value, 9);
  });
  const total = found.reduce<number>(
    (sum, value) => (typeof value === "number" ? sum + value : sum),
    0,
  );
  expect(total).toBeCloseTo(1, 9);
};

/** What the field gives after each key of `typed`, each figure from the start of the edit. */
const typeShare = (start: WorkloadInput, id: string, typed: string): WorkloadInput[] =>
  Array.from(typed, (_, index) => withShare(start, id, Number(typed.slice(0, index + 1)) / 100));

describe("withShare", () => {
  const two = workloadOf(onShare("read", 0.65), onShare("write", 0.35));
  const three = workloadOf(onShare("a", 0.5), onShare("b", 0.3), onShare("c", 0.2));
  const five = workloadOf(
    onShare("a", 0.4),
    onShare("b", 0.3),
    onShare("c", 0.15),
    onShare("d", 0.1),
    onShare("e", 0.05),
  );

  it("gives the other of two the rest", () => {
    expectShares(withShare(two, "read", 0.8), [0.8, 0.2]);
  });

  it("shares the rest among two others in their ratio", () => {
    expectShares(withShare(three, "a", 0.8), [0.8, 0.12, 0.08]);
  });

  it("shares the rest among four others in their ratio", () => {
    expectShares(withShare(five, "a", 0.7), [0.7, 0.15, 0.075, 0.05, 0.025]);
  });

  it("leaves a fixed rate as it is", () => {
    const mixed = workloadOf(onShare("a", 0.6), onRate("batch", 40), onShare("b", 0.4));

    expectShares(withShare(mixed, "b", 0.1), [0.9, "40 rps", 0.1]);
  });

  it("shares the rest evenly among others that carry nothing", () => {
    const start = workloadOf(onShare("a", 1), onShare("b", 0), onShare("c", 0));

    expectShares(withShare(start, "a", 0.4), [0.4, 0.3, 0.3]);
  });

  it("keeps the figure between 0 and 1", () => {
    expectShares(withShare(two, "read", 1.5), [1, 0]);
    expectShares(withShare(two, "read", -0.2), [0, 1]);
  });

  it("gives the only class on a share all of it", () => {
    const one = workloadOf(onShare("a", 0.6), onRate("batch", 40));

    expectShares(withShare(one, "a", 0.3), [1, "40 rps"]);
  });

  it("keeps the ratio of the others through each key of 100", () => {
    const [, , atHundred] = typeShare(three, "a", "100");
    if (!atHundred) throw new Error("expected three keys");

    expectShares(atHundred, [1, 0, 0]);
    expectShares(withShare(three, "a", 0.5), [0.5, 0.3, 0.2]);
  });

  it("keeps the ratio of the others through each key of 80", () => {
    const [atEight, atEighty] = typeShare(three, "a", "80");
    if (!atEight || !atEighty) throw new Error("expected two keys");

    expectShares(atEight, [0.08, 0.552, 0.368]);
    expectShares(atEighty, [0.8, 0.12, 0.08]);
  });

  it("brings shares that do not fill the headline rate to fill it", () => {
    const partial = workloadOf(onShare("a", 0.4), onShare("b", 0.2));

    expectShares(withShare(partial, "a", 0.5), [0.5, 0.5]);
  });
});

describe("withTrafficUnit", () => {
  const two = workloadOf(onShare("a", 0.6), onShare("b", 0.4));

  it("keeps the rate that a class has when it goes to a fixed rate", () => {
    expectShares(withTrafficUnit(two, "b", "fixed"), [1, "400 rps"]);
  });

  it("gives a class that goes back to a share the part of a new one", () => {
    const mixed = workloadOf(onShare("a", 0.75), onShare("b", 0.25), onRate("c", 40));

    expectShares(withTrafficUnit(mixed, "c", "share"), [0.5, 1 / 6, 1 / 3]);
  });

  it("gives the whole headline rate to the only class on a share", () => {
    expectShares(withTrafficUnit(workloadOf(onRate("a", 40)), "a", "share"), [1]);
  });
});

describe("withRequestClassRemoved and withRequestClassAdded", () => {
  it("scales the rest up when a class goes", () => {
    const three = workloadOf(onShare("a", 0.5), onShare("b", 0.3), onShare("c", 0.2));

    expectShares(withRequestClassRemoved(three, "a"), [0.6, 0.4]);
  });

  it("fills the headline rate when a class comes beside shares that did not", () => {
    const partial = workloadOf(onShare("a", 0.6));

    expectShares(
      withRequestClassAdded(partial, { id: "b", label: "b", entryNodeId: "client" }),
      [0.5, 0.5],
    );
  });

  it("changes nothing on reading: only an edit fills shares", () => {
    const partial = workloadOf(onShare("a", 0.4), onShare("b", 0.2));

    expect(read(partial)).toEqual([0.4, 0.2]);
    expectShares(withSharesFilled(partial), [2 / 3, 1 / 3]);
  });
});

describe("buildRestoredRequestClasses", () => {
  const a = onShare("a", 0.4);
  const b = onShare("b", 0.2);
  const c = onShare("c", 0.4);
  const whole = workloadOf(a, b, c);
  const removed = withRequestClassRemoved(whole, "c");

  const restore = (current: WorkloadInput): WorkloadInput => ({
    ...current,
    requestClasses: buildRestoredRequestClasses(
      current.requestClasses,
      whole.requestClasses,
      removed.requestClasses,
    ),
  });

  it("gives back each share where no traffic was changed since", () => {
    expect(restore(removed).requestClasses).toEqual(whole.requestClasses);
  });

  it("gives back shares that did not fill the headline rate", () => {
    const partial = workloadOf(onShare("a", 0.4), onShare("b", 0.2));
    const after = withRequestClassRemoved(partial, "b").requestClasses;

    expect(buildRestoredRequestClasses(after, partial.requestClasses, after)).toEqual(
      partial.requestClasses,
    );
  });

  it("gives the returning class its share, and fills the rest in the ratio of now", () => {
    expectShares(restore(withShare(removed, "a", 0.8)), [0.48, 0.12, 0.4]);
  });

  it("keeps a name that was changed since", () => {
    const renamed = {
      ...removed,
      requestClasses: removed.requestClasses.map((each) => ({ ...each, label: `${each.id}!` })),
    };

    expect(restore(renamed).requestClasses.map((each) => each.label)).toEqual(["a!", "b!", "c"]);
  });

  it("fills the headline rate when the class that goes back is the one that was added", () => {
    const two = workloadOf(onShare("a", 0.65), onShare("b", 0.35));
    const added = withRequestClassAdded(two, { id: "c", label: "c", entryNodeId: "client" });
    const typed = withShare(added, "c", 0.5);

    expectShares(
      {
        ...typed,
        requestClasses: buildRestoredRequestClasses(
          typed.requestClasses,
          two.requestClasses,
          added.requestClasses,
        ),
      },
      [0.65, 0.35],
    );
  });
});
