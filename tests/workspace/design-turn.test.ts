import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { markWritePending } from "@/shared/infra/unload-warning";
import { toRepositoryId } from "@/workspace/repository";
import { createDesignTurn, toDesignLockName } from "@/workspace/storage/design-turn";

import type { DesignTurn } from "@/workspace/storage/design-turn";

/** A page: only whether somebody looks at it, and the event that says so. */
class Page extends EventTarget {
  visibilityState = "visible";

  setVisible(isVisible: boolean) {
    this.visibilityState = isVisible ? "visible" : "hidden";
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A tab that opens `name`, as the component does. Each one has the state of its own module. */
const openTab = async (name: string) => {
  vi.resetModules();
  const page = new Page();
  vi.stubGlobal("document", page);
  const ofThisTab = await import("@/workspace/storage/design-turn");
  const turn: DesignTurn = ofThisTab.createDesignTurn();
  const asking = new AbortController();
  const seen = { isOpen: false, isWaiting: false };
  const onWaiting = () => {
    seen.isWaiting = true;
  };
  void turn.take(name, { signal: asking.signal, onWaiting }).then((isTaken) => {
    seen.isOpen = isTaken;
  });
  await settle();
  return { page, turn, asking, seen };
};

describe("a design that two tabs open", () => {
  const names = { count: 0 };
  const nextName = () => {
    names.count += 1;
    return `test:design-${names.count.toString()}`;
  };

  beforeEach(() => {
    vi.stubGlobal("document", new Page());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is open in the first, and opens in the second when the first lets go", async () => {
    const name = nextName();
    const first = await openTab(name);
    const second = await openTab(name);
    expect(first.seen).toEqual({ isOpen: true, isWaiting: false });
    expect(second.seen).toEqual({ isOpen: false, isWaiting: true });

    first.turn.release();
    await settle();
    expect(second.seen.isOpen).toBe(true);
    second.turn.release();
  });

  it("stays with the first until its last write and its work are done", async () => {
    const name = nextName();
    const turn = createDesignTurn();
    const never = new AbortController().signal;
    expect(await turn.take(name, { signal: never, onWaiting: () => undefined })).toBe(true);
    const second = await openTab(name);

    const markLanded = markWritePending();
    const work = { finish: () => {} };
    turn.release();
    // The binding says what it still does after the page round it has gone.
    turn.keepUntil(
      new Promise<void>((resolve) => {
        work.finish = resolve;
      }),
    );
    await settle();
    expect(second.seen.isOpen).toBe(false);

    markLanded();
    await settle();
    expect(second.seen.isOpen).toBe(false);

    // The work can make another write, and that one counts too.
    const markLastLanded = markWritePending();
    work.finish();
    await settle();
    expect(second.seen.isOpen).toBe(false);

    markLastLanded();
    await settle();
    expect(second.seen.isOpen).toBe(true);
    second.turn.release();
  });

  it("stays with a page that takes it back while its last write is on its way", async () => {
    const name = nextName();
    const never = new AbortController().signal;
    const turn = createDesignTurn();
    await turn.take(name, { signal: never, onWaiting: () => undefined });
    const markLanded = markWritePending();
    turn.release();
    await settle();
    await turn.take(name, { signal: never, onWaiting: () => undefined });
    markLanded();
    await settle();

    const second = await openTab(name);
    expect(second.seen.isOpen).toBe(false);
    turn.release();
    await settle();
    second.turn.release();
  });

  it("does not go to a tab in the background, so a reload of the first gets it back", async () => {
    const name = nextName();
    const first = await openTab(name);
    const second = await openTab(name);
    second.page.setVisible(false);
    await settle();

    first.turn.release();
    await settle();
    expect(second.seen.isOpen).toBe(false);
    const reloaded = await openTab(name);
    expect(reloaded.seen.isOpen).toBe(true);

    // Somebody closes it, and looks at the other one.
    reloaded.turn.release();
    await settle();
    expect(second.seen.isOpen).toBe(false);
    vi.stubGlobal("document", second.page);
    second.page.setVisible(true);
    await settle();
    expect(second.seen.isOpen).toBe(true);
    second.turn.release();
  });

  it("is not taken by a page that has gone while it waited", async () => {
    const name = nextName();
    const first = await openTab(name);
    const second = await openTab(name);
    second.asking.abort();
    await settle();
    first.turn.release();
    await settle();
    expect(second.seen.isOpen).toBe(false);

    const third = await openTab(name);
    expect(third.seen).toEqual({ isOpen: true, isWaiting: false });
    third.turn.release();
  });

  it("is free after a page that has gone before it got an answer", async () => {
    const name = nextName();
    const asking = new AbortController();
    const turn = createDesignTurn();
    const taking = turn.take(name, { signal: asking.signal, onWaiting: () => undefined });
    asking.abort();
    expect(await taking).toBe(false);

    const second = await openTab(name);
    expect(second.seen).toEqual({ isOpen: true, isWaiting: false });
    second.turn.release();
  });

  it("goes with its new name after a rename, and the old name is free", async () => {
    const [before, after] = [nextName(), nextName()];
    const first = await openTab(before);
    const next = await first.turn.takeNext(after);
    if (next === "taken") throw new Error("Nobody has that name.");
    // The files move here, and both names are of this tab.
    const early = await openTab(after);
    expect(early.seen.isOpen).toBe(false);
    early.asking.abort();
    next.keep();

    const atOldName = await openTab(before);
    const atNewName = await openTab(after);
    expect(atOldName.seen.isOpen).toBe(true);
    expect(atNewName.seen).toEqual({ isOpen: false, isWaiting: true });

    first.turn.release();
    await settle();
    expect(atNewName.seen.isOpen).toBe(true);
    atOldName.turn.release();
    atNewName.turn.release();
  });

  it("cannot get a name that another tab has, and gives a name back when its files stayed", async () => {
    const [mine, theirs, free] = [nextName(), nextName(), nextName()];
    const first = await openTab(mine);
    const second = await openTab(theirs);
    expect(await first.turn.takeNext(theirs)).toBe("taken");

    const next = await first.turn.takeNext(free);
    if (next === "taken") throw new Error("Nobody has that name.");
    next.release();
    const third = await openTab(free);
    expect(third.seen.isOpen).toBe(true);
    expect((await openTab(mine)).seen.isOpen).toBe(false);
    for (const { turn } of [first, second, third]) turn.release();
  });

  it("is given back under its new name, where the page goes while the files move", async () => {
    const [before, after] = [nextName(), nextName()];
    const first = await openTab(before);
    const next = await first.turn.takeNext(after);
    if (next === "taken") throw new Error("Nobody has that name.");
    const moving = { finish: () => {} };
    first.turn.keepUntil(
      new Promise<void>((resolve) => {
        moving.finish = resolve;
      }),
    );
    first.turn.release();
    await settle();
    next.keep();
    moving.finish();
    await settle();

    const atOldName = await openTab(before);
    const atNewName = await openTab(after);
    expect([atOldName.seen.isOpen, atNewName.seen.isOpen]).toEqual([true, true]);
    atOldName.turn.release();
    atNewName.turn.release();
  });

  it("shows no other tab to a page that React makes twice at once", async () => {
    const name = nextName();
    const turn = createDesignTurn();
    const onWaiting = vi.fn();
    const first = new AbortController();
    void turn.take(name, { signal: first.signal, onWaiting });
    first.abort();
    turn.release();
    const isTaken = await turn.take(name, { signal: new AbortController().signal, onWaiting });

    expect(isTaken).toBe(true);
    expect(onWaiting).not.toHaveBeenCalled();
    turn.release();
    await settle();
  });

  it("opens again in the same tab with no word of another one", async () => {
    const name = nextName();
    const never = new AbortController().signal;
    const onWaiting = vi.fn();
    const first = createDesignTurn();
    await first.take(name, { signal: never, onWaiting });
    const markLanded = markWritePending();
    first.release();

    const again = createDesignTurn();
    const taking = again.take(name, { signal: never, onWaiting });
    await settle();
    markLanded();
    expect(await taking).toBe(true);
    expect(onWaiting).not.toHaveBeenCalled();
    again.release();
  });

  it("stays with a page that is made twice, as React does in development", async () => {
    const name = nextName();
    const never = new AbortController().signal;
    const turn = createDesignTurn();
    await turn.take(name, { signal: never, onWaiting: () => undefined });
    turn.release();
    await turn.take(name, { signal: never, onWaiting: () => undefined });
    await settle();

    const second = await openTab(name);
    expect(second.seen.isOpen).toBe(false);
    turn.release();
    await settle();
    second.turn.release();
  });

  it("opens in each tab of a browser with no Web Locks", async () => {
    const name = nextName();
    vi.stubGlobal("navigator", {});
    const first = await openTab(name);
    const second = await openTab(name);
    expect([first.seen.isOpen, second.seen.isOpen]).toEqual([true, true]);
    first.turn.release();
    second.turn.release();
  });
});

describe("the name of the lock", () => {
  const origin = { gitProvider: "github", host: "github.com", projectPath: "acme/shop" } as const;
  const designPath = "checkout.design.yaml";

  it("is another one for another store, repository or file", () => {
    const names = [
      toDesignLockName({ workspaceId: "ada", designPath }),
      toDesignLockName({ workspaceId: "bea", designPath }),
      toDesignLockName({ workspaceId: "ada", repositoryId: toRepositoryId(origin), designPath }),
      toDesignLockName({ workspaceId: "ada", designPath: "orders.design.yaml" }),
    ];
    expect(new Set(names).size).toBe(names.length);
  });

  it("is the same one for the page of a design with no remote and for its files", () => {
    const place = { workspaceId: "ada", designPath };
    expect(toDesignLockName({ ...place, repositoryId: "local-1" })).toBe(toDesignLockName(place));
  });
});
